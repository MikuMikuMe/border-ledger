import { expect, it } from 'vitest';
import { createFixture, validateFixture } from '../scripts/qa/pulse/fixture.mjs';

const options = { rows: 50, seed: 'baseline' };

it.each([50, 500, 3001])('replays %i synthetic rows in independent storage', rows => {
  const first = createFixture({ ...options, rows });
  const second = createFixture({ rows, seed: 'candidate' });
  expect(first.storageId).not.toBe(second.storageId);
  expect(first.clock).toBe(second.clock);
  expect(first.transactions).toEqual(second.transactions);
  expect(first.oracle).toEqual(second.oracle);
  expect(new Set(first.transactions.map(row => row.id)).size).toBe(rows);
  expect(validateFixture(JSON.parse(JSON.stringify(first)))).toBe(true);
  if (rows === 3001) expect(first.rates.length).toBeGreaterThan(300);
});

it('counts signed purchases, refunds and fees once at dated rates, excluding reversed rows and other owners', () => {
  const { transactions, oracle } = createFixture(options);
  expect(transactions.slice(0, 4).map(row => [row.currency, row.kind, row.signedMinorUnits])).toEqual([
    ['CAD', 'expense', '10000'], ['CNY', 'expense', '8800'], ['CNY', 'refund', '-1000'], ['CAD', 'fee', '25'],
  ]);
  expect(oracle.fx).toEqual({ purchaseCents: 11672, refundedCents: 11482, partialCents: 10000, pendingFen: 8800 });
  for (const scope of oracle.ledgers) {
    const rows = transactions.filter(row => row.ledgerId === scope.ledgerId && row.status === 'confirmed');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.ownerId === scope.ownerId)).toBe(true);
    expect(scope.totalCents).toBe(rows.reduce((total, row) =>
      total + Math.round(Number(row.signedMinorUnits) * (row.currency === 'CAD' ? 1 : 0.19)), 0));
  }
  expect(oracle.totalCents).toBe(oracle.ledgers[0].totalCents);
});

it.each([
  { ...options, seed: '../private' }, { ...options, seed: 'foo\n' },
  { ...options, rows: 3002 }, { ...options, rows: NaN },
])('refuses malformed fixture options %j', input => {
  expect(() => createFixture(input)).toThrow();
});

it('rejects changed money, stale revisions, duplicate IDs and injected provider destinations without contaminating reruns', () => {
  const first = createFixture(options);
  for (const mutate of [
    (f: typeof first) => f.oracle.totalCents++,
    (f: typeof first) => f.transactions[0].revision--,
    (f: typeof first) => f.transactions[1].id = f.transactions[0].id,
    (f: typeof first) => f.transactions[3].signedMinorUnits = '0',
    (f: typeof first) => Object.assign(f.providers, { url: 'https://example.invalid' }),
  ]) {
    const dirty = structuredClone(first);
    mutate(dirty);
    expect(() => validateFixture(dirty)).toThrow();
  }
  first.transactions[0].merchant = 'dirty';
  const replay = createFixture(options);
  expect(replay.storageId).not.toBe(first.storageId);
  expect(replay.transactions[0].merchant).not.toBe('dirty');
  expect(validateFixture(replay)).toBe(true);
});
