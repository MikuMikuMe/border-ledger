import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

const baseline = await import(pathToFileURL(resolve('scripts/qa/pulse/task-4.mjs')).href);
const { verifyIdentity, summarize } = baseline;
const expected = {
  revision: 'c'.repeat(40), host: 'android-probe', buildSha256: 'a'.repeat(64),
  fixtureSha256: 'b'.repeat(64), rows: 50, serial: 'emulator-5554', packageName: 'com.lofuyu.borderledger.probe',
};

it('binds the probe to a known revision, build, device and fixture', () => {
  expect(() => verifyIdentity(expected, expected)).not.toThrow();
  expect(() => verifyIdentity({ ...expected, buildSha256: '' }, { ...expected, buildSha256: '' })).toThrow();
});

it.each([
  { revision: 'd'.repeat(40) }, { buildSha256: 'd'.repeat(64) }, { fixtureSha256: 'd'.repeat(64) },
  { host: 'android-launcher' }, { serial: 'physical' }, { rows: 500 }, { packageName: 'com.lofuyu.borderledger' },
])('rejects a mismatched observation %o', change => {
  expect(() => verifyIdentity({ ...expected, ...change }, expected)).toThrow();
});

it('reports nearest-rank tails, retains a slow outlier and counts lost responses independently', () => {
  const samples = Array.from({ length: 20 }, (_, trial) => ({ trial: trial + 1, feedbackMs: 1, usableMs: trial === 19 ? 901 : trial + 1 }));
  const dropped = { trial: 21, feedbackMs: 30, usableMs: null, error: 'dropped' };
  expect(summarize([...samples, dropped])).toEqual({
    total: 21, failed: 1, feedbackMs: { count: 21, p50: 1, p95: 1, worst: 30 },
    usableMs: { count: 20, p50: 10.5, p95: 19, worst: 901 },
  });
});

it('excludes unsuccessful content and keeps missing feedback unknown', () => {
  expect(summarize([{ trial: 1, feedbackMs: null, usableMs: 40, error: 'wrong revision' }]))
    .toEqual({ total: 1, failed: 1, feedbackMs: null, usableMs: null });
});

const observation = { trial: 1, usableMs: 10, feedbackMs: 2 };
it.each([
  [], [observation, observation], [observation, { ...observation, trial: 3 }], [{ ...observation, usableMs: null }], [{ ...observation, feedbackMs: -1 }],
  [{ ...observation, usableMs: Infinity }], [{ ...observation, usableMs: 1 }],
  [{ ...observation, presentedMs: 12 }], [{ ...observation, status: 'presented' }],
].map(samples => ({ samples })))('rejects an invalid probe series %#', ({ samples }) => {
  expect(() => summarize(samples)).toThrow();
});

it('separates device size, network, route and action when counting required trials', () => {
  const { coverage } = baseline;
  const run = { environment: 'desktop-1440x1080', rows: 50, network: 'normal', route: 'overview', action: 'tab',
    total: 20, failed: 0, artifacts: ['screen.png', 'movie.webm', 'tree.aria.txt'] };
  const matrix = coverage('web', [run]);
  expect(matrix).toContainEqual({ ...key(run), missing: [] });
  expect(matrix).toContainEqual({ ...key(run), rows: 500, missing: ['capture'] });
  expect(matrix).toContainEqual({ ...key(run), network: 'slow', missing: ['capture'] });
  expect(matrix).toContainEqual({ ...key(run), route: 'transactions', missing: ['capture'] });
  expect(matrix).toContainEqual({ ...key(run), route: 'recurring', action: 'refresh', missing: ['capture'] });
  function key({ environment, rows, network, route, action }: typeof run) {
    return { environment, rows, network, route, action };
  }
});

it('retains partial coverage even when the available sample is successful', () => {
  const run = { environment: 'emulator-api36', rows: 500, network: 'synthetic-local', route: 'picker', action: 'open',
    total: 1, failed: 0, artifacts: ['timing.xml'] };
  expect(baseline.coverage('android-probe', [run])).toContainEqual(expect.objectContaining({
    route: run.route, action: run.action, missing: ['trials', 'screenshot', 'video'],
  }));
});

it('requires native registered refreshes and distinct web entry actions', () => {
  const web = baseline.coverage('web', []);
  for (const action of ['detail', 'add', 'account']) {
    expect(web).toContainEqual(expect.objectContaining({ route: 'transactions', action, missing: ['capture'] }));
  }
  expect(web).not.toContainEqual(expect.objectContaining({ route: 'overview', action: 'refresh' }));
  for (const route of ['review', 'budget', 'analysis', 'files', 'devices', 'wealth', 'settings', 'categories']) {
    expect(baseline.coverage('android-probe', [])).toContainEqual(expect.objectContaining({ route, action: 'refresh' }));
  }
});

