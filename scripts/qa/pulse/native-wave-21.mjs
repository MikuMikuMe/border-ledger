import assert from 'node:assert/strict';
import {probeNodes} from './native-baseline.mjs';
import {scrollSwipe} from './native-wave.mjs';

export const seed=()=>/^Synthetic ledger 50 \d{4}-\d\d-\d\d [a-f\d]{8}$/i;
const scan=/^Scan receipt$/;
const amount=/^Amount$/;
const options=/^Receipt options/;

export function verifyScanner(bundle) {
  assert(bundle.includes('Image capture disabled in the synthetic host'));
  assert(bundle.includes('Unreviewed capture')&&bundle.includes('synthetic-revision'));
  assert(!/NativeReceiptScanner|ReceiptScannerModule|launchCamera/.test(bundle),'Camera bridge present');
}

export function checkLocal(ui) {
  assert(ui.seen(/^COFFEE SHOP · 2026-11-20 · 12\.50 · CAD$/),'Wrong synthetic scan');
}

export function compactDump(ctx) {
  const foreground=()=>{
    const focus=ctx.shell('dumpsys','window').split('\n').find(line=>line.includes('mCurrentFocus='));
    assert(focus?.includes(' '+ctx.pkg+'/'),'Foreground changed');
  };
  foreground();
  const raw=ctx.adb('exec-out','uiautomator','dump','--compressed','/proc/self/fd/1').toString();
  foreground();
  const tree=raw.match(/<hierarchy\b.*<\/hierarchy>/s)?.[0];
  assert(tree,raw.includes('idle state')?'UI not idle':'No compact hierarchy');
  probeNodes(tree);
  return tree;
}

async function dismiss(ctx,ui) {
  if(ctx.mode!=='compact')return ui.back('scanned-without-ime');
  const action=['keyevent','KEYCODE_BACK'];
  ctx.gesture(...action);
  await ctx.pause(1100);
  assert(!ctx.ime(),'Keyboard still visible');
  ctx.json('keyboard-dismissed.json',{action,observedAt:Date.now(),ime:false});
  ctx.dump=()=>compactDump(ctx);
}

async function top(ctx,ui,id,pattern) {
  for(let pass=1;pass<=3;pass++){
    try{return ui.find(pattern);}
    catch(error){if(!(error instanceof assert.AssertionError))throw error;}
    await ui.perform(id+'-'+pass,...scrollSwipe(ctx.tree,true));
  }
  ui.find(pattern);
}

async function preview(ctx,ui,id) {
  for(let pass=1;pass<=3&&!ui.seen(/^COFFEE SHOP ·/);pass++){
    await ui.perform(id+'-'+pass,...scrollSwipe(ctx.tree));
  }
  checkLocal(ui);
}

async function approve(ui,id) {
  if(!ui.seen(/^Improve with AI$/))await ui.seek(id+'-options',options);
  await ui.seek(id+'-review',/^Improve with AI$/);
  assert(ui.seen(/^Send receipt text\?$/));
  assert(ui.seen(/openai/i));
  await ui.press(id+'-decision',id==='initial'?/^send$/i:/^cancel$/i);
}

async function correct(ctx,ui) {
  if(!ui.seen(/The totals disagree/))await ui.perform('conflict',...scrollSwipe(ctx.tree));
  assert(ui.seen(/The totals disagree/),'Missing disagreement');
  await ui.seek('verify',/^Check amount$/);
  assert(ui.seen(amount).focused==='true','Amount lacks focus');
  await ui.perform('corrected','text','17.35');
  assert(ctx.tree.includes('text="17.35"'));
  await ui.back('edited');
}

async function recover(ctx,ui) {
  await top(ctx,ui,'rescan-top',scan);
  await ui.press('rescan',scan);
  await preview(ctx,ui,'repeat-preview');
  await approve(ui,'repeat');
  await top(ctx,ui,'manual-top',scan);
  await ui.press('offline',scan);
  if(!ui.seen(/^Enter manually$/))await ui.perform('fallback',...scrollSwipe(ctx.tree));
  assert(ui.seen(/Connect to the internet to set up receipt scanning/));
  const manual=await ui.seek('manual',/^Enter manually$/);
  assert(manual.ime&&ui.seen(amount).focused==='true','No manual input focus');
  assert(ctx.tree.includes('text="17.35"'),'Edited amount lost');
}

export async function run(ctx,ui) {
  const draft=await ui.press('draft',/^Add transaction$/);
  if(draft.ime&&ctx.mode==='light')await ui.back('ready');
  if(!ui.seen(scan))await ui.snap('draft-loaded');
  const result=await ui.press('scanned',scan);
  if(result.ime)await dismiss(ctx,ui);
  assert(ctx.tree.includes('text="12.50"'),'Draft amount missing');
  if(ctx.mode!=='light')await ui.perform('suggestions',...scrollSwipe(ctx.tree));
  await preview(ctx,ui,'local-preview');
  if(ctx.mode!=='light')return;
  await approve(ui,'initial');
  await correct(ctx,ui);
  await recover(ctx,ui);
}
