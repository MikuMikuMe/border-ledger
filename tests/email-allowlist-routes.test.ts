import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
const ALLOWLIST_EMAIL = 'allowlisted@example.com';
const ALLOWLIST_USER_ID = 'a1'.repeat(32);
const ALLOWLIST_LEDGER_ID = 'b2'.repeat(32);
const ALLOWLIST_CONTEXT = { userId: ALLOWLIST_USER_ID, ledgerId: ALLOWLIST_LEDGER_ID };

vi.mock('jose', async (original) => {
  const actual = await original<typeof import('jose')>();
  return {
    ...actual,
    jwtVerify: async (assertion: string) => {
      if (assertion === 'owner-jwt') {
        return { payload: { sub: 'fixture-owner', aud: 'fixture-audience', iss: 'https://fixture.cloudflareaccess.com', email: 'owner@example.com' } };
      }
      if (assertion === 'github-jwt') {
        return { payload: { sub: 'github-subject', aud: 'fixture-audience', iss: 'https://fixture.cloudflareaccess.com', email: ALLOWLIST_EMAIL } };
      }
      if (assertion === 'pin-jwt') {
        return { payload: { sub: 'pin-subject', aud: 'fixture-audience', iss: 'https://fixture.cloudflareaccess.com', email: '  Allowlisted@Example.COM ' } };
      }
      if (assertion === 'stranger-jwt') {
        return { payload: { sub: 'stranger-subject', aud: 'fixture-audience', iss: 'https://fixture.cloudflareaccess.com', email: 'stranger@example.com' } };
      }
      if (assertion === 'noemail-jwt') {
        return { payload: { sub: 'noemail-subject', aud: 'fixture-audience', iss: 'https://fixture.cloudflareaccess.com' } };
      }
      throw new Error('Invalid fixture assertion');
    },
  };
});

const envBase = {
  ACCESS_TEAM_DOMAIN: 'https://fixture.cloudflareaccess.com',
  ACCESS_AUDIENCE: 'fixture-audience',
  LEDGER_APP_ORIGIN: 'https://pf.example.com',
  ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
};

const fixtures: ReturnType<typeof createSqliteD1Fixture>[] = [];
afterEach(() => { while (fixtures.length) fixtures.pop()!.close(); });

async function seedAllowlist(db: ReturnType<typeof createSqliteD1Fixture>['db']) {
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO users (id, status) VALUES (?, ?)').bind(ALLOWLIST_USER_ID, 'active'),
    db.prepare('INSERT OR IGNORE INTO ledgers (id, user_id) VALUES (?, ?)').bind(ALLOWLIST_LEDGER_ID, ALLOWLIST_USER_ID),
    db.prepare('INSERT OR IGNORE INTO ledger_preferences (ledger_id) VALUES (?)').bind(ALLOWLIST_LEDGER_ID),
    db.prepare('INSERT INTO ledger_email_allowlist (email, user_id, ledger_id) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING')
      .bind(ALLOWLIST_EMAIL, ALLOWLIST_USER_ID, ALLOWLIST_LEDGER_ID),
  ]);
}

async function fixture() {
  const value = createSqliteD1Fixture();
  fixtures.push(value);
  await seedAllowlist(value.db);
  await value.db.prepare("INSERT INTO user_identities(issuer,subject,user_id) VALUES ('https://fixture.cloudflareaccess.com','fixture-owner','owner')").run();
  await value.db.prepare("INSERT INTO accounts(id,ledger_id,name,institution,currency,kind,status) VALUES ('owner-account','personal','Owner','Bank','CAD','chequing','connected')").run();
  await value.db.prepare("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES ('owner-tx','personal','owner-account','2026-10-20','Owner purchase',-1234,'CAD','Food','expense','confirmed','manual','owner-fp')").run();
  return value;
}

function request(path: string, assertion: string) {
  return new Request(`https://pf.example.com${path}`, { headers: { 'Cf-Access-Jwt-Assertion': assertion } });
}

describe('email allowlist web routes', () => {
  it('signs the allowlisted email in to its own empty ledger on web', async () => {
    const { db } = await fixture();
    const session = await worker.fetch(request('/api/session', 'github-jwt'), { ...envBase, DB: db } as never);
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual(ALLOWLIST_CONTEXT);

    const accounts = await worker.fetch(request('/api/accounts', 'github-jwt'), { ...envBase, DB: db } as never);
    expect(accounts.status).toBe(200);
    expect(await accounts.json()).toEqual({ accounts: [] });

    const transactions = await worker.fetch(request('/api/transactions', 'github-jwt'), { ...envBase, DB: db } as never);
    expect(transactions.status).toBe(200);
    expect(await transactions.json()).toMatchObject({ transactions: [] });

    expect(await db.prepare('SELECT user_id FROM user_identities WHERE subject=?').bind('github-subject').first())
      .toEqual({ user_id: ALLOWLIST_USER_ID });
  });

  it('reaches the same new ledger via a different subject (one-time PIN) with a case-variant email claim', async () => {
    const { db } = await fixture();
    const session = await worker.fetch(request('/api/session', 'pin-jwt'), { ...envBase, DB: db } as never);
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual(ALLOWLIST_CONTEXT);
    expect(await db.prepare('SELECT user_id FROM user_identities WHERE subject=?').bind('pin-subject').first())
      .toEqual({ user_id: ALLOWLIST_USER_ID });
  });

  it('keeps the owner on owner/personal and shows only owner data', async () => {
    const { db } = await fixture();
    const session = await worker.fetch(request('/api/session', 'owner-jwt'), { ...envBase, DB: db } as never);
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({ userId: 'owner', ledgerId: 'personal' });

    const accounts = await worker.fetch(request('/api/accounts', 'owner-jwt'), { ...envBase, DB: db } as never);
    expect(accounts.status).toBe(200);
    const body = await accounts.json() as { accounts: Array<{ id: string }> };
    expect(body.accounts.map((account) => account.id)).toEqual(['owner-account']);
  });

  it('rejects non-allowlisted and email-less verified identities with 403 and creates no mapping', async () => {
    const { db } = await fixture();
    for (const assertion of ['stranger-jwt', 'noemail-jwt']) {
      const response = await worker.fetch(request('/api/session', assertion), { ...envBase, DB: db } as never);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Access is not enabled' });
    }
    expect(await db.prepare("SELECT COUNT(*) AS count FROM user_identities WHERE subject IN ('stranger-subject','noemail-subject')").first())
      .toEqual({ count: 0 });
  });

  it('never trusts the Cf-Access-Authenticated-User-Email header for enrollment', async () => {
    const { db } = await fixture();
    const req = new Request('https://pf.example.com/api/session', {
      headers: {
        'Cf-Access-Jwt-Assertion': 'noemail-jwt',
        'Cf-Access-Authenticated-User-Email': ALLOWLIST_EMAIL,
      },
    });
    const response = await worker.fetch(req, { ...envBase, DB: db } as never);
    expect(response.status).toBe(403);
    expect(await db.prepare("SELECT COUNT(*) AS count FROM user_identities WHERE subject='noemail-subject'").first())
      .toEqual({ count: 0 });
  });
});
