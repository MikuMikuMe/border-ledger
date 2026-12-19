import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { replayNative } from '../../../mobile/qa/pulse-native.mjs';
import { seedLedger } from '../../../mobile/qa/seed.mjs';
import { quantiles } from '../../../mobile/qa/performance.mjs';
import { createFixture } from './fixture.mjs';
import { projection } from './web-baseline-data.mjs';
import { probeNodes, seedIdentity, verifyAccount } from './native-baseline.mjs';
import { stressSeed } from './native-baseline-stress.mjs';
import { correlate } from './timing.mjs';

const root = '.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const validTime = value => Number.isFinite(value) && value >= 0;

function artifact(name) {
  const path = realpathSync(join(root, name));
  const local = relative(realpathSync(root), path);
  assert(!isAbsolute(local) && !local.startsWith('..'), 'Outside baseline');
  const stat = statSync(path);
  assert(stat.isFile() && stat.size > 0, 'Empty artifact');
  return path;
}

const read = name => JSON.parse(readFileSync(artifact(name), 'utf8'));
const save = (output, name, data) => writeFileSync(join(output, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });

export function verifyIdentity(actual, expected) {
  assert(!actual.physical && actual.deviceType !== 'physical', 'Probe cannot establish physical coverage');
  assert(!actual.presented && actual.presentedMs == null, 'Probe cannot establish presentation');
  assert.match(expected.revision, /^[a-f0-9]{40}$/);
  assert.match(expected.buildSha256, /^[a-f0-9]{64}$/);
  assert.match(expected.fixtureSha256, /^[a-f0-9]{64}$/);
  assert(['web', 'android-probe'].includes(expected.host));
  assert([50, 500, 3001].includes(expected.rows));
  for (const key of ['revision', 'buildSha256', 'bundleSha256', 'fixtureSha256', 'host', 'rows', 'serial', 'packageName']) {
    assert.equal(actual[key], expected[key], key);
  }
}

function distribution(times) {
  const { count, median, p95, slowest } = quantiles(times);
  return count ? { count, p50: median, p95, worst: slowest } : null;
}

function validateProbe(sample) {
  const { feedbackMs, usableMs, error } = sample;
  assert(sample.presentedMs == null && sample.status !== 'presented');
  assert(feedbackMs === null || validTime(feedbackMs));
  if (error) return;
  assert(validTime(usableMs) && (feedbackMs === null || usableMs >= feedbackMs));
}

export function summarize(samples) {
  assert(samples.length && samples.every((sample, i) => sample.trial === i + 1), 'Interrupted trial sequence');
  samples.forEach(validateProbe);
  const successes = samples.filter(s => !s.error);
  return {
    total: samples.length, failed: samples.length - successes.length,
    feedbackMs: distribution(samples.map(s => s.feedbackMs).filter(validTime)),
    usableMs: distribution(successes.map(s => s.usableMs)),
  };
}

function head() {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_OPTIONAL_LOCKS: '0' },
  }).trim();
}

export function verifyDiagnosis(diagnosis) {
  assert.equal(diagnosis.optimizationsBlocked, true, 'No causal presentation trace for this baseline');
}

export function failure({ output, check, validateTarget, origin }) {
  const trace = replayNative(join(root, 'inputs'));
  const { serial, packageName, seed } = trace;
  validateTarget({ origin, serial, packageName, devices: [serial] });
  const diagnosis = read('diagnosis.json');
  verifyDiagnosis(diagnosis);
  check('unproven diagnosis blocks optimization', diagnosis.optimizationsBlocked, true);
  check('recorded trace matches raw native replay', trace, read('inputs/native-trace.json'));
  check('recorded probe revision', trace.revision, head());
  const rows = seed.transactions;
  const fixtureSha256 = digest(JSON.stringify(seedLedger(rows, seed.date)));
  const expected = { ...trace, rows, fixtureSha256 };
  verifyIdentity(expected, expected);
  const changes = {
    buildSha256: digest('wrong build'), fixtureSha256: digest(JSON.stringify(seedLedger(500, seed.date))),
    host: 'android-launcher', serial: 'physical',
  };
  for (const [key, value] of Object.entries(changes)) {
    assert.throws(() => verifyIdentity({ ...expected, [key]: value }, expected), { message: new RegExp(key) });
    check(key + ' mismatch rejected', value === expected[key], false);
  }
  const { control, dropped, result } = replayDrop(trace, check);
  save(output, 'adverse.json', { serial, packageName, buildSha256: trace.buildSha256, rows, fixtureSha256,
    changes, control, dropped, result, cause: 'injected completion loss', productionCause: 'unknown', optimization: 'blocked' });
}

