import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;

export function checkTravel(ui) {
  assert(ui.seen(/^Edit Travel envelope$/),'Wrong envelope');
  assert(ui.seen(/(?:\bCAD\s*150\.00\b|\b150\.00\s*CAD\b)/),'Wrong available amount');
  assert(ui.seen(/^Spent 250\.00$/)&&ui.seen(/^Planned 400\.00$/),'Wrong allocation');
}

async function evidence(ui,id) {
  const charge=/^[-−]CAD\s*250\.00$/;
  if(!ui.seen(charge))await ui.perform(id+'-charges','swipe',360,1400,360,795,380);
  assert(ui.seen(charge)&&ui.seen(/^Travel$/)&&ui.seen(/^\d{4}-\d\d-\d\d · expense$/),'Wrong dated expense');
}

export function checkBudgetAnswer(ui,id) {
  const envelope=/^You’ve spent 250\.00 CAD of the 400\.00 CAD you assigned\. You have 150\.00 CAD left in this envelope\.$/;
  const tracking=/^You’ve spent 250\.00 CAD of your 400\.00 CAD plan\. You have 150\.00 CAD left in your plan\.$/;
  assert(ui.seen(id==='envelope'?envelope:tracking),'Wrong plan, amount or available balance');
}

async function ask(ui,id) {
  await ui.seek(id+'-ask',/^Ask your ledger$/);
  assert(ui.seen(/^Ask your ledger$/));
  await ui.seek(id+'-answer',/^How much is left for Travel\?$/);
  checkBudgetAnswer(ui,id);
  await ui.back(id+'-return');
}

async function modes(ui) {
  await ask(ui,'envelope');
  await ui.press('envelope-closed',/^Close .*envelope/i);
  await ui.perform('mode-selector','swipe',410,570,410,1650,320);
  await ui.press('tracking',/^Tracking$/);
  await ui.seek('plan',/^Edit expense Travel/);
  await evidence(ui,'tracking');
  await ask(ui,'tracking');
  await ui.press('plan-closed',/^Close .*plan/i);
  await ui.perform('mode-return','swipe',410,570,410,1650,320);
  await ui.press('envelope-reopened',/^Envelope$/);
  assert.equal(ui.find(/^Envelope$/).checked,'true');
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('budget',/^Budget/);
  if(!ui.seen(/^Envelope$/))await ui.snap('loaded');
  assert.equal(ui.find(/^Envelope$/).checked,'true');
  if(ctx.mode==='failure'){
    assert(ui.seen(/missing|unavailable|partial|exchange rate/i),'Undisclosed conversion gaps');
    return;
  }
  await ui.seek('travel',/^Edit envelope Travel/);
  checkTravel(ui);
  await evidence(ui,'envelope');
  if(ctx.mode==='light')await modes(ui);
}
