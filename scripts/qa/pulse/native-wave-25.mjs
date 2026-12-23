import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;

export function checkPreviewHost(bundle) {
  assert(bundle.includes("previewId: 'portfolio-file'")&&bundle.includes("complete(id, 'wealth_csv-preview')"));
  assert(bundle.includes('startCsvImport: id => (wealthService.startCsvImport ?? unsupported)(id)'));
  assert(!bundle.includes('NativeWealthModule'),'Native file bridge present');
}

export function checkValuation(ui) {
  assert(ui.seen(/^Dec 12, 2026 · Complete observation$/),'Wrong observation');
  assert(ui.seen(/^(?:CAD\s*787\.50|787\.50\s*CAD)$/),'Wrong selected net worth');
}

const rowError=/Row 1 · 2026-12-15 · valuation · .*Error: Invalid price/;
export function checkRowError(ui) {
  assert(ui.seen(rowError),'Missing row-level valuation error');
  assert(!ui.seen(/^Saved\./),'Invalid preview reported a save');
}

async function preview(ui,missing) {
  await ui.seek('files',/^Investment files/);
  await ui.seek('preview',/^Choose Wealth CSV file$/);
  const label=missing?/Invalid price|0 rows ready to commit/i:/1 rows? ready to commit|1 staged/i;
  if(!ui.seen(label))await ui.perform('preview-rows','swipe',450,1330,450,790,450);
  assert(ui.seen(label),'Unexpected preview state');
  if(!missing)return;
  assert(ui.seen(/0 rows ready to commit · 1 staged/)&&ui.seen(/1 row error found/));
  if(!ui.seen(rowError))await ui.perform('invalid-row','swipe',450,1400,450,770,460);
  checkRowError(ui);
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('wealth',/^Wealth/);
  if(!ui.seen(/Net worth · As of/))await ui.snap('loaded');
  const missing=ctx.mode==='failure';
  assert(ui.seen(missing?/As of Dec 15, 2026/:/As of Dec 14, 2026/),'Wrong statement date');
  assert(ui.seen(/800\.00/),'Wrong latest net worth');
  if(missing)assert(ui.seen(/subtotal|missing|incomplete|stale/i),'Undisclosed missing data');
  if(ctx.mode==='light'){
    await ui.seek('observation',/^CAD · Dec 12, 2026 ·/);
    checkValuation(ui);
    await ui.seek('observations',/^All dated observations/);
    await ui.perform('top','swipe',445,600,445,1540,310);
  }
  if(ctx.mode==='dark')return;
  await ui.press('investments',/^Investments$/);
  await preview(ui,missing);
}