it('refuses to certify physical, launcher and synthetic presentation labels on an emulator probe', () => {
  for (const extra of [{ physical: true }, { deviceType: 'physical' }, { presented: 1 }, { presentedMs: 3 }]) {
    expect(() => verifyIdentity({ ...expected, ...extra }, expected)).toThrow();
  }
});

it('does not treat an unknown causal diagnosis as permission to optimize', () => {
  expect(() => baseline.verifyDiagnosis({ status: 'partial', optimizationsBlocked: false })).toThrow();
  expect(() => baseline.verifyDiagnosis({ status: 'partial', optimizationsBlocked: true })).not.toThrow();
});

it('binds each web sample to its own captured environment and action', () => {
  const run = { rows: 50, environment: 'narrow-320x640', network: 'offline', route: 'transactions', action: 'picker',
    artifacts: ['journey.webm', 'network.json', 'transactions-picker.png', 'transactions-picker.aria.txt']
      .map(name => 'web/320-50-offline/' + name) };
  expect(baseline.webCapture(run)).toBe('web/320-50-offline');
  for (const change of [{ rows: 500 }, { network: 'normal' }, { environment: 'desktop-1440x1080' },
    { route: 'overview' }, { action: 'query' }, { artifacts: ['../outside.png'] }]) {
    expect(() => baseline.webCapture({ ...run, ...change })).toThrow();
  }
});

const offline = {
  rows: 50, environment: 'narrow-320x640', network: 'offline', route: 'budget', action: 'tab',
  fixtureSha256: 'b'.repeat(64), samples: [{ trial: 1, usableMs: null, feedbackMs: 5, error: 'offline response unavailable' }],
};
const recovery = {
  revision: expected.revision, buildSha256: expected.buildSha256, ...offline,
  checks: [{ route: 'budget', action: 'tab', error: 'offline', recovered: true, confirmation: 'Choose your budget currency',
    artifacts: ['journey.webm', 'network.json', 'budget-tab-offline.png', 'budget-tab-offline.aria.txt',
      'budget-tab-retry.png', 'budget-tab-retry.aria.txt'].map(file => 'web-recovery/320-50-offline/' + file) }],
};

it('accepts an expected offline rejection only with matched, actionable recovery, without creating a timing', () => {
  expect(baseline.recoveryFiles(offline, expected, recovery)).toEqual(recovery.checks[0].artifacts);
  expect(summarize(offline.samples).usableMs).toBeNull();
  for (const change of [{ rows: 500 }, { network: 'normal' }, { checks: [] }, { buildSha256: 'f'.repeat(64) },
    { fixtureSha256: 'd'.repeat(64) }, { checks: [{ ...recovery.checks[0], recovered: false }] }]) {
    expect(() => baseline.recoveryFiles(offline, expected, { ...recovery, ...change })).toThrow();
  }
});

it('requires evidence for each scroll, not only a summary count or a screenshot', () => {
  const run = { environment: 'emulator-api36', rows: 50, network: 'synthetic-local', route: 'activity', action: 'scroll',
    total: 10, failed: 0, artifacts: ['timing.xml', 'timing.mp4', 'timing.png'] };
  expect(baseline.coverage('android-probe', [run])).toContainEqual(expect.objectContaining({
    route: run.route, action: run.action, missing: ['scroll traces'],
  }));
});

it('keeps missing and failed Android journeys visible separately from the successful row size', () => {
  const journey = { rows: 50, route: 'entry', artifacts: ['a.mp4', 'a.xml', 'a.png'] };
  const missing = baseline.missingJourneys([journey, { ...journey, rows: 500, error: 'save failed' }]);
  expect(missing).toHaveLength(9);
  expect(missing).toContainEqual({ rows: 500, route: 'account', missing: ['journey'] });
  expect(missing).toContainEqual({ rows: 500, route: 'entry', missing: ['journey'] });
  expect(missing).toContainEqual({ rows: 50, route: 'discovery', missing: ['journey'] });
});

it('does not allow a confirmed label without a traced cause to unblock this baseline', () => {
  expect(() => baseline.verifyDiagnosis({ status: 'confirmed' })).toThrow();
});

it('requires successful measured trials even if the last retry works', () => {
  const run = { environment: 'desktop-1440x1080', rows: 50, network: 'normal', route: 'overview', action: 'tab',
    total: 20, failed: 19, artifacts: ['screen.png', 'movie.webm', 'tree.aria.txt'] };
  expect(baseline.coverage('web', [run])).toContainEqual(expect.objectContaining({
    route: run.route, action: run.action, missing: ['usable trials'],
  }));
});

