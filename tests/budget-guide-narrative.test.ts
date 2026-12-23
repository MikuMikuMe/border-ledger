// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe, expect, it, vi} from 'vitest';
import {BudgetView} from '../src/components/BudgetView';
import {march, purchase, report} from './fixtures/pulse-chart';
import type {LedgerApi} from '../src/domain/api';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {guideCopy} from '../shared/budget-guidance-copy';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const scope = {...march, filters: {currency: null, category: 'Travel'}};
const activity = [{id: 'rail', date: '2026-03-08', category: 'Travel', sourceCurrency: 'CAD', sourceMinor: -35000, activityMinor: -35000, rate: null, rateDate: null}];
const expense = {category: 'Travel', assignedMinor: 50000, openingMinor: 0, activityMinor: -35000, availableMinor: 15000, targetMinor: null, suggestedMinor: null, missingTransactionIds: []};
const settings = {currency: 'CAD', preferredMode: 'envelope', revision: 7};
const view = {settings, summary: {month: '2026-03', cashMinor: 55000, unassignedMinor: 37500, categories: [expense]}, balances: [], activity: [...activity, {...activity[0], id: 'carried', date: '2026-02-28'}], currentMonth: '2026-03', asOf: '2026-03-09T16:00:00Z', startMonth: '2026-02'};
const ticket = {id: 'pass', merchant: 'Cinema pass', direction: 'expense', currency: 'CAD', amountMinor: 2000, enabled: true};
const calendar = {
  plans: [ticket],
  occurrences: [{planId: 'pass', date: '2026-03-12', status: 'expected', candidateCount: 0}, {planId: 'pass', date: '2026-03-19', status: 'matched', candidateCount: 1}],
};

function props(read = async () => report(scope, [purchase('rail', 35000)]), bills = calendar) {
  const home = {visible: true, identity: {userId: march.ownerId, ledgerId: march.ledgerId}, ask: vi.fn()} as unknown as HomeNavigation;
  const api = (async (path: string) => {
    if (path === '/api/budget') return {settings: view.settings, cash: []};
    if (path.startsWith('/api/budget/view')) return view;
    if (path === '/api/categories') return {categories: [{name: 'Travel', categoryId: 'travel', archived: false, icon: {fallbackKey: 'pump', choice: 'manual', revision: 2, assetId: null}}]};
    if (path === '/api/recurring-plans') return {plans: bills.plans};
    if (path.includes('/occurrences')) return {occurrences: bills.occurrences};
    return read();
  }) as LedgerApi;
  return {api, initialMonth: '2026-03', accounts: [], home, accountIds: [...march.accountIds], reportingTimezone: march.timeZone, through: march.to};
}

async function render(read?: () => Promise<ReturnType<typeof report>>) {
  const node = document.createElement('div'), root = createRoot(node);
  const p = props(read as never);
  await act(async () => root.render(createElement(BudgetView, {...p})));
  const row = node.querySelector('details.budget-ledger-row')!;
  await act(async () => row.querySelector('summary')!.click());
  const press = async (label: string) => {
    const button = [...row.querySelectorAll('button')].find(b => b.textContent?.includes(label));
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  };
  return {node, row, press, close: () => act(() => root.unmount())};
}

