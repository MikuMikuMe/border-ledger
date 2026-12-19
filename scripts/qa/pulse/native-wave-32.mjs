import assert from 'node:assert/strict';

export const seed=()=>/^Pulse comparison$/i;
const change=/^Change category icon$/;
const use=/^Use icon$/;
const checked=/^No logos or text$/;
const remove=/^Delete custom icon$/;
const generate=/^Generate an icon$/;
const technical=/^Technical details$/;
const limit=/^Output limit · 1024 tokens$/;
const fee=/^OpenAI may charge for this request\. Access is unverified\.$/;
const models=/^gpt-6-luna · gpt-image-2\.5-flare$/;

export function verifyFixture(bundle) {
  for(const marker of ['"./icon-pulse").iconProbe)(data, categories,','categories?.executePulse ??',
    "throw new Error('Comparison fixture required')","throw new Error('Approval required')",
    "change.concept === 'refuse'","assetId: chosen ? 'qa-mask' : null"]){
    assert(bundle.includes(marker),'Missing in-memory icon service');
  }
  assert(!/NativeAnalysisModule|NativeLedgerModule/.test(bundle),'Native service present');
}

async function refuse(ctx,ui) {
  const field=await ui.press('field',/^Icon concept$/);
  assert(field.ime,'Missing concept editor');
  await ui.perform('selected','keycombination','KEYCODE_CTRL_LEFT','KEYCODE_A');
  await ui.perform('refuse','text','refuse');
  assert(ctx.tree.includes('text="refuse"'));
  await ui.back('dismissed');
}

async function keep(ui) {
  assert(ui.seen(/The provider declined this request/));
  assert(ui.seen(/OpenAI may have charged for this request/));
  assert(!ui.seen(use));
  await ui.seek('kept',/^Keep current$/);
  assert(ui.seen(generate)&&!ui.seen(remove));
  await ui.press('unchanged',/^Back$/);
  assert(ui.seen(change));
}

export function checkRequest(ui,concept){
  assert(ui.seen(fee)&&ui.seen(models));
  assert(ui.seen(/^No reference image$/)&&ui.seen(/^Exact prompt$/));
  assert(ui.seen(new RegExp('^Draw one centered monochrome outline icon .+ Concept: '+concept+'$')));
  assert(!ui.seen(limit),'Technical detail remained open');
}

async function inspectReview(ui,mode){
  assert(ui.seen(fee)&&ui.seen(models));
  if(mode==='dark')return;
  checkRequest(ui,mode==='failure'?'refuse':'House');
  if(mode==='failure')return;
  await ui.seek('technical',technical);
  if(!ui.seen(limit))await ui.perform('limits','swipe',450,1400,450,930,470);
  assert(ui.seen(limit)&&ui.seen(/^Generate image · 1024x1024 PNG$/));
  await ui.press('collapsed',technical);
  if(!ui.seen(fee))await ui.perform('details-closed','swipe',450,580,450,1340,440);
  checkRequest(ui,'House');
}

async function replace(ui) {
  assert.equal(ui.seen(checked)?.checked,'false');
  assert.equal(ui.seen(use)?.enabled,'false');
  await ui.seek('checked',checked);
  assert.equal(ui.seen(checked)?.checked,'true');
  await ui.seek('used',use);
  if(!ui.seen(change))await ui.snap('stored');
  await ui.press('custom',change);
  await ui.seek('delete-review',remove);
  assert(ui.seen(/Done will delete this icon and restore the suggestion/));
  await ui.seek('suggested',remove);
  await ui.press('house-returned',/^Done$/);
  assert(ui.seen(change));
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('categories',/^Categories,/);
  if(!ui.seen(change))await ui.snap('loaded');
  assert(ui.seen(/^Manage Rent$/));
  await ui.press('chooser',change);
  await ui.seek('concept',generate);
  if(ctx.mode==='failure')await refuse(ctx,ui);
  await ui.seek('review',/^Review request$/);
  await inspectReview(ui,ctx.mode);
  await ui.seek('approved',/^Approve once$/);
  if(ctx.mode==='failure')return keep(ui);
  if(!ui.seen(/^Current icon$/))await ui.perform('masks','swipe',450,650,450,1400,400);
  assert(ui.seen(/^Current icon$/)&&ui.seen(/Check both sizes before saving/));
  if(ctx.mode==='light')await replace(ui);
}
