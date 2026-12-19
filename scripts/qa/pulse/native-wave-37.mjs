import assert from 'node:assert/strict';
import {scrollSwipe} from './native-wave.mjs';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;

export function verifyFixture(bundle,mode){
  assert(!bundle.includes('NativeReminders'));
  assert.equal(bundle.includes('synthetic-reminder'),mode!=='baseline');
  if(mode!=='baseline')assert(bundle.includes('resetReminderProbe'));
}

const toggle=/^Remind me on this phone$/;

async function checkOff(ctx,ui,id,reverse=false){
  for(let step=1;step<=4&&!ui.seen(toggle);step++){
    await ui.perform(id+'-'+step,...scrollSwipe(ctx.tree,reverse));
  }
  assert.equal(ui.seen(toggle)?.checked,'false');
}

export async function run(ctx,ui){
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings,/);
  if(ctx.mode==='baseline'){
    assert(ui.seen(/^AI and privacy/));
    assert(!ui.seen(/^Private reminder/));
    return;
  }
  await ui.seek('reminder',/^Private reminder/);
  const off=/^Turn off on all devices$/;
  await checkOff(ctx,ui,'toggle');
  await ui.seek('requested',toggle);
  if(ctx.mode==='failure'){
    assert.equal(ui.find(toggle).checked,'false');
    assert(ui.seen(/^Open Android settings$/));
    return;
  }
  assert.equal(ui.find(toggle).checked,'true');
  await ui.seek('disabled',off);
  await checkOff(ctx,ui,'stopped',true);
  assert(!ui.seen(off));
}
