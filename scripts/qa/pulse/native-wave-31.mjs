import assert from 'node:assert/strict';
import {bounds} from './native-controls.mjs';

export const seed=()=>/^Synthetic ledger 50 \d{4}-\d\d-\d\d [a-f\d]{8}$/i;

export function checkHeader(title,back,menu){
  const [left,top,right,bottom]=bounds(title);
  const [start,,backRight,backBottom]=bounds(back);
  const [menuLeft,,end,menuBottom]=bounds(menu);
  assert(backRight<=menuLeft,'Header controls overlap');
  assert(top>=Math.max(backBottom,menuBottom)&&bottom>top,'Title overlaps header controls');
  assert(left<=start+1&&right>=end-1,'Title is narrower than the action row');
}

async function inspect(ui,id,title,french){
  await ui.seek(id,new RegExp('^'+title+','));
  const back=french?/^Revenir à Paramètres$/:/^Back to Settings$/;
  const menu=french?/^Autres options$/:/^More options$/;
  const label=ui.seen(new RegExp('^'+title+'$'));
  assert(label,'Missing complete '+title+' title');
  checkHeader(label,ui.find(back),ui.find(menu));
  await ui.press(id+'-back',back);
  assert(ui.seen(french?/^Paramètres$/:/^Settings$/));
}

export async function run(ctx,ui){
  const french=ctx.mode==='header-fr';
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings,/);
  if(french){
    await ui.seek('language',/^Language.+English$/);
    await ui.seek('french',/^Français$/);
    assert(ui.seen(/^Paramètres$/));
  }
  await inspect(ui,'capture',french?'Capture des notifications':'Notification capture',french);
  await inspect(ui,'devices',french?'Appareils connectés':'Connected devices',french);
}
