import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {click} from '../../../mobile/qa/performance.mjs';
import {device,launch,serve,verifyHost} from './native-baseline-device.mjs';
import {target} from './native-controls.mjs';
import {checkBundle} from './native-journey.mjs';

export function focusId(windows,pkg) {
  const row=windows.split('\n').find(line=>line.includes('mCurrentFocus='));
  const id=row?.match(/mCurrentFocus=Window\{([0-9a-f]+) u0 (\S+)\//);
  assert(id?.[2]===pkg,'Unexpected foreground');
  return id[1];
}

const digest=value=>createHash('sha256').update(value).digest('hex');
const lastAnr=ctx=>ctx.shell('dumpsys','activity','lastanr');
const guestTime=ctx=>Number(ctx.shell('date','+%s%3N'));

function skips(logs,startedAt) {
  const rows=logs.matchAll(/^\s*(\d+\.\d+)\s+\d+\s+\d+\s+[IW]\s+Choreographer\s*:\s+Skipped (\d+) frames/gm);
  const events=Array.from(rows,match=>({epoch:Math.round(Number(match[1])*1000),skipped:Number(match[2])}));
  return events.filter(row=>row.epoch>=startedAt);
}

export function incident(pkg,logs,anr,{startedAt,baseline,processId}) {
  const fingerprint=digest(anr);
  const names=[...anr.matchAll(/(?:ANR in|Process:)\s+([\w.]+)/g)];
  const pids=[...anr.matchAll(/\bpid[:=\s]+(\d+)\b/gi)];
  const attributed=fingerprint!==baseline&&names.some(match=>match[1]===pkg)&&pids.some(match=>match[1]===processId);
  return {events:skips(logs,startedAt),fingerprint,attributed,inputTimeout:attributed&&anr.includes('Input dispatching timed out')};
}

const focus=ctx=>focusId(ctx.shell('dumpsys','window'),ctx.pkg);
const pid=ctx=>ctx.shell('pidof',ctx.pkg);
const now=()=>Math.round(performance.now());

async function prepare(ctx) {
  click(ctx,await launch(ctx,/^Start symbol draft$/i));
  await ctx.pause(900);
  click(ctx,target(ctx.dump(),ctx.screen,/^Next synthetic draft$/i));
  await ctx.pause(1000);
  const tree=ctx.dump();
  ctx.capture('initial',tree);
  assert(tree.includes('text="护肤"'));
  return target(tree,ctx.screen,/^Change category icon$/);
}

async function cycle(ctx,trigger,base) {
  const epoch=guestTime(ctx);
  const start=now();
  click(ctx,trigger);
  const tapMs=now()-start;
  await ctx.pause(1600);
  const opened=focus(ctx);
  const openMs=now()-start;
  assert.notEqual(opened,base,'Modal did not open');
  ctx.gesture('keyevent','KEYCODE_BACK');
  const backMs=now()-start-openMs;
  await ctx.pause(1600);
  const closed=focus(ctx);
  assert.equal(closed,base,'Draft did not return');
  return {epoch,opened,closed,tapMs,backMs,openMs,cycleMs:now()-start};
}

function status(ctx,initial) {
  const logs=ctx.adb('logcat','--pid='+initial.processId,'-v','epoch','-d','-s','Choreographer:I').toString();
  const anr=lastAnr(ctx);
  return {processRetained:pid(ctx)===initial.processId,...incident(ctx.pkg,logs,anr,initial)};
}

async function repeat(ctx,meta) {
  const trigger=await prepare(ctx);
  const processId=pid(ctx);
  assert(/^\d+$/.test(processId));
  const base=focus(ctx);
  const initial={processId,base,baseline:digest(lastAnr(ctx)),startedAt:guestTime(ctx)};
  assert(Number.isSafeInteger(initial.startedAt)&&initial.startedAt>0);
  ctx.json('initial.json',initial);
  const cycles=[];
  try{
    for(let i=0;i<8;i++){
      cycles.push(await cycle(ctx,trigger,base));
      ctx.json('cycles.json',cycles);
      console.log('Round trips',cycles.length);
    }
    ctx.json('pre-final.json',status(ctx,initial));
    const tree=ctx.dump();
    assert(tree.includes('text="护肤"'));
    ctx.capture('final',tree);
  }finally{
    ctx.json('repeat.json',{...meta,...initial,cycles,...status(ctx,initial)});
  }
}

function settings(ctx) {
  const night=ctx.shell('cmd','uimode','night').match(/Night mode: (yes|no|auto)/)?.[1];
  const scale=ctx.shell('settings','get','system','font_scale');
  assert(night&&/^\d+(\.\d+)?$/.test(scale));
  return {night,scale};
}

function configure(ctx,{night,scale}) {
  ctx.shell('cmd','uimode','night',night);
  ctx.shell('settings','put','system','font_scale',scale);
}

async function run(source,attempt) {
  const dir=resolve('.omo/evidence/pulse-phase-6/run1/task-15-pulse-phase-6');
  assert.equal(realpathSync(dir),dir);
  assert(/^[1-9]\d?$/.test(source)&&/^[1-9]\d?$/.test(attempt));
  const [apk,bundle]=JSON.parse(readFileSync(join(dir,'native-bundle-'+source+'.json'),'utf8'));
  checkBundle(apk,bundle,Number(source));
  for(const file of [apk,bundle])assert.equal(realpathSync(file.Path),resolve(file.Path));
  await serve(apk,bundle,async(buildSha256,bundleSha256)=>{
    const output=join(dir,'repeat-'+attempt);
    mkdirSync(output);
    const ctx=device(output);
    const before=settings(ctx);
    try{
      configure(ctx,{night:'yes',scale:'2.0'});
      await ctx.pause(1000);
      ctx.screen=device(output).screen;
      assert.deepEqual(settings(ctx),{night:'yes',scale:'2.0'});
      await repeat(ctx,{buildSha256,bundleSha256,before,screen:ctx.screen});
    }finally{
      verifyHost(apk);
      ctx.shell('am','force-stop',ctx.pkg);
      configure(ctx,before);
      const restored=settings(ctx);
      ctx.json('restored.json',restored);
      assert.deepEqual(restored,before);
    }
  });
}

if(import.meta.main)await run(...process.argv.slice(2));
