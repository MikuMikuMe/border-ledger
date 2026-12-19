import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const window = { from: '2026-03-01', to: '2026-03-09', reportingCurrency: 'CAD', includeProvisional: true };
const sunday = '2026-03-08';
const monday = '2026-03-09';

function payment(db, { id, rateDate, sourceAmountMinor, currency, kind = 'expense', status = 'confirmed', source = 'statement' }) {
  return db.prepare(`INSERT INTO transactions
    (id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    VALUES (?,'owner-account',?,'Synthetic',?,?,'Food',?,?,?,?)`).bind(id, rateDate, Number(sourceAmountMinor), currency, kind, status, source, id);
}

async function seed(db, fixture) {
  const [cad, purchase] = fixture.transactions;
  await db.batch([
    db.prepare("UPDATE accounts SET name='Everyday'"),
    db.prepare("INSERT INTO account_currencies(account_id,currency) VALUES ('owner-account','CNY')"),
    payment(db, cad),
    payment(db, purchase),
    payment(db, { ...purchase, id: 'alert', status: 'provisional', source: 'alert' }),
    db.prepare(`INSERT INTO source_profiles(id,provider,source_kind,display_name,parser_version,status)
      VALUES ('profile','synthetic','credit_alert','Synthetic','test','approved')`),
    db.prepare(`INSERT INTO alert_events(id,event_id,observation_id,source_profile_id,parser_version,captured_at,
      event_time_basis,event_type,direction,account_id,payload_digest)
      VALUES ('event','event','obs','profile','test',?,'notification_posted','purchase_notice','outflow','owner-account','digest')`)
      .bind(fixture.clock),
    db.prepare(`INSERT INTO alert_projections(id,event_id,transaction_id,state) VALUES ('projection','event','alert','superseded')`),
  ]);
}

function rates(date) {
  return Response.json([
    { date, base: 'EUR', quote: 'CAD', rate: 1.9 },
    { date, base: 'EUR', quote: 'CNY', rate: 10 },
  ]);
}

