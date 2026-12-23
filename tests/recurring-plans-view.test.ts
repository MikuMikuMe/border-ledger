// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringPlans } from '../src/components/RecurringPlans';
import { RecurringPlanRows } from '../src/components/RecurringPlanRows';
import { RouteRefresh } from '../src/workspace-refresh';
import type { PlanOccurrence, RecurringPlan } from '../src/domain/recurring-plans';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT = true;
describe('recurring plan screen', () => {
  it('keeps the workspace check active until the last scheduled occurrence returns',async()=>{
    const root=createRoot(document.createElement('div')),scope={};
    let pending=0,finish!:(result:unknown)=>void;
    const setReading=(next:number|((value:number)=>number))=>{pending=typeof next==='function'?next(pending):next;};
    const api=vi.fn(async(path:string)=>path.includes('occurrences')?new Promise(resolve=>{finish=resolve;}):{plans:[]});
    const render=(revision:number)=>act(async()=>root.render(createElement(RouteRefresh.Provider,{value:{scope,revision,setReading}},
      createElement(RecurringPlans,{api:api as never,accounts:[],today:'2026-10-10'}))));
    try{
      await render(0);
      await act(async()=>finish({occurrences:[]}));
      expect(pending).toBe(0);
      await render(1);
      expect(pending).toBe(1);
      await act(async()=>finish({occurrences:[]}));
      expect(pending).toBe(0);
      expect(api).toHaveBeenCalledTimes(4);
    }finally{act(()=>root.unmount());}
  });
  it('clears refresh errors on retry, ignores a late failure and keeps an unrelated update error', async () => {
    const plan: RecurringPlan = { id:'p', accountId:'a', currency:'CAD', merchant:'Transit', direction:'expense', amountMinor:1250, frequency:'weekly', startDate:'2026-10-10', endDate:null, enabled:true, revision:0 };
    const api = vi.fn(async (path: string) => path.includes('occurrences') ? { occurrences: [] } : { plans: [plan] });
    const node = document.createElement('div');
    const root = createRoot(node);
    const click = (label: string) => act(async () => [...node.querySelectorAll('button')].find(button => button.textContent === label)!.click());
    try {
      await act(async () => root.render(createElement(RecurringPlans, { api: api as never, accounts: [], today: '2026-10-10' })));
      api.mockRejectedValueOnce(new Error('offline'));
      await click('Refresh plans');
      expect(node.querySelector('[role="alert"]')?.textContent).toBe('Could not refresh plans.');
      let failOlder!: (error: Error) => void;
      api.mockImplementationOnce(() => new Promise((_, reject) => { failOlder = reject; }));
      await click('Refresh plans');
      await click('Refresh plans');
      expect(node.querySelector('[role="alert"]')).toBeNull();
      await act(async () => failOlder(new Error('late failure')));
      expect(node.querySelector('[role="alert"]')).toBeNull();

      api.mockRejectedValueOnce(new Error('offline'));
      await click('Pause');
      await click('Refresh plans');
      expect(node.querySelector('[role="alert"]')?.textContent).toBe('Could not update the plan. Refresh and try again.');
    } finally {
      act(() => root.unmount());
    }
  });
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
