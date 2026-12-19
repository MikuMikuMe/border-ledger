import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;
const confirm=/^Confirm decision$/;
const keep=/^Keep separate$/;

export function verifyFixture(bundle) {
  assert(bundle.includes('"./review-pulse").reviewProbe)(data, complete, reviewItems)'));
  assert(bundle.includes("missing ? 'Metro Market' : 'Sephora Canada'"));
  assert(bundle.includes('missing && current.revision === 7')&&!bundle.includes('NativeReviewModule'));
}

async function separate(ui) {
  assert(ui.seen(/Metro Market/));
  await ui.seek('separate',keep);
  await ui.seek('conflict',confirm);
  await ui.seek('refresh',/^Refresh evidence$/);
  if(!ui.seen(keep))await ui.perform('refreshed','swipe',450,600,450,1300,350);
  assert.equal(ui.seen(keep)?.checked,'true','Decision lost after competing change');
  if(!ui.seen(/Transaction date could not be verified/))await ui.perform('reason','swipe',450,600,450,1520,360);
  assert(ui.seen(/Transaction date could not be verified/));
}

async function link(ui) {
  assert(ui.seen(/Sephora Canada/)&&ui.seen(/2026-12-13/));
  await ui.seek('link',/^Link candidate$/);
  const once=/^Count the posted payment once\./;
  if(!ui.seen(once))await ui.perform('consequence','swipe',450,1380,450,790,400);
  assert(ui.seen(once));
  await ui.seek('technical',/^Technical details$/);
  const both=/Captured 2026-12-12T19:42:11Z · Posted 2026-12-12T19:42:09Z/;
  if(!ui.seen(both))await ui.perform('timestamps','swipe',450,1410,450,750,420);
  assert(ui.seen(both),'Original timestamps missing');
  if(!ui.seen(confirm))await ui.perform('decision','swipe',450,580,450,1450,420);
}

export async function run(ctx,ui) {
  await ui.press('review',/^Review$/);
  if(!ui.seen(/^Needs a decision · 1$/))await ui.snap('loaded');
  assert(ui.seen(/^Needs a decision · 1$/)&&ui.seen(/^Optional housekeeping$/));
  const conflict=ctx.mode==='failure';
  await ui.seek('evidence',conflict?/^Review Metro Transit(?: · |$)/:/^Review Sephora(?: · |$)/);
  assert(ui.seen(/30\.00/)&&ui.seen(/2026-12-12/));
  if(ctx.mode==='dark')return;
  if(conflict)await separate(ui);
  else await link(ui);
  await ui.seek('confirmed',confirm);
  if(!ui.seen(/^Needs a decision · 0$/))await ui.snap('settled');
  assert(ui.seen(/^Needs a decision · 0$/)&&ui.seen(/^Alert history$/));
}
