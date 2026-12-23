import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { createD1Fixture, currentMigrationNames } from './helpers/d1';
import {
  LedgerAccessError,
  LedgerUnavailableError,
  normalizeAllowlistEmail,
  resolveLedgerContextWithEmail,
} from '../worker/tenant-context';
import { resolveMobileIdentity, type MobileAuthConfig } from '../worker/mobile-auth';

export const ALLOWLIST_EMAIL = 'allowlisted@example.com';
export const ALLOWLIST_USER_ID = 'a1'.repeat(32);
export const ALLOWLIST_LEDGER_ID = 'b2'.repeat(32);
export const ALLOWLIST_CONTEXT = { userId: ALLOWLIST_USER_ID, ledgerId: ALLOWLIST_LEDGER_ID };
const OWNER_CONTEXT = { userId: 'owner', ledgerId: 'personal' };
const ISSUER = 'https://fixture.cloudflareaccess.com';

const fixtures: Array<{ close(): void } | { dispose(): Promise<void> }> = [];
afterEach(async () => {
  while (fixtures.length) {
    const fixture = fixtures.pop()!;
    if ('close' in fixture) fixture.close();
    else await fixture.dispose();
  }
});

function sqliteFixture() {
  const fixture = createSqliteD1Fixture();
  fixtures.push(fixture);
  return fixture.db;
}

type AllowlistDb = ReturnType<typeof createSqliteD1Fixture>['db'];

async function provisionOwner(db: AllowlistDb, subject = 'owner-subject') {
  await db.prepare('INSERT INTO user_identities(issuer,subject,user_id) VALUES (?,?,?)')
    .bind(ISSUER, subject, 'owner').run();
}

/** Test-local fixture seed mirroring the operator-created row: migration 0047 creates only the table. */
async function seedAllowlist(db: AllowlistDb) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO users (id, status) VALUES (?, ?)').bind(ALLOWLIST_USER_ID, 'active'),
    db.prepare('INSERT OR IGNORE INTO ledgers (id, user_id) VALUES (?, ?)').bind(ALLOWLIST_LEDGER_ID, ALLOWLIST_USER_ID),
    db.prepare('INSERT OR IGNORE INTO ledger_preferences (ledger_id) VALUES (?)').bind(ALLOWLIST_LEDGER_ID),
    db.prepare('INSERT INTO ledger_email_allowlist (email, user_id, ledger_id) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(ALLOWLIST_EMAIL, ALLOWLIST_USER_ID, ALLOWLIST_LEDGER_ID),
  ]);
}

const mobileConfig: MobileAuthConfig = {
  canonicalOrigin: 'https://pf.example.com',
  callbackUrl: 'https://pf.example.com/android/auth/callback',
  environment: 'test',
  accessAuthorizationUrl: 'https://pf.example.com/authorize',
  sessionEncryptionKey: 'email-allowlist-mobile-session-key',
  approvedAccessIssuers: [ISSUER],
  approvedAccessAudiences: ['fixture-audience'],
};

