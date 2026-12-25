// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {LedgerApi} from '../src/domain/api';
vi.mock('tesseract.js',()=>({createWorker:async()=>({recognize:async()=>({data:{text:'STORE\n2026-11-20\nTOTAL 12.50'}}),terminate:async()=>{}})}));
import {ManualTransactions} from '../src/components/ManualTransactions';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;

const suggestedDate='2026-11-20';

function pulseReply(init?:RequestInit){
  const sent=JSON.parse(String(init?.body)) as {operation?:string};
  const settings={userId:'owner',ledgerId:'personal',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[],memory:[]};
  return {version:1,operation:sent.operation,settings};
}
function savedWrite(writes:{path:string;body:Record<string,unknown>}[],path:string,init?:RequestInit){
  if(init?.body)writes.push({path,body:JSON.parse(String(init.body)) as Record<string,unknown>});
  return {id:'saved-tx'};
}
function fallbackApi(){
  const paths:string[]=[];
  const writes:{path:string;body:Record<string,unknown>}[]=[];
  const replies:Record<string,()=>unknown>={
    '/api/analysis':()=>({configured:false,configurations:[]}),
    '/api/categories':()=>({categories:[{name:'Food',archived:false}]}),
    '/api/transactions':()=>({id:'saved-tx'}),
  };
  const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
    paths.push(path);
    if(path.endsWith('/pulse'))return pulseReply(init) as T;
    if(path==='/api/transactions')return savedWrite(writes,path,init) as T;
    if(path.includes('manual-matches'))return {matches:[]} as T;
    const reply=replies[path];
    return (reply?reply():{}) as T;
  };
  return {api,paths,writes};
}

function field(host:HTMLElement,label:string){
  return [...host.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input,select') as HTMLInputElement;
}
function setField(input:HTMLInputElement,value:string){
  act(()=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);
    input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
  });
}
async function waitFor(predicate:()=>boolean){
  const deadline=Date.now()+3000;
  while(!predicate()&&Date.now()<deadline)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
  expect(predicate()).toBe(true);
}
async function openDraft(api:LedgerApi){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Checking',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
  act(()=>[...host.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!.click());
  await waitFor(()=>Boolean(host.querySelector('input[type=file]')));
  return {host,root};
}
function button(host:HTMLElement,text:string){
  return [...host.querySelectorAll('button')].find(node=>node.textContent===text);
}
function providerCalls(paths:string[]){
  return paths.filter(path=>path.endsWith('/ocr/scan')||path==='/api/analysis/receipt');
}
function amountInput(host:HTMLElement){
  return host.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
}

it('returns to idle manual entry when the receipt picker is cancelled',async()=>{
  const {api,paths,writes}=fallbackApi();
  const {host,root}=await openDraft(api);
  try{
    setField(field(host,'Amount'),'9.00');
    field(host,'Merchant').focus();
    const picker=host.querySelector('input[type=file]')!;
    act(()=>{picker.dispatchEvent(new Event('cancel'));});
    expect(host.querySelector('.receipt-preview')).toBeNull();
    expect(host.textContent).not.toContain('Reading receipt');
    expect(host.textContent).toContain('keep the receipt flat, in focus, and evenly lit.');
    expect((picker as HTMLInputElement).disabled).toBe(false);
    expect(document.activeElement).toBe(amountInput(host));
    expect(field(host,'Amount').value).toBe('9.00');
    expect(providerCalls(paths)).toEqual([]);
    expect(writes).toEqual([]);
  }finally{act(()=>root.unmount());host.remove();}
});

it('keeps typed edits, the suggested date and unresolved currency after a completed scan then Enter manually',async()=>{
  const {api,paths,writes}=fallbackApi();
  const {host,root}=await openDraft(api);
  try{
    const picker=host.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker,'files',{value:[new File(['receipt'],'receipt.jpg',{type:'image/jpeg'})],configurable:true});
    await act(async()=>{picker.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));});
    await waitFor(()=>field(host,'Merchant').value==='STORE');
    expect(host.querySelector('.receipt-preview')?.textContent).toContain('STORE');
    expect(field(host,'Amount').value).toBe('12.50');
    expect(field(host,'Date').value).toBe(suggestedDate);

    setField(field(host,'Merchant'),'Sephora');
    setField(field(host,'Amount'),'30.00');
    const confirm=host.querySelector<HTMLInputElement>('.receipt-currency input[type="checkbox"]')!;
    expect(confirm).toBeTruthy();
    expect(host.textContent).toContain('Yes, this receipt is in CAD');
    expect(host.textContent).toContain('Confirm the receipt currency');

    const manual=button(host,'Enter manually')!;
    expect(manual).toBeTruthy();
    act(()=>manual.click());

    expect(field(host,'Merchant').value).toBe('Sephora');
    expect(field(host,'Amount').value).toBe('30.00');
    expect(field(host,'Date').value).toBe(suggestedDate);
    expect(host.querySelector('.receipt-preview')).toBeNull();
    expect(document.activeElement).toBe(amountInput(host));
    expect(host.querySelector('.receipt-currency input[type="checkbox"]')).toBeTruthy();
    expect(host.textContent).toContain('Confirm the receipt currency');
    expect(providerCalls(paths)).toEqual([]);

    await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    expect(writes).toEqual([]);
    expect(providerCalls(paths)).toEqual([]);

    act(()=>host.querySelector<HTMLInputElement>('.receipt-currency input[type="checkbox"]')!.click());
    const category=host.querySelector<HTMLInputElement>('input[aria-label="Category"]')!;
    act(()=>category.focus());
    act(()=>category.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));
    act(()=>category.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    expect(category.value).toBe('Food');

    await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe('/api/transactions');
    expect(writes[0].body).toMatchObject({accountId:'acct',date:suggestedDate,merchant:'Sephora',amount:'30.00',currency:'CAD',category:'Food'});
    expect(providerCalls(paths)).toEqual([]);
  }finally{act(()=>root.unmount());host.remove();}
});
