import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

function snapshot(chart) {
  if (!chart) return null;
  const { scope, totalMinor, lanes } = chart;
  return { scope, totalMinor, lanes: lanes.map(({ currency, points, coveredMinor }) => ({ currency, points, coveredMinor })) };
}

async function replay(context, probe) {
  const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  const records = { checks: [], vectors: {}, closed: false };
  const check = (name, actual, expected) => {
    records.checks.push({ name, actual, expected });
    context.check(name, actual, expected);
  };
  try {
    const web = await vite.ssrLoadModule('/src/workspace-report-chart.ts');
    const mobile = await vite.ssrLoadModule('/mobile/src/features/finance/spendingGroups.ts');
    const data = await vite.ssrLoadModule('/tests/fixtures/pulse-chart.ts');
    const { getReportWindows } = await vite.ssrLoadModule('/src/domain/reporting.ts');
    async function pair(name, payload, selection = payload.scope) {
      const webChart = await web.readWebChart(async () => structuredClone(payload), selection);
      const mobileChart = await mobile.readMobileChart({
        readReportEvidence: async () => JSON.stringify({ report: payload }),
      }, selection);
      const result = { web: snapshot(webChart), mobile: snapshot(mobileChart) };
      records.vectors[name] = { payload, selection, ...result };
      check(name + ' client agreement', result.mobile, result.web);
      return [webChart, mobileChart];
    }
    await probe({ ...data, pair, check, clients: [web, mobile], getReportWindows });
  } finally {
    await vite.close();
    records.closed = true;
    writeFileSync(join(context.output, 'chart-vectors.json'), JSON.stringify(records, null, 2) + '\n', { flag: 'wx' });
  }
}

function changes(summary) {
  return summary.changes.map(({ name, deltaMinor, currentIds, previousIds }) => [name, deltaMinor, currentIds, previousIds]);
}

function checkComparison(check, client, current, previous) {
  const comparison = client.compareCharts(current, previous, 'month');
  check('CAD 120 and prompt', [comparison.currency, comparison.deltaMinor, comparison.canExplain], ['CAD', 12000, true]);
  check('category changes and offsets', changes(comparison.categories), [
    ['Travel', 16000, ['rail', 'return'], ['bus']], ['Taxi', -5000, [], ['cab']], ['Dining', 500, ['bar'], []],
  ]);
  const { remainderMinor, remainderCurrentIds, remainderPreviousIds } = comparison.categories;
  check('category remainder', [remainderMinor, remainderCurrentIds, remainderPreviousIds], [500, ['hotel'], ['room']]);
  check('merchant changes', changes(comparison.merchants), [
    ['rail', 17000, ['rail', 'return'], []], ['cab', -5000, [], ['cab']], ['hotel', 2000, ['hotel'], []],
  ]);
  check('merchant remainder', comparison.merchants.remainderMinor, -2000);
  const lane = current.lanes[0];
  check('empty accounting day', lane.select('2026-03-07').amountMinor, 0);
  const refund = lane.select('2026-03-09');
  check('refund and declining curve', [lane.select('2026-03-08').throughMinor, refund.amountMinor, refund.throughMinor], [20500, -1000, 19500]);
  check('selected evidence', refund.rows.map(row => row.id), ['return']);
}

function checkCalendar({ check, getReportWindows, clients }) {
  for (const [time, to, previous] of [
    ['2026-03-09T03:59:59Z', '2026-03-08', '2026-02-08'],
    ['2026-03-09T04:00:00Z', '2026-03-09', '2026-02-09'],
    ['2026-11-02T04:59:59Z', '2026-11-01', '2026-10-01'],
  ]) {
    const month = getReportWindows(new Date(time), 'America/Toronto')[2];
    for (const client of clients) {
      const prior = client.previousChartPeriod({ from: month.start, to: month.end }, 'month');
      check('Toronto DST month to date', [month.end, prior.to], [to, previous]);
    }
  }
}

export async function happy(context) {
  await replay(context, async data => {
    const { march, today, february, prior, purchase, report, pair, clients, check } = data;
    const current = await pair('current', report(march, today));
    const previous = await pair('previous', report(february, prior));
    clients.forEach((client, i) => checkComparison(check, client, current[i], previous[i]));
    checkCalendar(data);
    const long = { ...march, from: '1960-02-15', to: '2060-03-01' };
    const leap = purchase('leap', 84, { date: '2024-02-29' });
    for (const chart of await pair('long range', report(long, [leap]))) {
      const lane = chart.lanes[0];
      check('bounded graph with leap day', [lane.points.length, lane.select(leap.date).amountMinor], [61, 84]);
      check('empty day after leap', lane.select('2024-03-01').throughMinor, 84);
    }
    const conversion = { currency: 'CNY', reason: 'converted', effectiveDate: '2026-03-06', snapshotDigest: 'a'.repeat(64) };
    const covered = [purchase('cad', 10000), purchase('cny', 8800, { ...conversion, convertedMinorUnits: 1672 }),
      purchase('refund', -1000, { ...conversion, convertedMinorUnits: -190, date: march.to })];
    for (const chart of await pair('dated FX', report(march, covered))) {
      check('dated FX and refund', [chart.lanes[0].select('2026-03-08').throughMinor, chart.totalMinor], [11672, 11482]);
    }
  });
}

export async function failure(context) {
  await replay(context, async ({ march, today, february, prior, purchase, report, pair, clients, check }) => {
    const missing = purchase('pending', 8800, { currency: 'CNY', convertedMinorUnits: null, reason: 'snapshot_unavailable' });
    const partial = await pair('partial', report({ ...march, coverage: 'partial' }, [purchase('covered', 10000), missing]));
    const unavailable = await pair('unavailable', report({ ...march, coverage: 'unavailable' }, [missing]));
    const originals = [purchase('covered', 10000), missing].map(row => ({ ...row, reason: 'original', convertedMinorUnits: null }));
    const mixed = await pair('mixed', report({ ...march, reportingCurrency: null, coverage: 'original' }, originals));
    const current = await pair('selected', report(march, today));
    const previous = await pair('previous', report(february, prior));
    const shortened = await pair('incomplete interval', report({ ...february, to: '2026-02-08' }, prior.slice(0, 2)));
    const stale = await pair('late response', report({ ...march, revision: 'older' }, []), march);
    const foreign = await pair('changed owner', report({ ...march, ownerId: 'other' }, today), march);
    clients.forEach((client, i) => {
      const lane = partial[i].lanes[0];
      check('missing lock preserves covered subtotal', [partial[i].totalMinor, lane.coveredMinor], [null, 10000]);
      check('missing and after gap', [lane.select(missing.date).amountMinor, lane.select(march.to).throughMinor], [null, null]);
      check('pending source units', lane.select(missing.date).rows.map(row => row.sourceMinorUnits), [-10000, -8800]);
      check('entirely unavailable is not zero', unavailable[i].lanes[0].coveredMinor, null);
      check('original units separate', mixed[i].lanes.map(unit => unit.totalMinor), [10000, 8800]);
      check('no combined total', mixed[i].totalMinor, null);
      for (const invalid of [partial[i], unavailable[i], mixed[i]]) {
        check('no delta or prompt', client.compareCharts(invalid, previous[i], 'month'), null);
      }
      check('incomplete prior suppresses delta', client.compareCharts(current[i], shortened[i], 'month'), null);
      check('late or foreign response rejected', [stale[i], foreign[i], current[i].scope.revision], [null, null, 'march']);
    });
  });
}
