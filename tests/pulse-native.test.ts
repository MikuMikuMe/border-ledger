import { spawnSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { assertNativeResult, refreshResult, linkFrames, priorRevision } from '../mobile/qa/pulse-native.mjs';
import {createReportingProbe} from '../mobile/qa/settings-pulse.js';

it('retains a currency and date edit only for the current comparison fixture', async () => {
  const probe = createReportingProbe();
  const {readReporting, startUpdateReporting} = probe;
  const original = await readReporting();
  const value = {preferredCurrency:null, weekStart:0, reportingTimezone:'Asia/Shanghai'};
  const request = {operationId:'settings-1', expectedRevision:original.revision, value};
  await expect(startUpdateReporting(request)).rejects.toThrow('Unsupported probe operation');
  probe.reset(true);
  expect(await startUpdateReporting(request)).toMatchObject({operationId:'settings-1', status:'completed'});
  await expect(startUpdateReporting({...request, operationId:'stale'})).rejects.toThrow('Conflict');
  expect(await readReporting()).toMatchObject({...value, revision:original.revision+1});
  probe.reset(true);
  expect(await readReporting()).toEqual(original);
  probe.reset(false);
  await expect(startUpdateReporting(request)).rejects.toThrow('Unsupported probe operation');
});

const packageName = 'com.lofuyu.borderledger.probe';
const device = { packageName, width: 900, height: 2000 };
const node = (type: string, label: string, text = '') =>
  '<node package="' + packageName + '" class="android.widget.' + type + '" text="' + text +
  '" content-desc="' + label + '" clickable="true" enabled="true" focused="true" bounds="[5,5][200,85]"/>';
const search = node('EditText', 'Search or add a category', 'Rent');
const rent = node('RadioButton', 'Rent');
const picker = { ...device, route: 'picker', expected: 'Rent', query: 'Rent', ime: true, tree: search + rent };

it('marks the displayed current spending evidence instead of the CAD-only subtotal', async () => {
  const { initialize, Ledger } = await import('../mobile/qa/services.js');
  const { seedLedger } = await import('../mobile/qa/seed.mjs');
  const query = { startDate: '2026-12-01', endDate: '2026-12-20', reportingCurrency: 'CAD',
    timeZone: 'America/Toronto', currency: null, category: null, includeProvisional: false };
  const log = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    initialize(seedLedger(50, query.endDate), true);
    await Ledger.refreshSnapshot();
    const subtotal = await Ledger.readReport(query);
    expect(subtotal.convertedTotals?.confirmedMinorUnits).toBe('177055');
    const { report } = JSON.parse(await Ledger.readReportEvidence(query));
    expect(report.convertedTotals.confirmedMinorUnits).toBe(188257);
    await Ledger.readReportEvidence({ ...query, startDate: '2026-11-01', endDate: '2026-11-20' });
    await Ledger.readReportEvidence({ ...query, category: 'Food' });
    await Ledger.readReportEvidence({ ...query, currency: 'CAD' });
    await Ledger.readReportEvidence({ ...query, includeProvisional: true });
    const markers = log.mock.calls.map(([line]) => line).join('\n');
    expect(refreshResult(markers, 'spending', 0)).toEqual({route: 'spending', revision: 1, expected: 'CAD 1,882.57'});
  } finally {
    log.mockRestore();
  }
});

