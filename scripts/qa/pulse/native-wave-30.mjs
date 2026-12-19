import assert from 'node:assert/strict';
import {probeNodes} from './native-baseline.mjs';
import {bounds} from './native-controls.mjs';

export const seed=()=>/^Pulse comparison$/i;

export function checkHeading(tree) {
  assert.equal(probeNodes(tree).filter(row=>row.text==='Ask your ledger').length,1);
}

export function checkStack(ui) {
  const date=ui.seen(/^\d{4}-\d\d-\d\d · Groceries$/);
  const amount=ui.seen(/^[-−]100\.00\s*CAD$/);
  assert(date&&amount&&bounds(date)[3]<=bounds(amount)[1],'Payment amount overlaps date');
}

export function checkAnswer(ui,scenario) {
  assert(ui.seen(scenario?/^Scenario · Ledger unchanged$/:/^Actual spending$/),'Wrong answer scope');
  assert(ui.seen(scenario?/^666\.20\s*CAD$/:/^846\.20\s*CAD$/),'Wrong total');
  assert(ui.seen(scenario?/^[-−]40\.00\s*CAD · Compared with /:/^\+120\.00\s*CAD · Compared with /),'Wrong change');
}

export async function run(ctx,ui) {
  await ui.press('ask',/^Ask$/);
  checkHeading(ctx.tree);
  await ui.seek('answer',/^What changed\?$/);
  checkAnswer(ui,false);
  await ui.seek('exclude',/^Exclude Union Rail$/);
  for(let i=1;!ui.seen(/^[-−]40\.00\s*CAD · Compared with /)&&i<=4;i++){
    await ui.perform('scenario-'+i,'swipe',450,1440,450,580,360);
  }
  checkAnswer(ui,true);
  await ui.seek('payments',/^Check the payments, 16$/);
  if(!ui.seen(/^[-−]100\.00\s*CAD$/))await ui.perform('first-payment','swipe',450,1440,450,640,360);
  assert(ui.seen(/^Market, .*Groceries, [-−]100\.00\s*CAD$/));
  if(ctx.mode==='dark')checkStack(ui);
  await ui.back('returned');
  assert(ui.seen(/^Quick look/)&&ui.seen(/846\.20\s*CAD/),'Ledger changed or lost return');
}
