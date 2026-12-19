import { execFileSync } from 'node:child_process';
import { realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { correlate } from './timing.mjs';

function save(output, name, data) {
  writeFileSync(join(output, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}

function captureDirectory() {
  const root = realpathSync('.omo/evidence/pulse-phase-6');
  const candidate = process.env.PULSE_NATIVE_CAPTURE;
  if (!candidate) throw Error('Missing native capture');
  const inside = path => {
    const local = relative(root, path);
    if (isAbsolute(local)) throw Error('Wrong evidence volume');
    if (!local || local.startsWith('..')) throw Error('Outside QA evidence');
  };
  inside(resolve(candidate));
  const directory = realpathSync(candidate);
  inside(directory);
  return directory;
}

async function nativeReplay({ origin, check, validateTarget, fixture }) {
  const directory = captureDirectory();
  const { replayNative } = await import('../../../mobile/qa/pulse-native.mjs');
  const trace = replayNative(directory);
  const { serial, packageName, seed, revision, buildSha256 } = trace;
  // Offline replay checks the captured target format. Live device discovery belongs to the recorder.
  validateTarget({ origin, serial, packageName, devices: [serial] });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_OPTIONAL_LOCKS: '0' },
  }).trim();
  check('native replay host', trace.host, 'android-probe');
  check('native capture revision', revision, head);
  check('native installed build', /^[a-f0-9]{64}$/i.test(buildSha256), true);
  check('native seed size', seed.transactions, fixture.rows);
  const { host, events, frames, method } = trace;
  return { host, events, frames, method, serial, packageName, seed, revision, buildSha256 };
}

function verify(check, label, timing, required) {
  check(label + ' all inputs matched', timing.usable, timing.total);
  check(label + ' required actions', required.every(action => timing.samples.some(s => s.action === action)), true);
  check(label + ' probes excluded from presentation', timing.presented, 0);
}

async function capture(context) {
  const { check, output } = context;
  const replay = await nativeReplay(context);
  // Playwright creates its browser profile in the process temp directory.
  const profile = resolve(context.profile);
  Object.assign(process.env, { TEMP: profile, TMP: profile, TMPDIR: profile });
  const { captureWeb } = await import('./web.mjs');
  const live = await captureWeb(context);
  check('web capture host', live.host, 'web');
  const timing = { replay: correlate(replay), live: correlate(live) };
  verify(check, 'native', timing.replay, ['picker', 'query', 'spending', 'activity', 'refresh']);
  verify(check, 'web', timing.live, ['picker', 'query']);
  save(output, 'trace.json', { replay, live });
  save(output, 'timing.json', timing);
  return replay;
}

export async function happy(context) {
  await capture(context);
}

function inject({ host, events, frames }, action, change) {
  const input = events.find(event => event.kind === 'input' && event.action === action);
  const matches = event => event.id === input.id;
  const fault = { host, events: events.filter(matches), frames: frames.filter(matches) };
  const index = fault.events.findIndex(event => event.kind === 'usable');
  fault.events[index] = change(input, fault.events[index]);
  return { fault, result: correlate(fault) };
}

export async function failure(context) {
  const replay = await capture(context);
  const faults = {
    heading: inject(replay, 'picker', (_, row) => ({ ...row, content: 'Search or add a category', selectable: false })),
    dropped: inject(replay, 'refresh', ({ id, route, revision }, { at }) => ({ id, route, revision, at, kind: 'request' })),
    late: inject(replay, 'query', (input, row) => ({ ...row, revision: input.previousRevision })),
  };
  save(context.output, 'faults.json', faults);
  const expected = { heading: 'missing selectable row', dropped: 'incomplete sequence', late: 'wrong revision' };
  for (const [name, { result }] of Object.entries(faults)) {
    context.check(name + ' retained and rejected', [result.total, result.usable, result.presented], [1, 0, 0]);
    context.check(name + ' cause', result.samples[0].reason, expected[name]);
  }
}