describe('budget guide narrative (plate fidelity)', () => {
  it('builds the plate-shaped question and lede from authoritative numbers only', async () => {
    const ui = await render(async () => report({...scope, from: '2025-12-01', lens: 'with_provisional'}, [purchase('rail', 35000)]));
    try {
      await ui.press('Check the numbers');
      const q = ui.row.querySelector('.budget-guide-question')!;
      const lede = ui.row.querySelector('.budget-guide-lede')!;
      expect(q.textContent).toBe('How much can I spend on Travel this month?');
      expect(q.textContent).not.toContain('this week');
      // Whole-sentence inclusion: subject, actual recent range, recent amount, verified spent total.
      expect(lede.textContent).toContain('350.00 CAD from Mar 2–8, 2026 is included in the 350.00 CAD you have spent in Travel this month.');
      expect(lede.textContent).toContain('You have 150.00 CAD left in Travel this month.');
      expect(lede.textContent).toContain('Setting aside 20.00 CAD for Cinema pass due Mar 12 would leave 130.00 CAD in Travel this month.');
      expect(ui.row.querySelector('.budget-guide-accent')?.textContent).toBe('150.00 CAD');
      // No second trigger with the identical accessible label.
      const triggers = [...ui.row.querySelectorAll('button,summary')].filter(n => n.textContent?.trim() === 'Check the numbers');
      expect(triggers).toHaveLength(1);
      expect(ui.row.querySelector('.budget-guide-facts summary')?.textContent).not.toBe('Check the numbers');
      expect(ui.row.querySelector('.budget-guide-facts')?.textContent).toContain('Already included');
      expect(ui.row.querySelector('.budget-progress-labels')?.textContent).toContain('CAD 350.00 spent');
      expect(ui.row.querySelector('.budget-progress-labels')?.textContent).toContain('CAD 500.00 planned');
      // No writes, no invented amounts: scenario still requires an explicit choice.
      expect(ui.row.querySelector('.budget-scenario')).toBeNull();
      await ui.press('Cinema pass');
      expect(ui.row.querySelector('.budget-scenario')?.textContent).toContain('130.00 CAD');
      await ui.press('Discard scenario');
      expect(ui.row.querySelector('.budget-scenario')).toBeNull();
    } finally { ui.close(); }
  });

  it('keeps foreign-currency bills out of the narrative reserve line', async () => {
    const plans = [{...ticket, currency: 'CNY', amountMinor: 8800}];
    const ui = await render(async () => report({...scope, from: '2025-12-01', lens: 'with_provisional'}, [purchase('rail', 35000)]));
    try {
      // Rebuild with CNY calendar by re-rendering through props override.
      ui.close();
      const node = document.createElement('div'), root = createRoot(node);
      const p = props(async () => report({...scope, from: '2025-12-01', lens: 'with_provisional'}, [purchase('rail', 35000)]), {...calendar, plans});
      await act(async () => root.render(createElement(BudgetView, {...p})));
      const row = node.querySelector('details.budget-ledger-row')!;
      await act(async () => row.querySelector('summary')!.click());
      await act(async () => [...row.querySelectorAll('button')].find(b => b.textContent?.includes('Check the numbers'))!.click());
      const lede = row.querySelector('.budget-guide-lede')!.textContent!;
      expect(lede).toContain('You have 150.00 CAD left in Travel this month.');
      expect(lede).not.toContain('Setting aside');
      expect(lede).not.toContain('88.00 CNY');
      // Foreign fact disclosed up front, not only inside collapsed facts.
      expect(row.querySelector('.budget-guide-uncertainty')?.textContent).toContain('88.00 CNY');
      expect(row.querySelector('.budget-guide-facts')?.textContent).toContain('88.00 CNY');
      expect(row.querySelector('img')).toBeNull();
      act(() => root.unmount());
    } finally { /* closed above */ }
  });

  it('narrative() never hardcodes amounts and omits the recent clause without data', () => {
    const copy = guideCopy('en');
    const guide = {
      recent: null, refunds: 0, pending: 0, currency: 'EUR', from: '2026-03-01', to: '2026-03-31',
      zone: 'America/Toronto', income: null, uncertain: false, foreign: [],
      plan: {mode: 'envelope', remaining: 4321}, remaining: 4321, planLeft: 4321, cash: 98765,
      choices: [], scenario: null, history: [],
    } as never;
    const n = copy.narrative(guide, 'Books', 1234)!;
    expect(n.question).toBe('How much can I spend on Books this month?');
    expect(n.parts.map(p => p.text).join('')).toContain('You have 43.21 EUR left in Books this month.');
    expect(n.parts.map(p => p.text).join('')).not.toContain('is included');
    // Incomplete spent total: no sentence, never a clamped/zero amount.
    expect(copy.narrative(guide, 'Books', null)).toBeNull();
    // Recent clause carries its own range and amount, not a bare fragment.
    type GuideShape = Parameters<typeof copy.narrative>[0];
    const base = guide as unknown as GuideShape;
    const withRecent = {...base, recent: {from: '2026-03-02', to: '2026-03-08', amount: 5000}} as GuideShape;
    const n2 = copy.narrative(withRecent, 'Books', 35000)!;
    expect(n2.parts.map(p => p.text).join('')).toContain('50.00 EUR from Mar 2–8, 2026 is included in the 350.00 EUR you have spent in Books this month.');
    // Reserve preview arithmetic goes through budgetSum (overflow throws, never wraps).
    const withReserve = {...base, choices: [{key: 'k', kind: 'reserve', merchant: 'Cinema pass', date: '2026-03-12', amount: 2000}]} as GuideShape;
    const n3 = copy.narrative(withReserve, 'Books', 35000)!;
    expect(n3.parts.map(p => p.text).join('')).toContain('Setting aside 20.00 EUR for Cinema pass due Mar 12 would leave 23.21 EUR in Books this month.');
    // Chosen scenario uses the verified scenario.after, not a recomputation.
    const withScenario = {...withReserve, scenario: {chosen: {kind: 'reserve', merchant: 'Cinema pass', date: '2026-03-12', amount: 2000}, after: 999}} as GuideShape;
    const n4 = copy.narrative(withScenario, 'Books', 35000)!;
    expect(n4.parts.map(p => p.text).join('')).toContain('If you set aside 20.00 EUR for Cinema pass due Mar 12, you will have 9.99 EUR left in Books this month.');
    const omitted = {...withReserve, scenario: {chosen: {kind: 'omit', amount: 2000}, after: 6321}} as GuideShape;
    expect(copy.narrative(omitted, 'Books', 35000)?.parts).toEqual(n.parts);
    // Pending and foreign facts surface in uncertainty, up front.
    const messy = {...base, pending: 2, uncertain: true, foreign: [{merchant: 'Books', date: '2026-03-07', amount: 8800, currency: 'CNY'}]} as GuideShape;
    const n5 = copy.narrative(messy, 'Books', 35000)!;
    expect(n5.uncertainty.join(' ')).toContain('Pending payments excluded');
    expect(n5.uncertainty.join(' ')).toContain('88.00 CNY');
    expect(n5.uncertainty.join(' ')).toContain('Unconfirmed bills are excluded');
  });
});
