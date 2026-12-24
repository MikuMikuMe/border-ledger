import { afterEach, describe, expect, it, vi } from 'vitest';
import { VERIFIED_WEB_ENV, VERIFIED_WEB_HEADERS, provisionWebOwner } from './helpers/web-identity';
import worker from '../worker/index';
import { ClientRequest } from './helpers/client-request';
import { handleMobileRequest } from '../worker/mobile';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { createOpaqueCredential, hashSecret, resolveMobileIdentity, activeMobileLedger } from '../worker/mobile-auth';
import { resolveLedgerContext, isLedgerUnavailableError, LedgerAccessError, LedgerUnavailableError } from '../worker/tenant-context';
import type { D1Database, D1Statement } from '../worker/db-types';

const D1_QUOTA_MESSAGE = "Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.";

// Wraps the real SQLite-backed D1 fixture and rejects prepares whose SQL
// contains `needle` with `message`. All other queries run for real.
function unavailableDb(real: D1Database, needle: string, message = D1_QUOTA_MESSAGE): D1Database {
  const wrap = (statement: D1Statement, sql: string): D1Statement => ({
    bind(...values: unknown[]) { return wrap(statement.bind(...values), sql); },
    all<T = Record<string, unknown>>() {
      if (sql.includes(needle)) return Promise.reject(new Error(message));
      return statement.all<T>();
    },
    first<T = Record<string, unknown>>(column?: string) {
      if (sql.includes(needle)) return Promise.reject(new Error(message));
      return statement.first<T>(column);
    },
    run() {
      if (sql.includes(needle)) return Promise.reject(new Error(message));
      return statement.run();
    },
  });
  return {
    prepare(query: string) { return wrap(real.prepare(query), query); },
    batch(statements: D1Statement[]) { return real.batch(statements); },
  };
}

const webEnv = (db: D1Database) => ({ DB: db, ...VERIFIED_WEB_ENV, LEDGER_APP_ORIGIN: 'https://pf.example.com', ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } }) as never;

const BUSY_MESSAGE = 'The ledger database is busy right now. Your data is safe. Try again shortly.';

async function mobileFamily(fixture: ReturnType<typeof createSqliteD1Fixture>, familyId: string) {
  const expires = new Date(Date.now() + 3600000).toISOString();
  const environment = 'sandbox';
  const key = 'ledger-unavailable-mobile-session-key';
  const envHash = await hashSecret(environment);
  await fixture.db.prepare("INSERT INTO owner_session_families(id,ledger_id,subject_hash,access_generation,refresh_generation,access_expires_at,refresh_expires_at,scope_json,environment_hash) VALUES(?,'personal','owner-hash',1,1,?,?,?,?)")
    .bind(familyId, expires, expires, JSON.stringify(['ledger:read']), envHash).run();
  const config = { canonicalOrigin: 'https://pf.example.com', callbackUrl: 'https://pf.example.com/android/auth/callback', environment, accessAuthorizationUrl: 'https://pf.example.com/mobile/authorize', sessionEncryptionKey: key };
  const token = await createOpaqueCredential({ kind: 'owner-access', familyId, generation: 1, expiresAt: expires, environmentHash: envHash }, config);
  return { token, key, environment };
}

function mobileEnv(db: D1Database, key: string, environment: string) {
  return { DB: db, LEDGER_APP_ORIGIN: 'https://pf.example.com', MOBILE_ENVIRONMENT: environment, MOBILE_ACCESS_AUTHORIZATION_URL: 'https://pf.example.com/mobile/authorize', MOBILE_SESSION_ENCRYPTION_KEY: key, ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } } as never;
}

async function mobileManualMatches(token: string, env: never) {
  return handleMobileRequest(new ClientRequest('https://pf.example.com/api/mobile/v1/transactions/manual-matches', { headers: { authorization: `Bearer ${token}` } }), env);
}

function expectLedgerUnavailableMobile(body: { code: string; message: string; retryable: boolean }) {
  expect(body.code).toBe('ledger_unavailable');
  expect(body.message).toBe(BUSY_MESSAGE);
  expect(body.retryable).toBe(true);
}

