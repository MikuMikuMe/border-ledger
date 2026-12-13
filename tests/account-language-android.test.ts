import {expect, it, vi} from 'vitest';
import {localeTags} from '../shared/i18n/locales';
import {formatMoney, shortDate} from '../mobile/src/features/finance/model';
import {androidLanguage} from '../mobile/src/i18n/android-language';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {callRoute, routeRequest, seedRouteTenants} from './helpers/tenant-routes';

it('handles a Worker 409 on Android, persists the rebased choice and isolates session changes', async () => {
  const fixture = createSqliteD1Fixture();
  const {env, tokens} = await seedRouteTenants(fixture.db);
  const cache = new Map<string, string>();
  const exchange = async (user: string, edit?: {language: string; expectedRevision: number}) => {
    const response = await callRoute(env, routeRequest('/api/mobile/v1/account/language',
      {token: tokens.get(user)!}, edit ? 'PATCH' : 'GET', edit));
    const value = await response.json() as {language: string | null; revision: number};
    return {status: response.status, ...value};
  };
  const sync = await androidLanguage({
    getDeviceLocales: async () => ['fr-CA'],
    readLanguageCache: async user => cache.get(user) ?? null,
    writeLanguageCache: async (user, value) => { cache.set(user, value); },
    readAccountLanguage: user => exchange(user),
    patchAccountLanguage: (user, language, expectedRevision) => exchange(user, {language, expectedRevision}),
  });
  try {
    await exchange('owner', {language:'en', expectedRevision:0});
    sync.setIdentity('owner');
    await vi.waitFor(() => expect(sync.getSnapshot().language).toBe('en'));
    await exchange('owner', {language:'ja', expectedRevision:1});
    sync.select('es');
    await vi.waitFor(() => expect(sync.getSnapshot()).toMatchObject({
      language:'es', status:'conflict', account:{language:'ja', revision:2},
    }));
    sync.keepMyChoice();
    await vi.waitFor(() => expect(sync.getSnapshot().account).toEqual({language:'es', revision:3}));
    expect(await exchange('owner')).toEqual({language:'es', revision:3, status:200});
    sync.setOnline(false);
    sync.select('zh-Hant');
    await vi.waitFor(() => expect(JSON.parse(cache.get('owner')!).pending).toEqual({language:'zh-Hant', expectedRevision:3}));
    sync.setIdentity('second');
    expect(sync.getSnapshot().language).toBe('fr');
    sync.setOnline(true);
    expect(await exchange('second')).toEqual({language:null, revision:0, status:200});
    sync.setIdentity(null);
    expect(sync.getSnapshot().language).toBe('fr');
    expect(cache.has('')).toBe(false);
  } finally {
    sync.dispose();
    fixture.close();
  }
});

it.each(localeTags)('preserves exact Android amounts and leap days in %s', language => {
  for (const [currency, value] of [['CAD', '9007199254740993'], ['JPY', '-2100'], ['KWD', '1234']]) {
    const formatted = formatMoney(value, currency, 'code', language);
    expect(formatted).toContain(currency);
    expect(formatted.replace(/[^0-9-]/g, '')).toBe(value);
  }
  const expected = new Intl.DateTimeFormat(language, {
    year:'numeric', month:'short', day:'numeric', timeZone:'UTC',
  }).format(Date.UTC(2024, 1, 29));
  expect(shortDate('2024-02-29', language)).toBe(expected);
});

it.each(['{', '{"account":{"language":"xx","revision":1},"pending":null}'])(
  'recovers from unusable Android cache data without publishing it (%s)', async raw => {
    const patchAccountLanguage = vi.fn()
    const sync = await androidLanguage({
      getDeviceLocales: async () => ['xx'],
      readLanguageCache: async () => raw,
      writeLanguageCache: async () => {},
      readAccountLanguage: async () => ({status:200, language:'ja', revision:4}),
      patchAccountLanguage,
    })
    try {
      expect(sync.getSnapshot().language).toBe('en')
      sync.setIdentity('owner')
      await vi.waitFor(() => expect(sync.getSnapshot()).toMatchObject({language:'ja', status:'idle'}))
      expect(patchAccountLanguage).not.toHaveBeenCalled()
    } finally {
      sync.dispose()
    }
  },
)
