// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { RecurringPlans } from '../src/components/RecurringPlans';
import { RecurringPlanRows } from '../src/components/RecurringPlanRows';
import { RouteRefresh } from '../src/workspace-refresh';
import type { PlanOccurrence, RecurringPlan } from '../src/domain/recurring-plans';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT = true;
type TestApi = (path: string, init?: RequestInit) => Promise<unknown>;
const planFixture: RecurringPlan = { id: 'p', accountId: 'a', currency: 'CAD', merchant: 'Transit', direction: 'expense', amountMinor: 1250, frequency: 'monthly', startDate: '2026-01-10', endDate: null, enabled: true, revision: 0 };
function writeValue(node: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(node, value);
  node.dispatchEvent(new Event('input', { bubbles: true }));
  node.dispatchEvent(new Event('change', { bubbles: true }));
}
function clickText(scope: ParentNode, label: string) {
  return act(async () => [...scope.querySelectorAll('button')].find(button => button.textContent === label)!.click());
}
async function mountPlans(scope: HTMLElement, api: TestApi, accounts = [{ id: 'a', name: 'Bank', currency: 'CAD' }, { id: 'b', name: 'Savings', currency: 'USD' }], today = '2026-10-30') {
  const root = createRoot(scope);
  await act(async () => { root.render(createElement(RecurringPlans, { api: api as never, accounts: accounts as never, today })); await new Promise(resolve => setTimeout(resolve, 0)); });
  return root;
}
function planDialog(scope: HTMLElement) { return scope.querySelector<HTMLDialogElement>('dialog.pulse-sheet')!; }
function planPayee(dialog: HTMLDialogElement) { return [...dialog.querySelectorAll<HTMLInputElement>('input')].find(input => input.getAttribute('maxlength') === '120')!; }
type Write = { path: string; method?: string; body: string };
function planApi(writes: Write[]): TestApi {
  return async (path, init) => {
    if (init?.method && init.method !== 'GET') writes.push({ path, method: init.method, body: String(init.body ?? '') });
    if (path.includes('occurrences')) return { occurrences: [] };
    return { plans: [planFixture] };
  };
}
async function mountWithWrites(scope: HTMLElement, writes: Write[]) {
  return mountPlans(scope, planApi(writes), [{ id: 'a', name: 'Bank', currency: 'CAD' }]);
}
async function submitPlan(dialog: HTMLDialogElement) {
  await act(async () => { dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise(resolve => setTimeout(resolve, 0)); });
}
function expectCreated(body: string) {
  const created = JSON.parse(body);
  expect(Object.keys(created).sort()).toEqual(['operationId', 'plan']);
  expect(typeof created.operationId).toBe('string');
  expect(created.operationId.length).toBeGreaterThan(0);
  expect(created.plan).toMatchObject({ accountId: 'a', currency: 'CAD', merchant: 'Hydro', direction: 'expense', amountMinor: 999, frequency: 'monthly', startDate: '2026-10-30', endDate: null });
}
function expectPatched(body: string) {
  const edited = JSON.parse(body);
  expect(edited.expectedRevision).toBe(0);
  expect(edited.plan).toMatchObject({ amountMinor: 1250, enabled: true });
}
async function submitAndCapture(scope: HTMLElement, writes: Write[], trigger: string, fill?: (dialog: HTMLDialogElement) => void) {
  const root = await mountWithWrites(scope, writes);
  await clickText(scope, trigger);
  const dialog = planDialog(scope);
  fill?.(dialog);
  await submitPlan(dialog);
  return root;
}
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
    expect(element.querySelector('dialog.pulse-sheet')).not.toBeNull();
    expect(element.querySelector('dialog.pulse-sheet h2')?.textContent).toBe('Add plan');
    expect(element.querySelector('form')?.textContent).toContain('within seven days');
    act(() => root.unmount()); element.remove();
  });

  it('opens the add-plan sheet with the draft fields, radios and notice', async () => {
    const api: TestApi = async path => path.includes('occurrences') ? ({ occurrences: [] }) : ({ plans: [] });
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await mountPlans(element, api);
    try {
      await clickText(element, 'Add plan');
      const dialog = element.querySelector<HTMLDialogElement>('dialog.pulse-sheet')!;
      expect(dialog).not.toBeNull();
      expect(dialog.querySelector('h2')?.textContent).toBe('Add plan');
      const headingClose = dialog.querySelector<HTMLButtonElement>('.draft-heading button');
      expect(headingClose?.getAttribute('aria-label')).toBe('Close');
      const form = dialog.querySelector<HTMLFormElement>('form.manual-form.is-draft.recurring-plan-form')!;
      expect(form).not.toBeNull();
      const amount = dialog.querySelector<HTMLInputElement>('.draft-amount input')!;
      expect(amount).not.toBeNull();
      expect(amount.getAttribute('inputmode')).toBe('decimal');
      const currency = dialog.querySelector<HTMLSelectElement>('.draft-currency select')!;
      expect(currency).not.toBeNull();
      expect([...currency.options].map(option => option.value)).toContain('CAD');
      const payee = [...dialog.querySelectorAll<HTMLInputElement>('input')].find(input => input.getAttribute('maxlength') === '120')!;
      expect(payee).toBeDefined();
      expect(payee.placeholder).toBe('Shop or person');
      const account = dialog.querySelector<HTMLSelectElement>('.posting-account select')!;
      expect(account.getAttribute('aria-label')).toBe('Account');
      expect(account.value).toBe('a');
      const direction = [...dialog.querySelectorAll<HTMLInputElement>('input[name="plan-direction"]')];
      expect(direction.map(input => input.value)).toEqual(['expense', 'income']);
      expect(direction.find(input => input.value === 'expense')!.checked).toBe(true);
      const frequency = [...dialog.querySelectorAll<HTMLInputElement>('input[name="plan-frequency"]')];
      expect(frequency.map(input => input.value)).toEqual(['weekly', 'biweekly', 'monthly', 'yearly']);
      expect(frequency.find(input => input.value === 'monthly')!.checked).toBe(true);
      const labels = [...dialog.querySelectorAll('label')].map(label => label.textContent);
      expect(labels.some(text => text?.startsWith('First date'))).toBe(true);
      expect(labels.some(text => text?.startsWith('End date (optional)'))).toBe(true);
      expect(dialog.textContent).toContain('within seven days');
      expect(dialog.querySelector('details.draft-details')?.hasAttribute('open')).toBe(true);
      expect([...dialog.querySelectorAll('button')].some(button => button.textContent === 'Save plan')).toBe(true);
      expect([...dialog.querySelectorAll('button')].some(button => button.textContent === 'Cancel')).toBe(true);
    } finally { act(() => root.unmount()); element.remove(); }
  });

  it('strips letters from the amount and keeps a supported currency when the account changes', async () => {
    const api: TestApi = async path => path.includes('occurrences') ? ({ occurrences: [] }) : path.includes('/api/recurring-plans') ? ({ plans: [], accountCurrencies: [{ accountId: 'a', currency: 'CAD' }, { accountId: 'a', currency: 'USD' }, { accountId: 'b', currency: 'USD' }, { accountId: 'b', currency: 'EUR' }] }) : ({ plans: [] });
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await mountPlans(element, api);
    try {
      await clickText(element, 'Add plan');
      const dialog = element.querySelector<HTMLDialogElement>('dialog.pulse-sheet')!;
      const amount = dialog.querySelector<HTMLInputElement>('.draft-amount input')!;
      act(() => writeValue(amount, '1a2b.3c'));
      expect(amount.value).toBe('12.3');
      const currency = dialog.querySelector<HTMLSelectElement>('.draft-currency select')!;
      act(() => writeValue(currency, 'USD'));
      expect(currency.value).toBe('USD');
      const account = dialog.querySelector<HTMLSelectElement>('.posting-account select')!;
      act(() => writeValue(account, 'b'));
      expect(dialog.querySelector<HTMLSelectElement>('.draft-currency select')!.value).toBe('USD');

      act(() => writeValue(dialog.querySelector<HTMLSelectElement>('.draft-currency select')!, 'EUR'));
      act(() => writeValue(account, 'a'));
      expect(dialog.querySelector<HTMLSelectElement>('.draft-currency select')!.value).toBe('CAD');
    } finally { act(() => root.unmount()); element.remove(); }
  });

  it('posts the same plan payload when creating a plan', async () => {
    const writes: Write[] = [];
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await submitAndCapture(element, writes, 'Add plan', dialog => {
      act(() => { writeValue(dialog.querySelector<HTMLInputElement>('.draft-amount input')!, '9.99'); writeValue(planPayee(dialog), 'Hydro'); });
    });
    try {
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/recurring-plans', method: 'POST' });
      expectCreated(writes[0].body);
    } finally { act(() => root.unmount()); element.remove(); }
  });

  it('shows the edit heading prefilled and patches with the expected revision', async () => {
    const writes: Write[] = [];
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await submitAndCapture(element, writes, 'Edit', dialog => {
      expect(dialog.querySelector('h2')?.textContent).toBe('Edit recurring plan');
      expect(dialog.querySelector<HTMLInputElement>('.draft-amount input')!.value).toBe('12.50');
    });
    try {
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({ path: '/api/recurring-plans/p', method: 'PATCH' });
      expectPatched(writes[0].body);
    } finally { act(() => root.unmount()); element.remove(); }
  });

  it('shows the amount error inline, other errors in the sheet, and closes on Cancel', async () => {
    let failNext = false;
    const api: TestApi = async (path, init) => {
      if (init?.method && failNext) { failNext = false; throw new Error('Could not save this plan.'); }
      if (path.includes('occurrences')) return { occurrences: [] };
      return { plans: [planFixture] };
    };
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await mountPlans(element, api, [{ id: 'a', name: 'Bank', currency: 'CAD' }]);
    try {
      await clickText(element, 'Add plan');
      const dialog = planDialog(element);
      const amount = dialog.querySelector<HTMLInputElement>('.draft-amount input')!;
      act(() => { writeValue(amount, '0'); writeValue(planPayee(dialog), 'Hydro'); });
      await submitPlan(dialog);
      const alert = dialog.querySelector('[role="alert"]')!;
      expect(alert.textContent).toContain('Enter an amount greater than zero.');
      expect(document.activeElement).toBe(amount);
      expect(dialog.contains(alert)).toBe(true);

      failNext = true;
      act(() => writeValue(amount, '5'));
      await submitPlan(dialog);
      const saveAlert = dialog.querySelector('[role="alert"]');
      expect(saveAlert?.textContent).toContain('Could not save this plan.');
      expect(dialog.contains(saveAlert)).toBe(true);

      const closed = await clickText(element, 'Cancel');
      expect(closed).toBeUndefined();
      expect(element.querySelector('dialog.pulse-sheet')).toBeNull();
    } finally { act(() => root.unmount()); element.remove(); }
  });

  it('keeps the sheet open on Escape while busy and closes when idle', async () => {
    let release!: () => void;
    const api: TestApi = async (path, init) => {
      if (init?.method === 'POST') return new Promise(resolve => { release = () => resolve({}); });
      if (path.includes('occurrences')) return { occurrences: [] };
      return { plans: [] };
    };
    const element = document.createElement('div'); document.body.appendChild(element);
    const root = await mountPlans(element, api, [{ id: 'a', name: 'Bank', currency: 'CAD' }]);
    try {
      await clickText(element, 'Add plan');
      const dialog = planDialog(element);
      act(() => { writeValue(dialog.querySelector<HTMLInputElement>('.draft-amount input')!, '5'); writeValue(planPayee(dialog), 'Hydro'); });
      act(() => { dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      expect(dialog.querySelector('fieldset')!.hasAttribute('disabled')).toBe(true);
      act(() => { dialog.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true })); });
      expect(element.querySelector('dialog.pulse-sheet')).not.toBeNull();
      await act(async () => { release!(); await new Promise(resolve => setTimeout(resolve, 0)); });
      expect(element.querySelector('dialog.pulse-sheet')).toBeNull();

      await clickText(element, 'Add plan');
      const reopened = element.querySelector<HTMLDialogElement>('dialog.pulse-sheet')!;
      act(() => { reopened.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true })); });
      expect(element.querySelector('dialog.pulse-sheet')).toBeNull();
    } finally { act(() => root.unmount()); element.remove(); }
  });
});
