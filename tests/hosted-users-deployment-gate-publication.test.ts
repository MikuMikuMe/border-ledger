import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { fingerprint } from '../scripts/hosted-users-gate.mjs';

const revision = 'b'.repeat(40);
const digest = 'a'.repeat(64);
const cli = resolve('scripts/hosted-users-cutover.mjs');
const adapter = pathToFileURL(resolve('tests/helpers/publication-sqlite.mjs')).href;
const worker = readFileSync('.github/workflows/deploy.yml', 'utf8');
const android = readFileSync('.github/workflows/android-release.yml', 'utf8').split('  publish-release:')[1];
const migration = 'run: npx wrangler d1 migrations apply';
const gate = 'run: node scripts/hosted-users-cutover.mjs feature-schema';
const deploy = 'command: deploy --env production';
const health = 'run: node scripts/hosted-users-cutover.mjs android-publication';
let cwd: string;

function database(through = '9999', sharingChange?: (sql: string) => string, phase = 'active') {
  cwd = mkdtempSync(resolve(tmpdir(), 'publication-'));
  const production = { d1_databases: [{ binding: 'DB', database_id: 'test-db' }] };
  writeFileSync(resolve(cwd, 'wrangler.jsonc'), JSON.stringify({ env: { production } }));
  const db = new DatabaseSync(resolve(cwd, 'fixture.sqlite'));
  db.exec('BEGIN; CREATE TABLE d1_migrations(name TEXT PRIMARY KEY)');
  for (const name of readdirSync('worker/migrations').sort()) {
    if (!/^\d{4}-.*\.sql$/.test(name) || name.slice(0, 4) > through) continue;
    const sql = readFileSync(resolve('worker/migrations', name), 'utf8');
    db.exec(sharingChange && name === '0045-pulse-sharing.sql' ? sharingChange(sql) : sql);
    db.prepare('INSERT INTO d1_migrations VALUES (?)').run(name);
  }
  const hash = fingerprint([{ issuer: 'issuer', subject: 'fixture', user_id: 'owner' }]);
  db.exec("INSERT INTO user_identities(issuer,subject,user_id) VALUES ('issuer','fixture','owner')");
  db.prepare(`INSERT INTO hosted_users_activation VALUES
    (1,1,'production','test-db',?,'0027-hosted-users-activation.sql',?,?,'test',?,'2026-10-26',?,?)`)
    .run(revision, digest, hash, phase, phase === 'active' ? digest : null, phase === 'active' ? '2026-10-27' : null);
  db.exec('COMMIT');
  return db;
}

afterEach(() => { if (cwd) rmSync(cwd, { recursive: true, force: true }); });

function run(command: string, status: number, deployed = revision, mode: string | { pulseMode?: string; ancestry?: boolean } = 'active') {
  const pulseMode = typeof mode === 'string' ? mode : (mode.pulseMode ?? 'active');
  const ancestry = typeof mode === 'string' ? false : (mode.ancestry ?? false);
  const result = spawnSync(process.execPath, ['--import', adapter, cli, command], {
    cwd, timeout: 10000, encoding: 'utf8',
    env: {
      SystemRoot: process.env.SystemRoot, TEMP: cwd, TMP: cwd, SOURCE_SHA: revision, DEPLOYED: deployed,
      PULSE_BRIDGE_REVISION: revision, PULSE_MODE: pulseMode, DEPLOYED_ANCESTRY: String(ancestry),
      HOSTED_USERS_ACTIVATION_SHA256: digest, CLOUDFLARE_ACCESS_CLIENT_ID: 'test', CLOUDFLARE_ACCESS_CLIENT_SECRET: 'test',
    },
  });
  expect(result.status, result.stderr).toBe(status);
  expect(result.stdout + result.stderr).not.toContain('private-fixture');
  if (status === 0) expect(result.stdout).toContain(command + ' passed');
  else expect(result.stderr).toContain('Hosted-user cutover gate failed');
}

function ordered(source: string, steps: string[]) {
  const positions = steps.map(step => source.indexOf(step));
  return positions.every((position, i) => position >= 0 && (!i || position > positions[i - 1]));
}
const steps = ['run: node scripts/hosted-users-cutover.mjs preflight', 'run: node scripts/hosted-users-cutover.mjs writer-preflight', migration, gate, deploy];

describe('Migration happy', () => {
  it('accepts the reviewed bridge before migration', () => {
    database('0043').close();
    run('writer-preflight', 0, revision, 'bridge');
  });
  it('accepts subsequent deployments with the compatible writer after migration', () => {
    database().close();
    run('writer-preflight', 0, 'c'.repeat(40));
    run('writer-preflight', 0, revision, 'recovery');
  });
});

describe('Migration failure', () => {
  it('blocks an unreviewed bridge and premature activation before migration', () => {
    database('0044').close();
    run('writer-preflight', 1, 'c'.repeat(40), 'bridge');
    run('writer-preflight', 1);
    run('writer-preflight', 1, revision, '');
  });
  it('blocks publication when activation was interrupted', () => {
    database('0045', undefined, 'prepared').close();
    run('writer-preflight', 1);
    run('android-publication', 1);
  });
  it('blocks a missing table even if the Worker reports the expected revision', () => {
    const db = database();
    db.exec('DROP TABLE pulse_permissions');
    db.close();
    run('feature-schema', 1);
    run('android-publication', 1);
  });
  it('refuses a rollback to a server without revocation support', () => {
    database().close();
    run('writer-preflight', 1, revision, '');
    for (const mode of ['bridge', 'recovery', '']) run('android-publication', 1, revision, mode);
  });
});

