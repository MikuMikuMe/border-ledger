// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringPlans } from '../src/components/RecurringPlans';
import { RecurringPlanRows } from '../src/components/RecurringPlanRows';
import type { PlanOccurrence, RecurringPlan } from '../src/domain/recurring-plans';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT = true;
describe('recurring plan screen', () => {
  it('leads with the next outstanding occurrence when today is matched', () => {
    const plan: RecurringPlan = { id:'p', accountId:'a', currency:'CAD', merchant:'Transit', direction:'expense', amountMinor:1250, frequency:'weekly', startDate:'2026-10-10', endDate:null, enabled:true, revision:0 };
    const match = { planId:plan.id, candidateIds:[], candidateCount:0, candidateDetails:[] };
    const occurrences: PlanOccurrence[] = [
      { ...match, date:'2026-10-10', status:'matched' },
      { ...match, date:'2026-10-17', status:'expected' },
    ];
    const node = document.createElement('div');
    const root = createRoot(node);
    try {
      act(() => root.render(createElement(RecurringPlanRows, { plans:[plan], occurrences, today:'2026-10-10', busy:false, onEdit:vi.fn(), onToggle:vi.fn() })));
      expect(node.querySelector('.recurring-plan-date time')?.getAttribute('datetime')).toBe('2026-10-17');
      expect(node.querySelector('.recurring-occurrences')?.textContent).toContain('2026-10-10 · Matched');
    } finally {
      act(() => root.unmount());
    }
  });

  it('shows saved plans and conservative occurrence status', async () => {
    const api = vi.fn(async (path: string) => path.includes('occurrences') ? { occurrences: [{ planId: 'p', date: '2026-10-10', status: 'not_assessable', candidateIds: [] }] } : { plans: [{ id: 'p', accountId: 'a', currency: 'CAD', merchant: 'Transit', direction: 'expense', amountMinor: 1250, frequency: 'monthly', startDate: '2026-01-10', endDate: null, enabled: true, revision: 0 }] });
    const element = document.createElement('div'); document.body.appendChild(element); const root = createRoot(element);
    await act(async () => { root.render(createElement(RecurringPlans, { api: api as never, accounts: [{id:'a',name:'Bank',currency:'CAD'}] as never, today: '2026-10-30' })); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(element.textContent).toContain('Transit');
    expect(element.textContent).toContain('Unable to assess');
    expect(element.textContent).toContain('CAD');
    expect(element.textContent).not.toContain('within seven days');
    const add = [...element.querySelectorAll('button')].find((button) => button.textContent === 'Add plan');
    expect(add).toBeDefined();
    act(() => add?.click());
    expect(element.querySelector('form')?.textContent).toContain('within seven days');
    act(() => root.unmount()); element.remove();
  });
});
