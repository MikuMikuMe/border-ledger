import assert from 'node:assert/strict';
import {search,text} from './native-journey.mjs';

export const seed=()=>/^Synthetic ledger 50 \d{4}-\d\d-\d\d [a-f\d]{8}$/i;
const original=/^Open activity: Juniper Bakery ·/;
const edited=/^Open activity: Juniper Bakery20 ·/;
const value=/(?:^|[·,\s])[-−](?:CNY\s*3\.25|3\.25\s*CNY)(?=$|[·,\s])/;

export function verifyPayment(ctx,ui,changed) {
  assert(ctx.tree.includes('text="Juniper"'),'Search lost');
  const merchant=changed?edited:original;
  const label=text(ui.find(merchant));
  assert(merchant.test(label)&&value.test(label),'Wrong current merchant or amount');
}

export function verifyOriginal(ui) {
  assert(ui.seen(/^Juniper Bakery20$/)&&ui.seen(/^Food$/),'Missing current classification');
  assert(ui.seen(/^Juniper Bakery · [-−]CNY\s*3\.25$/),'Wrong source amount');
  assert(ui.seen(/^\d{4}-\d\d-\d\d · Everyday · Expense$/),'Wrong original fields');
}

async function filter(ctx,ui) {
  await ui.press('activity',/^Activity$/);
  const active=await ui.press('search',search);
  assert(active.ime,'Keyboard missing');
  await ui.perform('matching','text','Juniper');
  const closed=await ui.back('filtered');
  assert(!closed.ime);
  verifyPayment(ctx,ui,false);
}

async function edit(ctx,ui) {
  await ui.press('detail',original);
  assert(ui.seen(/Confirmed/i),'Missing status in detail');
  const editor=await ui.seek('editor',/^Edit transaction$/);
  if(editor.ime)await ui.back('editor-no-keyboard');
  const field=await ui.seek('description',/^Description$/);
  assert(field.ime);
  ctx.gesture('keyevent','KEYCODE_MOVE_END');
  await ui.perform('changed','text','20');
  assert(ctx.tree.includes('text="Juniper Bakery20"'));
  await ui.back('edited');
  await ui.press('saved',/^Save transaction$/);
  verifyPayment(ctx,ui,true);
}

async function trash(ctx,ui) {
  await ui.press('reopened',edited);
  await ui.seek('original',/^Original transaction/);
  verifyOriginal(ui);
  await ui.seek('confirm-delete',/^Delete transaction$/);
  assert(ui.seen(/365 days/));
  await ui.press('deleted',/^Delete$/i);
  assert(!ui.seen(edited)&&ctx.tree.includes('text="Juniper"'),'Stale deleted row or lost filter');
  await ui.press('options',/^More options$/);
  await ui.press('deleted-list',/^Recently deleted$/);
  const restore=/^Restore Juniper Bakery20,/;
  assert(value.test(text(ui.find(restore))),'Deleted amount changed');
  await ui.press('restore',restore);
  assert(!ui.seen(restore),'Deleted row still present');
  await ui.back('returned');
  verifyPayment(ctx,ui,true);
}

export async function run(ctx,ui) {
  await filter(ctx,ui);
  if(ctx.mode==='dark'){
    await ui.press('detail',original);
    await ui.back('retained');
    verifyPayment(ctx,ui,false);
    return;
  }
  await edit(ctx,ui);
  await trash(ctx,ui);
}