describe('Publication happy', () => {
  it('accepts migrated SQLite and prior client reads without exporting personal rows', () => {
    const db = database();
    db.exec(`INSERT INTO ai_credentials(ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision)
      VALUES ('personal','owner','openai','private-fixture','private-fixture','private-fixture','private-fixture','r1')`);
    db.exec("INSERT INTO categories(ledger_id,name,name_key) VALUES ('personal','private-fixture','legacy')");
    db.exec("INSERT INTO pulse_settings(ledger_id,user_id) VALUES ('personal','owner')");
    db.exec("INSERT INTO pulse_sharing VALUES ('personal','owner','openai','r1',1,0)");
    db.close();
    run('preflight', 0);
    run('feature-schema', 0);
    run('android-publication', 0);
    const prior = new DatabaseSync(resolve(cwd, 'fixture.sqlite'), { readOnly: true });
    expect(prior.prepare("SELECT name FROM categories WHERE name_key='legacy'").get()).toEqual({ name: 'private-fixture' });
    prior.close();
  });
  it('requires post-migration and Android publication checks in order', () => {
    expect(ordered(worker, steps)).toBe(true);
    expect(ordered(android, [health, 'gh release create'])).toBe(true);
  });
});

describe('Publication failure', () => {
  it('blocks healthy revision on legacy schema after successful historic preflight', () => {
    database('0027').close();
    run('preflight', 0);
    run('android-publication', 1);
    run('feature-schema', 1);
  });
  it.each([
    ...['pulse_memory_forget', 'pulse_memory_limit', 'pulse_revoke_provider', 'category_identity_redirect',
      'category_identity_redirect_update', 'category_identity_fresh_create', 'pulse_reset_sharing',
      'pulse_provider_removed'].map(name => ['missing ' + name, 'DROP TRIGGER ' + name]),
    ...['endpoint', 'model', 'ciphertext', 'iv'].map(name =>
      ['missing provider ' + name, 'ALTER TABLE ai_credentials RENAME COLUMN ' + name + ' TO missing_' + name]),
    ['inert trigger', 'DROP TRIGGER pulse_memory_forget; CREATE TRIGGER pulse_memory_forget AFTER DELETE ON pulse_memory BEGIN SELECT 1; END'],
    ['wrong trigger target', 'DROP TRIGGER category_identity_redirect; CREATE TRIGGER category_identity_redirect AFTER INSERT ON categories BEGIN UPDATE category_identities SET name=NULL WHERE ledger_id=NEW.ledger_id AND name=NEW.name; END'],
    ['missing preference', 'ALTER TABLE ai_analysis_preferences DROP COLUMN transaction_details'],
    ['missing category field', 'ALTER TABLE category_layout DROP COLUMN removal_token'],
    ['missing table', 'DROP TABLE pulse_review_operations'],
    ['missing index', 'DROP INDEX merchant_aliases_canonical_idx'],
    ['wrong uniqueness', 'DROP INDEX ledgers_owner_pair_idx; CREATE INDEX ledgers_owner_pair_idx ON ledgers(id,user_id)'],
    ['wrong order', 'DROP INDEX merchant_aliases_canonical_idx; CREATE INDEX merchant_aliases_canonical_idx ON merchant_aliases(canonical_key,ledger_id)'],
    ['missing tracker', "DELETE FROM d1_migrations WHERE name LIKE '0044-%'"],
    ['missing sharing migration', "DELETE FROM d1_migrations WHERE name LIKE '0045-%'"],
    ['missing sharing table', 'DROP TABLE pulse_sharing'],
    ['missing sharing field', 'ALTER TABLE pulse_sharing RENAME COLUMN transaction_details TO missing_details'],
  ])('rejects %s on current schema', (_, fault) => {
    const db = database();
    db.exec(fault);
    db.close();
    run('android-publication', 1);
    run('feature-schema', 1);
  });
  it.each([
    ['provider revision', 'provider,configuration_revision) REFERENCES ai_credentials(ledger_id,user_id,provider,revision)', 'provider) REFERENCES ai_credentials(ledger_id,user_id,provider)'],
    ['owner scope', 'REFERENCES pulse_settings(ledger_id,user_id)', 'REFERENCES ai_analysis_preferences(ledger_id,user_id)'],
    ['sharing flag constraint', 'CHECK(transaction_details IN (0,1))', 'CHECK(transaction_details IN (0,1,2))'],
  ])('rejects a sharing table with drift in the %s', (_, from, to) => {
    const db = database('0045', sql => sql.replace(from, to));
    db.close();
    run('android-publication', 1);
    run('feature-schema', 1);
  });
  it('still blocks a mismatched backend revision', () => {
    database().close();
    run('android-publication', 1, 'c'.repeat(40));
  });
  it('accepts a newer descendant backend revision with a full schema', () => {
    database().close();
    run('android-publication', 0, 'c'.repeat(40), { ancestry: true });
  });
  it('blocks a newer revision that is not a descendant of the release source', () => {
    database().close();
    run('android-publication', 1, 'c'.repeat(40), { ancestry: false });
  });
  it('detects premature publication and reversed migrations', () => {
    expect(ordered(worker.replace(deploy, ''), steps)).toBe(false);
    const early = worker.replace(gate, '').replace(migration, gate + '\n' + migration);
    expect(ordered(early, steps)).toBe(false);
    const late = android.replace(health, '') + '\n' + health;
    expect(ordered(late, [health, 'gh release create'])).toBe(false);
  });
});
