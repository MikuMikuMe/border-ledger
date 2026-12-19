import assert from 'node:assert/strict';
import {click} from '../../../mobile/qa/performance.mjs';
import {probeNodes,selectNode} from './native-baseline.mjs';
import {movie} from './native-baseline-device.mjs';
import {markers} from './native-baseline-trials.mjs';

const routes=[
  ['review','Review',108,/Review Fixture merchant/i],
  ['budget','Budget',125,/Available to assign|Edit envelope Rent/i],
  ['accounts','Accounts',106,/Open account Everyday CAD/i],
  ['wealth','Wealth',133,/Net worth|As of/i],
  ['analysis','AI analysis',123,/Spending analysis|Include transaction details|Run analysis|Configure AI/i],
  ['files','Import and export',100,/Import preview|Select import row|Import and export/i],
  ['categories','Categories',81,/Search categories|Manage Food|Expand Food/i],
  ['settings','Settings',92,/Appearance|Capture and access/i],
  ['capture','Notification capture',94,/Approved source|Consent to this capture scope|Listener access|Notification capture/i],
  ['devices','Connected devices',94,/Revoke My phone|Device details: My phone|Connected devices/i],
];

const labels=tree=>probeNodes(tree).map(node=>node['content-desc']||node.text).join('\n');

function tap(ctx,label) {
  const pattern=label==='More'?/^More$/:new RegExp('^'+label+'(?:$|[, ·])','i');
  for(let attempt=0;attempt<6;attempt++){
    let node;
    try{node=selectNode(ctx.tree,pattern,ctx.screen);}
    catch(error){if(!(error instanceof assert.AssertionError))throw error;}
    if(node){
      click(ctx,node);
      ctx.tree=ctx.dump();
      return;
    }
    const {width,height}=ctx.screen;
    ctx.gesture('swipe',width/2,height*.72,width/2,height*.31,300);
    ctx.tree=ctx.dump();
  }
  throw Error('Unavailable control');
}

function open(ctx,route,label) {
  if(route!=='review'){
    tap(ctx,'More');
    if(['capture','devices'].includes(route))tap(ctx,'Settings');
  }
  tap(ctx,label);
}

function back(ctx) {
  ctx.gesture('keyevent','KEYCODE_BACK');
  ctx.tree=ctx.dump();
}

function pull(ctx,route,expected) {
  const {width,height}=ctx.screen;
  const gesture=['swipe',Math.round(width/2),Math.round(height*.32),Math.round(width/2),Math.round(height*.73),350];
  const initial=markers(ctx);
  const menuVisible=labels(ctx.tree).includes('More options');
  const at=ctx.gesture(...gesture);
  const sentAt=performance.now();
  ctx.tree=ctx.dump();
  const observedAt=performance.now();
  const latest=markers(ctx);
  assert(initial.every((line,index)=>line===latest[index]),'Lost startup log');
  ctx.capture(route+'-after',ctx.tree);
  assert(expected.test(labels(ctx.tree)),'Route changed during pull');
  const evidence={route,gesture,at,sentAt,observedAt,markers:latest.slice(initial.length),menuVisible,
    usableMs:null,feedbackMs:null,presentedMs:null};
  ctx.json(route+'-pull.json',evidence);
  return evidence;
}

async function attempt(ctx,[route,label,line,expected]) {
  open(ctx,route,label);
  assert(expected.test(labels(ctx.tree)),'Missing destination');
  ctx.capture(route+'-before',ctx.tree);
  const result=await movie(ctx,route,()=>pull(ctx,route,expected));
  if(!result.menuVisible)return {route,error:'Refresh menu unavailable in this state.'};
  if(result.markers.length)return {route,error:'Unmatched markers during the pull. See pull log.'};
  const reason='No route-specific completion revision from this fixed QA port.';
  return {route,action:'refresh',sources:['mobile/qa/services.js:'+line],reason,
    nextMeasurement:'Expose a changed visible result and a per-read revision on the isolated QA adapter.'};
}

export async function staticPulls(ctx) {
  const attempts=[];
  for(const entry of routes){
    const [route]=entry;
    try{
      attempts.push(await attempt(ctx,entry));
    }catch{
      attempts.push({route,error:'Unable to confirm a complete pull on this route'});
    }
    ctx.json('static.json',attempts);
    console.log(route,attempts.at(-1).error??'attempted');
    if(route==='review')continue;
    for(let count=0;count<3 && !/^More$/m.test(labels(ctx.tree));count++)back(ctx);
  }
}
