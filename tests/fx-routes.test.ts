import { ClientRequest as Request } from './helpers/client-request';
import { VERIFIED_WEB_ENV, VERIFIED_WEB_HEADERS, provisionWebOwner } from './helpers/web-identity';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index';
import { createOpaqueCredential, hashSecret } from '../worker/mobile-auth';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import type { D1Database } from '../worker/db-types';

const ORIGIN = 'https://pf.example.com';
const ENVIRONMENT = 'sandbox';
const SESSION_KEY = 'task3-fx-route-session-key';
const NOW = new Date('2026-10-14T12:00:00.000Z');
const fixtures: Array<{ close(): void }> = [];

afterEach(() => {
  vi.restoreAllMocks();
  while (fixtures.length > 0) fixtures.pop()!.close();
});

async function fixture() {
  const value = createSqliteD1Fixture();
  await provisionWebOwner(value.db);
  fixtures.push(value);
  return value;
}

function env(db: D1Database) {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
    ...VERIFIED_WEB_ENV,
    LEDGER_APP_ORIGIN: ORIGIN,
    MOBILE_ENVIRONMENT: ENVIRONMENT,
    MOBILE_ACCESS_AUTHORIZATION_URL: `${ORIGIN}/mobile/authorize`,
    MOBILE_SESSION_ENCRYPTION_KEY: SESSION_KEY,
    now: () => NOW,
  };
}

async function ownerCredential(db: D1Database, scopes: readonly string[] = ['ledger:read'], familyId = 'task3-route-family') {
  const expiresAt = '2099-01-01T00:00:00.000Z';
  const environmentHash = await hashSecret(ENVIRONMENT);
  await db.prepare(`INSERT INTO owner_session_families
    (id, ledger_id, subject_hash, access_generation, refresh_generation, access_expires_at, refresh_expires_at, scope_json, environment_hash, created_at)
    VALUES (?, 'personal', ?, 1, 1, ?, ?, ?, ?, ?)`).bind(
    familyId,
    'task3-route-owner',
    expiresAt,
    expiresAt,
    JSON.stringify(scopes),
    environmentHash,
    NOW.toISOString(),
  ).run();
  return createOpaqueCredential({
    kind: 'owner-access', familyId, generation: 1, expiresAt, environmentHash,
  }, {
    canonicalOrigin: ORIGIN,
    callbackUrl: `${ORIGIN}/android/auth/callback`,
    environment: ENVIRONMENT,
    accessAuthorizationUrl: 'https://access.example.com/authorize',
    sessionEncryptionKey: SESSION_KEY,
    now: () => NOW,
  });
}

