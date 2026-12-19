import assert from 'node:assert/strict';
import {statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {parseFrames} from './pulse-frames.mjs';
import {assertNativeResult,currentResult,priorRevision,refreshResult} from './pulse-native.mjs';
import {seedLedger} from './seed.mjs';

const clean = value => value.replaceAll('&#160;', ' ').replace(/\s+/g, ' ').trim();
export function quantiles(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = fraction => sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
  const middle=Math.floor(sorted.length/2);
  const median=sorted.length?(sorted[Math.floor((sorted.length-1)/2)]+sorted[middle])/2:null;
  return {count:sorted.length, median, p95:at(.95), slowest:at(1)};
}

export {parseFrames} from './pulse-frames.mjs';
function frameSummary(frames) {
  const checked = frames.filter(frame => frame.missed !== null);
  const missed = checked.filter(frame => frame.missed).length;
  return {durationMs:quantiles(frames.map(frame => frame.durationMs)), deadlineFrames:checked.length, missedDeadlines:missed,
    missedPercent:checked.length ? 100 * missed / checked.length : null};
}
function labels(tree) {
  return [...tree.matchAll(/content-desc="(Open activity:[^"]+)"/g)].map(match => clean(match[1]));
}
export function visibleAnchors(tree, rows) {
  const keys = new Map(rows.map((row, i) => [
    row.merchant + '|' + row.currency + '|' + (Number(row.signedMinorUnits)/100).toFixed(2),
    {position:i+1, id:row.id},
  ]));
  const result = [];
  for (const label of labels(tree)) {
    const match = /^Open activity: (.*?) · (CAD|CNY) ([\d,]+\.\d{2})(?: ·|$)/.exec(label);
    const found = match && keys.get(match[1]+'|'+match[2]+'|'+match[3].replaceAll(',',''));
    if (found) result.push({...found,label});
  }
  return result;
}
export function click(ctx, node) {
  const [x,y,right,bottom] = node.bounds.match(/-?\d+/g).map(Number);
  ctx.gesture('tap', Math.round((x+right)/2), Math.round((y+bottom)/2));
}
function fling(ctx, towardEnd) {
  const x = Math.round(ctx.log.width * .5);
  const low = Math.round(ctx.log.height * .76), high = Math.round(ctx.log.height * .30);
  ctx.gesture('swipe',x,towardEnd?low:high,x,towardEnd?high:low,90);
}
function perfettoConfig(pkg, sources) {
  return `buffers { size_kb: 16384 fill_policy: RING_BUFFER }
duration_ms: 30000
data_sources { config { name: "android.surfaceflinger.frametimeline" } }
data_sources { config { name: "linux.process_stats" process_stats_config { scan_all_processes_on_start: true } } }
${sources.includes('android.input.inputevent')?`data_sources { config { name: "android.input.inputevent" android_input_event_config {
  mode: TRACE_MODE_USE_RULES trace_dispatcher_input_events: true trace_dispatcher_window_dispatch: true
  rules { trace_level: TRACE_LEVEL_REDACTED match_any_packages: "${pkg}" }
 } } }`:''}
data_sources { config { name: "linux.ftrace" ftrace_config {
  atrace_categories: "gfx" atrace_categories: "wm" atrace_categories: "view" atrace_categories: "input" atrace_apps: "${pkg}"
 } } }
`;
}
export function startTrace(ctx, name, state) {
  if(state.traceUnavailable)return {error:state.traceUnavailable};
  const remote = '/data/misc/perfetto-traces/bl-ux-'+name+'.perfetto-trace';
  try {
    const response = ctx.shell('cat',state.config,'|','perfetto','--background-wait','--txt','-c','-','-o',remote);
    const pid = response.match(/^\s*(\d+)\s*$/m)?.[1];
    assert(pid,'Perfetto failed to return its recording PID: '+response);
    return {pid,remote};
  } catch (error) {return {error:String(error.message)};}
}
async function waitForTraceExit(ctx, pid) {
  for(let attempt=0;attempt<30;attempt++){
    await ctx.pause(100);
    if(ctx.shell('sh','-c',`"test -d /proc/${pid} && echo running || echo stopped"`)==='stopped')return;
  }
  throw Error('Perfetto did not finish writing');
}
export async function finishTrace(ctx, trace, name) {
  if (trace.error) return {available:false,error:trace.error};
  const file = name+'.perfetto-trace';
  try {
    ctx.shell('kill','-TERM',trace.pid);
    await waitForTraceExit(ctx,trace.pid);
    const destination=path.join(ctx.output,file);
    ctx.adb('pull',trace.remote,destination);
    assert(statSync(destination).size>64,'Empty trace');
    ctx.shell('rm','-f',trace.remote);
    return {available:true,file,bytes:statSync(destination).size};
  } catch(error) {return {available:false,error:String(error.message)};}
}
export function readLog(ctx) {
  const pid = ctx.shell('pidof',ctx.pkg).split(/\s+/)[0];
  assert(/^\d+$/.test(pid),'Probe process is unavailable');
  return ctx.adb('logcat','-d','--pid='+pid,'-v','epoch','ReactNativeJS:I','*:S').toString();
}
export function reportReads(before,after,today) {
  const extract = raw => raw.split(/\r?\n/).filter(line => line.includes('UX_PROBE_READ'));
  const initial=extract(before), final=extract(after);
  if(!final.length) return {available:false,reason:'No synthetic service log markers'};
  if(initial.some((line,index)=>line!==final[index]))return {available:false,reason:'Log rotated during sample'};
  const reads=final.slice(initial.length).map(line=>JSON.parse(line.slice(line.indexOf('UX_PROBE_READ')+'UX_PROBE_READ'.length).trim()));
  const reports={};
  for(const {name,query} of reads.filter(read=>read.name==='readReport')) {
    const key=JSON.stringify(query);
    reports[key]={name,query,count:(reports[key]?.count??0)+1};
  }
  const reportQueries=Object.values(reports).map(item=>({...item,period:periodAt(item.query,today)}));
  return {available:true,reads,reportQueries,currentReads:sumReads(reportQueries,'current'),previousReads:sumReads(reportQueries,'previous')};
}
function periodAt(query,today) {
  if(!today)return 'other';
  if(!query?.startDate || !query.endDate)return 'other';
  if(query.endDate < today)return 'previous';
  return query.startDate<=today?'current':'other';
}
function sumReads(queries,period){return queries.filter(item=>item.period===period).reduce((sum,item)=>sum+item.count,0);}

function processorPath() {
  const executable=process.env.UX_TRACE_PROCESSOR || 'trace_processor_shell';
  return spawnSync(executable,['--version'],{windowsHide:true,timeout:10000}).status===0?executable:null;
}
export function inputFrames(ctx,file,processor) {
  if(!processor || !file)return [];
  assert(/^[a-z0-9_.]+$/i.test(ctx.pkg));
  const sql=`INCLUDE PERFETTO MODULE android.input;
SELECT upper(event_action) AS action, end_to_end_latency_dur / 1e6 AS duration_ms
FROM android_input_events WHERE process_name = '${ctx.pkg}'
AND is_speculative_frame = 0 AND frame_id IS NOT NULL AND end_to_end_latency_dur >= 0
ORDER BY dispatch_ts;`;
  const result=spawnSync(processor,['query','--format','csv',path.join(ctx.output,file),sql],{windowsHide:true,encoding:'utf8',timeout:30000});
  const name=file.replace('.perfetto-trace','-input.csv');
  ctx.save(name,result.status===0?result.stdout:(result.stderr || result.error?.message || 'Query failed'));
  if(result.status!==0)return [];
  return [...result.stdout.matchAll(/^"?(ACTION_DOWN|DOWN|ACTION_UP|UP)"?,([\d.e+-]+)$/gmi)].map(match=>({action:match[1],ms:Number(match[2])}));
}
function summarizeFlow(attempted) {
  const samples=attempted.filter(item=>item.verified);
  return {attempted:attempted.length,samples:samples.length,frameSamples:samples.filter(item=>item.frames.length>0).length,
    inputDownToAssociatedFrameMs:quantiles(samples.flatMap(item=>item.inputFrames.filter(row=>row.action.endsWith('DOWN')).map(row=>row.ms))),
    inputUpToAssociatedFrameMs:quantiles(samples.flatMap(item=>item.inputFrames.filter(row=>row.action.endsWith('UP')).map(row=>row.ms))), contentObservedUpperBoundMs:quantiles(samples.map(item=>item.contentObservedMs)),
    ...frameSummary(samples.flatMap(item=>item.frames)),traces:samples.filter(item=>item.trace.available).length};
}
function publish(ctx,state) {
  const flows={};
  for(const name of ['tabs','picker','refresh','scroll']){
    flows[name]=summarizeFlow(state.samples.filter(item=>item.flow===name));
  }
  ctx.json('performance.json',{...state,flows,samples:state.samples.map(({frames,...sample})=>({...sample,frameCount:frames.length}))});
}
export async function observeContent(ctx,verify){
  const deadline=performance.now()+15000;
  while(true){
    const tree=ctx.dump();
    try{return {tree,value:verify(tree)};}
    catch(error){
      if(!(error instanceof assert.AssertionError) || performance.now()>=deadline)throw error;
      await ctx.pause(250);
    }
  }
}
async function sample(ctx,state,{flow,index,action,verify}) {
  const name='perf-'+flow+'-'+String(index+1).padStart(2,'0');
  const before=flow==='refresh'?readLog(ctx):null;
  ctx.shell('dumpsys','gfxinfo',ctx.pkg,'reset');
  const trace=startTrace(ctx,name,state);
  let observed,contentObservedMs;
  try {
    const start=performance.now();
    action();
    const content=await observeContent(ctx,verify);
    contentObservedMs=performance.now()-start;
    observed=content.value;
    if(index===0)ctx.save(name+'.xml',content.tree);
  } finally {
    const raw=ctx.shell('dumpsys','gfxinfo',ctx.pkg,'framestats');
    const traceResult=await finishTrace(ctx,trace,name);
    ctx.save(name+'-frames.txt',raw);
    const frames=parseFrames(raw,ctx.pkg);
    const reads=before===null?undefined:reportReads(before,readLog(ctx),ctx.log.seed.date);
    const input=inputFrames(ctx,traceResult.file,state.processor);
    state.samples.push({flow,index:index+1,verified:observed!==undefined,contentObservedMs,observed,frames,trace:traceResult,inputFrames:input,reads});
    publish(ctx,state);
  }
}
async function switchTabs(ctx,state) {
  await ctx.activity();
  await ctx.tap(/^(Spending|Overview)$/i);
  const tabs=[
    {name:'Activity',control:/^Activity$/i},
    {name:'Spending',control:/^(Spending|Overview)$/i},
  ];
  for(let i=0;i<20;i++){
    const tab=tabs[i%tabs.length],node=await ctx.search(tab.control);
    await sample(ctx,state,{flow:'tabs',index:i,action:()=>click(ctx,node),verify:tree=>{
      return currentResult({...ctx.log,tree,packageName:ctx.pkg,route:tab.name.toLowerCase()});
    }});
  }
}
async function picker(ctx,state,data) {
  await ctx.activity();
  await ctx.tap(/^Add transaction$/i);
  if(ctx.matches(ctx.dump(),/^Enter manually$/i))await ctx.tap(/^Enter manually$/i);
  await ctx.search(/^Amount$/i,{editable:true});
  await ctx.hideIme();
  const active=data.categories.filter(item=>!item.archived);
  const chooseVisible=async()=>{
    await ctx.search(/^Search or add a category$/i,{editable:true});
    const names=active.map(item=>item.name).filter(name=>/^[A-Za-z 0-9]+$/.test(name));
    const pattern=new RegExp('^(?:Food / )?(?:'+names.join('|')+')$');
    await ctx.tap(pattern,{swipes:6});
  };
  const open=/^Choose category(?:$|,)/i;
  await ctx.tap(open,{swipes:9});await chooseVisible();
  for(let i=0;i<20;i++){
    const node=await ctx.search(open,{swipes:9});
    await sample(ctx,state,{flow:'picker',index:i,action:()=>click(ctx,node),verify:tree=>{
      const ime=/mInputShown=true/.test(ctx.shell('dumpsys','input_method'));
      return assertNativeResult({...ctx.log,tree,packageName:ctx.pkg,route:'picker',ime,expected:'Food'});
    }});
    await chooseVisible();
  }
  await ctx.back();
  await recoverShell(ctx);
}
async function refresh(ctx,state) {
  await ctx.tap(/^(Spending|Overview)$/i);
  const candidate=ctx.variant==='candidate';
  const control=candidate?null:await ctx.search(/^Refresh report$/i,{swipes:8});
  const perform=candidate?()=>ctx.swipe(true):()=>click(ctx,control);
  for(let i=0;i<10;i++){
    const options={...ctx.log,packageName:ctx.pkg,route:'spending'};
    const previous=currentResult({...options,tree:ctx.dump()});
    const initial=readLog(ctx);
    await sample(ctx,state,{flow:'refresh',index:i,action:perform,verify:tree=>{
      const {expected}=refreshResult(readLog(ctx).slice(initial.length),'spending',priorRevision(initial));
      assert(expected!==previous,'Stale Spending total');
      return assertNativeResult({...options,tree,expected});
    }});
  }
}
async function reachLast(ctx,rows,maxSteps) {
  let highest=0,stalled=0;
  for(let step=0;step<maxSteps;step++){
    const tree=ctx.dump(),visible=visibleAnchors(tree,rows);
    const last=visible.at(-1);
    if(visible.some(item=>item.position===rows.length))return {tree,visible};
    if(last?.position>highest){highest=last.position;stalled=0;}else{stalled++;}
    assert(stalled<9,'Activity stopped advancing at seed position '+highest);
    if(ctx.matches(tree,/^Load more Activity$/i))await ctx.tap(/^Load more Activity$/i);
    else {fling(ctx,true);await ctx.pause(300);}
  }
  throw Error('Activity never reached seed position '+rows.length+'; highest observed '+highest);
}
async function scroll(ctx,state,data) {
  await ctx.activity();
  const rows=data.transactions,initial=await reachLast(ctx,rows,Math.ceil(rows.length/2)+12);
  ctx.capture('performance-page-edge',initial.tree);
  state.pageEdge={count:rows.length,last:initial.visible.at(-1),first:initial.visible[0]};
  publish(ctx,state);
  fling(ctx,false);await ctx.pause(440);
  for(let i=0;i<10;i++){
    const before=await reachLast(ctx,rows,12);
    await sample(ctx,state,{flow:'scroll',index:i,action:()=>fling(ctx,false),verify:tree=>{
      const visible=visibleAnchors(tree,rows);
      assert(visible.length && visible[0].position<before.visible[0].position,'Fling did not move the visible records');
      return {from:before.visible[0],to:visible[0],last:visible.at(-1)};
    }});
  }
}
async function recoverShell(ctx) {
  for(let attempt=0;attempt<5;attempt++){
    const tree=ctx.dump();
    if(ctx.matches(tree,/^Activity$/i)&&ctx.matches(tree,/^(Overview|Spending)$/i))return;
    if(ctx.matches(tree,/^Discard$/i))await ctx.tap(/^Discard$/i);
    else await ctx.back();
  }
  throw Error('Cannot recover the probe shell');
}
export function prepareTrace(ctx) {
  const config='/data/local/tmp/bl-ux-perfetto-'+process.pid+'.pbtxt';
  let sources='',traceUnavailable;
  try{sources=ctx.shell('perfetto','--query');}catch(error){traceUnavailable=error.message;}
  ctx.save('trace-sources.txt',sources||traceUnavailable||'No sources reported');
  ctx.save('perfetto.pbtxt',perfettoConfig(ctx.pkg,sources));
  ctx.adb('push',path.join(ctx.output,'perfetto.pbtxt'),config);
  return {config,traceUnavailable,processor:processorPath()};
}
export async function performanceJourney(ctx) {
  const data=seedLedger(ctx.log.rows,ctx.log.seed.date);
  assert.equal(data.id,ctx.log.seed.checksum);assert.equal(data.categories.length,100);
  const state={...prepareTrace(ctx),seed:ctx.log.seed,variant:ctx.variant,profileableNonDebug:Boolean(ctx.profile),serial:ctx.serial,
    environment:{display:ctx.shell('dumpsys','display').split('\n').filter(line=>/mActiveModeId|mRenderFrameRate|refreshRate=/.test(line)).slice(0,16),thermal:ctx.shell('dumpsys','thermalservice'),fontScale:ctx.log.fontScale,locale:ctx.log.locale},
    physicalPerformance:null,inputToFeedbackMs:null,releaseToContentMs:null,networkCompletionMs:null,
    method:'Host gesture to verified UI hierarchy includes input command, wait and UIAutomator latency. Framestats measure valid app-window frames. Causal input-to-presentation requires verified event and frame IDs in the saved traces. Synthetic reads do not measure a network.',
    samples:[]};
  publish(ctx,state);
  const journeys={scroll,picker,tabs:switchTabs,refresh};
  for(const name of ctx.flows??['scroll','tabs','picker','refresh']){
    try{await journeys[name](ctx,state,data);}
    catch(error){
      (state.failures??=[]).push({flow:name,message:String(error.message)});
      publish(ctx,state);
      ctx.capture('perf-'+name+'-incomplete');
      await recoverShell(ctx);
    }
  }
  ctx.shell('rm','-f',state.config);
  if(state.failures?.length)throw Error('Incomplete performance flows: '+state.failures.map(item=>item.flow).join(', '));
}