function replayDrop(trace, check) {
  const id = trace.events.find(event => event.action === 'refresh').id;
  const events = trace.events.filter(event => event.id === id);
  const frames = trace.frames.filter(frame => frame.id === id);
  const control = correlate({ host: trace.host, events, frames });
  check('control is a matched probe only', [control.total, control.usable, control.presented], [1, 1, 0]);
  const dropped = { host: trace.host, events: events.filter(event => event.kind !== 'usable'), frames: [] };
  const result = correlate(dropped);
  check('dropped response retained', [result.total, result.usable, result.presented], [1, 0, 0]);
  check('missing result cannot end timer', result.samples[0].reason, 'incomplete sequence');
  return { control, dropped, result };
}

const staticRoutes = ['review', 'accounts', 'budget', 'wealth', 'categories', 'settings', 'devices', 'capture', 'files', 'analysis'];

function scenarios(web, rows) {
  const destinations = web
    ? ['overview', 'analysis', 'budget', 'recurring', 'wealth', 'transactions', 'imports', 'accounts']
    : ['spending', 'activity', 'review', 'more'];
  const tabs = destinations.map(route => [route, 'tab', 20]);
  const refreshable = web ? ['recurring'] : ['spending', 'activity', 'recurring', ...(rows === 3001 ? [] : staticRoutes)];
  const refreshes = refreshable.map(route => [route, 'refresh', 10]);
  const journeys = web ? [['overview', 'chart', 1], ['transactions', 'detail', 1],
    ['transactions', 'account', 1], ['transactions', 'add', 1]] : [['picker', 'query-complete', 20]];
  const picker = web ? 'transactions' : 'picker';
  return [...tabs, ...refreshes, ...journeys, [picker, web ? 'picker' : 'open', 20], [picker, 'query', 20],
    [web ? 'transactions' : 'activity', 'scroll', 10]];
}

function missingMedia(paths) {
  const formats = { screenshot: /\.png$/, video: /\.(webm|mp4)$/, semantics: /\.(aria\.txt|xml)$/ };
  return Object.keys(formats).filter(type => !paths.some(path => formats[type].test(path)));
}

export function missingJourneys(journeys) {
  const open = [];
  for (const rows of [50, 500]) for (const route of ['entry', 'discovery', 'navigation', 'categories', 'account']) {
    const journey = journeys.find(item => item.rows === rows && item.route === route);
    const missing = journey && !journey.error ? missingMedia(journey.artifacts) : ['journey'];
    if (missing.length) open.push({ rows, route, missing });
  }
  return open;
}

function missingEvidence(run, minimum) {
  if (!run) return ['capture'];
  const missing = [];
  if (run.total < minimum) missing.push('trials');
  else if (!run.recoveryRequired && run.total - run.failed < minimum) missing.push('usable trials');
  if (run.action === 'scroll' && run.traces !== run.total) missing.push('scroll traces');
  if (run.recoveryRequired && !run.recovered) missing.push('recovery');

  return [...missing, ...missingMedia(run.artifacts)];
}

const cell = ({ environment, rows, network, route, action }) => JSON.stringify([environment, rows, network, route, action]);

