// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';import {act,createElement} from 'react';import {createRoot} from 'react-dom/client';
import {CategorySpending} from '../src/components/CategorySpending';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
describe('category spending',()=>{it('loads the period total and opens paginated category activity',async()=>{
 const api=vi.fn(async(path:string)=>path==='/api/categories'?{categories:[{name:'Food',archived:false,categoryId:'food',icon:{choice:'manual',fallbackKey:'pump',revision:1}}]}:path.startsWith('/api/reports/')?{dailyTotals:[{date:'2026-10-10',currency:'CAD',confirmedMinorUnits:1200,provisionalMinorUnits:3900}],currencyTotals:[{currency:'CAD',confirmedMinorUnits:1200,provisionalMinorUnits:0}],convertedTotals:null}:{items:[{id:'tx',accountId:'account',date:'2026-10-10',merchant:'Coffee',currency:'CAD',amountMinor:-1200,kind:'expense',status:'confirmed',category:'Food',source:'manual',note:null,revision:0}],page:{nextCursor:null}});
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 await act(async()=>root.render(createElement(CategorySpending,{api:api as never,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,currency:'CAD',reportingCurrency:null})));
 const select=el.querySelector('select')!;act(()=>{select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
 await act(async()=>{});expect(el.textContent).toContain('12.00');expect(el.querySelector('[data-icon=pump]')).toBeTruthy();
 const days=el.querySelector('.category-days')!;
 expect(days.querySelector('summary')?.textContent).toBe('Daily totals by currency');
 expect(days.textContent).toContain('12.00');expect(days.textContent).not.toContain('51.00');
 await act(async()=>{[...el.querySelectorAll('button')].find(button=>button.textContent==='View activity')!.click();});
 expect(el.textContent).toContain('Coffee');expect(api.mock.calls.filter(([path])=>path.includes('category=Food')).map(([path])=>new URL(path,'https://example.test').searchParams.get('currency'))).toEqual(['CAD','CAD']);expect(api).toHaveBeenCalledWith(expect.stringContaining('category=Food'));
 await act(async()=>{[...el.querySelectorAll('button')].find(button=>button.textContent==='Coffee')!.click();});
 const detail=el.querySelector<HTMLDialogElement>('dialog[open]')!;
 expect(detail.querySelector('h2')).toMatchObject({id:detail.getAttribute('aria-labelledby'),textContent:'Coffee'});
 expect(detail.textContent).toContain('−CAD\u00a012.00');
 expect(detail.textContent).toContain('Date only');
 act(()=>root.unmount());el.remove();
 });
 it.each([0,1])('shows only covered spending for incomplete FX (covered records: %s)',async(covered)=>{
  const api=vi.fn(async(path:string)=>path==='/api/categories'
   ? {categories:[{name:'Food',archived:false}]}
   : {currencyTotals:[{currency:'CNY',confirmedMinorUnits:1200,provisionalMinorUnits:0}],
      reportingCurrency:'CAD',
      convertedTotals:{confirmedMinorUnits:covered?1500:0,provisionalMinorUnits:covered?200:0,confirmedCount:covered,provisionalCount:covered},
      fx:{complete:false,unavailableSourceCurrencies:['CNY']}});
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  try {
   await act(async()=>root.render(createElement(CategorySpending,{api:api as never,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:true,reportingCurrency:'CAD'})));
   await act(async()=>{const select=el.querySelector('select')!;select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
   expect(api).toHaveBeenCalledWith(expect.stringContaining('reportingCurrency=CAD'));
   expect(el.textContent).toContain(covered?'Partial conversion: CAD':'Converted total unavailable');
   expect(el.textContent).toContain('Excluded entries without rates in CNY.');
   expect(el.textContent).toContain('12.00');
   expect(el.textContent).not.toContain('$0.00');
   if(covered)expect(el.textContent).toContain('17.00');
  } finally {
   act(()=>root.unmount());el.remove();
  }
 });
 it('announces loading and allows retry after a report failure',async()=>{
  let resolveReport:(value:unknown)=>void=()=>{};const api=vi.fn((path:string)=>path==='/api/categories'?Promise.resolve({categories:[{name:'Food',archived:false}]}):new Promise((resolve)=>{resolveReport=resolve;}));
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategorySpending,{api:api as never,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,reportingCurrency:null})));
  act(()=>{const select=el.querySelector('select')!;select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(el.textContent).toContain('Loading category spending');
  await act(async()=>resolveReport({currencyTotals:[],convertedTotals:null}));
  expect(el.textContent).toContain('No spending in this period');act(()=>root.unmount());el.remove();
});
 it('refreshes the workspace after saving an activity edit',async()=>{
  const onChanged=vi.fn(async()=>{});
  const api=vi.fn(async(path:string)=>path==='/api/categories'?{categories:[{name:'Food',archived:false}]}:path.startsWith('/api/reports/')?{currencyTotals:[],convertedTotals:null}:path.includes('/annotation')?{}:{items:[{id:'tx',accountId:'account',date:'2026-10-10',merchant:'Coffee',currency:'CAD',amountMinor:-1200,kind:'expense',status:'confirmed',category:'Food',source:'manual',note:null,revision:0}],page:{nextCursor:null}});
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategorySpending,{api:api as never,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,reportingCurrency:null,onChanged})));
  act(()=>{const select=el.querySelector('select')!;select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>{});
  await act(async()=>{[...el.querySelectorAll('button')].find(button=>button.textContent==='View activity')!.click();});
  await act(async()=>{[...el.querySelectorAll('button')].find(button=>button.textContent==='Coffee')!.click();});
  await act(async()=>{el.querySelector('dialog form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
  expect(onChanged).toHaveBeenCalledOnce();act(()=>root.unmount());el.remove();
});});

it('shares an in-flight category read across consumers and retries failed reads',async()=>{
 const api=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({categories:[{name:'Food',archived:false}]});
 const el=document.createElement('div');
 const root=createRoot(el);
 const props={api:api as never,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,reportingCurrency:null};
 try {
  await act(async()=>root.render(createElement('div',null,createElement(CategorySpending,props),createElement(CategorySpending,props))));
  expect(api).toHaveBeenCalledTimes(1);
  expect(el.querySelectorAll('[role=alert]')).toHaveLength(2);
  await act(async()=>el.querySelector<HTMLButtonElement>('[role=alert] button')!.click());
  expect(api).toHaveBeenCalledTimes(2);
  expect(el.querySelector('select')?.textContent).toContain('Food');
  expect(el.querySelectorAll('[role=alert]')).toHaveLength(1);
 } finally {act(()=>root.unmount());}
});
