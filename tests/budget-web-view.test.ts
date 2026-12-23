// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import {BudgetView} from '../src/components/BudgetView';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
describe('web budget view',()=>{
 it('keeps the correct budget currency when a cached view reopens offline',async()=>{
  const settings={currency:'CNY'};
  const api=vi.fn(async(path:string)=>path.includes('/view?')
   ?{settings,currentMonth:'2026-10',summary:{month:'2026-10',cashMinor:0,unassignedMinor:0,categories:[]},balances:[],activity:[],asOf:'2026-10-31T12:00:00Z',startMonth:'2026-10'}
   :{settings,allocations:[],targets:[],cash:[],balances:[]});
  const node=document.createElement('div'),root=createRoot(node);
  const open=()=>act(async()=>root.render(createElement(BudgetView,{api:api as never,initialMonth:'2026-10',accounts:[]})));
  try{
   await open();
   expect(node.querySelector('.budget-toolbar strong')?.textContent).toBe('CNY');
   act(()=>root.render(null));
   api.mockRejectedValue(Error('offline'));
   await open();
   expect(node.querySelector('.budget-toolbar strong')?.textContent).toBe('CNY');
   expect(node.textContent).toContain('Could not load the budget');
  }finally{act(()=>root.unmount());}
 });
 it('shows monthly category balances and unavailable funding',async()=>{
  const api=vi.fn(async(path:string)=>path.includes('/view?')?{settings:{currency:'CAD'},currentMonth:'2026-10',summary:{month:'2026-10',cashMinor:null,unassignedMinor:null,categories:[{category:'Food',openingMinor:1000,assignedMinor:3000,activityMinor:-500,availableMinor:3500,targetMinor:5000,suggestedMinor:1500,missingTransactionIds:[]}]},balances:[{id:'bank',accountId:'bank',name:'Bank',source:'unavailable',sourceCurrency:'CAD',sourceMinor:null,amountMinor:null,observedAt:null,rateDate:null}],activity:[],asOf:'2026-10-31T12:00:00Z',startMonth:'2026-10'}:{settings:{currency:'CAD'},allocations:[],targets:[],cash:[],balances:[]});
  const node=document.createElement('div');document.body.append(node);const root=createRoot(node);
  await act(async()=>{root.render(createElement(BudgetView,{api:api as never,initialMonth:'2026-10',accounts:[]}));await new Promise(resolve=>setTimeout(resolve,0));});
  expect(node.textContent).toContain('Food');expect(node.textContent).toContain('Unavailable');expect(node.textContent).toContain('Bank');
  const save=[...node.querySelectorAll('button')].find(button=>button.textContent==='Save assignment');
  await act(async()=>{save?.click();});
  expect(node.querySelector('[role="alert"]')?.textContent).toContain('Check the amount');
  act(()=>root.unmount());node.remove();
 });
  it('explains available cash with held and reserved amounts without changing money',async()=>{
   const cats=[{category:'Entertainment',openingMinor:0,assignedMinor:50000,activityMinor:-35000,availableMinor:15000,targetMinor:null,suggestedMinor:null,missingTransactionIds:[]},{category:'Food',openingMinor:0,assignedMinor:2500,activityMinor:0,availableMinor:2500,targetMinor:null,suggestedMinor:null,missingTransactionIds:[]}];
   const summary={month:'2026-03',cashMinor:100000,unassignedMinor:81500,futureReservedMinor:1000,categories:cats};
   const api=vi.fn(async(path:string)=>path.includes('/view?')?{settings:{currency:'CAD'},currentMonth:'2026-03',summary,balances:[{id:'bank',accountId:'bank',name:'Everyday',source:'manual',sourceCurrency:'CAD',sourceMinor:100000,amountMinor:100000,observedAt:null,rateDate:null,rate:null}],activity:[],asOf:'2026-03-09T12:00:00Z',startMonth:'2026-02'}:{settings:{currency:'CAD'},allocations:[],targets:[],cash:[],balances:[]});
   const node=document.createElement('div');document.body.append(node);const root=createRoot(node);
   await act(async()=>{root.render(createElement(BudgetView,{api:api as never,initialMonth:'2026-03',accounts:[]}));await new Promise(resolve=>setTimeout(resolve,0));});
   expect(node.textContent).toContain('815.00');
   expect(node.textContent).toContain('Held in categories');
   expect(node.textContent).toContain('175.00');
   expect(node.textContent).toContain('Reserved for future months:');
   expect(node.textContent).toContain('10.00');
   act(()=>root.unmount());node.remove();
  });
  it('keeps missing amounts missing in the funding explanation',async()=>{
   const cats=[{category:'Food',openingMinor:1000,assignedMinor:3000,activityMinor:-500,availableMinor:3500,targetMinor:5000,suggestedMinor:1500,missingTransactionIds:[]}];
   const summary={month:'2026-10',cashMinor:null,unassignedMinor:null,futureReservedMinor:null,categories:cats};
   const api=vi.fn(async(path:string)=>path.includes('/view?')?{settings:{currency:'CAD'},currentMonth:'2026-10',summary,balances:[{id:'bank',accountId:'bank',name:'Bank',source:'unavailable',sourceCurrency:'CAD',sourceMinor:null,amountMinor:null,observedAt:null,rateDate:null}],activity:[],asOf:'2026-10-31T12:00:00Z',startMonth:'2026-10'}:{settings:{currency:'CAD'},allocations:[],targets:[],cash:[],balances:[]});
   const node=document.createElement('div');document.body.append(node);const root=createRoot(node);
   await act(async()=>{root.render(createElement(BudgetView,{api:api as never,initialMonth:'2026-10',accounts:[]}));await new Promise(resolve=>setTimeout(resolve,0));});
   expect(node.textContent).toContain('Unavailable');
   expect(node.textContent).not.toContain('Held in categories');
   expect(node.textContent).not.toContain('Reserved for future months');
   act(()=>root.unmount());node.remove();
  });
});
