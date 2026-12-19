import assert from 'node:assert/strict';
export {seed} from './native-wave-28.mjs';

export function verifyFixture(bundle,mode){
  assert(!bundle.includes('NativeReviewModule'));
  assert.equal(bundle.includes('housekeepingProbe'),mode!=='baseline');
}

const launch=/^Find suggestions$/;
const metro=/Metro Inc → Metro/;
const confirm=/^Confirm decision$/;

async function undo(ui){
  await ui.seek('history',/^Decision history$/);
  await ui.seek('entry',metro);
  await ui.seek('undo-preview',/^Preview undo$/);
  await ui.seek('undone',confirm);
  assert(ui.seen(/^Decision undone\./));
}

export async function run(ctx,ui){
  await ui.press('review',/^Review$/);
  if(ctx.mode==='baseline'){
    assert(ui.seen(/^Optional housekeeping$/));
    assert(!ui.seen(launch));
    return;
  }
  await ui.seek('suggestions',launch);
  assert(ui.seen(/Group names · Metro Inc → Metro/));
  if(ctx.mode!=='phone')assert(ui.seen(/Sephora → Skin Care/)&&ui.seen(/Bookshop/));
  await ui.seek('proposal',metro);
  await ui.seek('preview',/^Preview change$/);
  if(ctx.mode==='phone')return;
  assert(ui.seen(/30\.00 CAD/)&&ui.seen(/50\.00 CAD/));
  assert(ui.seen(/^Only these payments/)&&ui.seen(/^Spending unchanged\./));
  await ui.seek('confirmed',confirm);
  if(ctx.mode==='failure'){
    assert(ui.seen(/^This record changed\./)&&ui.seen(/^Refresh evidence$/));
    return;
  }
  assert(ui.seen(/^Decision saved\./));
  await undo(ui);
}
