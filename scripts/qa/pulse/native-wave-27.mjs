import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;
const review=/^Review commit of 2 selected rows$/;

export function verifyFixture(bundle) {
  assert(bundle.includes('"./files-pulse").filesProbe)(data, complete)'));
  assert(bundle.includes("kind === 'import_commit' ? 'sample-27' : null"));
  assert(bundle.includes('startExport: unsupported')&&!bundle.includes('NativeFilesModule'));
}

async function expired(ui) {
  assert(ui.seen(/^This preview expired\. Select an account and choose the CSV statement again\.$/));
  assert(!ui.seen(review));
  await ui.press('export',/^Export$/);
  await ui.seek('currency',/^CNY$/);
  assert(ui.seen(/^Export filtered records · CNY$/));
  ui.find(/^Save ledger CSV$/);
  ui.find(/^Save and share ledger CSV$/);
}

async function commit(ui) {
  await ui.seek('review',review);
  await ui.press('commit',/^Confirm import commit$/);
  const receipt=/^Last confirmed import receipt sample-27\.$/;
  if(!ui.seen(receipt))await ui.perform('receipt','swipe',450,550,450,1500,360);
  assert(ui.seen(receipt)&&!ui.seen(review),'Missing import receipt');
  await ui.seek('handoff',/^Open review desk$/);
  assert(ui.seen(/^Needs a decision · /),'Review did not open');
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('files',/^Import and export/);
  if(!ui.seen(/^Export$/))await ui.snap('loaded');
  if(ctx.mode==='failure')return expired(ui);
  assert(ui.seen(/^Import preview$/)&&ui.seen(/^Everyday · CAD \/ CNY$/));
  const payments=[/Select import row .*Maple Cafe.*12\.95.*CAD.*2026-12-14/,/Select import row .*Page One.*88\.00.*CNY.*2026-12-13/];
  for(const [index,pattern] of payments.entries()){
    if(!ui.seen(pattern))await ui.perform('row-'+index,'swipe',450,1450,450,840,380);
    assert.equal(ui.seen(pattern)?.checked,'true','Incorrect statement row '+index);
  }
  if(ctx.mode==='light')await commit(ui);
}