afterEach(() => { vi.restoreAllMocks(); });

describe('D1 quota failures surface as ledger_unavailable, not access denial', () => {
  it('maps a D1 quota rejection on GET /api/session to 503 ledger_unavailable', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      const db = unavailableDb(fixture.db, 'user_identities');
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await worker.fetch(new Request('https://pf.example.com/api/session', { headers: VERIFIED_WEB_HEADERS }), webEnv(db));
      expect(response.status).toBe(503);
      expect(response.status).not.toBe(403);
      expect(response.status).not.toBe(401);
      const body = await response.json() as { error: string; code: string; retryable: boolean };
      expect(body).toMatchObject({ code: 'ledger_unavailable', retryable: true });
      expect(body.error).toContain('busy');
      expect(errorSpy).toHaveBeenCalledWith('ledger_unavailable', 'LedgerUnavailableError');
      expect(errorSpy.mock.calls.some((call) => call.some((arg) => String(arg).includes(D1_QUOTA_MESSAGE)))).toBe(false);
      expect(errorSpy.mock.calls.some((call) => call.some((arg) => String(arg).includes('fixture-owner')))).toBe(false);
    } finally { fixture.close(); }
  });

  it.each([
    ['quota rejection on GET /api/accounts', '/api/accounts', undefined],
    ['network outage on GET /api/session', '/api/session', 'D1_ERROR: network connection lost'],
  ] as const)('maps a D1 %s to 503 ledger_unavailable', async (_label, path, message) => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      const db = unavailableDb(fixture.db, 'user_identities', message);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await worker.fetch(new Request(`https://pf.example.com${path}`, { headers: VERIFIED_WEB_HEADERS }), webEnv(db));
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: 'ledger_unavailable', retryable: true });
    } finally { fixture.close(); }
  });

  it('still returns 403 Access is not enabled for an unknown subject', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      // No owner provisioned: the verified subject has no identity row.
      const response = await worker.fetch(new Request('https://pf.example.com/api/session', { headers: VERIFIED_WEB_HEADERS }), webEnv(fixture.db));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Access is not enabled' });
      await expect(resolveLedgerContext(fixture.db, { issuer: 'https://fixture.cloudflareaccess.com', subject: 'fixture-owner' }))
        .rejects.toBeInstanceOf(LedgerAccessError);
    } finally { fixture.close(); }
  });

  it('classifies the quota error as LedgerUnavailableError without logging it as access failure', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      const db = unavailableDb(fixture.db, 'user_identities');
      await expect(resolveLedgerContext(db, { issuer: 'https://fixture.cloudflareaccess.com', subject: 'fixture-owner' }))
        .rejects.toBeInstanceOf(LedgerUnavailableError);
      await expect(resolveLedgerContext(db, { issuer: 'https://fixture.cloudflareaccess.com', subject: 'fixture-owner' }))
        .rejects.toMatchObject({ code: 'ledger_unavailable', retryable: true, status: 503 });
      // Mobile identity resolution must not collapse the quota failure to access_not_enabled.
      const config = {
        canonicalOrigin: 'https://pf.example.com',
        callbackUrl: 'https://pf.example.com/android/auth/callback',
        environment: 'sandbox',
        accessAuthorizationUrl: 'https://pf.example.com/mobile/authorize',
        sessionEncryptionKey: 'ledger-unavailable-test-session-key',
        approvedAccessIssuers: ['https://fixture.cloudflareaccess.com'],
        approvedAccessAudiences: ['fixture-audience'],
      };
      const identity = { issuer: 'https://fixture.cloudflareaccess.com', subject: 'fixture-owner', audience: 'fixture-audience' };
      await expect(resolveMobileIdentity(db, identity, config)).rejects.toBeInstanceOf(LedgerUnavailableError);
      const activeDb = unavailableDb(fixture.db, 'FROM ledgers');
      await expect(activeMobileLedger(activeDb, 'personal')).rejects.toBeInstanceOf(LedgerUnavailableError);
    } finally { fixture.close(); }
  });

  it('maps a D1 quota failure on a mobile route to 503, not 403', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      const { token, key, environment } = await mobileFamily(fixture, 'family-1');
      const db = unavailableDb(fixture.db, 'owner_session_families');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await mobileManualMatches(token, mobileEnv(db, key, environment));
      expect(response?.status).toBe(503);
      expect(response?.status).not.toBe(403);
      expect(response?.status).not.toBe(401);
      expect(response?.status).not.toBe(500);
      const body = await response?.json() as { code: string; message: string; retryable: boolean; requestId: string };
      expectLedgerUnavailableMobile(body);
      expect(body.requestId).toBeTruthy();
    } finally { fixture.close(); }
  });

  it('still returns 403 access_not_enabled for an unknown mobile identity', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      const config = {
        canonicalOrigin: 'https://pf.example.com',
        callbackUrl: 'https://pf.example.com/android/auth/callback',
        environment: 'sandbox',
        accessAuthorizationUrl: 'https://pf.example.com/mobile/authorize',
        sessionEncryptionKey: 'ledger-unavailable-test-session-key',
        approvedAccessIssuers: ['https://fixture.cloudflareaccess.com'],
        approvedAccessAudiences: ['fixture-audience'],
      };
      const identity = { issuer: 'https://fixture.cloudflareaccess.com', subject: 'unknown-subject', audience: 'fixture-audience' };
      await expect(resolveMobileIdentity(fixture.db, identity, config)).rejects.toMatchObject({ code: 'access_not_enabled', status: 403 });
      await expect(activeMobileLedger(fixture.db, 'missing-ledger')).rejects.toMatchObject({ code: 'access_not_enabled', status: 403 });
    } finally { fixture.close(); }
  });

  it('maps a route-level D1 quota failure (raw Error) on GET /api/transactions to 503', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      // Identity resolution succeeds; the transactions query itself rejects
      // with the raw D1 quota Error. errorResponse must still classify it.
      const db = unavailableDb(fixture.db, 'effective_transactions');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await worker.fetch(new Request('https://pf.example.com/api/transactions', { headers: VERIFIED_WEB_HEADERS }), webEnv(db));
      expect(response.status).toBe(503);
      expect(response.status).not.toBe(500);
      expect(response.status).not.toBe(403);
      const body = await response.json() as { error: string; code: string; retryable: boolean };
      expect(body).toMatchObject({ code: 'ledger_unavailable', retryable: true });
      expect(body.error).toBe('The ledger database is busy right now. Your data is safe. Try again shortly.');
    } finally { fixture.close(); }
  });

  it('classifies D1_ERROR network/internal/timeout outage strings as ledger_unavailable', () => {
    for (const message of [
      'D1_ERROR: network connection lost',
      'D1_ERROR: internal error',
      'D1_ERROR: request timed out',
      'D1_ERROR: database is overloaded',
      'D1_ERROR: connection timeout',
    ]) {
      expect(isLedgerUnavailableError(new Error(message))).toBe(true);
    }
    // Unrelated errors must stay non-busy so they do not become a false 503.
    expect(isLedgerUnavailableError(new Error('UNIQUE constraint failed: users.id'))).toBe(false);
    expect(isLedgerUnavailableError(new Error('syntax error near "SELECT"'))).toBe(false);
  });

  it('maps a route-level D1 quota failure on a mobile route to 503 ledger_unavailable', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await provisionWebOwner(fixture.db);
      const { token, key, environment } = await mobileFamily(fixture, 'family-2');
      // Auth succeeds; only the manual-matches query rejects with the raw quota Error.
      const db = unavailableDb(fixture.db, 'manual_rows');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await mobileManualMatches(token, mobileEnv(db, key, environment));
      expect(response?.status).toBe(503);
      expect(response?.status).not.toBe(403);
      expect(response?.status).not.toBe(500);
      const body = await response?.json() as { code: string; message: string; retryable: boolean };
      expectLedgerUnavailableMobile(body);
    } finally { fixture.close(); }
  });
});
