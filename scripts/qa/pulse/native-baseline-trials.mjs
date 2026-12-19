import assert from 'node:assert/strict';
import {click,finishTrace,observeContent,parseFrames,prepareTrace,readLog,startTrace,visibleAnchors} from '../../../mobile/qa/performance.mjs';
import {assertNativeResult,currentResult,steps} from '../../../mobile/qa/pulse-native.mjs';
import {describeRun,observeRevision,packageName,resultSample,selectNode} from './native-baseline.mjs';
import {movie} from './native-baseline-device.mjs';

export function markers(ctx) {
  return readLog(ctx).split(/\r?\n/).filter(line=>/\bPX_(REQUEST|RESULT|CANCEL|PORT) /.test(line)).map(line=>line.slice(line.indexOf('PX_')));
}

async function fault(ctx,route,mode) {
  const previous=currentResult(ctx.options(ctx.tree,route));
  const initial=markers(ctx);
  const start=ctx.pull();
  let checks=0;
  const {tree,value}=await observeContent(ctx,tree=>{
    ctx.save(mode+'-check-'+(++checks)+'.xml',tree);
    if(mode==='offline')return;
    const result=observeRevision(initial,markers(ctx),route,previous);
    assertNativeResult({...ctx.options(tree,route),expected:result.expected});
    return result;
  });
  ctx.tree=tree;
  const observedAt=performance.now();
  const latest=markers(ctx);
  const lines=latest.slice(initial.length);
  ctx.capture(mode,ctx.tree);
  ctx.save(mode+'.log',lines.join('\n'));
  assert(lines.includes('PX_PORT '+mode),'Unexpected injected service state');
  if(mode==='offline'){
    assert(!lines.some(line=>line.startsWith('PX_REQUEST ')),'Drop unexpectedly applied');
    assert(currentResult(ctx.options(ctx.tree,route))===previous,'Changed ledger after drop');
    return {mode,...resultSample(1,start,observedAt,'Synthetic offline'),unchanged:true,
      retryVisible:/retry|try again/i.test(ctx.tree)};
  }
  return {mode,...resultSample(1,start,observedAt,null),...value,checks};
}

export async function faults(ctx,flow) {
  const route=flow.replace('fault','')||'spending';
  if(route==='activity')navigate(ctx,/^Activity$/);
  if(route==='recurring'){
    navigate(ctx,/^More$/);
    navigate(ctx,/^Recurring(?:$|,)/);
  }
  ctx.capture('ready',ctx.tree);
  const steps=[];
  for(const mode of ['delayed','offline','recovered']){
    steps.push(await movie(ctx,mode,()=>fault(ctx,route,mode)));
    ctx.json('fault.json',steps);
  }
}

function verifyChange(ctx,step,tree) {
  const {route,action,previous,initial}=step;
  const options=ctx.options(tree,route);
  if(step.destination){
    const button=selectNode(tree,step.destination,ctx.screen);
    return {enabled:button['content-desc']};
  }
  if(route==='picker'){
    const ime=ctx.ime();
    const expected=assertNativeResult({...options,query:step.query,expected:step.expected,ime});
    return {ime,expected};
  }
  if(action==='scroll'){
    const before=visibleAnchors(previous,ctx.data.transactions);
    const after=visibleAnchors(tree,ctx.data.transactions);
    assert(before.length && after.length && before[0].id!==after[0].id,'Unchanged Activity viewport');
    return {before,after};
  }
  const result=observeRevision(initial,markers(ctx),route,previous);
  assertNativeResult({...options,expected:result.expected});
  return result;
}

async function record(ctx,step,id) {
  const trace=step.action==='scroll'||step.trial===1?startTrace(ctx,id,ctx.trace):null;
  ctx.shell('dumpsys','gfxinfo',packageName,'reset');
  const meta={id};
  try{
    meta.at=performance.now();
    step.act();
    meta.sentAt=performance.now();
    ctx.tree=ctx.dump();
    ctx.save(id+'.xml',ctx.tree);
    meta.result=verifyChange(ctx,step,ctx.tree);
    meta.observedAt=performance.now();
  }catch(error){
    if(!(error instanceof assert.AssertionError))throw error;
    meta.error=error.message.split('\n')[0];
  }finally{
    const raw=ctx.shell('dumpsys','gfxinfo',packageName,'framestats');
    ctx.save(id+'.txt',raw);
    meta.frames=parseFrames(raw,packageName).length;
    if(trace)meta.traced=(await finishTrace(ctx,trace,id)).available;
    ctx.json(id+'.json',meta);
  }
  if(step.trial===1||meta.error)ctx.capture(id,ctx.tree);
  return meta;
}