export function coverage(host, runs, staticAttempts = [], sizes) {
  const unsupported = new Map(staticAttempts.map(row => [cell(row), row.reason]));
  const web = host === 'web';
  const screens = web ? ['desktop-1440x1080', 'narrow-320x640'] : ['emulator-api36'];
  const networks = web ? ['normal', 'slow', 'offline'] : ['synthetic-local'];
  const observed = new Map(runs.map(run => [cell(run), run]));
  assert.equal(observed.size, runs.length, 'Duplicate series');
  const matrix = [];
  const requiredSizes = sizes ?? (web ? [50, 500, 3001] : [50, 500]);
  for (const environment of screens) for (const rows of requiredSizes) {
    for (const network of networks) for (const [route, action, minimum] of scenarios(web, rows)) {
      const key = { environment, rows, network, route, action };
      const reason = unsupported.get(cell(key));
      if (reason) matrix.push({ ...key, missing: [], unsupported: reason });
      else matrix.push({ ...key, missing: missingEvidence(observed.get(cell(key)), minimum) });
    }
  }
  return matrix;
}

function baselines(revision, check) {
  const register = read('inputs/register.json');
  const git = read('inputs/git.json');
  const versions = read('inputs/versions.json');
  for (const receipt of [register, git, versions]) assert.equal(receipt.revision, revision);
  check('main at freeze', git.actual.main, revision);
  check('installed metadata independent of release', register.installed, versions.actual.installed);
  check('deployment status', register.webRevision, versions.actual.deployedWeb.currentRevision);
  check('unique register identifiers', new Set(register.rows.map(r => r.id)).size, register.rows.length);
  const priorPathUnverified = register.rows.filter(row => row.oldPath.startsWith('No prior command'))
    .map(({ id, platform, action, state, oldPath }) => ({ id, platform, action, state, oldPath }));
  return {
    main: git.actual.main, pending: { indexTree: git.actual.indexTree, designSha256: git.actual.workingDesignSHA256 },
    installedMetadataOnly: register.installed, deployedWeb: versions.actual.deployedWeb,
    register: 'inputs/register.json', actions: register.rows.length, priorPathUnverified,
  };
}

function webDirectory({ environment, rows, network }, folder) {
  const width = { 'narrow-320x640': 320, 'desktop-1440x1080': 1440 }[environment];
  assert(width && ['normal', 'slow', 'offline'].includes(network));
  return [folder + '/' + width, rows, network].join('-');
}

export function webCapture(run) {
  const { route, action, artifacts } = run;
  const dir = webDirectory(run, 'web');
  const prefix = route + '-' + action;
  const names = ['journey.webm', 'network.json', prefix + '.png', prefix + '.aria.txt'];
  assert.deepEqual(artifacts, names.map(name => dir + '/' + name));
  return dir;
}

function validateWeb(run, files) {
  const dir = webCapture(run);
  const log = dir + '/network.json';
  if (files.has(log)) return;
  const network = read(log);
  assert.deepEqual([network.blocked, network.errors], [0, []]);
  if (run.network !== 'offline') return;
  const recovery = dir + '/recovery.json';
  const result = read(recovery);
  assert.deepEqual([result.action, result.selected], ['Retry', 'Rent']);
  const tree = dir + '/transactions-retry.aria.txt';
  assert.match(readFileSync(artifact(tree), 'utf8'), /option "Rent" \[selected\]/);
  for (const name of [recovery, tree, dir + '/transactions-retry.png']) files.add(name);
}

export function recoveryFiles(run, expected, record) {
  for (const key of ['revision', 'buildSha256']) assert.equal(record[key], expected[key]);
  for (const key of ['environment', 'rows', 'network', 'fixtureSha256']) assert.equal(record[key], run[key]);
  const matches = record.checks.filter(item => item.route === run.route && item.action === run.action);
  assert.equal(matches.length, 1);
  const [match] = matches;
  assert(match.error);
  assert.equal(match.recovered, true);
  const errors = { tab: 'offline response unavailable', refresh: 'offline refresh rejected',
    picker: 'categories offline', query: 'search unavailable after failed picker' };
  assert(errors[run.action] && run.samples.every(s => s.usableMs === null && s.error === errors[run.action]));
  assert.deepEqual(match.artifacts, retryCapture(run));
  assert.equal(match.confirmation, recoveryLabel(run));
  return match.artifacts;
}

function recoveryLabel(run) {
  const confirmations = { budget: 'Choose your budget currency', wealth: 'Start your wealth ledger',
    transactions: 'Rent', recurring: run.action === 'refresh' ? 'Synthetic revision 9' : 'Synthetic revision 8' };
  assert(confirmations[run.route]);
  return confirmations[run.route];
}

