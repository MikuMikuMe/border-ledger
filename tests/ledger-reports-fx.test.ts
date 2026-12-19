import { OWNER_LEDGER, SECOND_LEDGER, seedTenants, tenantOwner } from './helpers/tenants';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeFxSnapshotDigest, FxSnapshotIntegrityError, readLedgerReport, readRequestedReport } from '../worker/ledger-reports';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import type { D1Database } from '../worker/db-types';
import { LedgerAccessError } from '../worker/tenant-context';
import { readOwnerLedgerSnapshot } from '../worker/owner-ledger-snapshot';
import { canCompareReportScopes } from '../shared/report-evidence';

const fixtures: Array<{ close(): void }> = [];
const NOW = new Date('2026-10-14T12:00:00.000Z');

afterEach(() => {
  while (fixtures.length > 0) fixtures.pop()!.close();
});

function fixture() {
  const value = createSqliteD1Fixture();
  fixtures.push(value);
  return value;
}

async function account(db: D1Database, id: string, institution: string, currencies: string[]) {
  await db.prepare(`INSERT INTO accounts (id, name, institution, currency, kind, status)
    VALUES (?, ?, ?, ?, 'chequing', 'connected')`).bind(id, id, institution, currencies[0]).run();
  for (const currency of currencies.slice(1)) {
    await db.prepare('INSERT INTO account_currencies (account_id, currency) VALUES (?, ?)').bind(id, currency).run();
  }
}

async function transaction(db: D1Database, input: {
  id: string;
  accountId: string;
  date?: string;
  amountMinor?: number;
  currency?: string;
  kind?: 'expense' | 'refund' | 'fee';
  status?: 'confirmed' | 'provisional';
}) {
  await db.prepare(`INSERT INTO transactions
    (id, account_id, date, merchant, amount_minor, currency, category, kind, status, source, fingerprint)
    VALUES (?, ?, ?, ?, ?, ?, 'Other', ?, ?, 'statement', ?)`).bind(
    input.id,
    input.accountId,
    input.date ?? '2026-10-10',
    input.id,
    input.amountMinor ?? -100,
    input.currency ?? 'USD',
    input.kind ?? 'expense',
    input.status ?? 'confirmed',
    `${input.id}-fingerprint`,
  ).run();
}

async function snapshot(db: D1Database, input: {
  requestedDate?: string;
  effectiveDate?: string;
  rates?: Record<string, string>;
  contentDigest?: string;
}) {
  const requestedDate = input.requestedDate ?? '2026-10-10';
  const effectiveDate = input.effectiveDate ?? requestedDate;
  const ratesJson = JSON.stringify(input.rates ?? { USD: '2', CNY: '4', CAD: '1.5' });
  const contentDigest = input.contentDigest ?? await computeFxSnapshotDigest(effectiveDate, ratesJson);
  await db.prepare(`INSERT INTO fx_rate_snapshots
    (requested_date, effective_date, provider, rates_json, content_digest, fetched_at)
    VALUES (?, ?, 'frankfurter', ?, ?, ?)`).bind(
    requestedDate,
    effectiveDate,
    ratesJson,
    contentDigest,
    NOW.toISOString(),
  ).run();
}

