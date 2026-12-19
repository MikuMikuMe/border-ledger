import assert from 'node:assert/strict';
import {readLog} from '../../../mobile/qa/performance.mjs';
import {search} from './native-journey.mjs';
import {submit} from './native-wave-36.mjs';

export function holdEvents(log,done){
  const events=Array.from(log.matchAll(/PX_QA_HOLD (start|end)/g),match=>match[1]);
  assert.deepEqual(events,done?['start','end']:['start'],'Held reply outside the expected phase');
  return events;
}

function capture(ctx,id,done){
  const signals=holdEvents(readLog(ctx),done);
  ctx.json(id+'-status.json',{signals,observedAt:Date.now()});
}

async function activity(ui){
  await ui.press('activity',/^Activity$/);
  assert(ui.seen(/^Open activity: Maple Kitchen/));
}

async function searchDuringTool(ctx,ui){
  await submit(ctx,ui);
  capture(ctx,'tool',false);
  await activity(ui);
  return typeQuery(ui);
}

async function typeQuery(ui){
  await ui.press('search',search);
  await ui.perform('typed-query','text','Maple');
  return ()=>{
    assert.equal(ui.find(search).text,'Maple');
    assert(ui.seen(/^Open activity: Maple Kitchen/));
    assert(!ui.seen(/^Open activity: Union Rail/));
  };
}

async function draftDuringRefresh(ctx,ui){
  await activity(ui);
  await ui.press('menu',/^More options$/);
  await ui.press('checking',/^Refresh$/i);
  capture(ctx,'checking',false);
  if(ctx.mode==='overlap-search')return typeQuery(ui);
  await ui.press('draft',/^Add transaction$/);
  assert.equal(ui.find(/^Amount$/).focused,'true');
  await ui.perform('typed','text','23.50');
  return ()=>{
    assert.equal(ui.find(/^Amount$/).text,'23.50');
    assert(ui.seen(/^Save transaction$/));
  };
}

export async function overlap(ctx,ui){
  const run=ctx.mode==='overlap-shop'?searchDuringTool:draftDuringRefresh;
  const verify=await run(ctx,ui);
  capture(ctx,'typed',false);
  verify();
  const deadline=Date.now()+66000;
  while(!readLog(ctx).includes('PX_QA_HOLD end')&&Date.now()<deadline)await ctx.pause(750);
  capture(ctx,'completed',true);
  await ui.snap('retained');
  verify();
}
