import assert from 'node:assert/strict';
import {scrollSwipe} from './native-wave.mjs';
import {checkHeading} from './native-wave-30.mjs';

export const seed=mode=>mode==='baseline'?/^Pulse comparison$/i:/^Pulse discovery$/i;
const choices=/^Discoveries/;
const invitation=/^Did one payment change your top category\?$/;
const updated=/^Your saved comparison changed/;
const forget=/^Forget$/;

export function verifyFixture(bundle,mode){
  assert(!bundle.includes('NativeAnalysisModule'));
  assert.equal(bundle.includes('discoverySeed'),mode!=='baseline');
  if(mode!=='baseline')assert(bundle.includes('discoverySaved')&&bundle.includes('addDiscoveryPayment'));
}

async function locate(ctx,ui,id,pattern){
  for(let step=1;step<=6&&!ui.seen(pattern);step++)await ui.perform(id+'-'+step,...scrollSwipe(ctx.tree));
  assert(ui.seen(pattern),'Missing '+id);
}

async function refresh(ctx,ui){
  await ui.back('returned');
  const {width,height}=ctx.screen;
  await ui.perform('refreshed','swipe',width*.16,height*.25,width*.16,height*.75,430);
  assert(ui.seen(/^260\.00\s*CAD$/));
  await ui.press('reopened',/^Ask$/);
  await locate(ctx,ui,'update',updated);
  await locate(ctx,ui,'changed-total',/^Groceries · 120\.00\s*CAD$/);
  assert(ui.seen(/^Travel · 140\.00\s*CAD$/));
  await ui.seek('changed-evidence',/^Check the numbers, 6$/);
  await locate(ctx,ui,'added-payment',/Train · Travel · [-−]40\.00\s*CAD$/);
  await ui.back('return-again');
  await ui.press('replayed',/^Ask$/);
  assert(!ui.seen(updated));
  await locate(ctx,ui,'retained',forget);
  assert(!ui.seen(updated));
  await ui.seek('forgotten',forget);
  await locate(ctx,ui,'erased',/^Comparison forgotten$/);
  assert(!ui.seen(forget));
}

export async function run(ctx,ui){
  if(ctx.mode!=='baseline')assert(ui.seen(/^220\.00\s*CAD$/));
  await ui.press('ask',/^Ask$/);
  checkHeading(ctx.tree);
  if(ctx.mode==='baseline')return;
  await ui.seek('choices',choices);
  await ui.seek('questions',/^Questions$/);
  await ui.seek('answer',invitation);
  await locate(ctx,ui,'numbers',/^Groceries · 120\.00\s*CAD$/);
  if(ctx.mode==='phone')return locate(ctx,ui,'comparison',/^Travel · 100\.00\s*CAD$/);
  await ui.seek('evidence',/^Check the numbers/);
  await ui.seek('saved',/^See if it holds$/);
  await locate(ctx,ui,'saved-option',forget);
  await refresh(ctx,ui);
}