function baseline(ctx,step) {
  const {route,action}=step;
  if(action==='refresh')step.previous=currentResult(ctx.options(ctx.tree,route));
  if(action==='scroll')step.previous=ctx.tree;
  if(step.destination||route==='picker')return;
  if(action!=='scroll')step.initial=markers(ctx);
}

async function measure(ctx,step) {
  const {route,action,trial}=step;
  const id=[route,action,trial||'warm'].join('-');
  ctx.save(id+'-before.xml',ctx.tree);
  baseline(ctx,step);
  const run=()=>record(ctx,step,id);
  const meta=trial?await run():await movie(ctx,id,run);
  const key=route+'-'+action;
  const group=ctx.groups[key]??={route,action,samples:[],warm:null};
  if(trial)group.samples.push({...resultSample(trial,meta.at,meta.observedAt,meta.error??null),id,frames:meta.frames,traced:meta.traced});
  else group.warm={id,error:meta.error??null};
  ctx.json('trials.json',Object.values(ctx.groups).map(group=>({...group,...describeRun(group.samples)})));
  console.log(id,meta.error??'observed');
  if(meta.error && !trial)throw Error('Warm-up failed: '+key);
}

function control(ctx,pattern) {
  const node=selectNode(ctx.tree,pattern,ctx.screen);
  return ()=>click(ctx,node);
}

function navigate(ctx,pattern) {
  control(ctx,pattern)();
  ctx.tree=ctx.dump();
}

async function tabs(ctx) {
  for(let trial=0;trial<=20;trial++){
    await measure(ctx,{route:'activity',action:'tab',trial,act:control(ctx,/^Activity$/)});
    await measure(ctx,{route:'spending',action:'tab',trial,act:control(ctx,/^(Overview|Spending)$/)});
  }
}

async function directory(ctx) {
  for(let trial=0;trial<=20;trial++){
    await measure(ctx,{route:'review',action:'tab',trial,act:control(ctx,/^Review$/),destination:/Review Fixture merchant/i});
    await measure(ctx,{route:'more',action:'tab',trial,act:control(ctx,/^More$/),destination:/^Budget(?:$|,| ·)/i});
  }
}

async function refresh(ctx,route) {
  for(let trial=0;trial<=10;trial++)await measure(ctx,{route,action:'refresh',trial,act:ctx.pull});
}

async function scroll(ctx) {
  const x=ctx.screen.width/2,high=ctx.screen.height*.31,low=ctx.screen.height*.74;
  for(let trial=0;trial<=10;trial++){
    const down=trial%2===0;
    const act=()=>ctx.gesture('swipe',x,down?low:high,x,down?high:low,220);
    await measure(ctx,{route:'activity',action:'scroll',trial,act});
  }
}

async function picker(ctx) {
  navigate(ctx,/^Add transaction$/);
  if(ctx.tree.includes('Enter manually'))navigate(ctx,/^Enter manually$/);
  assert(ctx.tree.includes('content-desc="Amount"'),'Missing draft');
  if(ctx.ime()){
    ctx.gesture('tap',ctx.screen.width*.16,ctx.screen.height*.974);
    ctx.tree=ctx.dump();
  }
  const choose=/^Choose category(?:$|,)/;
  for(let trial=0;trial<=20;trial++){
    await measure(ctx,{...steps[3],trial,action:'open',act:control(ctx,choose)});
    await measure(ctx,{...steps[4],trial,action:'query',act:()=>ctx.gesture('text','R')});
    await measure(ctx,{...steps[5],trial,action:'query-complete',act:()=>ctx.gesture('text','ent')});
    navigate(ctx,/^Rent$/);
    selectNode(ctx.tree,/^Choose category, Rent$/,ctx.screen);
    ctx.save('picked-'+trial+'.xml',ctx.tree);
  }
}

export async function trials(ctx,flow) {
  ctx.groups={};
  ctx.trace=prepareTrace(ctx);
  try{
    if(flow==='tabs')await tabs(ctx);
    if(flow==='directory')await directory(ctx);
    if(flow==='refresh'){
      await refresh(ctx,'spending');
      navigate(ctx,/^Activity$/);
      await refresh(ctx,'activity');
      navigate(ctx,/^More$/);
      navigate(ctx,/^Recurring(?:$|,)/);
      await refresh(ctx,'recurring');
    }
    if(flow==='scroll'||flow==='picker'){
      navigate(ctx,/^Activity$/);
      if(flow==='scroll')await scroll(ctx);
      else await picker(ctx);
    }
  }finally{ctx.shell('rm','-f',ctx.trace.config);}
}
