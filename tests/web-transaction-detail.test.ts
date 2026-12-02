// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from 'vitest';
import {createElement,act} from 'react';
import {createRoot} from 'react-dom/client';
import {TransactionDetail} from '../src/components/TransactionDetail';
import {TransactionTable} from '../src/App';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
const categories={categories:[{name:'Food',archived:false},{name:'Dining',archived:false}]};
const transaction={id:'tx',accountId:'acct',date:'2026-11-07',merchant:'Coffee',amountMinor:-1234,currency:'CAD',category:'Food',kind:'expense',status:'confirmed',source:'manual',fingerprint:'hash',annotationRevision:0} as const;
describe('web transaction detail',()=>{
 afterEach(()=>{document.body.innerHTML='';vi.restoreAllMocks();});
 it('opens saved transaction rows from any cell while previews stay read only',async()=>{
  const onOpen=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionTable,{transactions:[transaction],onOpen})));
  expect(el.textContent).toContain('Manual');
  act(()=>el.querySelector('tbody td')!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  expect(onOpen).toHaveBeenCalledWith(transaction);
  await act(async()=>root.render(createElement(TransactionTable,{transactions:[transaction],compact:true})));
  expect(el.querySelector('tbody button')).toBeNull();act(()=>root.unmount());
 });
 it('saves the category and note with the displayed revision',async()=>{
  const calls:unknown[]=[];const api=async <T>(path:string,init?:RequestInit)=>{if(path==='/api/categories')return categories as T;calls.push([path,init]);return {revision:1} as T;};
  const onChanged=vi.fn(async()=>{}),onClose=vi.fn();const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api,onChanged,onClose})));
  const category=el.querySelector('select[aria-label="Category"]') as HTMLSelectElement;
  act(()=>{category.value='Dining';category.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(calls).toHaveLength(1);expect(calls[0]).toMatchObject(['/api/transactions/tx/annotation',{method:'PATCH',body:expect.stringContaining('Dining')}]);expect(onChanged).toHaveBeenCalled();
  act(()=>root.unmount());
 });
 it('preserves an existing whitespace-bearing category during a note save',async()=>{
  const category=' Food ',writes:RequestInit[]=[];
  const api=async <T,>(path:string,init?:RequestInit):Promise<T>=>{if(path==='/api/categories')return {categories:[{name:category,archived:false}]} as T;writes.push(init!);return {} as T;};
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction:{...transaction,category},api,onChanged:async()=>{},onClose:()=>{}})));
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(JSON.parse(String(writes[0].body)).category).toBe(category);act(()=>root.unmount());
 });
 it('refreshes and locks the editor after a category cleanup',async()=>{
  const api=vi.fn(async(path:string)=>path==='/api/categories'?categories:path.endsWith('/preview')?{from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'a'.repeat(64)}:{ok:true});
  const onChanged=vi.fn(async()=>{}),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api:api as never,onChanged,onClose:()=>{}})));
  const source=el.querySelector('.category-manager select') as HTMLSelectElement;act(()=>{source.value='Food';source.dispatchEvent(new Event('change',{bubbles:true}));});
  const input=el.querySelector('.category-manager input') as HTMLInputElement;act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Dining');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Preview changes')!.click();});
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Confirm changes')!.click();});
  expect(onChanged).toHaveBeenCalledOnce();expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);act(()=>root.unmount());el.remove();
 });
 it('confirms before discarding a changed draft on backdrop or Escape',async()=>{
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  const onClose=vi.fn(()=>el.querySelector('dialog')?.open);
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false),api=async <T>(path:string)=>(path==='/api/categories'?categories:{} as T) as T;
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api,onChanged:async()=>{},onClose})));
  const category=el.querySelector('select[aria-label="Category"]') as HTMLSelectElement;
  act(()=>{category.value='Dining';category.dispatchEvent(new Event('change',{bubbles:true}));});
  const dialog=el.querySelector('dialog')!;
  vi.spyOn(dialog,'getBoundingClientRect').mockReturnValue({left:100,top:100,right:500,bottom:500,width:400,height:400,x:100,y:100,toJSON:()=>({})});
  act(()=>dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:150,clientY:150})));
  expect(confirm).not.toHaveBeenCalled();
  act(()=>dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:50,clientY:50})));
  expect(confirm).toHaveBeenCalledTimes(1);expect(onClose).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);act(()=>el.querySelector('dialog')!.dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true})));
  expect(onClose).toHaveBeenCalledTimes(1);expect(onClose).toHaveReturnedWith(false);act(()=>root.unmount());
 });
 it('prevents automatic retry when save outcome is unknown',async()=>{
  const api=vi.fn(async<T,>(path:string):Promise<T>=>{if(path==='/api/categories')return categories as T;throw new Error('offline');});const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api:api as never,onChanged:async()=>{},onClose:()=>{}})));
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(el.textContent).toContain('Save status is unknown');expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));expect(api).toHaveBeenCalledTimes(2);act(()=>root.unmount());
 });
 it('does not mistake a refresh failure for an uncertain save',async()=>{
  const api=async <T,>(path:string)=>(path==='/api/categories'?categories:{revision:1}) as T;const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);const onClose=vi.fn();const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api,onChanged:async()=>{throw new Error('refresh failed');},onClose})));
  const category=el.querySelector('select[aria-label="Category"]') as HTMLSelectElement;
  act(()=>{category.value='Dining';category.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(el.textContent).toContain('saved, but refresh failed');expect(el.textContent).not.toContain('Save status is unknown');
  expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);act(()=>(el.querySelector('button[type="button"]') as HTMLButtonElement).click());expect(confirm).not.toHaveBeenCalled();expect(onClose).toHaveBeenCalled();act(()=>root.unmount());
 });
});
