import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;
const editPlan=/^Edit Cinema pass/;
const matched=/Forecast replaced by the posted payment/;

export function checkChange(ui) {
  assert(ui.seen(/^Cinema pass$/),'Wrong recurring item');
  assert(ui.seen(/^\+CAD\s*3\.00$/),'Wrong charge comparison');
  assert(ui.seen(/[-−]CAD\s*15\.00$/)&&ui.seen(/[-−]CAD\s*12\.00$/),'Missing original charges');
}

async function changeAmount(ctx,ui) {
  await ui.press('amount',/^Amount$/);
  const field=ui.find(/^Amount$/);
  assert(/^15(?:\.00)?$/.test(field.text),'Wrong starting plan');
  ctx.gesture('keyevent','KEYCODE_MOVE_END');
  for(const _ of field.text)ctx.gesture('keyevent','KEYCODE_DEL');
  await ui.perform('changed','text','16.25');
  assert(ctx.tree.includes('text="16.25"'));
  await ui.back('keyboard-dismissed');
}

async function changePlan(ctx,ui) {
  await ui.seek('plan',editPlan);
  await changeAmount(ctx,ui);
  if(ctx.mode==='failure'){
    await ui.back('cancel');
    await ui.press('discarded',/^Discard$/i);
    assert(!ui.seen(/16\.25/),'Canceled amount persisted');
    return;
  }
  await ui.seek('saved',/^Save recurring plan$/);
  assert(ui.seen(/16\.25/),'Updated plan missing');
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('recurring',/^Recurring/);
  if(!ui.seen(/^Open recurring: Cinema pass/))await ui.snap('loaded');
  await ui.seek('detail',/^Open recurring: Cinema pass/);
  if(ctx.mode==='failure'){
    assert(ui.seen(/Different currencies/)&&!ui.seen(/^\+CAD\s*3\.00$/));
  }else checkChange(ui);
  await ui.press('returned',/^Close recurring detail$/);
  if(ctx.mode==='dark')return;
  for(let i=1;!ui.seen(matched)&&i<=5;i++)await ui.perform('plans-'+i,'swipe',420,1450,420,895,390);
  assert(ui.seen(matched),'No posted replacement');
  await changePlan(ctx,ui);
}
