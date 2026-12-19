import assert from 'node:assert/strict';

export const seed=()=>/^Pulse comparison$/i;
const account=/^Open account Everyday CAD(?: · |$)/;
const disconnect=/^Disconnect Fixture Bank$/;
const empty=/^No active bank connections are available\.$/;

export function verifyAccountsHost(bundle) {
  const markers=["Object.assign(Accounts, data.id.startsWith('comparison-') ?",'"./connections-pulse").connectionProbe)(complete)',
    'function connectionProbe(complete)',"return complete(operationId, 'disconnect')","balanceMinor: '72514'",'Unknown fixture connection',
    '"../../../services").Accounts;','active = false;'];
  for(const marker of markers)assert(bundle.includes(marker),'Missing synthetic connection guard');
  assert(!bundle.includes('NativeAccountsModule'),'Live account module present');
}

export function retainedAccount(ui) {
  assert(ui.seen(account)&&ui.seen(/Previous balance/),'Past balance missing');
  assert(ui.seen(/Statement imports/)&&ui.seen(empty),'Wrong retained source');
  assert(!ui.seen(disconnect),'Connection remains active');
}

async function keep(ui) {
  await ui.seek('details',/^Connection details for Fixture Bank$/);
  await ui.seek('review',disconnect);
  await ui.press('keep',/^Keep connection$/);
  assert(ui.seen(disconnect)&&!ui.seen(empty),'Cancel removed the fixture connection');
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('accounts',/^Accounts/);
  if(!ui.seen(account))await ui.snap('loaded');
  assert(ui.seen(/725\.14/),'Missing fixture balance');
  await ui.seek('account',account);
  assert(ui.seen(/Fixture Bank/)&&ui.seen(/Everyday CAD/),'Wrong account');
  await ui.press('account-return',/^Close account detail$/);
  await keep(ui);
  if(ctx.mode==='dark')return;
  await ui.press('review-again',disconnect);
  await ui.press('confirmed',/^Confirm disconnect$/);
  if(!ui.seen(account))await ui.perform('retained','swipe',450,510,450,1560,380);
  retainedAccount(ui);
}