it('rejects arbitrary offline errors and mismatched probe bundles', () => {
  const unexpected = { ...offline, samples: [{ ...offline.samples[0], error: 'timeout' }] };
  expect(() => baseline.recoveryFiles(unexpected, expected, recovery)).toThrow();
  expect(() => verifyIdentity({ ...expected, bundleSha256: 'c'.repeat(64) },
    { ...expected, bundleSha256: 'a'.repeat(64) })).toThrow();
});

const attempt = {
  rows: 50, environment: 'emulator-api36', network: 'synthetic-local', route: 'budget', action: 'refresh',
  sources: ['mobile/qa/services.js'], reason: 'No changing budget revision', nextMeasurement: 'Tag the matching read and changed row',
};
const pull = { route: 'budget', gesture: ['swipe', 200, 120, 200, 500, 350], at: 1, sentAt: 2, observedAt: 3,
  markers: [], menuVisible: true, usableMs: null, feedbackMs: null, presentedMs: null };

it('keeps a verified static refresh separate from completed timing and missing routes', () => {
  const record = baseline.staticObservation(attempt, pull);
  const matrix = baseline.coverage('android-probe', [], [record]);
  expect(matrix).toContainEqual(expect.objectContaining({ rows: 50, route: 'budget', action: 'refresh',
    missing: [], unsupported: attempt.reason }));
  expect(matrix).toContainEqual(expect.objectContaining({ rows: 500, route: 'budget', action: 'refresh',
    missing: ['capture'] }));
});

it.each([{ route: 'wealth' }, { presentedMs: 1 }, { markers: ['PX_RESULT'] }, { menuVisible: false },
  { gesture: ['swipe', 200, 500, 200, 120, 350] }, { observedAt: 1 }])('refuses an unproven static refresh %j', change => {
  expect(() => baseline.staticObservation(attempt, { ...pull, ...change })).toThrow();
});

it('does not exempt a changing endpoint or an unsupported claim with no source', () => {
  expect(() => baseline.staticObservation({ ...attempt, sources: [] }, pull)).toThrow();
  expect(() => baseline.staticObservation({ ...attempt, route: 'recurring' }, { ...pull, route: 'recurring' })).toThrow();
});

const delayed = { mode: 'delayed', route: 'activity', usableMs: 1310, revision: 2 };
const lost = { retryVisible: true, mode: 'offline', usableMs: null, error: 'Synthetic offline', unchanged: true };
const recovered = { mode: 'recovered', route: 'activity', usableMs: 310, revision: 3 };

it('counts a supplemental drop separately from its changed retry', () => {
  expect(() => baseline.verifyFault('activity', [delayed, lost, recovered])).not.toThrow();
  for (const samples of [
    [delayed, recovered], [delayed, { ...lost, usableMs: 12 }, recovered],
    [delayed, lost, { ...recovered, revision: 2 }], [delayed, lost, { ...recovered, route: 'spending' }],
  ]) expect(() => baseline.verifyFault('activity', samples)).toThrow();
});

it('counts only supported stress cells, separate from the original 50 and 500 row probe', () => {
  const cells = baseline.coverage('android-probe', [], [], [3001]);
  expect(cells.every((item: { rows: number }) => item.rows === 3001)).toBe(true);
  expect(cells).toContainEqual(expect.objectContaining({ route: 'activity', action: 'scroll' }));
  expect(cells).not.toContainEqual(expect.objectContaining({ route: 'budget', action: 'refresh' }));
});

it('requires the final incremental native query independently of the first key', () => {
  const cells = baseline.coverage('android-probe', []);
  expect(cells).toContainEqual(expect.objectContaining({
    route: 'picker', action: 'query-complete', rows: 500, missing: ['capture'],
  }));
});

it('accepts only a single shared snapshot request on Files with no completion', () => {
  const files = { ...attempt, route: 'files' };
  const request = 'PX_REQUEST {"revision":3}';
  const observation = { ...pull, route: 'files', markers: [request] };
  expect(baseline.staticObservation(files, observation).route).toBe('files');
  expect(() => baseline.staticObservation(attempt, { ...pull, markers: [request] })).toThrow();
  for (const markers of [[request, 'PX_RESULT {"route":"files","revision":3}'], [request, request],
    ['PX_REQUEST {"revision":0}'], ['PX_REQUEST {}']]) {
    expect(() => baseline.staticObservation(files, { ...observation, markers })).toThrow();
  }
});

it('rejects stale confirmations, absent retry controls and substituted route captures', () => {
  const [match] = recovery.checks;
  for (const change of [{ confirmation: 'stale' }, { artifacts: match.artifacts.slice(0, 4) },
    { artifacts: match.artifacts.map(name => name.replace('budget-tab', 'recurring-tab')) }]) {
    expect(() => baseline.recoveryFiles(offline, expected, { ...recovery, checks: [{ ...match, ...change }] })).toThrow();
  }
  expect(() => baseline.verifyFault('activity', [delayed, { ...lost, retryVisible: false }, recovered])).toThrow();
});
