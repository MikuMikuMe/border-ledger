import assert from 'node:assert/strict';
import {checkTravel} from './native-wave-23.mjs';
import {scrollSwipe} from './native-wave.mjs';
export {seed} from './native-wave-23.mjs';

const check=/^Check the numbers$/;
const scenario=/^(Reserve a separate bill here · Cinema pass|Leave out one purchase · Harbour Hotel)/;
const discard=/^Discard scenario$/;

export function verifyFixture(bundle,mode){
  assert(bundle.includes('Harbour Hotel')&&bundle.includes('Cinema pass'));
  assert(!bundle.includes('NativeFinanceModule'));
  assert.equal(bundle.includes('Leave out one purchase'),mode!=='baseline');
}

export function checkForecast(ui){
  assert(!ui.seen(/^Saved$/),'Unexpected save confirmation in an unsaved scenario');
}

async function coach(ui,id){
  checkForecast(ui);
  await ui.seek(id+'-numbers',check);
  checkForecast(ui);
  await ui.seek(id+'-scenario',scenario);
  checkForecast(ui);
  await ui.seek(id+'-discard',discard);
  checkForecast(ui);
  assert(!ui.seen(discard));
}

async function tracking(ctx,ui){
  await ui.press('closed',/^Close .*envelope/i);
  for(let n=1;!ui.seen(/^Tracking$/)&&n<=5;n++){
    await ui.perform('selector-'+n,...scrollSwipe(ctx.tree,true));
  }
  await ui.press('tracking',/^Tracking$/);
  await ui.seek('plan',/^Edit expense Travel/);
  await coach(ui,'plan');
}

export async function run(ctx,ui){
  await ui.press('more',/^More$/);
  await ui.seek('budget',/^Budget/);
  if(ctx.mode==='failure'){
    await ui.seek('books',/^Edit envelope Books/);
    assert(ui.seen(/^Check the missing rates/)&&!ui.seen(/^What if/));
    assert(ui.seen(/^Original .* · rate unavailable$/));
    assert(!/Approx\. rate unavailable|rate date unavailable/.test(ctx.tree));
    return;
  }
  await ui.seek('travel',/^Edit envelope Travel/,ctx.mode==='phone'?24:8);
  if(ctx.mode!=='phone')checkTravel(ui);
  if(ctx.mode==='baseline'){
    assert(!ui.seen(check));
    return;
  }
  await coach(ui,'envelope');
  if(ctx.mode==='light')await tracking(ctx,ui);
}
