import assert from 'node:assert/strict';
import {join} from 'node:path';
import {movie} from './native-baseline-device.mjs';
import {text} from './native-journey.mjs';
import {sha} from './native-wave.mjs';
import {checkDay} from './native-wave-19.mjs';
import {tabs} from './native-wave-39-shell.mjs';

const chart=/^Spending, Through /;

async function record(ctx,id,actions){
  await movie(ctx,id,actions);
  const file=id+'.mp4';
  ctx.artifacts.push({file:ctx.folder+'/'+file,sha256:sha(join(ctx.output,file))});
}

async function day(ui){
  assert(ui.seen(/^816\.20 CAD$/)&&ui.seen(/^\+CAD 140\.00$/));
  await ui.perform('scrub','swipe',760,842,566,842,540);
  checkDay(text(ui.seen(chart)),'Dec 10');
  await ui.press('quick',/^Quick look$/);
  await ui.press('chart',/^Chart$/);
  checkDay(text(ui.seen(chart)),'Dec 10');
}

async function overlays(ui){
  await ui.press('explanation',/^Why the CAD 140\.00 increase/);
  assert(ui.seen(/Union Rail/),'Missing explanation payments');
  await ui.press('explanation-return',/^Why the CAD 140\.00 increase/);
  assert(!ui.seen(/Union Rail · Transport · Nov/));
  await ui.press('period',/^Choose spending period/);
  assert(ui.seen(/^Report window: /i));
  await ui.back('period-return');
  await ui.press('ask',/^Ask$/);
  assert(ui.seen(/^Ask your ledger$/));
  await ui.back('ask-return');
  assert(ui.seen(chart));
}

export async function run(ctx,ui){
  assert.deepEqual([ctx.screen.width,ctx.screen.height],[900,2000]);
  await record(ctx,'overlays',()=>overlays(ui));
  await record(ctx,'selection',()=>day(ui));
  await record(ctx,'scroll',async()=>{
    await ui.perform('payments','swipe',450,1530,450,690,380);
    await ui.perform('top','swipe',450,580,450,1690,315);
    checkDay(text(ui.seen(chart)),'Dec 10');
  });
  await record(ctx,'tabs',()=>tabs(ctx,ui));
  await ui.press('restored-chart',/^Pulse$/);
  checkDay(text(ui.seen(chart)),'Dec 10');
}
