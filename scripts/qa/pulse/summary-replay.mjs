// node scripts/qa/pulse/summary-replay.mjs <prior worker/ledger-reports.ts>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';

const file = 'worker/ledger-reports.ts';
const before = readFileSync(process.argv[2], 'utf8');
const after = readFileSync(file, 'utf8');
const hash = data => createHash('sha256').update(data).digest('hex');
const emit = data => console.log(JSON.stringify(data));
const now = () => new Date('2026-10-15T12:00:00Z');
const trials = 60;
assert.notEqual(hash(before), hash(after), 'identical report revisions');
globalThis.fetch = () => assert.fail('unexpected network request');

async function seed(db, size, stress) {
  await db.prepare(`INSERT INTO accounts (id,name,institution,currency,kind,status)
    VALUES ('profile','Profile','Synthetic','CNY','chequing','import_only')`).run();
  if (stress) {
    await db.prepare(`WITH RECURSIVE tree(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM tree WHERE n<8)
      INSERT INTO category_layout (ledger_id, name, name_key, parent)
      SELECT 'personal', 'Level '||n, 'level '||n, CASE WHEN n>1 THEN 'Level '||(n-1) END FROM tree`).run();
  }
  const [merchant, category] = stress ? ['Montréal 杂货店 '.repeat(8), 'Level 8'] : ['Synthetic', 'Other'];
  await db.prepare(`WITH RECURSIVE numbers(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM numbers WHERE i<?)
    INSERT INTO transactions (id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    SELECT 'case-'||i,'profile',date('2026-01-01','+'||(i%180)||' days'),?,-100,'CNY',?,'expense','confirmed','manual','case-'||i FROM numbers`)
    .bind(size, merchant, category).run();
}

function traceAggregates(db, trace) {
  return {
    batch: db.batch.bind(db),
    prepare(sql) {
      const statement = db.prepare(sql);
      if (/GROUP BY|COUNT\(\*\)/i.test(sql) && sql.includes('effective_transactions')) {
        for (const method of ['all', 'first']) {
          const execute = statement[method].bind(statement);
          statement[method] = async (...args) => {
            const start = performance.now();
            const result = await execute(...args);
            trace.sqlMs += performance.now() - start;
            trace.reads++;
            return result;
          };
        }
      }
      return statement;
    },
  };
}

async function sample({ db, read }, { size, mode }, cold) {
  let calls = 0;
  const fetcher = async url => {
    calls++;
    const date = new URL(url).searchParams.get('date');
    if (mode !== 'locked' && date === '2026-01-02') {
      if (mode === 'slow') await delay(20);
      throw Error('synthetic outage');
    }
    return Response.json([{ date, base: 'EUR', quote: 'CNY', rate: 10 }, { date, base: 'EUR', quote: 'CAD', rate: 1.9 }]);
  };
  const trace = { reads: 0, sqlMs: 0 };
  const measured = traceAggregates(db, trace);
  const cpu = process.cpuUsage();
  const start = performance.now();
  const result = await read(measured, { userId: 'owner', ledgerId: 'personal' }, { reportingCurrency: 'CAD' }, { now, fetcher });
  const ms = performance.now() - start;
  const { user, system } = process.cpuUsage(cpu);
  checkSummary(result, { size, mode, calls, cold });
  const json = JSON.stringify(result);
  return { ms, ...trace, cpuMs: (user + system) / 1000, calls, sha256: hash(json), bytes: Buffer.byteLength(json), cadCents: result.convertedTotals.confirmedMinorUnits };
}

function checkSummary(result, { size, mode, calls, cold }) {
  const dates = Math.min(size, 180);
  const missing = mode === 'locked' ? 0 : Math.ceil(size / 180);
  assert.equal(calls, cold ? dates : Number(missing > 0));
  assert.equal(result.fx.lockedDateCount, dates);
  assert.equal(result.fx.complete, missing === 0);
  assert.equal(result.convertedTotals.confirmedMinorUnits, (size - missing) * 19);
  assert.equal(result.convertedTotals.confirmedCount, size - missing);
  assert.equal(result.currencyTotals[0].confirmedMinorUnits, size * 100);
  assert.equal('scope' in result, false);
  assert.equal('rows' in result, false);
}

function stats(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { p50: percentile(0.5), p95: percentile(0.95), worst: sorted.at(-1) };
}

async function runPair(builds, scenario, trial) {
  const pair = [];
  const order = trial % 2 ? [1, 0] : [0, 1];
  for (const side of order) {
    pair[side] = await sample(builds[side], scenario, trial === 0);
    if (trial) builds[side].times.push(pair[side].ms);
  }
  emit({ ...scenario, trial, cold: !trial, first: order[0] ? 'after' : 'before', before: pair[0], after: pair[1] });
  assert.equal(pair[0].sha256, pair[1].sha256, 'summary changed');
  assert.equal(pair[0].reads, 5, 'unexpected baseline aggregate read count');
  assert.equal(pair[1].reads, 1, 'aggregate reads did not collapse to one');
}

async function compare(fixture, readers, scenario) {
  const builds = readers.map(read => ({ ...fixture(), read, times: [] }));
  let paired = 0;
  try {
    for (const { db } of builds) await seed(db, scenario.size, scenario.stress);
    await runPair(builds, scenario, 0);
    while (paired < trials) {
      await runPair(builds, scenario, paired + 1);
      paired++;
    }
    const [a, b] = builds.map(build => stats(build.times));
    const comparison = metric => ({ deltaMs: b[metric] - a[metric], ratio: a[metric] / b[metric] });
    emit({ ...scenario, pairs: trials, before: a, after: b, p50: comparison('p50'), p95: comparison('p95'), errors: 0, unmatched: 0 });
  } catch (error) {
    emit({ ...scenario, paired, errors: 1, remaining: trials - paired, reason: error.message });
    throw error;
  } finally {
    for (const build of builds) build.close();
  }
}

let loadedBefore = false;
const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  plugins: [{ name: 'prior-summary', enforce: 'pre', load(id) {
    if (id.endsWith('/' + file + '?before')) {
      loadedBefore = true;
      return before;
    }
  } }],
});
try {
  const { createSqliteD1Fixture } = await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const readers = await Promise.all(['?before', ''].map(async suffix =>
    (await vite.ssrLoadModule('/' + file + suffix)).readRequestedReport));
  assert.ok(loadedBefore, 'baseline module was not loaded');
  assert.notEqual(readers[0], readers[1], 'reader was reused');
  emit({ node: process.version, sqlite: process.versions.sqlite, before: hash(before), after: hash(after),
    schema: hash(readFileSync('worker/schema.sql')), now: now(), trials });
  for (const mode of ['locked', 'offline', 'slow']) {
    for (const size of [50, 500, 3001]) await compare(createSqliteD1Fixture, readers, { size, mode, stress: false });
    await compare(createSqliteD1Fixture, readers, { size: 3001, mode, stress: true });
  }
} finally {
  await vite.close();
}
