import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

let cwd: string;
const driver = 'scripts/qa/pulse.mjs';
const valid = ['--task', '2', '--case', 'happy'];

beforeEach(() => {
  cwd = mkdtempSync(resolve('node_modules/pulse-driver-'));
});

afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function run(args: string[], script = resolve(driver), env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8', timeout: 10_000 });
  expect(result.error).toBeUndefined();
  return result;
}

function moduleWith(source: string, env = process.env) {
  const dir = join(cwd, 'pulse');
  mkdirSync(dir);
  copyFileSync(driver, join(cwd, 'pulse.mjs'));
  for (const file of ['guard.mjs', 'fixture.mjs']) {
    const url = pathToFileURL(resolve('scripts/qa/pulse', file));
    writeFileSync(join(dir, file), `export * from '${url.href}';`);
  }
  writeFileSync(join(dir, 'task-42.mjs'), source);
  return run(['--task', '42', '--case', 'happy'], 'pulse.mjs', env);
}

it('isolates the browser build from an inherited test environment before importing the task', () => {
  writeFileSync(join(cwd, 'index.html'), '<script type="module" src="/entry.js"></script>');
  writeFileSync(join(cwd, 'entry.js'), 'console.log(process.env.NODE_ENV)');
  const result = moduleWith(`
    import { build } from 'vite';
    const inherited = process.env.NODE_ENV;
    export async function happy({ check }) {
      check('clean import', inherited ?? null, null);
      const { output } = await build({ configFile: false, envDir: false, logLevel: 'error', build: { write: false } });
      check('production bundle', output.find(file => file.isEntry).code.includes('production'), true);
    }
  `, { ...process.env, NODE_ENV: 'test' });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).environment).toMatchObject({ inheritedNodeEnv: 'test', finalNodeEnv: 'production' });
});

it('isolates checkout identity from inherited Git settings', () => {
  const result = spawnSync(process.execPath, [resolve(driver), ...valid], {
    cwd, encoding: 'utf8', env: { ...process.env, GIT_DIR: 'missing-git-dir' },
  });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).revision).toMatch(/^[0-9a-f]{40}$/);
});

it('refuses a different checkout before creating an artifact root', () => {
  expect(spawnSync('git', ['init', '--quiet'], { cwd }).status).toBe(0);
  const result = run(valid);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('checkout');
  expect(existsSync(join(cwd, '.omo'))).toBe(false);
});

it('fails on an unwritable artifact root without disclosing paths', () => {
  writeFileSync(join(cwd, '.omo'), 'occupied');
  const result = run(valid);
  expect(result.status).toBe(1);
  expect(result.stderr).not.toContain(cwd);
  expect(result.stderr).toContain('Task 2 happy');
});

it('replays the same money and clock in separate runs and cleans temporary state', () => {
  const receipts = [run(valid), run(valid)].map(result => {
    expect(result.status, result.stderr).toBe(0);
    const receipt = JSON.parse(result.stdout);
    expect(receipt.result).toBe('pass');
    expect(receipt.assertions).toContain('distinct storage');
    expect(existsSync(join(cwd, receipt.output, 'scratch'))).toBe(false);
    expect(JSON.parse(readFileSync(join(cwd, receipt.output, 'happy.json'), 'utf8'))).toEqual(receipt);
    return receipt;
  });
  expect(receipts[0].output).not.toBe(receipts[1].output);
  expect(receipts[0].sourceSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(receipts[1].sourceSha256).toBe(receipts[0].sourceSha256);
  expect(receipts[0].actual.totalCents).toEqual(receipts[1].actual.totalCents);
});

it('verifies all four rejections against the real guard and fixture validator', () => {
  const result = run(['--task', '2', '--case', 'failure']);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).assertions).toEqual([
    'production package refused', 'external origin refused', 'unknown serial refused', 'corrupt total refused',
  ]);
});

it.each([
  [], ['--task', '2'], [...valid, '--case', 'failure'], ['--task', '../injected', '--case', 'happy'],
  ['--task', '02', '--case', 'happy'], ['--task', '2', '--case', 'constructor'], [...valid, '--injected'],
].map(args => ({ args })))('rejects invalid arguments $args without reflecting input', ({ args }) => {
  const result = run(args);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Usage');
  expect(result.stderr).not.toContain('injected');
});

it('refuses an unknown task even with a stale pass in a dirty workspace', () => {
  const stale = join(cwd, 'happy.json');
  writeFileSync(stale, '{"result":"pass"}');
  const result = run(['--task', '99999', '--case', 'happy']);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Task 99999 happy');
  expect(readFileSync(stale, 'utf8')).toBe('{"result":"pass"}');
});

it('awaits a discovered case and provides an isolated fixture and browser profile', () => {
  const result = moduleWith(`
    import { existsSync } from 'node:fs';
    export async function happy({ fixture, profile, database, check }) {
      await Promise.resolve();
      check('fixture loaded', fixture.transactions.length, 50);
      check('profile created', existsSync(profile), true);
      check('database isolated', database.startsWith(profile), false);
    }
  `);
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).assertions).toEqual(['fixture loaded', 'profile created', 'database isolated']);
});

it.each([
  ['missing case', 'export function failure() {}'],
  ['wrong local port', `export function happy({check, validateTarget, origin}) {
    validateTarget({ serial: 'emulator-5554', devices: ['emulator-5554'], packageName: 'com.lofuyu.borderledger.probe',
      origin: origin.endsWith(':13101') ? 'http://127.0.0.1:13102' : 'http://127.0.0.1:13101' });
    check('other origin', true, true);
  }`],
  ['fake success', 'export function happy() { return { result: "pass", assertions: ["ok"] }; }'],
  ['premature exit', 'export function happy() { process.exit(0); }'],
  ['caught mismatch', 'export function happy({check}) { try { check("wrong", 1, 2); } catch {} check("ok", 1, 1); }'],
  ['empty check', 'export function happy({check}) { check("empty"); }'],
  ['failed check', 'export function happy({check}) { check("wrong", 1, 2); }'],
  ['exception after pass', 'export function happy({check}) { check("ok", 1, 1); throw Error("private-input"); }'],
])('rejects %s without disclosing payloads', (_, source) => {
  const result = moduleWith(source);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Task 42 happy');
  expect(result.stderr).not.toContain('private-input');
  const root = join(cwd, '.omo/evidence/pulse-phase-6');
  const [runId] = readdirSync(root);
  expect(existsSync(join(root, runId, 'scratch'))).toBe(false);
  expect(JSON.parse(readFileSync(join(root, runId, 'happy.json'), 'utf8')).result).toBe('fail');
  expect(result.stdout).not.toContain('"result":"pass"');
});