describe('email allowlist identity resolution', () => {
  it('normalizes email claims (trim/lowercase) and rejects malformed values', () => {
    expect(normalizeAllowlistEmail('  Allowlisted@Example.COM ')).toBe(ALLOWLIST_EMAIL);
    expect(normalizeAllowlistEmail(ALLOWLIST_EMAIL)).toBe(ALLOWLIST_EMAIL);
    expect(normalizeAllowlistEmail(null)).toBeNull();
    expect(normalizeAllowlistEmail(undefined)).toBeNull();
    expect(normalizeAllowlistEmail('')).toBeNull();
    expect(normalizeAllowlistEmail('  ')).toBeNull();
    expect(normalizeAllowlistEmail('no-at-sign')).toBeNull();
    expect(normalizeAllowlistEmail('two@@example.com')).toBeNull();
    expect(normalizeAllowlistEmail('a@example')).toBeNull();
    expect(normalizeAllowlistEmail('a b@example.com')).toBeNull();
  });

  it('enrolls an allowlisted GitHub-style subject once and resolves the new separate ledger', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    const identity = { issuer: ISSUER, subject: 'github-allowlisted', email: ALLOWLIST_EMAIL };
    await expect(resolveLedgerContextWithEmail(db, identity)).resolves.toEqual(ALLOWLIST_CONTEXT);
    expect(await db.prepare('SELECT issuer,subject,user_id FROM user_identities WHERE user_id=?').bind(ALLOWLIST_USER_ID).all())
      .toEqual({ results: [{ issuer: ISSUER, subject: 'github-allowlisted', user_id: ALLOWLIST_USER_ID }] });
    // Idempotent: a second login creates no duplicate mapping.
    await expect(resolveLedgerContextWithEmail(db, identity)).resolves.toEqual(ALLOWLIST_CONTEXT);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE user_id=?').bind(ALLOWLIST_USER_ID).first())
      .toEqual({ count: 1 });
  });

  it('lets the same email arriving with a different subject (one-time PIN / other IdP) reach the same ledger', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    const pin = { issuer: ISSUER, subject: 'pin-subject-1', email: ALLOWLIST_EMAIL };
    const github = { issuer: ISSUER, subject: 'github-allowlisted', email: ALLOWLIST_EMAIL };
    await expect(resolveLedgerContextWithEmail(db, pin)).resolves.toEqual(ALLOWLIST_CONTEXT);
    await expect(resolveLedgerContextWithEmail(db, github)).resolves.toEqual(ALLOWLIST_CONTEXT);
    expect((await db.prepare('SELECT subject FROM user_identities WHERE user_id=? ORDER BY subject').bind(ALLOWLIST_USER_ID).all())
      .results.map((row) => (row as { subject: string }).subject)).toEqual(['github-allowlisted', 'pin-subject-1']);
  });

  it('matches the verified email claim case-insensitively and trims whitespace', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'mixed-case', email: '  Allowlisted@Example.COM ' }))
      .resolves.toEqual(ALLOWLIST_CONTEXT);
  });

  it('rejects a non-allowlisted verified email without creating any mapping', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await provisionOwner(db);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'stranger', email: 'stranger@example.com' }))
      .rejects.toBeInstanceOf(LedgerAccessError);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE subject=?').bind('stranger').first())
      .toEqual({ count: 0 });
    expect(await db.prepare('SELECT COUNT(*) AS count FROM users').first()).toEqual({ count: 2 });
    expect(await db.prepare('SELECT COUNT(*) AS count FROM ledgers').first()).toEqual({ count: 2 });
  });

  it('rejects a missing or malformed email claim for an unknown subject without enrolling', async () => {
    const db = sqliteFixture();
    for (const email of [undefined, null, '', '   ', 'not-an-email']) {
      await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'unknown-subject', email }))
        .rejects.toMatchObject({ code: 'access_not_enabled', status: 403 });
    }
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE subject=?').bind('unknown-subject').first())
      .toEqual({ count: 0 });
  });

  it('keeps the owner on owner/personal, including when claiming the allowlisted email with the owner subject', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await provisionOwner(db);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'owner-subject', email: ALLOWLIST_EMAIL }))
      .rejects.toBeInstanceOf(LedgerAccessError);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'owner-subject' })).resolves.toEqual(OWNER_CONTEXT);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'owner-subject', email: 'owner@example.com' }))
      .resolves.toEqual(OWNER_CONTEXT);
    expect(await db.prepare("SELECT user_id FROM user_identities WHERE subject='owner-subject'").first()).toEqual({ user_id: 'owner' });
  });

  it('does not let an allowlisted email with a foreign subject take over the new ledger', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await provisionOwner(db);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'github-allowlisted', email: ALLOWLIST_EMAIL }))
      .resolves.toEqual(ALLOWLIST_CONTEXT);
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'owner-subject', email: ALLOWLIST_EMAIL }))
      .rejects.toBeInstanceOf(LedgerAccessError);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities').first()).toEqual({ count: 2 });
  });

  it('fails closed when the allowlist user is disabled, even for a brand-new subject', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await db.prepare('UPDATE users SET status=? WHERE id=?').bind('disabled', ALLOWLIST_USER_ID).run();
    await expect(resolveLedgerContextWithEmail(db, { issuer: ISSUER, subject: 'new-subject', email: ALLOWLIST_EMAIL }))
      .rejects.toBeInstanceOf(LedgerAccessError);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE subject=?').bind('new-subject').first())
      .toEqual({ count: 0 });
  });

  it('preserves exact-subject resolution for already-enrolled mobile identities', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    const identity = { issuer: ISSUER, audience: 'fixture-audience', subject: 'pin-subject-1', email: ALLOWLIST_EMAIL };
    await expect(resolveMobileIdentity(db, identity, mobileConfig)).resolves.toEqual(ALLOWLIST_CONTEXT);
    await expect(resolveMobileIdentity(db, { ...identity, email: undefined }, mobileConfig)).resolves.toEqual(ALLOWLIST_CONTEXT);
    await expect(resolveMobileIdentity(db, { ...identity, email: 'other@example.com' }, mobileConfig)).resolves.toEqual(ALLOWLIST_CONTEXT);
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE user_id=?').bind(ALLOWLIST_USER_ID).first())
      .toEqual({ count: 1 });
  });

  it('enrolls through the mobile identity path and rejects unknown emails there too', async () => {
    const db = sqliteFixture();
    await seedAllowlist(db);
    await expect(resolveMobileIdentity(db, { issuer: ISSUER, audience: 'fixture-audience', subject: 'mobile-pin', email: ALLOWLIST_EMAIL }, mobileConfig))
      .resolves.toEqual(ALLOWLIST_CONTEXT);
    await expect(resolveMobileIdentity(db, { issuer: ISSUER, audience: 'fixture-audience', subject: 'mobile-stranger', email: 'stranger@example.com' }, mobileConfig))
      .rejects.toThrow('Access is not enabled');
    expect(await db.prepare('SELECT COUNT(*) AS count FROM user_identities WHERE subject=?').bind('mobile-stranger').first())
      .toEqual({ count: 0 });
  });
});