describe('FX report route contracts', () => {
  it('accepts a bounded registered browser reporting target and preserves source-only omission', async () => {
    const { db } = await fixture();
    const runtime = env(db);
    const request = (query: string) => new Request(`${ORIGIN}/api/reports/summary${query}`, {
      headers: { ...VERIFIED_WEB_HEADERS, origin: ORIGIN },
    });

    const selected = await worker.fetch(request('?reportingCurrency=CAD'), runtime as never);
    expect(selected.status).toBe(200);
    await expect(selected.json()).resolves.toMatchObject({
      reportingCurrency: 'CAD',
      convertedTotals: { confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 0, provisionalCount: 0 },
      convertedDailyTotals: [],
      fx: { provider: 'frankfurter', complete: true, unavailableSourceCurrencies: [], lockedDateCount: 0 },
    });

    const omitted = await worker.fetch(request(''), runtime as never);
    await expect(omitted.json()).resolves.toMatchObject({ reportingCurrency: null, convertedTotals: null, convertedDailyTotals: [] });

    const invalid = await worker.fetch(request('?reportingCurrency=https%3A%2F%2Fevil.example%2Frates'), runtime as never);
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toEqual({ error: 'The reporting currency is not valid.' });
  });

  it('validates the owner/mobile target and returns additive fields in the wrapper and nested report', async () => {
    const { db } = await fixture();
    const credential = await ownerCredential(db);
    const runtime = env(db);
    const request = (reportingCurrency: string) => new Request(
      `${ORIGIN}/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=${encodeURIComponent(reportingCurrency)}`,
      { headers: { authorization: `Bearer ${credential}` } },
    );

    const response = await worker.fetch(request('CAD'), runtime as never);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      reportingCurrency: 'CAD',
      convertedTotals: { confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 0, provisionalCount: 0 },
      convertedDailyTotals: [],
      fx: { provider: 'frankfurter', complete: true },
      report: {
        reportingCurrency: 'CAD',
        convertedTotals: { confirmedMinorUnits: 0, provisionalMinorUnits: 0, confirmedCount: 0, provisionalCount: 0 },
        convertedDailyTotals: [],
        fx: { provider: 'frankfurter', complete: true },
      },
    });

    const invalid = await worker.fetch(request('ZZZ'), runtime as never);
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({ code: 'invalid_request', message: 'The reporting currency is not valid.', retryable: false });
  });

  it('exposes bounded row evidence only on explicit web and mobile requests', async () => {
    const { db } = await fixture();
    const runtime = env(db);
    const credential = await ownerCredential(db);
    await db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status) VALUES ('a','A','Bank','CAD','chequing','connected')").run();
    await db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
      VALUES ('p','a','2026-10-08','Merchant',-1500,'CAD','Other','expense','confirmed','manual','fp')`).run();
    const web = (query: string) => worker.fetch(new Request(`${ORIGIN}/api/reports/summary?${query}`, {
      headers: { ...VERIFIED_WEB_HEADERS, origin: ORIGIN },
    }), runtime as never);
    for (const flag of ['', '&evidence=false', '&evidence=true&evidence=false', '&evidence=true']) {
      const browser = await web('from=2026-10-01&to=2026-10-14&reportingCurrency=CAD' + flag);
      const mobile = await worker.fetch(new Request(
        `${ORIGIN}/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=CAD${flag}`,
        { headers: { authorization: `Bearer ${credential}` } },
      ), runtime as never);
      const body = await mobile.json() as { report: unknown };
      for (const report of [await browser.json(), body.report]) {
        expect(report).toMatchObject({ convertedTotals: { confirmedMinorUnits: 1500 } });
        if (flag === '&evidence=true') {
          expect(report).toMatchObject({
            scope: { ownerId: 'owner', ledgerId: 'personal', coverage: 'complete' },
            rows: [{ id: 'p', sourceMinorUnits: -1500, convertedMinorUnits: 1500 }],
          });
        } else {
          expect(report).not.toHaveProperty('scope');
          expect(report).not.toHaveProperty('rows');
        }
      }
    }
    expect((await web('evidence=true')).status).toBe(400);
  });

  it('keeps browser and mobile authorization/origin guards ahead of report/provider access', async () => {
    const { db } = await fixture();
    const runtime = env(db);
    const provider = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('provider must not be reached'));

    const browserMissing = await worker.fetch(new Request(`${ORIGIN}/api/reports/summary?reportingCurrency=CAD`), runtime as never);
    expect(browserMissing.status).toBe(401);

    const browserDisallowed = await worker.fetch(new Request('https://border-ledger.workers.dev/api/reports/summary?reportingCurrency=CAD', {
      headers: { ...VERIFIED_WEB_HEADERS },
    }), runtime as never);
    expect(browserDisallowed.status).toBe(404);

    const mobileMissing = await worker.fetch(new Request(`${ORIGIN}/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=CAD`), runtime as never);
    expect(mobileMissing.status).toBe(401);

    const mobileInvalid = await worker.fetch(new Request(`${ORIGIN}/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=CAD`, {
      headers: { authorization: 'Bearer invalid-owner-credential' },
    }), runtime as never);
    expect(mobileInvalid.status).toBe(401);

    const insufficient = await ownerCredential(db, [], 'task3-insufficient-scope');
    const mobileInsufficient = await worker.fetch(new Request(`${ORIGIN}/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=CAD&evidence=true`, {
      headers: { authorization: `Bearer ${insufficient}` },
    }), runtime as never);
    expect(mobileInsufficient.status).toBe(403);

    const mobileDisallowed = await worker.fetch(new Request(`https://border-ledger.workers.dev/api/mobile/v1/reports/summary?startDate=2026-10-01&endDate=2026-10-14&reportingCurrency=CAD`, {
      headers: { authorization: `Bearer ${insufficient}` },
    }), runtime as never);
    expect(mobileDisallowed.status).toBe(404);
    expect(provider).not.toHaveBeenCalled();
  });
});