async function scenario(context, probe) {
  const { fixture, output } = context;
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  let store;
  const evidence = { checks: [], reports: {}, providerRequests: [], cleaned: false };
  function check(name, actual, expected) {
    evidence.checks.push({ name, actual, expected });
    context.check(name, actual, expected);
  }
  try {
    const { currentMigrationNames, createD1Fixture } = await vite.ssrLoadModule('/tests/helpers/d1.ts');
    const { seedTenants, OWNER_LEDGER, SECOND_LEDGER } = await vite.ssrLoadModule('/tests/helpers/tenants.ts');
    const { readLedgerReport } = await vite.ssrLoadModule('/worker/ledger-reports.ts');
    const { canCompareReportScopes } = await vite.ssrLoadModule('/shared/report-evidence.ts');
    store = await createD1Fixture(currentMigrationNames);
    const { db } = store;
    await seedTenants(db);
    await seed(db, fixture);
    const available = new Set();
    const fetcher = async url => {
      const date = new URL(url).searchParams.get('date');
      evidence.providerRequests.push(date);
      if (!available.has(date)) throw Error('Synthetic outage');
      return rates(date === sunday ? '2026-03-06' : date);
    };
    async function read(name, query = {}, owner = OWNER_LEDGER) {
      const report = await readLedgerReport(db, owner, { ...window, ...query }, { fetcher, now: () => new Date(fixture.clock) });
      evidence.reports[name] = report;
      return report;
    }
    await probe({ db, fixture, check, read, available, calls: evidence.providerRequests, canCompareReportScopes, SECOND_LEDGER });
  } finally {
    try {
      await store?.dispose();
      evidence.cleaned = Boolean(store);
    } finally {
      await vite.close();
      writeFileSync(join(output, 'report-evidence.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
    }
  }
}

export async function happy(context) {
  await scenario(context, async ({ db, fixture, check, read, available, calls, SECOND_LEDGER }) => {
    available.add(sunday);
    const golden = await read('golden');
    check('converted purchase total', golden.convertedTotals.confirmedMinorUnits, 11672);
    check('superseded alert counted zero times', golden.rows.map(row => row.id), ['pulse-0', 'pulse-1']);
    const purchase = golden.rows[1];
    check('weekend purchase lock and effective dates', [purchase.requestedDate, purchase.effectiveDate], [sunday, '2026-03-06']);
    check('amount source conversion and revision', [purchase.sourceMinorUnits, purchase.convertedMinorUnits, purchase.revision], [-8800, 1672, 0]);
    check('verified snapshot digest', /^[a-f0-9]{64}$/.test(purchase.snapshotDigest), true);
    const refund = fixture.transactions[2];
    await payment(db, { ...refund, rateDate: monday }).run();
    available.add(monday);
    const refunded = await read('refund');
    check('net after refund', refunded.convertedTotals.confirmedMinorUnits, 11482);
    check('signed refund day', refunded.convertedDailyTotals.map(day => day.confirmedMinorUnits), [11672, -190]);
    check('changed data revision', refunded.scope.revision !== golden.scope.revision, true);
    available.clear();
    const replay = await read('offline');
    check('offline evidence and revision', [replay.rows, replay.scope], [refunded.rows, refunded.scope]);
    check('one provider request per foreign lock', calls, [sunday, monday]);
    const originals = await read('original', { reportingCurrency: null });
    check('original units remain separate', originals.currencyTotals.map(t => [t.currency, t.confirmedMinorUnits]), [['CAD', 10000], ['CNY', 7800]]);
    const second = await read('secondOwner', { from: '2026-10-01', to: '2026-10-31' }, SECOND_LEDGER);
    check('same account label isolated by owner', second.rows.map(row => row.id), ['second-tx-1', 'second-tx-2']);
  });
}

export async function failure(context) {
  await scenario(context, async ({ db, read, check, available, calls, canCompareReportScopes }) => {
    const partial = await read('cadOnly');
    check('covered CAD subtotal', [partial.scope.coverage, partial.convertedTotals.confirmedMinorUnits], ['partial', 10000]);
    check('pending CNY amount retained', [partial.rows[1].sourceMinorUnits, partial.rows[1].convertedMinorUnits], [-8800, null]);
    await payment(db, { id: 'second-purchase', rateDate: monday, sourceAmountMinor: -1000, currency: 'CNY' }).run();
    const query = { currency: 'CNY' };
    const absent = await read('noRates', query);
    check('no coverage preserves both originals', [absent.scope.coverage, absent.rows.map(row => row.sourceMinorUnits)], ['unavailable', [-8800, -1000]]);
    // Snapshots are immutable. Restore the first lock alone to produce the mixed state.
    available.add(sunday);
    const mixed = await read('oneRate', query);
    check('unresolved row alone', mixed.rows.filter(row => row.convertedMinorUnits === null).map(row => [row.id, row.requestedDate, row.reason]),
      [['second-purchase', monday, 'snapshot_unavailable']]);
    check('partial foreign subtotal', [mixed.scope.coverage, mixed.convertedTotals.confirmedMinorUnits], ['partial', 1672]);
    available.add(monday);
    const complete = await read('restored', query);
    check('complete after retry', [complete.scope.coverage, complete.convertedTotals.confirmedMinorUnits], ['complete', 1862]);
    check('partial and unavailable suppress comparisons', [canCompareReportScopes(mixed.scope, complete.scope),
      canCompareReportScopes(complete.scope, absent.scope)], [false, false]);
    const requests = calls.length;
    for (const attempt of [1, 2]) {
      const retry = await read('retry' + attempt, query);
      check('stable retry ' + attempt, [retry.scope.revision, retry.convertedTotals.confirmedCount, retry.convertedTotals.confirmedMinorUnits],
        [complete.scope.revision, 2, 1862]);
    }
    check('retries used only stored locks', calls.length, requests);
    const recovered = await read('recoveredGolden', { to: sunday });
    check('covered CAD and restored CNY', recovered.convertedTotals.confirmedMinorUnits, 11672);
  });
}