describe('email allowlist migration 0047', () => {
  it('creates only the empty allowlist table and leaves the owner untouched', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    fixtures.push(fixture);
    const db = fixture.db;
    expect(await db.prepare('SELECT COUNT(*) AS count FROM ledger_email_allowlist').first()).toEqual({ count: 0 });
    expect(await db.prepare("SELECT COUNT(*) AS count FROM users WHERE id='owner'").first()).toEqual({ count: 1 });
    expect(await db.prepare("SELECT id,user_id FROM ledgers WHERE id='personal'").first()).toEqual({ id: 'personal', user_id: 'owner' });
    expect(await db.prepare('SELECT COUNT(*) AS count FROM users').first()).toEqual({ count: 1 });
    expect(await db.prepare('SELECT COUNT(*) AS count FROM ledgers').first()).toEqual({ count: 1 });
    expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
  });

  it('operator provisioning SQL template creates exactly one separate allowlisted ledger when filled', async () => {
    const template = readFileSync(resolve(process.cwd(), 'scripts/provision-email-allowlist.sql'), 'utf8');
    const sql = template
      .split('<EMAIL>').join(ALLOWLIST_EMAIL)
      .split('<USER_ID>').join(ALLOWLIST_USER_ID)
      .split('<LEDGER_ID>').join(ALLOWLIST_LEDGER_ID);
    const database = new DatabaseSync(':memory:');
    database.exec(readFileSync(resolve(process.cwd(), 'worker/schema.sql'), 'utf8'));
    try {
      database.exec(sql);
      const one = <T>(statement: string) => database.prepare(statement).get(...[] as never[]) as T;
      const all = <T>(statement: string) => database.prepare(statement).all(...[] as never[]) as T[];
      expect(all<{ email: string; user_id: string; ledger_id: string }>('SELECT email,user_id,ledger_id FROM ledger_email_allowlist')).toEqual([
        { email: ALLOWLIST_EMAIL, user_id: ALLOWLIST_USER_ID, ledger_id: ALLOWLIST_LEDGER_ID },
      ]);
      expect(one<{ id: string; status: string }>(`SELECT id,status FROM users WHERE id='${ALLOWLIST_USER_ID}'`))
        .toEqual({ id: ALLOWLIST_USER_ID, status: 'active' });
      expect(one<{ id: string; user_id: string }>(`SELECT id,user_id FROM ledgers WHERE id='${ALLOWLIST_LEDGER_ID}'`))
        .toEqual({ id: ALLOWLIST_LEDGER_ID, user_id: ALLOWLIST_USER_ID });
      expect(ALLOWLIST_LEDGER_ID).not.toBe('personal');
      expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM accounts WHERE ledger_id='${ALLOWLIST_LEDGER_ID}'`)).toEqual({ n: 0 });
      expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE ledger_id='${ALLOWLIST_LEDGER_ID}'`)).toEqual({ n: 0 });
      expect(one<{ id: string; status: string }>(`SELECT id,status FROM users WHERE id='owner'`)).toEqual({ id: 'owner', status: 'active' });
      expect(one<{ id: string; user_id: string }>(`SELECT id,user_id FROM ledgers WHERE id='personal'`)).toEqual({ id: 'personal', user_id: 'owner' });
      expect(one<{ n: number }>(`SELECT COUNT(*) AS n FROM user_identities`)).toEqual({ n: 0 });
      expect(all(`PRAGMA foreign_key_check`)).toEqual([]);
    } finally { database.close(); }
  });

  it('healthy D1 failures still surface as ledger_unavailable through the email resolver', async () => {
    const db = sqliteFixture();
    const wrapped = {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        if (sql.includes('ledger_email_allowlist')) {
          return {
            bind() { return this; },
            all() { return Promise.reject(new Error("Your account has exceeded D1's free tier daily row read limit.")); },
            first() { return Promise.reject(new Error("Your account has exceeded D1's free tier daily row read limit.")); },
            run() { return Promise.reject(new Error("Your account has exceeded D1's free tier daily row read limit.")); },
          } as ReturnType<typeof db.prepare>;
        }
        return stmt;
      },
      batch(statements: Parameters<typeof db.batch>[0]) { return db.batch(statements); },
    } as typeof db;
    await expect(resolveLedgerContextWithEmail(wrapped, { issuer: ISSUER, subject: 'pin-subject-1', email: ALLOWLIST_EMAIL }))
      .rejects.toBeInstanceOf(LedgerUnavailableError);
  });
});
