import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { seedLedger } from '../../../mobile/qa/seed.mjs';

const clock = '2026-03-09T16:00:00.000Z';
const revision = 7;
const rate = 19; // CAD cents per 100 fen

function validateInput(rows, seed) {
  if (![50, 500, 3001].includes(rows)) throw Error('Unsupported fixture size');
  if (Number.isSafeInteger(seed) && seed > 0) return;
  if (typeof seed !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(seed)) throw Error('Invalid fixture seed');
}

function categoryTree(categories) {
  const names = ['餐饮', 'Café', '朝ごはん', '주말', 'Weekend breakfast with family and friends in the neighbourhood'];
  return categories.concat(names.map((name, index) => ({
    name, parent: names[index - 1] ?? 'Food', archived: false, restorable: false, position: categories.length + index,
  })));
}

function transaction(base, index, account, categories) {
  const amount = [10000, 8800, -1000, 25][index] ?? Number(base.signedMinorUnits);
  const currency = index < 4 ? ['CAD', 'CNY', 'CNY', 'CAD'][index] : base.currency;
  const date = new Date(clock);
  date.setUTCDate(date.getUTCDate() - (index % 365));
  const dst = ['2026-03-08T06:59:59.000Z', '2026-03-08T07:00:00.000Z'];
  const occurredAt = dst[index] ?? date.toISOString();
  return {
    ...base, id: 'pulse-' + index, ...account, occurredAt, currency,
    category: index % 17 === 0 ? categories.at(-1).name : base.category,
    kind: ['expense', 'expense', 'refund', 'fee'][index] ?? base.kind,
    signedMinorUnits: String(amount), sourceAmountMinor: String(-amount),
    rateDate: occurredAt.slice(0, 10), revision,
  };
}

function reportingCents(row) {
  const minor = Number(row.signedMinorUnits);
  return row.currency === 'CAD' ? minor : Math.sign(minor) * Math.round(Math.abs(minor) * rate / 100);
}

function moneyOracle(ledgers, transactions) {
  const totals = ledgers.map(({ ownerId, ledgerId }) => {
    const original = { CAD: 0, CNY: 0 };
    let totalCents = 0;
    for (const row of transactions) {
      if (row.ledgerId !== ledgerId || row.status !== 'confirmed') continue;
      original[row.currency] += Number(row.signedMinorUnits);
      totalCents += reportingCents(row);
    }
    return { ownerId, ledgerId, original, totalCents };
  });
  const [cad, purchase, refund] = transactions;
  const partialCents = reportingCents(cad);
  const purchaseCents = partialCents + reportingCents(purchase);
  return {
    revision, ledgers: totals, totalCents: totals[0].totalCents,
    fx: { purchaseCents, refundedCents: purchaseCents + reportingCents(refund),
      partialCents, pendingFen: Number(purchase.signedMinorUnits) },
  };
}

function buildFixture(rows, seed, storageId) {
  validateInput(rows, seed);
  const base = seedLedger(Math.min(rows, 500), clock.slice(0, 10));
  const categories = categoryTree(base.categories);
  const owners = ['owner-a', 'owner-b'];
  const ledgers = owners.map((ownerId, i) => ({ ownerId, ledgerId: 'ledger-' + i, label: 'Home' }));
  const accounts = ledgers.flatMap(({ ownerId, ledgerId }) => ['manual', 'bank'].map(sourceLabel => ({
    ownerId, ledgerId, sourceLabel, accountId: ledgerId + '-' + sourceLabel, accountLabel: 'Everyday',
  })));
  const transactions = Array.from({ length: rows }, (_, i) =>
    transaction(base.transactions[i % base.transactions.length], i, accounts[i < 4 ? i % 2 : i % 4], categories));
  const dates = new Set(transactions.map(row => row.rateDate));
  return {
    rows, seed, storageId, clock, revision, reportingTimezone: 'America/Toronto',
    owners, ledgers, accounts, categories, transactions,
    budgets: ledgers.map(({ ledgerId }, i) => ({ ledgerId, currency: 'CAD', limitCents: 50000 + i * 25000 })),
    rates: Array.from(dates, date => ({ date, from: 'CNY', to: 'CAD', numerator: rate, denominator: 100 })),
    credential: { ledgerId: ledgers[0].ledgerId, scope: 'capture-only' },
    publicSample: { label: 'Example', currency: 'CAD', amountCents: 10000 },
    staleChange: { id: transactions[0].id, revision: revision - 1, signedMinorUnits: '9000' },
    providers: { enabled: false, responses: [{ status: 200, body: 'Synthetic result' }, { status: 429 }, { error: 'timeout' }] },
    oracle: moneyOracle(ledgers, transactions),
  };
}

export function createFixture({ rows, seed }) {
  return buildFixture(rows, seed, randomUUID());
}

export function validateFixture(fixture) {
  const { rows, seed, storageId } = fixture;
  if (typeof storageId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(storageId)) {
    throw Error('Invalid fixture storage');
  }
  if (!isDeepStrictEqual(fixture, buildFixture(rows, seed, storageId))) throw Error('Fixture data or total mismatch');
  return true;
}
