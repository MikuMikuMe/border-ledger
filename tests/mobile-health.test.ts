import { describe, expect, it } from 'vitest';
import worker from '../worker/index';

const baseEnvironment = {
  LEDGER_APP_ORIGIN: 'https://pf.example.com',
  MOBILE_ENVIRONMENT: 'production',
  MOBILE_ACCESS_AUTHORIZATION_URL: 'https://pf.example.com/mobile/authorize',
  MOBILE_SESSION_ENCRYPTION_KEY: 'a-valid-session-key',
  MOBILE_APPROVED_ACCESS_ISSUERS: 'https://team.cloudflareaccess.com',
  MOBILE_APPROVED_ACCESS_AUDIENCES: 'mobile-audience',
  MOBILE_APPROVED_ACCESS_SUBJECTS: 'owner-subject',
  ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
};

async function health(overrides: Record<string, string> = {}) {
  const response = await worker.fetch(
    new Request('https://pf.example.com/api/health'),
    { ...baseEnvironment, ...overrides } as never,
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe('production health mobile-auth configuration signal', () => {
  it('reports a valid mobile authorization configuration', async () => {
    await expect(health()).resolves.toMatchObject({ ok: true, mobileAuthConfigured: true, mobileProtocol: 2, pulseMode: 'active' });
    await expect(health({ PULSE_PROVIDER_MODE: 'paused' })).resolves.toMatchObject({ pulseMode: 'recovery' });
  });

  it('does not require the removed subject allowlist when identity enrollment is database-backed', async () => {
    await expect(health({ MOBILE_APPROVED_ACCESS_SUBJECTS: '' })).resolves.toMatchObject({ ok: true, mobileAuthConfigured: true });
  });

  it.each([
    ['missing issuer allowlist', { MOBILE_APPROVED_ACCESS_ISSUERS: '' }],
    ['missing audience allowlist', { MOBILE_APPROVED_ACCESS_AUDIENCES: '' }],
    ['malformed authorization URL', { MOBILE_ACCESS_AUTHORIZATION_URL: 'not-an-https-url' }],
    ['authorization URL outside the app route', { MOBILE_ACCESS_AUTHORIZATION_URL: 'https://access.example.com/authorize' }],
    ['non-canonical Android callback', { MOBILE_CALLBACK_URL: 'https://pf.example.com/android/auth/other' }],
    ['short encryption key', { MOBILE_SESSION_ENCRYPTION_KEY: 'short' }],
  ] satisfies Array<[string, Record<string, string>]>)('reports %s as unavailable', async (_description, overrides) => {
    await expect(health(overrides)).resolves.toMatchObject({ ok: true, mobileAuthConfigured: false });
  });
});
