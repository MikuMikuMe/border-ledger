// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { supportedCurrencyCodes } from '../src/domain/currencies';
import { staticSecurityHeaders } from '../worker/security';
import { convertMinorUnits } from '../worker/fx-rates';
import {
  PUBLIC_FX_URL,
  classifyConversion,
  convertAmountMinor,
  fetchPublicRates,
  parseAmountText,
  parsePublicRates,
  parsePublicRatesText,
  unitRateText,
} from '../src/public-fx';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

const providerRows = [
  { date: '2026-12-21', base: 'EUR', quote: 'CAD', rate: 1.5433 },
  { date: '2026-12-22', base: 'EUR', quote: 'CNY', rate: 7.1717 },
  { date: '2026-12-22', base: 'EUR', quote: 'USD', rate: 1.0707 },
  { date: '2026-12-21', base: 'EUR', quote: 'JPY', rate: 173.14 },
  { date: '2026-12-22', base: 'EUR', quote: 'GBP', rate: 0.83683 },
  { date: '2026-12-22', base: 'EUR', quote: 'IRR', rate: 2165848 },
  { date: '2026-12-22', base: 'EUR', quote: 'IDR', rate: 19710 },
  { date: '2026-12-22', base: 'EUR', quote: 'KWD', rate: 0.33328 },
  { date: '2026-12-21', base: 'EUR', quote: 'LBP', rate: 95988 },
  { date: '2026-12-21', base: 'EUR', quote: 'BTC', rate: 0.000023423 },
  { date: '2026-12-21', base: 'EUR', quote: 'EUR', rate: 1 },
];

describe('public currency explorer math', () => {
  const rates = parsePublicRates(providerRows);

  it('converts through EUR once at target precision', () => {
    expect(convertAmountMinor(10000, 'CAD', 'USD', rates)).toBe(6938);
    expect(convertAmountMinor(10000, 'EUR', 'CAD', rates)).toBe(15433);
    expect(convertAmountMinor(9629, 'CAD', 'CNY', rates)).toBe(44746);
    expect(convertAmountMinor(17314, 'JPY', 'USD', rates)).toBe(10707);
  });

  it('returns null for missing pairs and unsafe results', () => {
    expect(convertAmountMinor(100, 'CAD', 'BGN', rates)).toBeNull();
    expect(convertAmountMinor(Number.MAX_SAFE_INTEGER, 'EUR', 'JPY', rates)).toBeNull();
  });

  it('formats the unit rate and keeps EUR identity', () => {
    expect(unitRateText('CAD', 'USD', rates)).toBe('0.693773');
    expect(unitRateText('EUR', 'EUR', rates)).toBe('1');
    expect(unitRateText('CAD', 'BGN', rates)).toBeNull();
  });

  it('skips non-currency assets and keeps the latest date per quote', () => {
    expect(rates.byQuote.get('BTC')).toBeUndefined();
    expect(rates.byQuote.get('CAD')?.date).toBe('2026-12-21');
    expect(rates.byQuote.get('CNY')?.date).toBe('2026-12-22');
  });

  it('parses amounts at the from-currency precision, comma or dot', () => {
    expect(parseAmountText('96,29', 'CAD')).toEqual({ ok: true, minor: 9629 });
    expect(parseAmountText('96.291', 'CAD')).toEqual({ ok: false, reason: 'precision' });
    expect(parseAmountText('17314', 'JPY')).toEqual({ ok: true, minor: 17314 });
    expect(parseAmountText('173.5', 'JPY')).toEqual({ ok: false, reason: 'precision' });
    expect(parseAmountText('', 'CAD')).toEqual({ ok: false, reason: 'blank' });
    expect(parseAmountText('abc', 'CAD')).toEqual({ ok: false, reason: 'invalid' });
    expect(parseAmountText('99999999999999999999', 'CAD')).toEqual({ ok: false, reason: 'overflow' });
  });

  it('matches the worker conversion on every pair (parity)', () => {
    const workerRates = {
      effectiveDate: '2026-12-22',
      rates: Object.fromEntries([...rates.byQuote].map(([code, entry]) => [code, entry.rate])),
    };
    for (const from of ['CAD', 'CNY', 'USD', 'JPY', 'GBP', 'IRR', 'IDR', 'KWD', 'EUR']) {
      for (const to of ['CAD', 'CNY', 'USD', 'JPY', 'GBP', 'IRR', 'IDR', 'KWD', 'EUR']) {
        for (const amountMinor of [1, 100, 9629, 150000, 2400]) {
          expect(convertAmountMinor(amountMinor, from, to, rates)).toBe(
            convertMinorUnits({ amountMinorUnits: amountMinor, sourceCurrency: from, targetCurrency: to, rates: workerRates }),
          );
        }
      }
    }
  });

  it('keeps tiny unit rates nonzero with significant digits', () => {
    expect(unitRateText('IRR', 'KWD', rates)).not.toBe('0');
    expect(unitRateText('IRR', 'KWD', rates)).toBe('0.00000015388');
    expect(unitRateText('IDR', 'KWD', rates)).toBe('0.0000169092');
    expect(unitRateText('CAD', 'USD', rates)).toBe('0.693773');
  });

  it('preserves lossless provider precision through text parsing', () => {
    const text = '[{"date":"2026-12-22","base":"EUR","quote":"USD","rate":1.00499999999999999999}]';
    expect(parsePublicRatesText(text).byQuote.get('USD')?.rate).toBe('1.00499999999999999999');
  });

  it('rejects invalid calendar dates without normalizing them', () => {
    const parsed = parsePublicRates([
      { date: '2026-02-30', base: 'EUR', quote: 'USD', rate: 1.1 },
      { date: '2026-12-22', base: 'EUR', quote: 'CAD', rate: 1.5 },
    ]);
    expect(parsed.byQuote.get('USD')).toBeUndefined();
    expect(parsed.byQuote.get('CAD')?.rate).toBe('1.5');
  });

  it('bounds numeric input before BigInt', () => {
    expect(parseAmountText('9'.repeat(40), 'CAD')).toEqual({ ok: false, reason: 'overflow' });
    expect(parseAmountText(`${'9'.repeat(40)}.99`, 'CAD')).toEqual({ ok: false, reason: 'overflow' });
  });

  it('keeps integer zeros in large unit rates (no tenfold trim)', () => {
    expect(unitRateText('KWD', 'LBP', rates)).toContain('28801');
    expect(unitRateText('KWD', 'LBP', rates)).not.toBe('28801');
    expect(unitRateText('EUR', 'LBP', rates)).toBe('95988');
    expect(unitRateText('EUR', 'IDR', rates)).toBe('19710');
    expect(unitRateText('EUR', 'USD', rates)).toBe('1.0707');
    expect(unitRateText('EUR', 'EUR', rates)).toBe('1');
  });

  it('distinguishes overflow from a missing rate', () => {
    expect(classifyConversion(9007199254740991, 'EUR', 'JPY', rates)).toEqual({ kind: 'overflow' });
    expect(classifyConversion(100, 'CAD', 'BGN', rates)).toEqual({ kind: 'missing-rate' });
    expect(classifyConversion(10000, 'CAD', 'USD', rates)).toEqual({ kind: 'converted', minor: 6938 });
  });

  it('enforces the body bound while streaming (declared length absent)', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(70 * 1024));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(chunk); controller.close(); },
    });
    const fetcher = vi.fn(async () => new Response(stream, { status: 200 }));
    await expect(fetchPublicRates(fetcher)).rejects.toThrow(/too large/);
  });

  it('rejects a declared oversized body before reading it', async () => {
    const fetcher = vi.fn(async () => new Response('[]', {
      status: 200,
      headers: { 'content-length': String(70 * 1024) },
    }));
    await expect(fetchPublicRates(fetcher)).rejects.toThrow(/too large/);
  });
});