function retryCapture(run) {
  const dir = webDirectory(run, 'web-recovery') + '/';
  const picker = run.route === 'transactions';
  const prefix = picker ? run.route : run.route + '-' + run.action;
  const before = prefix + (picker ? '-disabled' : '-offline');
  const after = prefix + '-retry';
  const files = ['journey.webm', 'network.json', before + '.png', before + '.aria.txt', after + '.png', after + '.aria.txt'];
  return files.map(name => dir + name);
}

function offlineRecovery(run, expected, files) {
  const dir = webDirectory(run, 'web-recovery');
  const file = dir + '/recovery.json';
  if (!existsSync(join(root, file))) return { recoveryRequired: true, recovered: false };
  const record = read(file);
  const paths = recoveryFiles(run, expected, record);
  const tree = readFileSync(artifact(paths.at(-1)), 'utf8');
  const text = run.route === 'transactions' ? 'option "Rent" [selected]' : recoveryLabel(run);
  assert(tree.includes(text), 'No matching recovery semantics');
  files.add(file);
  paths.forEach(name => files.add(name));
  return { recoveryRequired: true, recovered: true, file };
}

function traceSummary(run, web) {
  if (run.action !== 'scroll') return {};
  const traces = run.samples.filter(sample => web
    ? sample.frames?.length && sample.frames.every(validTime)
    : sample.traced === true && run.artifacts.some(path => path.endsWith('/' + sample.id + '.perfetto-trace')));
  return { traces: traces.length };
}

function nativeDirectory(run, expected) {
  const installed = run.artifacts.find(name => name.endsWith('/installed-sha256.txt'));
  assert.equal(readFileSync(artifact(installed), 'utf8').trim(), expected.buildSha256);
  const dir = installed.slice(0, installed.lastIndexOf('/'));
  assert(dir.startsWith('native-' + run.rows + '-'));
  const provenance = read(dir + '/provenance.json');
  for (const key of Object.keys(expected)) assert.equal(provenance[key], expected[key], key);
  return dir;
}

function nativeFixture(run, expected) {
  const dir = nativeDirectory(run, expected);
  const raw = read(dir + '/trials.json').find(group => group.route === run.route && group.action === run.action);
  assert.deepEqual(run.samples, raw.samples);
  const id = [run.route, run.action, 'warm'].join('-');
  const path = dir + '/' + id + '.json';
  assert(run.artifacts.includes(path));
  const warm = read(path);
  assert.equal(warm.id, id);
  assert(!warm.error && validTime(warm.observedAt), 'Missing successful warm-up');
  if (run.rows !== 3001) return seedIdentity(run);
  const ledger = stressSeed(run.date);
  assert.equal(run.checksum, ledger.id);
  return { fixtureSha256: digest(JSON.stringify(ledger)) };
}

export function staticObservation(attempt, pull) {
  const { route, sources, reason, nextMeasurement } = attempt;
  assert(staticRoutes.includes(route) && attempt.action === 'refresh');
  assert(sources.length && reason && nextMeasurement);
  assert.equal(pull.route, route);
  assert.equal(pull.menuVisible, true);
  // Files also refreshes the shared account snapshot. A request alone cannot time a visible result.
  if (route === 'files' && pull.markers.length === 1) assert.match(pull.markers[0], /^PX_REQUEST \{"revision":[1-9]\d*\}$/);
  else assert.deepEqual(pull.markers, []);
  assert.deepEqual([pull.usableMs, pull.feedbackMs, pull.presentedMs], [null, null, null]);
  const [command, , start, , end] = pull.gesture;
  assert(command === 'swipe' && end > start);
  assert(pull.at <= pull.sentAt && pull.sentAt <= pull.observedAt);
  return { ...attempt, environment: 'emulator-api36', network: 'synthetic-local' };
}