describe('native visible results', () => {
  it('requires keyboard focus, a matching query and the first usable choice', () => {
    expect(assertNativeResult(picker)).toBe('Rent');
    for (const tree of [
      search, search + node('TextView', 'Rent'), search + node('RadioButton', 'Food') + rent,
      search.replace('focused="true"', 'focused="false"') + rent, search.replace('Rent', 'Re') + rent,
      search + rent.replace('enabled="true"', 'enabled="false"'), search + rent.replace('clickable="true"', 'clickable="false"'),
      search + rent.replace('[5,5][200,85]', '[5,2100][200,2300]'), search + rent.replace(packageName, 'another.app'),
    ]) expect(() => assertNativeResult({ ...picker, tree })).toThrow();
    expect(() => assertNativeResult({ ...picker, ime: false })).toThrow();
  });

  it.each([
    ['spending', 'Spending', 'CAD 1,214.58'],
    ['activity', 'Activity', 'Open activity: Bakery r8 · CAD 3.33'],
    ['recurring', 'Recurring', 'Open recurring: Monthly r8 · CAD 10.00'],
  ])('proves a changed selectable result on %s', (route, title, expected) => {
    const options = { ...device, route, expected };
    const heading = node('TextView', '', title);
    const row = node('Button', expected);
    expect(assertNativeResult({ ...options, tree: heading + row })).toBe(expected);
    for (const tree of [heading, row, heading + node('Button', expected + '0'), heading + node('TextView', expected)]) {
      expect(() => assertNativeResult({ ...options, tree })).toThrow();
    }
  });

  it('requires the current selectable period and chart to agree with the visible total', () => {
    const heading = node('TextView', '', 'Spending · Dec 1–20');
    const period = node('Button', 'Choose spending period, Dec 1, 2026 – Dec 20, 2026');
    const total = node('TextView', '1,882.57 CAD', '1,\u200b882.57 CAD').replace('clickable="true"', 'clickable="false"');
    const chart = node('SeekBar', 'Spending, Through Dec 20 · 1,882.57 CAD, Dec 20 only · 62.27 CAD');
    const options = { ...device, route: 'spending', expected: 'CAD 1,882.57' };
    const tree = heading + period + total + chart;
    expect(assertNativeResult({ ...options, tree })).toBe(options.expected);
    for (const invalid of [tree.replace(heading, ''), tree.replace(period, ''), tree.replace(chart, ''),
      tree.replace(period, period.replace('enabled="true"', 'enabled="false"')),
      tree.replace(chart, chart.replace('882.57', '882.58')), tree.replace('882.57 CAD', '882.56 CAD')]) {
      expect(() => assertNativeResult({ ...options, tree: invalid })).toThrow();
    }
  });

  it.each([
    ['activity', 'Activity', 'Open activity: Bakery r8 · -3.33 CAD', 'Open activity: Bakery r8 · CAD 3.33'],
    ['recurring', 'Recurring', 'Open recurring: Monthly r8 · 10.00 CAD', 'Open recurring: Monthly r8 · CAD 10.00'],
  ])('checks the signed current %s label against the service marker', (route, title, label, expected) => {
    const tree = node('TextView', '', title) + node('Button', label + ' · Everyday');
    const options = { ...device, route, expected, tree };
    expect(assertNativeResult(options)).toBe(expected);
    for (const invalid of [tree.replace('r8', 'r9'), tree.replace(' CAD', ' USD'), tree.replace(' · ', ' · +')]) {
      expect(() => assertNativeResult({ ...options, tree: invalid })).toThrow();
    }
  });

  it('rejects a dropped, late, repeated, cancelled or misrouted completion', () => {
    const request = 'PX_REQUEST {"revision":8}\n';
    const response = 'PX_RESULT {"route":"spending","revision":8,"expected":"CAD 1,214.58"}\n';
    expect(refreshResult(request + response, 'spending', 7)).toEqual({ revision: 8, route: 'spending', expected: 'CAD 1,214.58' });
    for (const log of [request, response, response + request, request + response.replace(':8', ':7'),
      request + response + request, request + response + 'PX_CANCEL {"revision":8}',
      request + response.replace('spending', 'activity'), request + response + response,
    ]) expect(() => refreshResult(log, 'spending', 7)).toThrow();
  });

  it('separates a Spending refresh from the same revision’s day activity lookup', () => {
    const log = 'PX_REQUEST {"revision":2}\n' +
      'PX_RESULT {"route":"spending","revision":2,"expected":"CAD 1,770.56"}\n' +
      'PX_RESULT {"route":"activity","revision":2,"expected":"Open activity: West End Books · CAD 81.68"}';
    const baseline = priorRevision('PX_REQUEST {"revision":1}');
    expect(refreshResult(log, 'spending', baseline)).toEqual({route:'spending',revision:2,expected:'CAD 1,770.56'});
    expect(() => priorRevision('PX_REQUEST {"revision":"1"}')).toThrow();
  });

  it('links only completed app-window frame tokens to the same timeline, excluding dropped frames', () => {
    const raw = 'Window: ' + packageName + '/App\n---PROFILEDATA---\nFlags,FrameTimelineVsyncId,IntendedVsync,FrameCompleted,FrameDeadline\n0,31,10,30,40\n0,32,40,70,60\n---PROFILEDATA---';
    const csv = '31,68,9,25,"Late Present"\n32,69,22,32,"Dropped Frame"\n77,78,44,20,"Early Present"';
    expect(linkFrames(raw, packageName, csv)).toEqual([{ frameId: '31', displayFrameId: '68', endNs: 34 }]);
    expect(linkFrames(raw, packageName + 'x', csv)).toEqual([]);
    expect(linkFrames(raw.replace('Window: ', 'Window: foreign.app/'), packageName, csv)).toEqual([]);
    expect(linkFrames(raw.replace('0,31,', ',31,'), packageName, csv)).toEqual([]);
    expect(linkFrames(raw.replace('0,31,', '0,,'), packageName, csv)).toEqual([]);
  });

  it('rejects captures outside local evidence before touching adb', () => {
    const child = spawnSync(process.execPath, ['scripts/measure-android-ux.mjs', '--serial', 'emulator-5588',
      '--apk', 'fake.apk', '--scenario', 'timing', '--out', 'unused'], {encoding:'utf8'});
    expect(child.status).not.toBe(0);
    expect(child.stderr).toMatch(/Outside QA evidence|ENOENT/);
  });

  it.each([['physical', packageName], ['emulator-5588', 'com.lofuyu.borderledger']])(
    'refuses unsafe target %s %s before accessing adb', (serial, pkg) => {
      const result = spawnSync(process.execPath, ['scripts/measure-android-ux.mjs', '--serial', serial,
        '--package', pkg, '--out', 'unused', '--scenario', 'timing'], { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/explicit emulator|isolated probe package/);
    });
});
