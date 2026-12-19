import {createHash} from 'node:crypto';
import {validateFixture} from './fixture.mjs';

export const sha256 = input => createHash('sha256').update(input).digest('hex');

export function projection(fixture) {
  validateFixture(fixture);
  const {storageId, ...stable} = fixture;
  const {ledgerId, ownerId} = fixture.ledgers[0];
  const permitted = row => row.ledgerId === ledgerId && row.ownerId === ownerId;
  const accounts = fixture.accounts.filter(permitted).map(({accountId, accountLabel}, i) => ({
    id: accountId, name: accountLabel, institution: i ? 'Example Bank' : 'Example Cash',
    kind: 'chequing', currency: i ? 'CNY' : 'CAD',
  }));
  const transactions = fixture.transactions.filter(permitted).filter(row => row.status === 'confirmed')
    .map(row => ({id: row.id, account_id: row.accountId, merchant: row.merchant, category: row.category,
      amount_minor: Number(row.signedMinorUnits), currency: row.currency, kind: row.kind, status: row.status,
      source: 'manual', annotation_revision: row.revision, date: row.occurredAt.slice(0,10), fingerprint: row.id}));
  return {transactions, accounts, fixtureSha256: sha256(JSON.stringify(stable))};
}

export function statistics(samples) {
  const sorted = samples.filter(s => !s.error && Number.isFinite(s.usableMs)).map(s => s.usableMs).sort((a,b) => a-b);
  const n = sorted.length;
  const middle = (sorted[Math.floor((n-1)/2)] + sorted[Math.floor(n/2)]) / 2;
  return {total: samples.length, failed: samples.length - n,
    median: n ? middle : null, p95: sorted[Math.ceil(n * .95) - 1] ?? null};
}

function report(transactions, params) {
  const from = params.get('from'), to = params.get('to');
  const daily = new Map(), totals = new Map();
  for (const {date, currency, amount_minor} of transactions) {
    if (date < from || date > to) continue;
    const day = daily.get(date + currency) ?? {date, currency, confirmedMinorUnits: 0, provisionalMinorUnits: 0};
    day.confirmedMinorUnits += amount_minor;
    daily.set(date + currency, day);
    const total = totals.get(currency) ?? {currency, confirmedCount: 0, confirmedMinorUnits: 0, provisionalCount: 0, provisionalMinorUnits: 0};
    total.confirmedCount++;
    total.confirmedMinorUnits += amount_minor;
    totals.set(currency, total);
  }
  return {ledgerId: 'ledger-0', from, to, dailyTotals: [...daily.values()], currencyTotals: [...totals.values()], reviewCount: 0, excludedCount: 0};
}

export function responses(fixture, data) {
  const {revision, reportingTimezone, categories} = fixture;
  const wealth = {asOf: fixture.clock.slice(0,10), revision, accounts: [], cash: [], positions: [], totalByCurrency: {},
    cashFlows: [], investmentCashFlows: [], history: []};
  const api = new Map(Object.entries({
    '/api/session': {}, '/api/account/language': {language: 'en', revision},
    '/api/accounts': {accounts: data.accounts}, '/api/preferences': {reportingTimezone, revision, weekStart: 1},
    '/api/transactions': {transactions: data.transactions}, '/api/transactions/manual-matches': {matches: []},
    '/api/analysis/ocr/configuration': {configured: false}, '/api/analysis': {configurations: [], detailedTransactions: false},
    '/api/categories': {categories, treeVersion: String(revision)},
    '/api/wealth/snapshot': wealth, '/api/wealth/report': wealth,
    '/api/recurring-plans': {plans: []}, '/api/recurring-plans/occurrences': {occurrences: []},
    '/api/recurring/summary': {}, '/api/lunchflow/connection': {connected: false}, '/api/lunchflow/accounts': {accounts: []},
    '/api/budget': {settings: null, allocations: [], targets: [], cash: [], balances: []},
  }));
  return ({pathname, searchParams}, state) => {
    if (pathname === '/api/reports/summary') return report(data.transactions, searchParams);
    if (pathname === '/api/recurring') return {streams: [], state: 'empty', coverageWarnings: ['Synthetic revision ' + ++state.revision]};
    return api.get(pathname);
  };
}
