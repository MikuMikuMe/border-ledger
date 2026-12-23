import assert from 'node:assert/strict';
import {bounds} from './native-controls.mjs';
import {text} from './native-journey.mjs';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;

const chart=/^Spending, Through /;
const why=/^Why the CAD 120\.00 increase/;
const rail=/^Union Rail · Transport.*180\.00/;
const previous=/^Union Rail · Transport · \w+ \d+ · (?:[-−]20\.00 CAD|−CAD\s20\.00)/;

export function checkDay(label,day) {
  assert.equal(label,'Spending, Through '+day+' · 576.20 CAD, '+day+' only · 180.00 CAD');
}

async function scrub(ui) {
  const axis=ui.seen(chart);
  const [l,t,r,b]=bounds(axis);
  const month=text(axis).match(/^Spending, Through (\w+) (\d+)/);
  const ratio=Math.round(5*(Number(month[2])-1)/8)/(Number(month[2])-1);
  const day=month[1]+' '+(1+Math.round(5*(Number(month[2])-1)/8));
  await ui.perform('scrub','swipe',l+.88*(r-l),(t+b)/2,l+ratio*(r-l),(t+b)/2,540);
  checkDay(text(ui.seen(chart)),day);
  return day;
}

async function payment(ui) {
  const day=await scrub(ui);
  await ui.seek('payment',rail);
  assert(ui.seen(/Union Rail/)&&ui.seen(/180\.00/)&&ui.seen(/Confirmed/),'Wrong payment');
  await ui.back('payment-return');
  if(!ui.seen(rail))await ui.back('pulse-return');
  assert.equal(ui.find(rail).focused,'true','Focus did not return to the selected row');
  if(!ui.seen(chart))await ui.perform('top','swipe',450,640,450,1610,380);
  checkDay(text(ui.seen(chart)),day);
  await ui.press('quick',/^Quick look$/);
  await ui.press('chart',/^Chart$/);
  checkDay(text(ui.seen(chart)),day);
}

async function periods(ui) {
  const select=async(name,expected)=>{
    await ui.press('period-'+name,/^Choose spending period/);
    await ui.press(name,new RegExp('^Report window: '+name+'$','i'));
    assert(ui.seen(expected),'Wrong period amount');
  };
  await select('today',/^30\.00 CAD$/);
  await select('week',/^30\.00 CAD$/);
  await select('month',/^846\.20 CAD$/);
  await ui.seek('filters',/^Report filters/);
  await ui.seek('alerts',/^Include provisional alerts$/);
  await ui.perform('with-provisional','swipe',450,580,450,1660,300);
  assert(ui.seen(/^853\.20 CAD$/));
}

async function groups(ui) {
  await ui.seek('filters',/^Report filters/);
  await ui.seek('weekly',/^Weekly$/);
  await ui.perform('overview','swipe',450,580,450,1660,280);
  assert(ui.seen(/^846\.20 CAD$/));
  await ui.seek('table',/^View spending data table$/);
  if(!ui.seen(/^Through /))await ui.perform('rows','swipe',450,1450,450,700,350);
  assert(ui.seen(/^Through /),'Missing grouped rows');
}

async function incomplete(ui) {
  assert(ui.seen(/^Partial conversion$/)&&ui.seen(/^No comparable period$/));
  assert(!ui.seen(why)&&!ui.seen(/846\.20 CAD/));
  await ui.press('original',/^See original amounts$/);
  assert(!ui.seen(/^Partial conversion$/)&&!ui.seen(/846\.20 CAD/));
}

export async function run(ctx,ui) {
  if(ctx.mode==='failure')return incomplete(ui);
  assert(ui.seen(/^846\.20 CAD$/)&&ui.seen(/^\+CAD 120\.00$/),'Wrong period or currency');
  if(ctx.mode==='light')return payment(ui);
  if(ctx.mode==='periods')return periods(ui);
  if(ctx.mode==='groups')return groups(ui);
  await ui.seek('comparison',why);
  if(!ui.seen(previous))await ui.perform('paired','swipe',432,1460,432,740,360);
  assert(ui.seen(previous)&&ui.seen(rail),'Missing current and previous payments');
  await ui.seek('contributor',rail);
  assert(ui.seen(/Union Rail/)&&ui.seen(/180\.00/));
}