function verifyStatic(attempt, expected, files) {
  const dir = nativeDirectory(attempt, expected);
  assert.equal(attempt.fixtureSha256, seedIdentity(attempt).fixtureSha256);
  const prefix = dir + '/' + attempt.route;
  const names = ['-before.xml', '-after.xml', '-pull.json', '-after.png', '.mp4'];
  for (const suffix of names) assert(attempt.artifacts.includes(prefix + suffix));
  for (const suffix of ['-before.xml', '-after.xml']) probeNodes(readFileSync(artifact(prefix + suffix), 'utf8'));
  attempt.artifacts.forEach(file => files.add(file));
  return staticObservation(attempt, read(prefix + '-pull.json'));
}

function webFixtures() {
  return new Map([50, 500, 3001].map(rows => [rows, projection(createFixture({ rows, seed: 'baseline' }))]));
}

function indexRuns(receipt, expected, files) {
  const web = expected.host === 'web';
  const fixtures = web ? webFixtures() : null;
  const { runs, ...identity } = receipt;
  assert(receipt.runs.length && Array.isArray(receipt.gaps));
  return runs.map(run => {
    const { rows, samples, artifacts, environment, network, route, action } = run;

    assert([environment, network, route, action].every(value => typeof value === 'string' && value.length));
    const fixture = web ? fixtures.get(rows) : nativeFixture(run, expected);
    if (web) validateWeb(run, files);
    const pair = { ...expected, rows, fixtureSha256: fixture.fixtureSha256 };
    verifyIdentity({ ...identity, rows, fixtureSha256: run.fixtureSha256 }, pair);
    verifyIdentity({ ...identity, ...run }, pair);
    assert(artifacts.length);
    for (const name of artifacts) files.add(name);
    const summary = summarize(samples);
    const recovery = network === 'offline' && summary.failed === summary.total ? offlineRecovery(run, expected, files) : {};
    return { rows, environment, network, route, action, artifacts, fixtureSha256: fixture.fixtureSha256,
      ...summary, ...traceSummary(run, web), ...recovery };
  });
}

function journeyEvidence(journey, expected, files) {
  const dir = nativeDirectory(journey, expected);
  const manifest = read(dir + '/manifest.json');
  assert.deepEqual([manifest.scenario, manifest.result, manifest.package, manifest.serial],
    [journey.route, 'pass', expected.packageName, expected.serial]);
  const seed = seedIdentity({ rows: journey.rows, ...manifest.seed });
  assert.equal(seed.fixtureSha256, journey.fixtureSha256);
  journey.artifacts.forEach(file => files.add(file));
  if (journey.route !== 'account') return journey;
  const choices = readFileSync(artifact(dir + '/choices.xml'), 'utf8');
  const account = verifyAccount(choices, read(dir + '/provenance.json').screen);
  assert.deepEqual(read(dir + '/account.json'), account);
  return { ...journey, account, unsupported: 'One synthetic account. Switching requires a second authorized account.' };
}

function platform(name, expected, files) {
  if (!existsSync(join(root, name))) return { name, ...expected, missing: [name], runs: [] };
  const receipt = read(name);
  files.add(name);
  const runs = receipt.runs.length ? indexRuns(receipt, expected, files) : [];
  const staticAttempts = (receipt.staticAttempts ?? []).map(attempt => verifyStatic(attempt, expected, files));
  const matrix = coverage(expected.host, runs, staticAttempts);
  const missing = matrix.filter(row => row.missing.length);
  const journeys = (receipt.journeys ?? []).map(journey => journeyEvidence(journey, expected, files));
  if (expected.host === 'android-probe') missing.push(...missingJourneys(journeys));
  return { name, ...expected, gaps: receipt.gaps, runs, staticAttempts, required: matrix.length, missing, journeys };
}

export function verifyFault(route, samples) {
  assert.deepEqual(samples.map(s => s.mode), ['delayed', 'offline', 'recovered']);
  const [first, lost, retry] = samples;
  assert.deepEqual([lost.usableMs, lost.error, lost.unchanged, lost.retryVisible], [null, 'Synthetic offline', true, true]);
  for (const sample of [first, retry]) {
    assert.equal(sample.route, route);
    assert(validTime(sample.usableMs) && !sample.error);
  }
  assert(retry.revision > first.revision);
}