describe('public currency explorer UI', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async () => new Response(JSON.stringify(providerRows), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (root) { act(() => root!.unmount()); root = null; }
    container?.remove();
    container = null;
  });

  async function render() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(App, { initialRoute: 'landing' }));
    });
    // let the explorer fetch settle
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    return container;
  }

  function buttonContaining(text: string) {
    return Array.from(container!.querySelectorAll('button')).find((node) => node.textContent?.includes(text));
  }

  it('fetches once with no amount, credentials or referrer, and converts', async () => {
    const el = await render();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(PUBLIC_FX_URL);
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(String(url)).not.toContain('100');

    const result = el.querySelector('#landing-fx-result');
    expect(result?.textContent).toContain('USD');
    expect(result?.textContent).toContain('Frankfurter');
    // mixed provider days are both shown
    expect(result?.textContent).toContain('CAD');
    expect(result?.textContent).toContain('USD');

    const selects = el.querySelectorAll('.landing-fx select');
    expect(selects).toHaveLength(2);
    for (const select of selects) {
      const codes = Array.from(select.querySelectorAll('option')).map((option) => option.value);
      expect(codes).toEqual([...supportedCurrencyCodes]);
      expect(select.querySelector('option[value="CAD"]')?.textContent).toContain('Canadian Dollar');
    }
  });

  it('applies the CAD and CNY sample totals as presets and swaps', async () => {
    const el = await render();
    act(() => { buttonContaining('CAD sample total')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const amount = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    expect(amount.value).toBe('96.29');
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('CNY');

    act(() => { buttonContaining('CNY sample total')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(amount.value).toBe('61.60');

    const swap = el.querySelector<HTMLButtonElement>('.landing-fx-swap')!;
    act(() => { swap.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const [fromSelect] = el.querySelectorAll('.landing-fx select');
    expect((fromSelect as HTMLSelectElement).value).toBe('CAD');
  });

  it('shows a retryable unavailable state when the provider fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    fetchMock.mockResolvedValue(new Response(JSON.stringify(providerRows), { status: 200 }));
    const el = await render();
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('Rates unavailable');
    const retry = buttonContaining('Retry')!;
    expect(retry).toBeDefined();
    await act(async () => {
      retry.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(el.querySelector('#landing-fx-result')?.textContent).not.toContain('Rates unavailable');
  });

  it('shows unavailable for a registered currency with no provider rate', async () => {
    const el = await render();
    const [fromSelect, toSelect] = el.querySelectorAll('.landing-fx select');
    await act(async () => {
      (fromSelect as HTMLSelectElement).value = 'CAD';
      fromSelect.dispatchEvent(new Event('change', { bubbles: true }));
      (toSelect as HTMLSelectElement).value = 'BGN';
      toSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('Rates unavailable');
  });

  it('applies the Tokyo and London examples', async () => {
    const el = await render();
    const amount = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    const [fromSelect, toSelect] = el.querySelectorAll('.landing-fx select');
    act(() => { buttonContaining('Tokyo lunch')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(amount.value).toBe('1500');
    expect((fromSelect as HTMLSelectElement).value).toBe('JPY');
    expect((toSelect as HTMLSelectElement).value).toBe('EUR');
    act(() => { buttonContaining('London rail')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(amount.value).toBe('24');
    expect((fromSelect as HTMLSelectElement).value).toBe('GBP');
    expect((toSelect as HTMLSelectElement).value).toBe('USD');
    expect(el.querySelector('#landing-fx-result')?.textContent).not.toContain('+');
  });

  it('shows localized invalid feedback for blank and JPY-decimal input', async () => {
    const el = await render();
    const input = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    act(() => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // React controlled input: set via native setter then input event
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, '173.5');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const result = el.querySelector('#landing-fx-result');
    expect(result?.textContent).toContain('Enter a valid amount for CAD.');
    expect(result?.querySelector('[role="alert"]')).not.toBeNull();
    expect(result?.textContent).not.toContain('= +');
  });

  it('handles same currency without a provider rate and avoids an invented EUR date', async () => {
    const el = await render();
    const [fromSelect, toSelect] = el.querySelectorAll('.landing-fx select');
    await act(async () => {
      (fromSelect as HTMLSelectElement).value = 'BGN';
      fromSelect.dispatchEvent(new Event('change', { bubbles: true }));
      (toSelect as HTMLSelectElement).value = 'BGN';
      toSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('Same currency');
    // EUR identity must not claim a borrowed observation date
    await act(async () => {
      (fromSelect as HTMLSelectElement).value = 'EUR';
      fromSelect.dispatchEvent(new Event('change', { bubbles: true }));
      (toSelect as HTMLSelectElement).value = 'CAD';
      toSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const text = el.querySelector('#landing-fx-result')?.textContent ?? '';
    expect(text).toContain('EUR');
    expect(text).not.toContain('EUR Dec');
  });

  it('keeps the minus sign on negative amounts', async () => {
    const el = await render();
    const input = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, '-100');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const text = el.querySelector('#landing-fx-result')?.textContent ?? '';
    expect(text).toContain('-100.00 CAD');
    expect(text).toContain('-69.38 USD');
  });

  it('shows overflow without retry for the maximum safe EUR amount to JPY', async () => {
    const el = await render();
    const input = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    const [fromSelect, toSelect] = el.querySelectorAll('.landing-fx select');
    await act(async () => {
      (fromSelect as HTMLSelectElement).value = 'EUR';
      fromSelect.dispatchEvent(new Event('change', { bubbles: true }));
      (toSelect as HTMLSelectElement).value = 'JPY';
      toSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, '90071992547409.91');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const result = el.querySelector('#landing-fx-result');
    expect(result?.textContent).toContain('too large');
    expect(result?.textContent).not.toContain('Retry');
  });

  it('answers validation and identity before network state', async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const el = await render();
    const input = el.querySelector<HTMLInputElement>('.landing-fx input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('Enter a valid amount');
    await act(async () => {
      setter.call(input, '50');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.querySelector('#landing-fx-result')?.textContent).toContain('Loading latest rates');
  });

  it('is reachable from the hero and keeps the sample controls', async () => {
    const el = await render();
    expect(el.querySelector('a.landing-fx-link[href="#currency-explorer"]')).not.toBeNull();
    expect(el.querySelector('#currency-explorer .landing-fx')).not.toBeNull();
    expect(el.querySelector('[aria-label="Snapshot reporting window"]')).not.toBeNull();
    expect(el.querySelectorAll('a[href="/app"]')).toHaveLength(2);
  });
});

describe('public currency explorer CSP', () => {
  it('permits only the Frankfurter origin in both static policies', () => {
    const workerPolicy = staticSecurityHeaders()['content-security-policy'];
    const staticPolicy = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy:\s*(.+)/i)?.[1] ?? '';
    for (const policy of [workerPolicy, staticPolicy]) {
      const connect = policy.split(';').map((part) => part.trim()).find((part) => part.startsWith('connect-src '));
      expect(connect).toContain('https://api.frankfurter.dev');
      expect(connect).not.toContain('https://api.frankfurter.*');
      expect(connect).not.toContain('frankfurter.dev/*');
      expect(connect).not.toContain(' *.frankfurter.dev');
    }
  });
});
