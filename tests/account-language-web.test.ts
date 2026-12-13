// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { LanguagePicker } from '../src/i18n/LanguagePicker';
import { WebLanguageProvider } from '../src/i18n/web-language';
import { useWebFormats } from '../src/i18n/web-formats';
import { getReportWindows } from '../src/domain/reporting';
import { serializeTransactionsCsv } from '../src/domain/export';
import type { Transaction } from '../src/domain/types';
import { localeTags } from '../shared/i18n/locales';
import { ledgerSession } from '../src/domain/api';
import MobileAuthorizationPage from '../src/MobileAuthorizationPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;

async function render(children: ReactNode, account = false) {
  host = document.createElement('div'); document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(h(WebLanguageProvider, { children, account })));
}
function trigger() { return host.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!; }
async function click(button: HTMLButtonElement) { await act(async () => button.click()); }
function options() { return [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')]; }
async function choose(lang: string) { await click(trigger()); await click(options().find(option => option.lang === lang)!); }
async function key(element: Element, key: string) {
  await act(async () => { element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); localStorage.clear(); ledgerSession.invalidate(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

it('keeps the draft and trigger focus when choosing Japanese by keyboard and returning by self-name', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch');
  await render(h('section', {}, h(LanguagePicker), h('input', { defaultValue: '25.01' })));
  const input = host.querySelector('input')!;
  input.value = '37.05';
  trigger().focus(); await key(trigger(), 'ArrowDown');
  expect(options().map(option => option.textContent)).toEqual(['English', '简体中文', '繁體中文', '日本語', 'Français', 'Español']);
  expect(document.activeElement).toBe(options()[0]);
  const first = options()[0];
  await key(first, 'ArrowDown'); await key(options()[1], 'ArrowDown'); await key(options()[2], 'ArrowDown');
  expect(document.activeElement?.getAttribute('lang')).toBe('ja');
  await click(document.activeElement as HTMLButtonElement);
  expect(document.documentElement.lang).toBe('ja'); expect(document.activeElement).toBe(trigger());
  await click(trigger());
  expect(options()[3].getAttribute('aria-selected')).toBe('true');
  await key(options()[3], 'Escape');
  expect(options()).toHaveLength(0); expect(document.activeElement).toBe(trigger());
  await choose('en');
  expect(document.documentElement.lang).toBe('en'); expect(host.querySelector('input')).toBe(input);
  expect(input.value).toBe('37.05'); expect(fetcher).not.toHaveBeenCalled();
});

it('does not restart or duplicate a pending authorization request', async () => {
  let settle!: (value: Response) => void;
  const approve = vi.fn(() => new Promise<Response>(resolve => { settle = resolve; }));
  const origin = 'https://pf.example.test';
  const state = 'a'.repeat(32);
  const navigate = vi.fn();
  await render(h(MobileAuthorizationPage, { requestId: '6ba7b810-9dad-41d1-80b4-00c04fd430c8', state, origin, navigate, fetchImpl: approve }));
  await click(host.querySelector('.mobile-authorization-primary')!);
  await choose('fr');
  expect(approve).toHaveBeenCalledTimes(1);
  expect(host.querySelector('h1')?.textContent).toMatch(/Se connecter/);
  expect(host.querySelector('.mobile-authorization-primary')?.getAttribute('disabled')).not.toBeNull();
  await act(async () => settle(Response.json({ approved: true, code: 'b'.repeat(32), callbackUrl: origin + '/android/auth/callback', expiresAt: '2026-12-10T00:00:00Z' })));
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(new URL(navigate.mock.calls[0][0]).searchParams.get('state')).toBe(state);
});

it('scopes offline edits to the verified user and fences 409 resolution to their session', async () => {
  let user = 'a', online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  const writes: Array<{ user: string; body: unknown }> = [];
  const rows: Record<string, { language: string; revision: number }> = {
    a: { language: 'en', revision: 1 }, b: { language: 'fr', revision: 3 },
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const headers = { 'X-Ledger-User': user, 'X-Ledger-Id': 'shared-ledger', 'X-Ledger-Session': 'session-' + user };
    if (String(url).endsWith('/api/session')) return Response.json({}, { headers });
    expect(new Headers(init?.headers).get('X-Ledger-Expected-Session')).toBe('session-' + user);
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body));
      writes.push({ user, body });
      const conflict = body.expectedRevision !== rows[user].revision;
      if (!conflict) rows[user] = { language: body.language, revision: rows[user].revision + 1 };
      return Response.json(rows[user], { headers, status: conflict ? 409 : 200 });
    }
    return Response.json(rows[user], { headers });
  });
  await ledgerSession.bootstrap(); await render(h(LanguagePicker, { setting: true }), true);
  online = false; await act(async () => { window.dispatchEvent(new Event('offline')); });
  await choose('ja');
  expect(writes).toEqual([]); expect(document.documentElement.lang).toBe('ja');
  user = 'b'; await act(async () => { await ledgerSession.bootstrap(); });
  expect(document.documentElement.lang).not.toBe('ja');
  online = true; await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(document.documentElement.lang).toBe('fr'); expect(writes).toEqual([]);
  rows.b = { language: 'es', revision: 4 };
  await choose('zh-Hant');
  expect(writes).toEqual([{ user: 'b', body: { language: 'zh-Hant', expectedRevision: 3 } }]);
  expect(host.querySelectorAll('.language-sync button')).toHaveLength(2);
  await click(host.querySelectorAll<HTMLButtonElement>('.language-sync button')[1]);
  expect(rows.b).toEqual({ language: 'zh-Hant', revision: 5 });
  expect(localStorage.getItem('border-ledger.device-language')).toBeNull();
  expect(JSON.parse(localStorage.getItem('border-ledger.account-language.a')!).pending.language).toBe('ja');
});

