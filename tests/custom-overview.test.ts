// @vitest-environment jsdom
import { IdentityResponse as Response, privateFetchSpy } from './helpers/web-session';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { CustomWindowPicker } from '../src/components/CustomWindowPicker';
import type { ReportWindow } from '../src/domain/types';
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML=''; });

it('discards an unapplied range and restores focus to the selected period', async () => {
  const selectedWindow: ReportWindow = { key: 'custom', label: 'Custom', start: '2026-01-02', end: '2026-01-04' };
  const onApply = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(CustomWindowPicker, { windows: [], selectedWindow, onPreset: vi.fn(), onApply })));
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
    await openPeriodPicker(host);
    await act(async () => host.querySelector<HTMLButtonElement>('dialog button[aria-pressed]')!.click());
    const start = host.querySelector<HTMLInputElement>('input[type=date]')!;
    expect(document.activeElement).toBe(start);
    await act(async () => setDate(start, '2026-01-03'));
    await act(async () => Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find((button) => button.textContent === 'Cancel')!.click());
    expect(document.activeElement).toBe(trigger);
    expect(onApply).toHaveBeenCalledTimes(0);

    await openPeriodPicker(host);
    await act(async () => host.querySelector<HTMLButtonElement>('dialog button[aria-pressed]')!.click());
    expect(host.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-01-02');
  } finally {
    act(() => root.unmount());
  }
});

it('lets the calendar update a custom range draft without applying the report', async () => {
  const selectedWindow: ReportWindow = { key: 'custom', label: 'Custom', start: '2024-02-28', end: '2024-03-02' };
  const onApply = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(CustomWindowPicker, { windows: [], selectedWindow, onPreset: vi.fn(), onApply })));
    await openPeriodPicker(host);
    await act(async () => host.querySelector<HTMLButtonElement>('.period-options [aria-pressed]')!.click());
    const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Choose Start date"]');
    expect(trigger).not.toBeNull();
    await act(async () => trigger!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[data-calendar-value="2024-02-29"]')!.click());
    expect(host.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2024-02-29');
    expect(document.activeElement).toBe(trigger);
    expect(onApply).not.toHaveBeenCalled();
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(onApply).toHaveBeenCalledWith('2024-02-29', '2024-03-02');
  } finally {
    act(() => root.unmount());
  }
});

async function openPeriodPicker(host: HTMLElement) {
  const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
  expect(trigger).not.toBeNull();
  const dialog = host.querySelector('dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
  await act(async () => trigger!.click());
}

function setDate(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

it('labels different months separately and allows changing a failed custom report', async () => {
  const report = {ledgerId:'personal',from:'2026-01-01',to:'2026-02-28',includeProvisional:false,currencyTotals:[{currency:'CAD',confirmedMinorUnits:200,provisionalMinorUnits:0,confirmedCount:2,provisionalCount:0}],dailyTotals:[{date:'2026-01-05',currency:'CAD',confirmedMinorUnits:100,provisionalMinorUnits:0},{date:'2026-02-05',currency:'CAD',confirmedMinorUnits:100,provisionalMinorUnits:0}],reviewCount:0,excludedCount:0,sourceCoverage:{statement:2}};
  let fail=false;
  privateFetchSpy().mockImplementation(async input => {
    const url=String(input);
    if(url.includes('/api/accounts')) return new Response(JSON.stringify({accounts:[]}),{status:200});
    if(url.includes('/api/reports/summary')) return new Response(JSON.stringify(fail?{message:'unavailable'}:report),{status:fail?500:200});
    return new Response(JSON.stringify({transactions:[{id:'t',account_id:'a',date:'2026-01-05',merchant:'Test',amount_minor:-100,currency:'CAD',category:'Other',kind:'expense',status:'confirmed',source:'statement',fingerprint:'t'}]}),{status:200});
  });
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  await act(async()=>{root.render(createElement(App));await new Promise(resolve=>setTimeout(resolve,0));});
  await openPeriodPicker(host);
  await act(async()=>{Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find(b=>b.textContent==='Custom')!.click();});
  const inputs=host.querySelectorAll<HTMLInputElement>('input[type=date]');
  await act(async()=>{setDate(inputs[0],'2026-01-01');setDate(inputs[1],'2026-02-28');});
  await act(async()=>{host.querySelector('form.custom-window-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  expect(host.querySelector('.chart-data-table')?.textContent).toContain('2026-01-05');
  expect(host.querySelector('.chart-data-table')?.textContent).toContain('2026-02-05');
  await openPeriodPicker(host);
  await act(async()=>{Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find(b=>b.textContent==='Custom')!.click();});
  const next=host.querySelectorAll<HTMLInputElement>('input[type=date]');
  await act(async()=>{setDate(next[0],'2026-01-02');}); fail=true;
  await act(async()=>{host.querySelector('form.custom-window-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  expect(host.querySelector('[aria-label="Reporting window"]')).not.toBeNull();
  act(()=>root.unmount());
});
