// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {LedgerApi} from '../src/domain/api';
vi.mock('../src/components/ReceiptScan',()=>({ReceiptScan:(props:{onBegin():void;onItems?(reading:unknown):void;onResult(value:unknown,clearMissingDate?:boolean,clearMissingAmount?:boolean,reading?:unknown):void})=>createElement('div',null,createElement('button',{type:'button',onClick:()=>{props.onBegin();props.onResult({merchant:'Shop',date:null,amount:'12.50',currency:null});}},'Test scan'),createElement('button',{type:'button',onClick:()=>{props.onBegin();props.onResult({merchant:'Second Shop',date:null,amount:null,currency:null});}},'Unreadable total'),createElement('button',{type:'button',onClick:()=>props.onResult({merchant:'AI Shop',date:'2026-11-20',amount:'13.50',currency:null},false)},'Test AI'),createElement('button',{type:'button',onClick:()=>{props.onBegin();const reading={shop:'Shop',currency:'JPY',total:'99.99',incomplete:false,items:[{printed:'TEA',name:'TEA',kind:'drink',foodGroup:null,quantity:null,unit:null,amount:'99.99',nameSource:'printed',sure:true}]};props.onItems?.(reading);props.onResult({merchant:'Shop',date:'2026-11-20',amount:null,currency:null,category:'Food'},false,true,reading);}},'Test conflicted AI'))}));
import {ManualTransactions} from '../src/components/ManualTransactions';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
it('requires review and currency confirmation after a scan',async()=>{
  const writes:string[]=[];const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{if(path.includes('manual-matches'))return {matches:[]} as T;if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;writes.push(String(init?.body));return {} as T;};
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try {
    await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
    act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent==='Add transaction')!.click());
    act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent==='Test scan')!.click());
    const input=(name:string)=>[...host.querySelectorAll('label')].find(x=>x.textContent?.startsWith(name))!.querySelector('input')!;
    expect(input('Date').value).toBe('');expect(input('Merchant').value).toBe('Shop');expect(input('Amount').value).toBe('12.50');
    await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    expect(writes).toHaveLength(0);expect(host.textContent).toContain('Confirm the receipt currency');
  }finally{act(()=>root.unmount());host.remove();}
});

it('preserves edits after local OCR while applying untouched AI suggestions',async()=>{
 const api:LedgerApi=async<T>(path:string)=> (path.includes('manual-matches')?{matches:[]}:{categories:[]}) as T;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
  act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent==='Add transaction')!.click());
  act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent==='Test scan')!.click());
  const field=(name:string)=>[...host.querySelectorAll('label')].find(x=>x.textContent?.startsWith(name))!.querySelector('input')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field('Merchant'),'My edit');field('Merchant').dispatchEvent(new Event('input',{bubbles:true}));});
  act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent==='Test AI')!.click());
  expect(field('Merchant').value).toBe('My edit');expect(field('Amount').value).toBe('13.50');
 }finally{act(()=>root.unmount());host.remove();}
});

it.each([false,true])('replacing a receipt clears only an unedited scan amount (edited: %s)',async(edited)=>{
 const api:LedgerApi=async<T>(path:string)=> (path.includes('manual-matches')?{matches:[]}:{categories:[]}) as T;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
  const click=(name:string)=>act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent===name)!.click());
  click('Add transaction');click('Test scan');
  const amount=[...host.querySelectorAll('label')].find(x=>x.textContent?.startsWith('Amount'))!.querySelector('input')!;
  if(edited)act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(amount,'17.00');amount.dispatchEvent(new Event('input',{bubbles:true}));});
  click('Unreadable total');
  expect(amount.value).toBe(edited?'17.00':'');
 }finally{act(()=>root.unmount());host.remove();}
});

it('saves the typed amount and currency, not the disputed reading total, after an amount conflict',async()=>{
 const writes:{path:string;body:Record<string,unknown>}[]=[];
 const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
   if(path.includes('manual-matches'))return {matches:[]} as T;
   if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
   if(init?.body)writes.push({path,body:JSON.parse(String(init.body)) as Record<string,unknown>});
   if(path.endsWith('/receipt-items'))return {transactionId:'saved-tx',receipt:{id:'r1',transactionId:'saved-tx',shop:'Shop',currency:'CAD',items:[{position:1,printed:'TEA',name:'TEA',kind:'drink',foodGroup:null,quantity:null,unit:null,amountMinor:9999,currency:'CAD',nameSource:'printed',sure:true}],toName:0,naming:false}} as T;
   return {id:'saved-tx'} as T;
 };
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
  const click=(name:string)=>act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent===name)!.click());
  click('Add transaction');click('Test conflicted AI');
  const field=(name:string)=>[...host.querySelectorAll('label')].find(x=>x.textContent?.startsWith(name))!.querySelector('input,select') as HTMLInputElement;
  const set=(label:string,value:string)=>{const input=field(label);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));};
  act(()=>{set('Amount','42.00');set('Merchant','Shop');});
  const confirm=host.querySelector<HTMLInputElement>('.receipt-currency input[type="checkbox"]');
  expect(confirm).toBeTruthy();
  act(()=>{confirm!.click();});
  await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  const save=writes.find(w=>w.path.endsWith('/receipt-items'));
  expect(save?.body.payment).toMatchObject({amount:'42.00',currency:'CAD'});
 }finally{act(()=>root.unmount());host.remove();}
});

it('keeps deliberate draft edits across a successful rescan',async()=>{
 const api:LedgerApi=async<T>(path:string)=>(path.includes('manual-matches')?{matches:[]}:{categories:[]}) as T;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
  const click=(name:string)=>act(()=>[...host.querySelectorAll('button')].find(x=>x.textContent===name)!.click());
  click('Add transaction');click('Test scan');
  const description=[...host.querySelectorAll('label')].find(x=>x.textContent?.startsWith('Merchant'))!.querySelector('input')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(description,'My edit');description.dispatchEvent(new Event('input',{bubbles:true}));});
  click('Unreadable total');
  expect(description.value).toBe('My edit');
 }finally{act(()=>root.unmount());host.remove();}
});
