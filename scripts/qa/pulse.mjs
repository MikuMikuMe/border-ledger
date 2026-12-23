import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createFixture, validateFixture } from './pulse/fixture.mjs';
import { validateTarget } from './pulse/guard.mjs';

const [taskFlag, task, caseFlag, scenario] = process.argv.slice(2);
if (process.argv.length !== 6 || taskFlag !== '--task' || !/^[1-9]\d{0,8}$/.test(task)
    || caseFlag !== '--case' || !['happy', 'failure'].includes(scenario)) {
  console.error('Usage: node scripts/qa/pulse.mjs --task N --case happy|failure');
  process.exit(1);
}

function allocate() {
  const root = '.omo/evidence/pulse-phase-6';
  mkdirSync(root, { recursive: true });
  const output = mkdtempSync(join(root, 'run-'));
  const scratch = join(output, 'scratch');
  const profile = join(scratch, 'profile');
  mkdirSync(profile, { recursive: true });
  return { output, scratch, profile, database: join(scratch, 'ledger.sqlite') };
}

function git(...args) {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_OPTIONAL_LOCKS: '0' };
  return execFileSync('git', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function recordCheck({ assertions, errors }, name, actual, expected) {
  const validName = typeof name === 'string' && /^[\w -]{1,80}$/.test(name);
  const matches = expected !== undefined && isDeepStrictEqual(actual, expected);
  if (!validName || !matches) {
    errors.push(`Assertion ${assertions.length + 1} failed`);
    throw Error();
  }
  assertions.push(name);
}

// A task may exit early or leave a rejected promise after its last assertion.
function finish(paths, receipt, code) {
  rmSync(paths.scratch, { recursive: true, force: true });
  if (code || receipt.result !== 'pass') {
    receipt.result = 'fail';
    if (!receipt.errors.length) receipt.errors.push('incomplete run');
    console.error(`Task ${task} ${scenario} failed: ${receipt.errors.join(', ')}`);
    process.exitCode = 1;
  }
  const json = JSON.stringify(receipt);
  writeFileSync(join(paths.output, scenario + '.json'), json + '\n', { flag: 'wx' });
  if (receipt.result === 'pass') console.log(json);
}

function artifactError() {
  console.error(`Task ${task} ${scenario} failed: cannot create, clean or write artifacts`);
  process.exitCode = 1;
}

function localTarget(origin, target) {
  validateTarget(target);
  if (target.origin !== origin) throw Error('Wrong run origin');
}

function nodeEnv() {
  const value = process.env.NODE_ENV;
  return [undefined, 'development', 'test', 'production'].includes(value) ? value ?? 'unset' : 'other';
}

async function run(paths, checkout) {
  const server = createServer(socket => socket.destroy());
  const assertions = [];
  let stage = 'fixture preflight';
  const receipt = {
    task: Number(task), case: scenario, command: `node scripts/qa/pulse.mjs --task ${task} --case ${scenario}`,
    ...checkout, output: paths.output, environment: { node: process.version, platform: process.platform, inheritedNodeEnv: nodeEnv() },
    expected: 'all named checks pass', actual: {}, assertions, errors: [], result: 'fail',
  };
  process.once('exit', code => {
    try {
      receipt.environment.finalNodeEnv = nodeEnv();
      finish(paths, receipt, code);
    } catch {
      artifactError();
    }
  });
  const check = recordCheck.bind(null, receipt);
  try {
    const fixture = createFixture({ rows: 50, seed: 'baseline' });
    validateFixture(fixture);
    stage = 'reserve loopback port';
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;
    Object.assign(receipt.environment, { origin, storageId: fixture.storageId, clock: fixture.clock, fixtureRevision: fixture.revision });
    stage = 'load task module';
    // Let Vite builds and Vitest subprocesses select their own defaults.
    delete process.env.NODE_ENV;
    const execute = (await import(`./pulse/task-${task}.mjs`))[scenario];
    stage = 'find scenario';
    if (typeof execute !== 'function') throw Error();
    stage = 'execute scenario';
    const context = { ...paths, checkout, fixture, check, origin, server, validateTarget: localTarget.bind(null, origin) };
    const observations = await execute(context);
    stage = 'verify unchanged checkout';
    verifyCheckout(checkout);
    stage = 'verify assertions';
    if (!assertions.length || receipt.errors.length) throw Error();
    receipt.actual = task === '2' ? observations : { passed: assertions.length };
    if (task === '41' && scenario === 'happy') receipt.dossier = observations;
    receipt.result = 'pass';
  } catch {
    receipt.errors.push(stage);
  } finally {
    server.close();
  }
}

function verifyCheckout({ revision, sourceSha256 }) {
  const current = identifyCheckout();
  if (revision !== current.revision || sourceSha256 !== current.sourceSha256) throw Error();
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function sourceDigest(root) {
  const tracked = git('-C', root, 'diff', '--no-renames', '--name-only', '-z', 'HEAD');
  const added = git('-C', root, 'ls-files', '--others', '--exclude-standard', '-z',
    '--', 'scripts', 'src', 'shared', 'tests', 'worker', 'mobile', 'android');
  const names = new Set((tracked + added).split('\0').filter(Boolean));
  const files = [...names].sort().map(name => {
    const path = join(root, name);
    return [name, existsSync(path) ? digest(readFileSync(path)) : null];
  });
  return digest(JSON.stringify(Object.fromEntries(files)));
}

function identifyCheckout() {
  try {
    const root = resolve(git('rev-parse', '--show-toplevel'));
    if (resolve(git('-C', import.meta.dirname, 'rev-parse', '--show-toplevel')) !== root) throw Error();
    return {
      revision: git('rev-parse', 'HEAD'),
      sourceSha256: sourceDigest(root),
      dirty: Boolean(git('status', '--porcelain', '--untracked-files=normal')),
    };
  } catch {
    console.error(`Task ${task} ${scenario} failed: cannot verify checkout`);
    process.exit(1);
  }
}

const checkout = identifyCheckout();
try {
  await run(allocate(), checkout);
} catch {
  artifactError();
}
