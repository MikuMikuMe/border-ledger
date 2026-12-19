import assert from 'node:assert/strict';
import {mkdirSync,realpathSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname,isAbsolute,join,relative} from 'node:path';
import {click, finishTrace, inputFrames, observeContent, prepareTrace, readLog, startTrace} from './performance.mjs';
import {assertNativeResult, currentResult, priorRevision, refreshResult, steps} from './pulse-native.mjs';

export function createCaptureDir(output) {
  const root = realpathSync('.omo/evidence/pulse-phase-6');
  const local = relative(root,realpathSync(dirname(output)));
  assert(!isAbsolute(local) && !local.startsWith('..'),'Outside QA evidence directory');
  mkdirSync(output);
}

function resultLog(ctx) {
  return readLog(ctx).split(/\r?\n/).filter(line => /\bPX_(REQUEST|RESULT|CANCEL) /.test(line));
}

function newMarkers(ctx, initial) {
  const lines = resultLog(ctx);
  assert(initial.every((line,i) => line === lines[i]), 'Probe log rotated');
  return lines.slice(initial.length).map(line => line.slice(line.indexOf('PX_'))).join('\n');
}

async function recordFrames(ctx, state, trace, id) {
  const raw = ctx.shell('dumpsys','gfxinfo',ctx.pkg,'framestats');
  ctx.save(id+'-frames.txt',raw);
  const result = await finishTrace(ctx,trace,id);
  assert(result.available,'No Perfetto capture for '+id);
  inputFrames(ctx,result.file,state.processor);
  const sql = "SELECT a.surface_frame_token,a.display_frame_token,a.ts,a.dur,a.present_type " +
    "FROM actual_frame_timeline_slice a JOIN process p USING(upid) WHERE p.name='"+ctx.pkg+"' ORDER BY a.ts";
  const timeline = execFileSync(state.processor,['query','--format','csv',join(ctx.output,result.file),sql],
    {windowsHide:true,encoding:'utf8',timeout:30000});
  ctx.save(id+'-timeline.csv',timeline);
}

async function captureInput(ctx, state, step, act) {
  const {id,route,query} = step;
  const options = {...ctx.log,packageName:ctx.pkg,route,query};
  const before = ctx.dump();
  ctx.save(id+'-before.xml',before);
  const service = route !== 'picker';
  const initial = service ? resultLog(ctx) : [];
  const baseline=initial.filter(line=>line.includes('PX_REQUEST ')).at(-1)??'No prior refresh';
  if(service)ctx.save(id+'-baseline.log',baseline);
  const previous = service ? currentResult({...options,tree:before}) : step.previous;
  ctx.shell('dumpsys','gfxinfo',ctx.pkg,'reset');
  const trace = startTrace(ctx,id,state);
  const sample = {id,at:performance.now()};
  state.samples.push(sample);
  try {
    act();
    sample.at = ctx.log.gestures.at(-1).at;
    sample.sentAt = performance.now();
    const {tree} = await observeContent(ctx, tree => {
      sample.ime = !service && /mInputShown=true/.test(ctx.shell('dumpsys','input_method'));
      const markers = service ? newMarkers(ctx,initial) : '';
      if(service)ctx.save(id+'-markers.log',markers);
      const {expected} = service ? refreshResult(markers,route,priorRevision(baseline)) : step;
      assert(previous !== expected,'Unchanged result');
      return assertNativeResult({...options,tree,expected,ime:sample.ime});
    });
    sample.observedAt = performance.now();
    ctx.capture(id, tree);
  } finally {
    ctx.json('native-samples.json',state.samples);
    await recordFrames(ctx,state,trace,id);
  }
}

async function runPicker(ctx,state) {
  await ctx.tap(/^Add transaction$/i);
  if(ctx.matches(ctx.dump(),/^Enter manually$/i))await ctx.tap(/^Enter manually$/i);
  await ctx.search(/^Amount$/i,{editable:true});
  await ctx.hideIme();
  const open = await ctx.search(/^Choose category(?:$|,)/i,{swipes:9});
  await captureInput(ctx,state,steps[3],()=>click(ctx,open));
  await captureInput(ctx,state,steps[4],()=>ctx.gesture('text','R'));
  await captureInput(ctx,state,steps[5],()=>ctx.gesture('text','ent'));
  await ctx.tap(/^Rent$/);
  await ctx.search(/^Choose category(?:$|,)/i,{swipes:8});
}

export async function timingJourney(ctx) {
  const state = {...prepareTrace(ctx),samples:[]};
  try {
    assert(state.processor,'UX_TRACE_PROCESSOR is required to check Android frame IDs');
    await captureInput(ctx,state,steps[0],()=>ctx.swipe(true));
    await ctx.activity();
    await captureInput(ctx,state,steps[1],()=>ctx.swipe(true));
    await ctx.tap(/^More$/i);
    await ctx.tap(/^Recurring(?:$|,)/i,{swipes:6});
    await ctx.search(/^Open recurring:/i);
    await captureInput(ctx,state,steps[2],()=>ctx.swipe(true));
    await ctx.back();
    await ctx.activity();
    await runPicker(ctx,state);
  } finally {
    ctx.shell('rm','-f',state.config);
  }
}
