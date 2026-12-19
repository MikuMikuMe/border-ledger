import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compactDump} from './native-wave-21.mjs';
import {probeNodes} from './native-baseline.mjs';
import {scrollSwipe} from './native-wave.mjs';
import {bounds} from './native-controls.mjs';
export {seed,verifyScanner as verifyFixture} from './native-wave-21.mjs';

function recordIme(ctx){
  const keyboard=ctx.shell('settings','get','secure','show_ime_with_hard_keyboard');
  const ime=ctx.shell('dumpsys','input_method');
  const status=ime.match(/m(?:InputShown|ShowRequested|ShowExplicitlyRequested)=(?:true|false)/g);
  const owner=field=>ime.split('\n').find(line=>field.test(line))?.includes(ctx.pkg)??null;
  const focusedWindow=owner(/mCurFocusedWindow=/);
  const servedEditor=owner(/mCurAttribute.*packageName=|packageName=.*fieldId=/);
  ctx.json('ime-state.json',{keyboard,status,focusedWindow,servedEditor});
}

async function openDraft(ctx,ui){
  if(ctx.mode==='activity')await ui.press('activity',/^Activity$/);
  const draft=await ui.press('draft',/^Add transaction$/);
  assert(ui.seen(/^Add transaction$/));
  assert(ui.seen(/^Amount$/));
  assert(ui.seen(/^Save transaction$/));
  recordIme(ctx);
  const focused=/content-desc="Amount"[^>]*focused="true"/;
  assert.match(ctx.tree,focused,'Amount lacks focus');
  if(!draft.ime){
    const settled=await ui.snap('keyboard-settled');
    assert(settled.ime,'Keyboard not shown');
    assert.match(ctx.tree,focused,'Amount lost focus');
  }
}

async function fillDraft(ctx,ui){
  ctx.dump=()=>compactDump(ctx);
  await ui.perform('amount','text','30');
  await ui.seek('description',/^Description$/);
  await ui.perform('merchant','text','Sephora');
  if(ctx.ime())await ui.back('ready');
  await ui.seek('category',/^Choose category/);
  if(!ctx.ime())await ui.press('search',/^Search or add a category$/);
  await ui.perform('matches','text','Skin%sCare');
  await ui.seek('created',/^Create “Skin Care”/);
  if(ctx.ime())await ui.back('chosen');
  assert(ui.seen(/Skin Care/)&&ctx.tree.includes('text="Sephora"')&&ctx.tree.includes('text="30"'));
}

async function saveOnce(ctx,ui){
  await ui.press('saved',/^Save transaction$/);
  assert(ui.seen(/^Transaction saved\.$/));
  if(ctx.mode==='draft')await ui.press('saved-activity',/^Activity$/);
  assert(ui.seen(/^Open activity: Sephora · [-−]30\.00 CAD .*Skin Care/));
  await ui.press('undone',/^Undo$/);
  assert(ui.seen(/^Transaction removed\.$/));
  assert(!ui.seen(/^Open activity: Sephora/));
}

async function retryScan(ctx,ui){
  await ui.press('retry',/^Add transaction$/);
  const scan=await ui.press('scanned',/^Scan receipt$/);
  if(scan.ime)await ui.back('scanned-closed');
  assert(ctx.tree.includes('text="12.50"')&&ctx.tree.includes('COFFEE SHOP'));
}

async function shortScreen(ctx,ui){
  ctx.dump=()=>compactDump(ctx);
  const swipe=scrollSwipe(ctx.tree);
  const [left]=bounds(ui.find(/^Amount$/));
  assert(left>0,'Missing margin beside the focused field');
  swipe[1]=swipe[3]=Math.round(left/2);
  const reveal=await ui.perform('reveal-scan',...swipe);
  assert(reveal.ime,'Swipe hid keyboard');
  const result=await ui.press('scan',/^Scan receipt$/);
  if(result.ime)await ui.back('without-keyboard');
  assert(ctx.tree.includes('text="12.50"'));
  await ui.seek('category-chooser',/^Choose category/);
  assert(ui.seen(/^Choose category$/));
  if(!ctx.ime())await ui.press('category-keyboard',/^Search or add a category$/);
  assert(ctx.ime());
  await ui.back('category-closed-keyboard');
  assert(!ctx.ime()&&ui.seen(/^Choose category$/));
  await ui.back('category-return');
  assert(ui.seen(/^Add transaction$/));
  for(let i=1;i<=4&&!ui.seen(/^Amount$/);i++){
    await ui.perform('return-top-'+i,...scrollSwipe(ctx.tree,true));
  }
  assert.equal(ui.find(/^Amount$/).text,'12.50');
  assert.equal(ui.find(/^Description$/).text,'COFFEE SHOP');
}

function dimensions(ctx,id){
  const png=readFileSync(join(ctx.output,id+'.png'));
  return [png.readUInt32BE(16),png.readUInt32BE(20)];
}

function checkEditor(ctx,stage){
  const focused=probeNodes(ctx.tree).filter(node=>node.focused==='true');
  assert.deepEqual(focused.map(node=>[node.class,node['content-desc'],node.text]),
    [['android.widget.EditText','Amount','42']],stage.id+' lost the active amount');
  assert.equal(stage.ime,true,stage.id+' lost the keyboard');
}

async function rotate(ctx,ui){
  ctx.dump=()=>compactDump(ctx);
  checkEditor(ctx,await ui.perform('entered','text','42'));
  const rotation=(...args)=>ctx.shell('wm','user-rotation',...args);
  const before=rotation();
  assert.equal(before,'free');
  const portrait=dimensions(ctx,'entered');
  try{
    rotation('lock','1');
    await ctx.pause(1600);
    checkEditor(ctx,await ui.snap('landscape'));
    assert.deepEqual(dimensions(ctx,'landscape'),[portrait[1],portrait[0]]);
  }finally{
    rotation('free');
    await ctx.pause(1600);
    const after=rotation();
    ctx.json('rotation.json',{before,after});
    assert.equal(after,before);
  }
  checkEditor(ctx,await ui.snap('portrait'));
  assert.deepEqual(dimensions(ctx,'portrait'),portrait);
  assert.equal((await ui.back('dismissed')).ime,false);
  assert(ui.seen(/^Save transaction$/));
  await ui.back('discard');
  assert.equal((await ui.press('kept',/^Keep editing$/i)).ime,false);
  assert.equal(ui.find(/^Amount$/).text,'42');
}

export async function run(ctx,ui){
  await openDraft(ctx,ui);
  if(ctx.mode==='rotate')return rotate(ctx,ui);
  if(ctx.mode==='phone')return shortScreen(ctx,ui);
  if(!['draft','activity'].includes(ctx.mode))return;
  await fillDraft(ctx,ui);
  await saveOnce(ctx,ui);
  await retryScan(ctx,ui);
}