describe('FX ledger report aggregation', () => {
  it('reads all legacy source aggregates together even if an import commits immediately after the read', async () => {
    const { db } = fixture();
    await seedTenants(db);
    let reads = 0;
    const watched: D1Database = {
      batch: db.batch.bind(db),
      prepare(sql) {
        const statement = db.prepare(sql);
        const all = statement.all.bind(statement);
        statement.all = async <T>() => {
          const result = await all<T>();
          if (++reads === 1) {
            await db.prepare("UPDATE transactions SET status='needs_review',source='statement' WHERE id='owner-tx-1'").run();
          }
          return result;
        };
        return statement;
      },
    };
    const report = await readRequestedReport(watched, tenantOwner(OWNER_LEDGER), {});
    expect(report).toMatchObject({
      currencyTotals: [{ currency: 'CAD', confirmedMinorUnits: 200, confirmedCount: 2 }],
      dailyTotals: [{ date: '2026-10-24', currency: 'CAD', confirmedMinorUnits: 200 }],
      reviewCount: 0, excludedCount: 0, sourceCoverage: { manual: 2 },
    });
    expect(reads).toBe(1);
    expect(await readRequestedReport(db, OWNER_LEDGER, {})).toMatchObject({
      dailyTotals: [{ confirmedMinorUnits: 100 }], reviewCount: 1, sourceCoverage: { manual: 1, statement: 1 },
    });
  });

  it('keeps converted legacy summaries scoped and discards edits or revoked access during FX lookup', async () => {
    const { db } = fixture();
    await seedTenants(db);
    const owner = tenantOwner(OWNER_LEDGER);
    const read = (sql: string) => readRequestedReport(db, owner, { reportingCurrency: 'CNY' }, {
      fetcher: async () => { await db.prepare(sql).run(); throw Error('offline'); },
    });
    await expect(read("UPDATE transactions SET amount_minor=-850 WHERE id='owner-tx-2'")).rejects.toThrow(/changed/i);
    await expect(read("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE ledger_id='personal'"))
      .rejects.toBeInstanceOf(LedgerAccessError);
  });

  it('identifies only the unresolved CNY payment when two lock dates differ', async () => {
    const { db } = fixture();
    await account(db, 'foreign', 'Synthetic bank', ['CNY']);
    await transaction(db, { id: 'covered', accountId: 'foreign', currency: 'CNY', amountMinor: -8800 });
    await transaction(db, { id: 'pending', accountId: 'foreign', currency: 'CNY', date: '2026-10-11' });
    await snapshot(db, { effectiveDate: '2026-10-09', rates: { CAD: '1.9', CNY: '10' } });
    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, {
      fetcher: async () => { throw Error('offline'); },
    });

    expect(report.rows).toMatchObject([
      { id: 'covered', requestedDate: '2026-10-10', effectiveDate: '2026-10-09', convertedMinorUnits: 1672, reason: 'converted' },
      { id: 'pending', requestedDate: '2026-10-11', effectiveDate: null, convertedMinorUnits: null, reason: 'snapshot_unavailable' },
    ]);
    expect(report.scope).toMatchObject({ coverage: 'partial', reportingCurrency: 'CAD', accountIds: ['foreign'] });
    expect(canCompareReportScopes(report.scope, report.scope)).toBe(false);
  });

  it('pins immutable effective evidence to this owner, ledger, lens and data revision', async () => {
    const { db } = fixture();
    await seedTenants(db);
    const owner = tenantOwner(OWNER_LEDGER);
    const input = { from: '2026-10-01', to: '2026-10-31', timeZone: 'UTC', category: 'Food', currency: 'CAD' };
    const report = await readLedgerReport(db, owner, input);
    expect(report.scope).toEqual({
      ownerId: 'owner', ledgerId: 'personal', accountIds: ['owner-account'], from: '2026-10-01', to: '2026-10-31',
      timeZone: 'UTC', timeBasis: 'accounting_date', lens: 'confirmed', transferPolicy: 'exclude',
      filters: { category: 'Food', currency: 'CAD' }, reportingCurrency: null, coverage: 'original', revision: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(report.rows.map(row => row.id)).toEqual(['owner-tx-1', 'owner-tx-2']);
    expect(report.rows[0]).toMatchObject({
      id: 'owner-tx-1', sourceMinorUnits: -100, spendingMinorUnits: 100, currency: 'CAD', accountId: 'owner-account',
      convertedMinorUnits: null, reason: 'original', revision: 0, annotationRevision: 0, snapshotDigest: null,
    });
    for (const part of [report.scope, report.scope.accountIds, report.scope.filters, report.rows, report.rows[0]]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,amount_minor) VALUES ('personal','owner-tx-1',1,-230)").run();
    const edited = await readLedgerReport(db, owner, input);
    expect(edited.scope.revision).not.toBe(report.scope.revision);
    expect(canCompareReportScopes(report.scope, edited.scope)).toBe(false);
    expect(canCompareReportScopes(edited.scope, { ...edited.scope, from: '2026-09-01', to: '2026-09-30', revision: report.scope.revision })).toBe(true);
    expect(edited.rows[0]).toMatchObject({ revision: 1, spendingMinorUnits: 230 });
    expect((await readLedgerReport(db, SECOND_LEDGER)).rows.map(row => row.id)).toEqual(['second-tx-1', 'second-tx-2']);
  });

  it('keeps an in-flight owner snapshot bound to the original credential', async () => {
    const { db } = fixture();
    await seedTenants(db);
    const context = tenantOwner(OWNER_LEDGER);
    const pending = readOwnerLedgerSnapshot(db, context);
    Object.assign(context, tenantOwner(SECOND_LEDGER));
    const snapshot = await pending;
    expect(snapshot.report.ledgerId).toBe('personal');
    expect(snapshot.transactions.map(row => row.id).sort()).toEqual(['owner-tx-1', 'owner-tx-2']);
    expect(snapshot.report).not.toHaveProperty('rows');
  });

  it('denies mismatched ledgers and expired authority before returning row evidence', async () => {
    const { db } = fixture();
    await seedTenants(db);
    const wrongLedger = { ...OWNER_LEDGER, ledgerId: SECOND_LEDGER.ledgerId };
    await expect(readLedgerReport(db, wrongLedger)).rejects.toBeInstanceOf(LedgerAccessError);
    const owner = tenantOwner(OWNER_LEDGER);
    await db.prepare("UPDATE owner_session_families SET access_expires_at='2000-01-01T00:00:00Z'").run();
    await expect(readLedgerReport(db, owner)).rejects.toBeInstanceOf(LedgerAccessError);
  });

  it('discards a pending conversion if its underlying transaction changes or access is revoked', async () => {
    const { db } = fixture();
    await seedTenants(db);
    const owner = tenantOwner(OWNER_LEDGER);
    const duringRateFetch = (sql: string) => readLedgerReport(db, owner, { reportingCurrency: 'CNY' }, {
      fetcher: async () => { await db.prepare(sql).run(); throw Error('offline'); },
    });
    await expect(duringRateFetch("UPDATE transactions SET amount_minor=-850 WHERE id='owner-tx-2'")).rejects.toThrow(/changed/i);
    await db.prepare("UPDATE transactions SET status='needs_review' WHERE id='owner-tx-2'").run();
    await expect(duringRateFetch("UPDATE transactions SET status='confirmed',kind='transfer' WHERE id='owner-tx-2'"))
      .rejects.toThrow(/changed/i);
    await expect(duringRateFetch("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE ledger_id='personal'"))
      .rejects.toBeInstanceOf(LedgerAccessError);
  });

  it('rejects a signed observation later than the requested lock date', async () => {
    const { db } = fixture();
    await account(db, 'future', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'future-usd', accountId: 'future' });
    await snapshot(db, { effectiveDate: '2026-10-11' });
    await expect(readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' })).rejects.toBeInstanceOf(FxSnapshotIntegrityError);
  });

  it('keeps source totals and adds exact complete CAD totals plus the narrow BOC band', async () => {
    const { db } = fixture();
    await account(db, 'regular', 'Synthetic bank', ['USD', 'CNY', 'EUR']);
    await account(db, 'boc', 'Bank of China (Canada)', ['USD', 'CNY']);
    await account(db, 'generic-china', 'China Construction Bank', ['USD']);
    await Promise.all([
      transaction(db, { id: 'regular-usd', accountId: 'regular' }),
      transaction(db, { id: 'regular-cny', accountId: 'regular', currency: 'CNY' }),
      transaction(db, { id: 'regular-eur', accountId: 'regular', currency: 'EUR' }),
      transaction(db, { id: 'boc-usd', accountId: 'boc' }),
      transaction(db, { id: 'boc-refund', accountId: 'boc', amountMinor: -50, kind: 'refund' }),
      transaction(db, { id: 'boc-cny', accountId: 'boc', currency: 'CNY' }),
      transaction(db, { id: 'boc-provisional', accountId: 'boc', amountMinor: -200, status: 'provisional' }),
      transaction(db, { id: 'generic-china-usd', accountId: 'generic-china' }),
    ]);
    await snapshot(db, { effectiveDate: '2026-10-09' });

    const confirmedOnly = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW });
    expect(confirmedOnly.currencyTotals).toEqual([
      { currency: 'CNY', confirmedMinorUnits: 200, provisionalMinorUnits: 0, confirmedCount: 2, provisionalCount: 0 },
      { currency: 'EUR', confirmedMinorUnits: 100, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
      { currency: 'USD', confirmedMinorUnits: 250, provisionalMinorUnits: 0, confirmedCount: 4, provisionalCount: 0 },
    ]);
    expect(confirmedOnly.reportingCurrency).toBe('CAD');
    expect(confirmedOnly.convertedTotals).toEqual({
      confirmedMinorUnits: 413,
      provisionalMinorUnits: 0,
      confirmedCount: 7,
      provisionalCount: 0,
    });
    expect(confirmedOnly.convertedDailyTotals).toEqual([
      { date: '2026-10-10', confirmedMinorUnits: 413, provisionalMinorUnits: 0 },
    ]);
    expect(confirmedOnly.fx).toEqual({
      provider: 'frankfurter',
      complete: true,
      unavailableSourceCurrencies: [],
      lockedDateCount: 1,
      observedDateRange: { earliest: '2026-10-09', latest: '2026-10-09' },
      chineseBankBand: {
        eligible: true,
        currency: 'CAD',
        baseMinorUnits: 37,
        lowerMinorUnits: 36,
        upperMinorUnits: 38,
        percentageBasisPoints: 150,
      },
    });

    const withProvisional = await readLedgerReport(db, OWNER_LEDGER, {
      reportingCurrency: 'CAD',
      includeProvisional: true,
    }, { now: () => NOW });
    expect(withProvisional.convertedTotals).toEqual({
      confirmedMinorUnits: 413,
      provisionalMinorUnits: 150,
      confirmedCount: 7,
      provisionalCount: 1,
    });
    expect(withProvisional.fx.chineseBankBand).toMatchObject({
      baseMinorUnits: 187,
      lowerMinorUnits: 184,
      upperMinorUnits: 190,
    });
  });

  it('returns partial converted totals, unavailable codes, and no misleading incomplete BOC band', async () => {
    const { db } = fixture();
    await account(db, 'partial-regular', 'Synthetic bank', ['EUR']);
    await account(db, 'partial-boc', 'boc branch', ['USD']);
    await transaction(db, { id: 'partial-eur', accountId: 'partial-regular', currency: 'EUR' });
    await transaction(db, { id: 'partial-boc-usd', accountId: 'partial-boc' });
    await snapshot(db, { rates: { CAD: '1.5' } });

    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW });

    expect(report.currencyTotals).toEqual([
      { currency: 'EUR', confirmedMinorUnits: 100, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
      { currency: 'USD', confirmedMinorUnits: 100, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 },
    ]);
    expect(report.convertedTotals).toEqual({ confirmedMinorUnits: 150, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 });
    expect(report.rows.find(row => row.id === 'partial-boc-usd')).toMatchObject({
      reason: 'rate_unavailable', convertedMinorUnits: null, effectiveDate: '2026-10-10', snapshotDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(report.fx).toMatchObject({
      complete: false,
      unavailableSourceCurrencies: ['USD'],
      lockedDateCount: 1,
      chineseBankBand: null,
    });
  });

  it('degrades a provider outage to usable source totals and retries the missing snapshot later', async () => {
    const { db } = fixture();
    await account(db, 'outage', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'outage-usd', accountId: 'outage' });
    const fetcher = vi.fn(async () => { throw new Error('provider unavailable'); });

    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { fetcher, now: () => NOW });

    expect(report.currencyTotals[0]).toMatchObject({ currency: 'USD', confirmedMinorUnits: 100, confirmedCount: 1 });
    expect(report.convertedTotals).toEqual({ confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 0, provisionalCount: 0 });
    expect(report.fx).toEqual({
      provider: 'frankfurter',
      complete: false,
      unavailableSourceCurrencies: ['USD'],
      lockedDateCount: 1,
      observedDateRange: { earliest: null, latest: null },
      chineseBankBand: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(db.prepare('SELECT COUNT(*) AS count FROM fx_rate_snapshots').first<{ count: number }>()).resolves.toEqual({ count: 0 });
  });

  it('converts source and target identity exactly without fetching or becoming incomplete', async () => {
    const { db } = fixture();
    await account(db, 'identity', 'Synthetic bank', ['CAD']);
    await transaction(db, { id: 'identity-cad', accountId: 'identity', currency: 'CAD', amountMinor: -123 });
    const fetcher = vi.fn(async () => { throw new Error('provider unavailable'); });

    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { fetcher, now: () => NOW });

    expect(fetcher).not.toHaveBeenCalled();
    expect(report.convertedTotals).toEqual({ confirmedMinorUnits: 123, provisionalMinorUnits: 0, confirmedCount: 1, provisionalCount: 0 });
    expect(report.convertedDailyTotals).toEqual([{ date: '2026-10-10', confirmedMinorUnits: 123, provisionalMinorUnits: 0 }]);
    expect(report.fx).toMatchObject({
      complete: true,
      unavailableSourceCurrencies: [],
      lockedDateCount: 1,
      observedDateRange: { earliest: null, latest: null },
    });
  });

  it('locks the first fetched observation and ignores a later changed provider response', async () => {
    const { db } = fixture();
    await account(db, 'immutable', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'immutable-usd', accountId: 'immutable' });
    const firstFetch = vi.fn(async () => new Response(JSON.stringify([
      { date: '2026-10-09', base: 'EUR', quote: 'USD', rate: 2 },
      { date: '2026-10-09', base: 'EUR', quote: 'CAD', rate: 1.5 },
    ]), { status: 200, headers: { 'content-type': 'application/json' } }));

    const first = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { fetcher: firstFetch, now: () => NOW });
    const changedFetch = vi.fn(async () => new Response(JSON.stringify([
      { date: '2026-10-10', base: 'EUR', quote: 'USD', rate: 1 },
      { date: '2026-10-10', base: 'EUR', quote: 'CAD', rate: 2 },
    ]), { status: 200 }));
    const second = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { fetcher: changedFetch, now: () => NOW });

    expect(first.convertedTotals?.confirmedMinorUnits).toBe(75);
    expect(second.convertedTotals).toEqual(first.convertedTotals);
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(changedFetch).not.toHaveBeenCalled();
  });

  it('uses the immutable FX lock date when the accounting date changes', async () => {
    const { db } = fixture();
    await account(db, 'locked-date', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'locked-date-usd', accountId: 'locked-date', date: '2026-10-10' });
    await db.prepare('UPDATE transactions SET date = ? WHERE id = ?').bind('2026-10-11', 'locked-date-usd').run();
    await snapshot(db, { requestedDate: '2026-10-10', rates: { USD: '2', CAD: '1.5' } });
    await snapshot(db, { requestedDate: '2026-10-11', rates: { USD: '2', CAD: '2' } });

    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW });

    expect(report.convertedTotals?.confirmedMinorUnits).toBe(75);
    expect(report.convertedDailyTotals).toEqual([{ date: '2026-10-11', confirmedMinorUnits: 75, provisionalMinorUnits: 0 }]);
    expect(report.rows[0]).toMatchObject({ date: '2026-10-11', requestedDate: '2026-10-10', effectiveDate: '2026-10-10' });
    expect(report.fx).toMatchObject({ lockedDateCount: 1, observedDateRange: { earliest: '2026-10-10', latest: '2026-10-10' } });
  });

  it('rejects a stored snapshot whose content digest does not match its canonical payload', async () => {
    const { db } = fixture();
    await account(db, 'tampered', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'tampered-usd', accountId: 'tampered' });
    await snapshot(db, { contentDigest: '0'.repeat(64) });

    await expect(readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW }))
      .rejects.toBeInstanceOf(FxSnapshotIntegrityError);
  });

  it('fails safely when individually safe monetary rows exceed the safe aggregate range', async () => {
    const { db } = fixture();
    await account(db, 'overflow', 'Synthetic bank', ['USD']);
    await transaction(db, { id: 'overflow-max', accountId: 'overflow', amountMinor: -Number.MAX_SAFE_INTEGER });
    await transaction(db, { id: 'overflow-one', accountId: 'overflow', amountMinor: -1 });
    await snapshot(db, { rates: { USD: '1', CAD: '1' } });

    await expect(readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW }))
      .rejects.toThrow(/safe integer range|too large to be represented/i);
  });

  it('aggregates every matching row beyond the 500-row Activity page', async () => {
    const { db } = fixture();
    await account(db, 'full-window', 'Synthetic bank', ['USD']);
    await db.prepare(`WITH RECURSIVE numbers(value) AS (
        SELECT 1 UNION ALL SELECT value + 1 FROM numbers WHERE value < 501
      )
      INSERT INTO transactions
        (id, account_id, date, merchant, amount_minor, currency, category, kind, status, source, fingerprint)
      SELECT 'full-window-' || value, 'full-window', '2026-10-10', 'Row ' || value, -1, 'USD', 'Other', 'expense', 'confirmed', 'statement', 'full-window-fp-' || value
      FROM numbers`).run();
    await snapshot(db, { rates: { USD: '1', CAD: '1' } });

    const report = await readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'CAD' }, { now: () => NOW });

    expect(report.currencyTotals).toEqual([
      { currency: 'USD', confirmedMinorUnits: 501, provisionalMinorUnits: 0, confirmedCount: 501, provisionalCount: 0 },
    ]);
    expect(report.convertedTotals).toEqual({ confirmedMinorUnits: 501, provisionalMinorUnits: 0, confirmedCount: 501, provisionalCount: 0 });
  });

  it('keeps omitted reporting currency source-only and rejects unregistered source and target codes', async () => {
    const { db } = fixture();
    const report = await readLedgerReport(db, OWNER_LEDGER, {}, { now: () => NOW });
    expect(report).toMatchObject({
      reportingCurrency: null,
      convertedTotals: null,
      convertedDailyTotals: [],
      fx: {
        provider: 'frankfurter',
        complete: true,
        unavailableSourceCurrencies: [],
        lockedDateCount: 0,
        observedDateRange: { earliest: null, latest: null },
        chineseBankBand: null,
      },
    });
    await expect(readLedgerReport(db, OWNER_LEDGER, { currency: 'XYZ' })).rejects.toThrow('The report currency is not valid.');
    await expect(readLedgerReport(db, OWNER_LEDGER, { reportingCurrency: 'XYZ' })).rejects.toThrow('The reporting currency is not valid.');
  });
});
