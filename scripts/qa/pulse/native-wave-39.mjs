import assert from 'node:assert/strict';
import {overlap} from './native-wave-39-overlap.mjs';
import {checkRefresh} from './native-wave-39-refresh.mjs';
import {inspect,tabs} from './native-wave-39-shell.mjs';
import * as shop from './native-wave-36.mjs';
import * as budget from './native-wave-34.mjs';
import {imeEdge} from './native-wave-ime.mjs';
import {bounds} from './native-controls.mjs';
export {seed} from './native-wave-23.mjs';

export function verifyFixture(bundle,mode){
  assert(!/NativeFinanceModule|NativeAnalysisModule/.test(bundle));
  if(mode==='phone')return shop.verifyFixture(bundle,mode);
  if(mode.startsWith('overlap-')){
    assert(bundle.includes('PX_QA_HOLD start')&&bundle.includes('PX_QA_HOLD end'));
    shop.verifyFixture(bundle,mode);
  }
  budget.verifyFixture(bundle,mode);
}

export function checkTravelEditor(ui,tracking){
  assert(ui.seen(tracking?/^Edit Travel plan$/:/^Edit Travel envelope$/),'Wrong editor');
  assert(ui.seen(/^150\.00$/)&&ui.seen(/^CAD$/),'Wrong available amount');
  assert(ui.seen(/^Spent 250\.00$/)&&ui.seen(/^Planned 400\.00$/),'Wrong allocation');
  assert(!ui.seen(/^Saved$/),'Unexpected save message');
}

async function search(ctx,ui){
  const label=/^Search categories$/;
  await ui.seek('search',label);
  const result=await ui.perform('typed','text','trav');
  const field=ui.find(label);
  assert(result.ime&&field.focused==='true'&&field.text==='trav','Search not ready');
  const edge=imeEdge(ctx.shell('dumpsys','window','displays'),ctx.screen.width);
  assert(bounds(field)[3]<=edge,'Search covered by keyboard');
  ctx.json('input.json',{edge,field:field.bounds});
  await ui.back('filtered');
  assert.equal(ui.find(label).text,'trav');
}

async function travel(ctx,ui){
  const tracking=ctx.mode==='tracking';
  await ui.press('more',/^More$/);
  await ui.seek('budget',/^Budget/);
  const index=ctx.stages.length;
  if(tracking)await ui.press('tracking',/^Tracking$/);
  if(ctx.mode!=='budget-before')await search(ctx,ui);
  await ui.seek('travel',tracking?/^Edit expense Travel/:/^Edit envelope Travel/,24);
  checkTravelEditor(ui,tracking);
  const actions=ctx.stages.slice(index).map(stage=>stage.action);
  ctx.json('reach.json',{actions,swipes:actions.filter(([name])=>name==='swipe').length});
}

export async function run(ctx,ui){
  if(ctx.mode==='phone')return shop.run(ctx,ui);
  if(ctx.mode.startsWith('surface-'))return (await import('./native-wave-39-surface.mjs')).run(ctx,ui);
  if(ctx.mode==='tab-focus')return tabs(ctx,ui);
  if(ctx.mode==='picker')return (await import('./native-wave-39-picker.mjs')).run(ctx,ui);
  if(ctx.mode.startsWith('overlap-'))return overlap(ctx,ui);
  if(ctx.mode.startsWith('refresh-'))return checkRefresh(ctx,ui);
  if(ctx.mode.startsWith('header-')||ctx.mode==='return-before')return inspect(ctx,ui);
  return travel(ctx,ui);
}
