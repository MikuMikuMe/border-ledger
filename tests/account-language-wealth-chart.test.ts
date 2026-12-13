// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import { WealthHistoryChart } from '../src/components/wealth/WealthHistoryChart';
import { WebLanguageProvider } from '../src/i18n/web-language';

afterEach(() => localStorage.clear());

it.each([
  ['en', 'Negative values extend below zero.', '2 dated observations missing'],
  ['zh-Hans', '负值显示在零线下方。', '缺少 2 项带日期的观测值'],
  ['zh-Hant', '負值顯示在零線下方。', '缺少 2 項含日期的觀測值'],
  ['ja', '負の値はゼロより下に表示されます。', '日付付きの観測値が 2 件不足'],
  ['fr', 'Les valeurs négatives s’étendent sous zéro.', '2 observations datées manquantes'],
  ['es', 'Los valores negativos se muestran por debajo de cero.', 'Faltan 2 observaciones fechadas'],
])('renders the %s chart description and the missing-observation count', (language, negative, missing) => {
  localStorage.setItem('border-ledger.device-language', language);
  const history = [{ date: '2026-10-01', totals: { CAD: -1500 }, convertedCadMinor: -1500,
    complete: false, stale: false, missingData: ['account:a', 'position:b'] }];
  const chart = createElement(WealthHistoryChart, { history, showCadEstimate: false, preferredCurrency: 'CAD' });
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(createElement(WebLanguageProvider, { children: chart }));
  expect(host.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain(negative);
  expect(host.querySelector('tbody')?.textContent).toContain(missing);
  expect(host.querySelector('thead')?.textContent).toContain('CAD');
  expect(history[0].totals.CAD).toBe(-1500);
});
