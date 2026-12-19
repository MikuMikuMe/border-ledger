import { describe, expect, it } from 'vitest';
import { getReportWindows } from '../src/domain/reporting';
import { chartEvidencePath, reportRequestPath } from '../src/workspace-report';
import { webChart, readWebChart, previousChartPeriod, compareCharts } from '../src/workspace-report-chart';
import { readMobileChart } from '../mobile/src/features/finance/spendingGroups';
import { february, march, prior, purchase, report, today } from './fixtures/pulse-chart';

const current = report(march, today);
const previous = report(february, prior);

describe('Pulse chart evidence', () => {
  it('requests evidence explicitly with the source and category, preserving summary-only clients', () => {
    const url = new URL(chartEvidencePath({ ...march, filters: { category: 'Food & Dining', currency: 'USD' } }), 'https://example.test');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      from: march.from, to: march.to, includeProvisional: 'false', timeZone: march.timeZone,
      reportingCurrency: 'CAD', evidence: 'true', currency: 'USD', category: 'Food & Dining',
    });
    const [day] = getReportWindows(new Date('2026-03-09T02:00Z'));
    expect(reportRequestPath(day, false, 'America/Toronto')).not.toContain('evidence');
  });

  it('preserves both the through value and the selected day on web and the native wire format', async () => {
    const mobile = await readMobileChart({ readReportEvidence: async () => JSON.stringify({ report: current }) }, march);
    for (const series of [webChart(current, march), mobile]) {
      const lane = series?.lanes[0];
      expect(lane?.select('2026-03-07')).toMatchObject({ amountMinor: 0, throughMinor: 0, rows: [] });
      expect(lane?.select(march.to)).toMatchObject({ amountMinor: -1000, throughMinor: 19500, rows: [today[1]] });
      expect(lane?.select('2026-03-10')).toBeNull();
      expect(series?.scope).toEqual(march);
    }
  });

  it('preserves offsets, evidence and the nonzero remainder of a CAD 120 change', () => {
    const result = compareCharts(webChart(current, march), webChart(previous, february), 'month');
    expect(result).toMatchObject({
      deltaMinor: 12000, currentMinor: 19500, previousMinor: 7500, canExplain: true,
      categories: {
        changes: [
          { name: 'Travel', deltaMinor: 16000, currentIds: ['rail', 'return'], previousIds: ['bus'] },
          { name: 'Taxi', deltaMinor: -5000, currentIds: [], previousIds: ['cab'] },
          { name: 'Dining', deltaMinor: 500, currentIds: ['bar'] },
        ], remainderMinor: 500, remainderCurrentIds: ['hotel'], remainderPreviousIds: ['room'],
      },
      merchants: { changes: [{ name: 'rail', deltaMinor: 17000 }, { name: 'cab', deltaMinor: -5000 }, { name: 'hotel', deltaMinor: 2000 }],
        remainderMinor: -2000 },
    });
  });

  it.each([
    ['2026-03-09T03:59:59Z', 'America/Toronto', '2026-03-08', '2026-02-08'],
    ['2026-03-09T04:00:00Z', 'America/Toronto', '2026-03-09', '2026-02-09'],
    ['2026-11-02T04:59:59Z', 'America/Toronto', '2026-11-01', '2026-10-01'],
    ['2024-02-28T16:00:00Z', 'Asia/Shanghai', '2024-02-29', '2024-01-29'],
  ] as const)('aligns calendar days in the reporting zone at %s', (instant, zone, end, priorEnd) => {
    const month = getReportWindows(new Date(instant), zone)[2];
    expect(month.end).toBe(end);
    expect(previousChartPeriod({ from: month.start, to: month.end }, 'month')?.to).toBe(priorEnd);
  });

  it('aligns a week to the same weekday, custom ranges to the preceding length, and refuses short months', () => {
    const interval = { from: '2024-03-01', to: '2024-03-03' };
    expect(previousChartPeriod(interval, 'week')).toEqual({ from: '2024-02-23', to: '2024-02-25' });
    expect(previousChartPeriod(interval, 'custom')).toEqual({ from: '2024-02-27', to: '2024-02-29' });
    expect(previousChartPeriod({ ...interval, to: '2024-03-30' }, 'month')).toBeNull();
  });

  it('retains any selectable day in a century without creating one graph point per day', () => {
    const window = { ...march, from: '1960-02-15', to: '2060-03-01' };
    const entry = purchase('leap', 84, { date: '2024-02-29' });
    const lane = webChart(report(window, [entry]), window)?.lanes[0];
    expect(lane?.points.length).toBeLessThanOrEqual(62);
    expect(lane?.select(entry.date)).toMatchObject({ amountMinor: 84, throughMinor: 84, rows: [entry] });
    expect(lane?.select('2024-03-01')).toMatchObject({ amountMinor: 0, throughMinor: 84, rows: [] });
    expect(lane?.points.at(-1)).toMatchObject({ end: window.to, throughMinor: 84 });
  });

  it('keeps a missing lock unknown even on a day with covered rows and never connects across it', () => {
    const scope = { ...march, coverage: 'partial' } as const;
    const missing = purchase('lost', 8800, { currency: 'CNY', reason: 'snapshot_unavailable', convertedMinorUnits: null });
    const chart = webChart(report(scope, [...today, missing]), scope);
    expect(chart?.totalMinor).toBeNull();
    expect(chart?.lanes[0].coveredMinor).toBe(19500);
    expect(chart?.lanes[0].select('2026-03-08')).toMatchObject({ amountMinor: null, throughMinor: null });
    expect(chart?.lanes[0].select(march.to)).toMatchObject({ amountMinor: -1000, throughMinor: null });
    expect(compareCharts(chart, webChart(previous, february), 'month')).toBeNull();
  });

  it('keeps unlike original currencies separate and disables a combined prompt', () => {
    const scope = { ...march, reportingCurrency: null, coverage: 'original' } as const;
    const rows = [purchase('a', 10000), purchase('b', 8800, { currency: 'CNY' })]
      .map(row => ({ ...row, convertedMinorUnits: null, reason: 'original' as const }));
    const chart = webChart(report(scope, rows), scope);
    expect(chart?.lanes.map(lane => [lane.currency, lane.totalMinor])).toEqual([['CAD', 10000], ['CNY', 8800]]);
    expect(chart?.totalMinor).toBeNull();
    expect(compareCharts(chart, webChart(previous, february), 'month')).toBeNull();
  });

  it('refuses an ID repeated across nonoverlapping windows after a payment moves', () => {
    const repeated = report(february, [purchase('rail', 1000, { date: february.from })]);
    expect(compareCharts(webChart(current, march), webChart(repeated, february), 'month')).toBeNull();
  });

  it('rejects invalid report evidence before it can become a chart', async () => {
    const row = purchase('bad', 1000, { revision: -1 });
    expect(webChart(report(march, [row]), march)).toBeNull();
  });

  it('fails closed on a malformed native JSON envelope', async () => {
    const malformed = { readReportEvidence: async () => '{' };
    expect(await readMobileChart(malformed, march)).toBeNull();
  });

  it('honors the provisional lens while retaining confirmed evidence and literal labels', () => {
    const scope = { ...march, lens: 'with_provisional' } as const;
    const row = purchase('alert', 75, { status: 'provisional', category: '__proto__', merchant: '<script>' });
    const chart = webChart(report(scope, [today[0], row]), scope);
    expect(chart?.totalMinor).toBe(18075);
    expect(chart?.lanes[0].select(row.date)?.rows).toEqual([today[0], row]);
    expect(compareCharts(chart, webChart(previous, february), 'month')).toBeNull();
  });

  it('never carries unknown fields from a response into chart or Ask evidence', () => {
    const privateText = 'unrelated statement text';
    const payload = {
      ...current, rows: today.map(row => ({ ...row, receipt: privateText })),
      scope: { ...march, unrelated: privateText, filters: { ...march.filters, bankMemo: privateText } },
    };
    expect(JSON.stringify(webChart(payload, march))).not.toContain(privateText);
  });

  it('requires a valid bounded request before asking the native bridge for private rows', async () => {
    let calls = 0;
    const ledger = { readReportEvidence: async () => { calls++; return '{}'; } };
    const invalid = { ...march, from: '2026-02-30' };
    await readMobileChart(ledger, invalid);
    expect(calls).toBe(0);
    expect(() => chartEvidencePath(invalid)).toThrow(RangeError);
  });

  it('pins the original mobile revision even if a caller changes the request before completing', async () => {
    const selection = { ...march, revision: 'fresh' };
    const pending = readMobileChart({ readReportEvidence: async () => JSON.stringify({ report: current }) }, selection);
    selection.revision = march.revision;
    expect(await pending).toBeNull();
  });

  it('rejects a web response when the in-flight account selection or filters change', async () => {
    const selection = { ...march, accountIds: [...march.accountIds], filters: { ...march.filters, category: 'Travel' as string | null } };
    const pending = readWebChart(async () => current, selection);
    selection.filters.category = null;
    expect(await pending).toBeNull();
    const changed = readWebChart(async () => current, selection);
    selection.accountIds.pop();
    expect(await changed).toBeNull();
  });

  it('rejects stale, incomplete and unauthorized responses and invalid money', () => {
    expect(webChart(current, { ...march, revision: 'reloaded' })).toBeNull();
    expect(webChart(current, { ...march, ownerId: 'other' })).toBeNull();
    expect(webChart({ ...current, rows: today.slice(1) }, march)).toBeNull();
    for (const row of [{ accountId: 'other' }, { status: 'provisional' }, { sourceMinorUnits: 1.5 }, { id: 'return' }]) {
      expect(webChart({ ...current, rows: [{ ...today[0], ...row }, ...today.slice(1)] }, march)).toBeNull();
    }
  });
});
