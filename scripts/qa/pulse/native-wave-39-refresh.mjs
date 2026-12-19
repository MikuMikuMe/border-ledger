import assert from 'node:assert/strict';
import {readLog} from '../../../mobile/qa/performance.mjs';
import {assertShell} from './native-journey.mjs';

const groups={
  ledger:['Budget','Recurring','Wealth','Accounts'],
  tools:['Categories','Ask your ledger','Import and export'],
  settings:['Notification capture','Connected devices'],
};

export function readDelta(before,after){
  const records=log=>log.split(/\r?\n/).filter(line=>line.includes('UX_PROBE_READ '));
  const old=records(before),current=records(after);
  if(!current.length)return null;
  assert.deepEqual(current.slice(0,old.length),old,'Read markers rotated');
  return current.slice(old.length).map(line=>JSON.parse(line.split('UX_PROBE_READ ')[1]).name);
}

function record(ctx,id,before){
  const after=readLog(ctx);
  const reads=readDelta(before,after);
  const methods=log=>Array.from(log.matchAll(/PX_QA_METHOD ([a-zA-Z]+\.[a-zA-Z]+)/g),match=>match[1]);
  const old=methods(before),current=methods(after);
  assert.deepEqual(current.slice(0,old.length),old,'Method markers rotated');
  ctx.json(id+'-reads.json',{reads,methods:current.slice(old.length)});
}

async function refresh(ctx,ui,id,label){
  const heading=new RegExp('^'+label+'$');
  assert(ui.seen(heading),'Missing route: '+label);
  if(!['pulse','activity'].includes(id)){
    const before=readLog(ctx);
    const {width,height}=ctx.screen;
    await ui.perform(id+'-pull','swipe',width/2,height*.32,width/2,height*.73,350);
    assert(ui.seen(heading),'Changed route after pull');
    record(ctx,id+'-pull',before);
  }
  await ui.seek(id+'-menu',/^More options$/);
  const before=readLog(ctx);
  await ui.press(id+'-action',/^Refresh$/i);
  assert(ui.seen(heading),'Changed route after refresh');
  record(ctx,id,before);
}

async function pull(ctx,ui,id,tab){
  const before=readLog(ctx);
  const {width,height}=ctx.screen;
  await ui.perform(id+'-pull','swipe',width/2,height*.32,width/2,height*.73,350);
  assertShell(ctx.tree,ctx.screen,tab);
  record(ctx,id+'-pull',before);
}

async function main(ctx,ui){
  await pull(ctx,ui,'pulse','Pulse');
  await refresh(ctx,ui,'pulse','Border Ledger');
  await ui.press('activity',/^Activity$/);
  await pull(ctx,ui,'activity','Activity');
  await refresh(ctx,ui,'activity','Activity');
  await ui.press('review',/^Review$/);
  await refresh(ctx,ui,'review','Review');
}

export async function checkRefresh(ctx,ui){
  const group=ctx.mode.slice(8);
  if(group==='main')return main(ctx,ui);
  await ui.press('more',/^More$/);
  if(group==='ask')return (await import('./native-wave-39-ask.mjs')).checkAsk(ctx,ui,refresh);
  if(group==='settings'){
    await ui.seek('settings',/^Settings,/);
    await refresh(ctx,ui,'settings','Settings');
  }
  for(const title of groups[group]){
    const id=title.toLowerCase().replaceAll(' ','-');
    await ui.seek(id,new RegExp('^'+title+','),16);
    await refresh(ctx,ui,id,title);
    await ui.back(id+'-back');
    assert(ui.seen(group==='settings'?/^Settings$/:/^More$/),'Wrong parent');
  }
}
