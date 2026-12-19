import assert from 'node:assert/strict';
import {probeNodes} from './native-baseline.mjs';
import {bounds} from './native-controls.mjs';
import {text} from './native-journey.mjs';

export const seed=mode=>['conflict','purge-stale'].includes(mode)?/^Category conflict$/i:/^Synthetic ledger 50 \d{4}-\d\d-\d\d [a-f\d]{8}$/i;
const grip=/^Move Transport$/;
const roots=['Food','Rent','Transport','Books'];
const moved=['Food','Transport','Rent','Books'];
const removed=/^Removed categories \(1\)/;

export function categoryOrder(ctx) {
  return probeNodes(ctx.tree).filter(row=>{
    if(!/^Manage /.test(text(row))||row['visible-to-user']==='false')return false;
    const [,top,,bottom]=bounds(row);
    return Math.min(bottom,ctx.screen.height)>Math.max(0,top);
  }).sort((a,b)=>bounds(a)[1]-bounds(b)[1]).map(row=>text(row).slice(7));
}

function drag(ui,id,pattern,position) {
  const [l,t,r,b]=bounds(ui.find(grip));
  const [,top,,bottom]=bounds(ui.find(pattern));
  const x=Math.round((l+r)/2);
  return ui.perform(id,'draganddrop',x,(t+b)/2,x,top+(bottom-top)*position,720);
}

async function settled(ctx,ui,id,expected) {
  const order=()=>categoryOrder(ctx).slice(0,expected.length);
  if(order().join('|')!==expected.join('|'))await ui.snap(id+'-settled');
  assert.deepEqual(order(),expected);
}

async function touch(ctx,ui) {
  await drag(ui,'self',grip,.5);
  assert.deepEqual(categoryOrder(ctx).slice(0,4),roots);
  await drag(ui,'before',/^Move Rent$/,.13);
  await settled(ctx,ui,'before',moved);
  await drag(ui,'inside',/^Move Food$/,.5);
  if(ui.seen(/^Expand Food$/))await ui.press('expanded',/^Expand Food$/);
  await settled(ctx,ui,'inside',['Food','Groceries','Dining','Transport','Rent']);
}

async function conflict(ctx,ui) {
  await drag(ui,'stale',/^Move Rent$/,.13);
  await settled(ctx,ui,'stale',['Food','Groceries','Dining','Transport','Rent']);
  assert(ui.seen(/Categories changed elsewhere/),'Missing conflict notice');
  assert.equal(ui.find(/^Manage Transport$/).focused,'true','Wrong focus after a competing move');
}

async function named(ctx,ui) {
  await ui.press('chooser',grip);
  await ui.seek('destination',/^Move Transport to Rent$/);
  await ui.seek('placed',/^Move Transport before Rent$/);
  await settled(ctx,ui,'placed',moved);
}

async function search(ctx,ui) {
  const field=/^Search categories$/;
  const opened=await ui.press('search',field);
  assert(opened.ime&&ui.seen(field).focused==='true','Search did not receive input focus');
  await ui.perform('filtered','text','Rent');
  const closed=await ui.back('retained');
  assert(!closed.ime&&ctx.tree.includes('text="Rent"'),'Query lost on keyboard dismissal');
  assert.deepEqual(categoryOrder(ctx),['Rent']);
}

async function edge(ctx,ui) {
  const [l,t,r,b]=bounds(ui.find(grip));
  const x=Math.round((l+r)/2),y=Math.round((t+b)/2);
  const end=bounds(ui.find(removed))[1]-54;
  const initial=categoryOrder(ctx);
  assert(end>y&&end<ctx.screen.height);
  ctx.json('edge-start.json',{action:['motionevent','DOWN',x,y],holdMs:700});
  ctx.gesture('motionevent','DOWN',x,y);
  try{
    await ctx.pause(700);
    await ui.perform('held','motionevent','MOVE',x,end);
  }finally{
    await ui.perform('canceled','motionevent','CANCEL',x,end);
  }
  assert(categoryOrder(ctx).some(name=>!initial.includes(name)),'No new rows at edge');
  assert(!ui.seen(/^Category moved/),'Unexpected move on cancel');
}

const restore=/^Restore Archived bills$/;
const inspect=/^Delete permanently…$/;
const confirm=/^Delete permanently$/;

async function waitFor(ui,id,pattern){
  if(!ui.seen(pattern))await ui.snap(id+'-loaded');
  assert(ui.seen(pattern),'Missing '+pattern);
}

async function review(ui,id){
  await ui.seek(id,inspect);
  await waitFor(ui,id,/Delete “Archived bills” permanently\?/);
  assert(ui.seen(/can’t restore this category.*transaction history won’t change/));
}

async function staleReview(ui){
  await review(ui,'review');
  await ui.seek('stale',confirm);
  await waitFor(ui,'stale',/^Categories changed\. Review the updated list before trying again\.$/);
  assert(!ui.seen(/^Category permanently deleted\.$/));
  await ui.press('still-removed',removed);
  await waitFor(ui,'still-removed',/^Actions for Archived bills$/);
}

async function openArchivedBills(ui) {
  await ui.press('removed',removed);
  const entry=/^Actions for Archived bills$/;
  await waitFor(ui,'removed',entry);
  await ui.press('actions',entry);
  await waitFor(ui,'actions',restore);
  assert(!ui.seen(confirm));
}

async function archive(ctx,ui) {
  await openArchivedBills(ui);
  if(ctx.mode==='purge-stale')return staleReview(ui);
  if(ctx.mode==='restore'){
    await ui.press('restored-category',restore);
    await waitFor(ui,'restored-category',/^Category restored\.$/);
  }else{
    await review(ui,'review');
    await ui.seek('cancel',/^Cancel$/);
    await waitFor(ui,'cancel',inspect);
    assert(ui.seen(restore)&&!ui.seen(confirm));
    await review(ui,'review-again');
    await ui.seek('confirmed',confirm);
    await waitFor(ui,'confirmed',/^Category permanently deleted\.$/);
  }
  assert(!ui.seen(removed));
  await ui.press('returned',/^Back to More$/);
  await waitFor(ui,'returned',/^Categories,/);
  await ui.seek('reopened',/^Categories,/);
  await waitFor(ui,'reopened',/^Manage Rent$/);
  assert(!ui.seen(removed),'Archive remained after reopening');
  if(ctx.mode==='restore'){
    await ui.press('search',/^Search categories$/);
    await ui.perform('restored-search','text','Archived');
    await waitFor(ui,'restored-search',/^Manage Archived bills$/);
  }
}

async function openDirectory(ui) {
  await ui.press('more',/^More$/);
  if(ui.seen(/^Add transaction$/))await ui.snap('more-loaded');
  await ui.seek('categories',/^Categories/);
  if(!ui.seen(grip))await ui.snap('settled');
}

export async function run(ctx,ui) {
  await openDirectory(ui);
  if(ctx.mode==='narrow')return search(ctx,ui);
  if(ctx.mode==='edge')return edge(ctx,ui);
  if(ctx.mode==='conflict')return conflict(ctx,ui);
  assert.deepEqual(categoryOrder(ctx).slice(0,4),roots);
  assert(!ui.seen(/^Top level$|^Restore Archived bills$/));
  if(ctx.mode==='rent')return;
  if(['restore','purge','purge-large','purge-stale'].includes(ctx.mode))return archive(ctx,ui);
  if(ctx.mode==='light')await touch(ctx,ui);
  else await named(ctx,ui);
  await openArchivedBills(ui);
}