function faultEvidence(faults, expected, files) {
  const missing = [];
  for (const rows of [50, 500]) for (const route of ['spending', 'activity', 'recurring']) {
    const fault = faults.find(item => item.rows === rows && item.route === route);
    if (!fault) {
      missing.push({ rows, route, missing: ['fault recovery'] });
      continue;
    }
    const dir = nativeDirectory(fault, expected);
    assert.equal(fault.fixtureSha256, seedIdentity(fault).fixtureSha256);
    assert.deepEqual(fault.samples, read(dir + '/fault.json'));
    verifyFault(route, fault.samples);
    fault.artifacts.forEach(file => files.add(file));
  }
  return missing;
}

function supplemental(revision, native, files) {
  const name = 'native-stress.json';
  if (!existsSync(join(root, name))) return { name, missing: [name] };
  const receipt = read(name);
  const { serial, packageName, buildSha256 } = native;
  const bundleSha256 = read('native-stress-hash.json').Hash.toLowerCase();
  assert.notEqual(bundleSha256, native.bundleSha256);
  const expected = { revision, serial, packageName, buildSha256, bundleSha256, host: 'android-probe' };
  files.add(name).add('native-stress-hash.json');
  assert(receipt.runs.every(run => run.rows === 3001));
  const runs = receipt.runs.length ? indexRuns(receipt, expected, files) : [];
  const missing = coverage(expected.host, runs, [], [3001]).filter(row => row.missing.length);
  missing.push(...faultEvidence(receipt.faults, expected, files));
  return { name, ...expected, runs, faults: receipt.faults, missing };
}

function freezeFiles(files) {
  return [...files].sort().map(name => {
    const path = artifact(name);
    return { name, bytes: statSync(path).size, sha256: digest(readFileSync(path)) };
  });
}

function nativePlatform(revision, files, { origin, validateTarget, check }) {
  const diagnosis = read('diagnosis.json');
  const { serial, packageName, buildSha256 } = replayNative(join(root, 'inputs'));
  validateTarget({ serial, packageName, devices: [serial], origin });
  check('diagnostic probe build', diagnosis.replay.build, buildSha256);
  check('diagnostic source revision', diagnosis.replay.revision, revision);
  verifyDiagnosis(diagnosis);

  const bundleSha256 = read('native-bundle-hashes.json')[1].Hash.toLowerCase();
  assert.match(bundleSha256, /^[a-f0-9]{64}$/);
  files.add('native-bundle-hashes.json');
  return platform('native-baseline.json', { revision, host: 'android-probe', serial, packageName, buildSha256, bundleSha256 }, files);
}

export function happy({ output, check, origin, validateTarget }) {
  const revision = head();
  const identities = baselines(revision, check);
  const files = new Set(['diagnosis.json', 'diagnosis.md', ...readdirSync(join(root, 'inputs')).map(f => 'inputs/' + f)]);
  for (const file of ['web-findings.json', 'web-tail-diagnosis.md', 'diagnostic-matrix.json']) {
    if (existsSync(join(root, file))) files.add(file);
  }
  const native = nativePlatform(revision, files, { origin, validateTarget, check });
  const webBuild = 'web/build.json';
  if (existsSync(join(root, webBuild))) files.add(webBuild);
  const webFile = existsSync(join(root, 'web-baseline.json')) ? 'web-baseline.json' : 'web/progress.json';
  const web = platform(webFile, { revision, host: 'web',
    buildSha256: files.has(webBuild) ? digest(readFileSync(artifact(webBuild))) : null }, files);
  const stress = supplemental(revision, native, files);
  const index = { revision, identities, native, stress, web, relativeTo: relative(output, root),
    timing: 'DOM and emulator observations only. No presentation, release comparison or ratio.',
    diagnosis: 'diagnosis.json', raw: freezeFiles(files) };
  save(output, 'index.json', index);
  check('both platforms captured', Boolean(native.runs.length && web.runs.length), true);
  check('web batch finalized', webFile, 'web-baseline.json');
  check('stress and recovery recorded separately', stress.missing.length, 0);
  check('required routes trials and media complete', native.missing.length + web.missing.length, 0);
}