type DecimalFormatter = (input: string | number) => string;

function expectedMoney(locale: Intl.LocalesArgument) {
  return (value: string, currency: string, digits: number) => (new Intl.NumberFormat(locale,
    { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format as DecimalFormatter)(value);
}

it('changes only presentation across the six locales at a civil-day boundary', async () => {
  const transaction: Transaction = { id: 'id-1', accountId: 'a', fingerprint: 'f', date: '2026-01-31',
    merchant: '日本商店, Montréal', note: 'Spending', category: '共同', amountMinor: -12345,
    currency: 'CAD', kind: 'refund', status: 'confirmed', source: 'manual' };
  const instant = new Date('2026-02-01T00:10:00Z');
  const expectedCsv = 'Date,Merchant,Category,Source,State,Amount,Currency,Note\n2026-01-31,"日本商店, Montréal",共同,Manual,Confirmed,-123.45,CAD,Spending';
  const original = structuredClone(transaction);
  function Statement() {
    const f = useWebFormats();
    return h('section', {}, h(LanguagePicker),
      h('span', { id: 'merchant' }, transaction.merchant), h('span', { id: 'note' }, transaction.note),
      h('span', { id: 'zero' }, f.formatMoney(-2345, 'JPY')), h('span', { id: 'three' }, f.formatMoney(-2345, 'KWD')),
      h('span', { id: 'maximum' }, f.formatWealthMoney(Number.MAX_SAFE_INTEGER, 'CAD')),
      h('span', { id: 'quantity' }, f.formatQuantity('9999999999.12345678')),
      h('span', { id: 'date' }, f.formatDate(transaction.date)));
  }
  await render(h(Statement));
  for (const lang of localeTags) {
    await choose(lang);
    const locale = lang === 'en' ? 'en-CA' : lang;
    const money = expectedMoney(locale);
    const content = (id: string) => host.querySelector('#' + id)?.textContent;
    expect(content('zero')).toBe(money('-2345', 'JPY', 0));
    expect(content('three')).toBe(money('-2.345', 'KWD', 3));
    expect(content('maximum')).toBe(money('90071992547409.91', 'CAD', 2));
    expect(content('quantity')).toBe((new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format as DecimalFormatter)('9999999999.12345678'));
    expect(content('date')).toBe(new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date('2026-01-31T00:00Z')));
    expect(content('merchant')).toBe(original.merchant); expect(content('note')).toBe('Spending');
    expect(getReportWindows(instant, 'America/Toronto')[2]).toMatchObject({ start: '2026-01-01', end: '2026-01-31' });
    expect(getReportWindows(instant, 'Asia/Shanghai')[2]).toMatchObject({ start: '2026-02-01', end: '2026-02-01' });
    expect(new TextEncoder().encode(serializeTransactionsCsv([transaction]))).toEqual(new TextEncoder().encode(expectedCsv));
    expect(transaction).toEqual(original);
  }
});
