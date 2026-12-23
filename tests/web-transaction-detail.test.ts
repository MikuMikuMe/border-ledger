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
  expect(el.textContent).not.toContain('Confirmed');
  act(()=>el.querySelector('tbody td')!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  expect(onOpen).toHaveBeenCalledWith(transaction);
  await act(async()=>root.render(createElement(TransactionTable,{transactions:[transaction],compact:true})));
  expect(el.querySelector('tbody button')).toBeNull();act(()=>root.unmount());
 });
 it('shows the category symbol, refund and transfer reason without routine badges',async()=>{
  const {ActivityRecords}=await import('../src/components/TransactionRecords');
  const el=document.createElement('div'),root=createRoot(el);
  await act(async()=>root.render(createElement(ActivityRecords,{transactions:[transaction,{...transaction,id:'r',kind:'refund',amountMinor:1234},{...transaction,id:'t',kind:'transfer'}],onOpen:vi.fn()})));
  expect(el.querySelectorAll('.category-tile')).toHaveLength(3);
  expect(el.textContent).toContain('Refund');
  expect(el.textContent).toContain('Transfer');
  expect(el.textContent).not.toContain('Confirmed');
  expect(el.textContent).toContain('+CAD\u00a012.34');
  act(()=>root.unmount());
 });
 it('provides full edits, original comparison and deletion in saved Activity',async()=>{
  const {ActivityOutlet}=await import('../src/ActivityOutlet');
  const el=document.createElement('div'),root=createRoot(el);
  const account={id:'acct',name:'Account',currency:'CAD',currencies:['CAD'],institution:'Bank',kind:'credit',status:'connected',lastSyncedAt:null,provider:null} as const;
  const api=async <T>(path:string)=> (path==='/api/categories'?categories:{items:[]}) as T;
  await act(async()=>root.render(createElement(ActivityOutlet,{accounts:[{...account,currencies:['CAD']}],transactions:[{...transaction,editRevision:0}],api,onExport:vi.fn(),onChanged:vi.fn(),entry:{evidence:{paymentId:'tx'}},openPayment:vi.fn(),closePayment:vi.fn()})));
  const dialog=el.querySelector('dialog')!;
  expect(dialog.textContent).toContain('Original transaction');
  expect(dialog.textContent).toContain('Edit transaction');
  expect(dialog.textContent).toContain('Delete transaction');
  expect(el.textContent).toContain('Recently deleted');
  act(()=>root.unmount());
 });
 it('ignores a legacy classification in the original disclosure and keeps the current one',async()=>{
  const {ActivityPayment}=await import('../src/components/ActivityPayment');
  const el=document.createElement('div'),root=createRoot(el);
  const api=async<T,>()=>({...transaction,merchant:'Imported bakery',category:'Legacy classification'}) as T;
  await act(async()=>root.render(createElement(ActivityPayment,{accounts:[],transaction:{...transaction,editRevision:0},api,onClose:vi.fn(),onChanged:vi.fn()})));
  const disclosure=el.querySelector('details')!;
  await act(async()=>{disclosure.open=true;disclosure.dispatchEvent(new Event('toggle'));});
  expect(disclosure.textContent).toContain('Imported bakery');
  expect(disclosure.textContent).not.toContain('Legacy classification');
  expect(el.textContent).toContain('Food');
  act(()=>root.unmount());
 });
 it.each([
  ['Edit transaction','Cancel'],['Edit transaction','Escape'],['Delete transaction','Cancel'],
 ])('returns focus to %s after %s without writing or carrying focus into another payment',async(action,dismiss)=>{
  const {ActivityPayment}=await import('../src/components/ActivityPayment');
  const origin=document.createElement('button'),el=document.createElement('div'),root=createRoot(el);
  document.body.append(origin,el);origin.focus();
  const api=vi.fn(async(_path:string)=>categories),onChanged=vi.fn(),onClose=vi.fn(()=>root.render(null));
  const show=(id:string)=>root.render(createElement(ActivityPayment,{key:id,transaction:{...transaction,id,editRevision:0},
    accounts:[],api:api as never,onChanged,onClose}));
  const button=(name:string)=>[...el.querySelectorAll('button')].find(item=>item.textContent===name)!;
  const click=(name:string)=>{const control=button(name);control.focus();control.click();};
  try{
   await act(async()=>show('tx'));
   await act(async()=>click(action));
   act(()=>{
    if(dismiss==='Cancel')click('Cancel');
    else el.querySelector('dialog')!.dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true}));
   });
   expect(document.activeElement).toBe(button(action));
   expect(onClose).not.toHaveBeenCalled();
   act(()=>click('Close'));
   expect(onClose).toHaveBeenCalledOnce();
   expect(document.activeElement).toBe(origin);
   await act(async()=>show('other'));
   expect(document.activeElement).not.toBe(button(action));
   expect(onChanged).not.toHaveBeenCalled();
   expect(api.mock.calls.every(([path])=>path==='/api/categories')).toBe(true);
  }finally{act(()=>root.unmount());}
 });
 it.each(['Cancel','Escape'])('asks before %s drops an unsaved edit and keeps every line of a note',async dismiss=>{
  const {ActivityPayment}=await import('../src/components/ActivityPayment');
  const el=document.createElement('div'),root=createRoot(el);
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  await act(async()=>root.render(createElement(ActivityPayment,{accounts:[],transaction:{...transaction,note:'first\nsecond',editRevision:0},api:vi.fn(async()=>categories) as never,onClose:vi.fn(),onChanged:vi.fn()})));
  const press=(name:string)=>act(()=>[...el.querySelectorAll('button')].find(item=>item.textContent===name)!.click());
  const leave=()=>dismiss==='Cancel'?press('Cancel'):act(()=>{el.querySelector('dialog')!.dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true}));});
  try{
   press('Edit transaction');
   const note=el.querySelector('textarea')!;
   expect(note.value).toBe('first\nsecond');
   act(()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(note,'first\nthird');note.dispatchEvent(new Event('input',{bubbles:true}));});
   leave();
   expect(confirm).toHaveBeenCalledOnce();
   expect(el.querySelector('textarea')!.value).toBe('first\nthird');
   confirm.mockReturnValue(true);
   leave();
   expect(el.querySelector('form')).toBeNull();
   press('Edit transaction');leave();
   expect(confirm).toHaveBeenCalledTimes(2);
  }finally{confirm.mockRestore();act(()=>root.unmount());}
 });
 it('asks before browser Back drops an unsaved edit, stays when declined, and never asks after a save',async()=>{
  const {ActivityPayment}=await import('../src/components/ActivityPayment');
  const {useWorkspaceNavigation}=await import('../src/workspace-navigation');
  const {ledgerSession}=await import('../src/domain/api');
  const snapshot=ledgerSession.snapshot();
  const session=vi.spyOn(ledgerSession,'snapshot').mockReturnValue({...snapshot,identity:{userId:'u',ledgerId:'l'} as never});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  const el=document.createElement('div'),root=createRoot(el);document.body.append(el);
  const api=vi.fn(async(path:string)=>path==='/api/categories'?categories:{});
  function Workspace(){
   const {entry,navigate,closePayment}=useWorkspaceNavigation();
   return createElement('div',null,createElement('button',{onClick:()=>navigate('transactions',{paymentId:'tx'})},'Open payment'),
    entry.evidence?.paymentId&&createElement(ActivityPayment,{accounts:[{id:transaction.accountId,name:'A',institution:'B',currency:'CAD',currencies:['CAD']}] as never,transaction:{...transaction,editRevision:0,annotationRevision:0},api:api as never,onClose:closePayment,onChanged:async()=>{}}));
  }
  const press=(name:string)=>act(async()=>[...el.querySelectorAll('button')].find(item=>item.textContent===name)!.click());
  const moved=(go:()=>void)=>act(async()=>{const pop=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));go();await pop;});
  const edit=async()=>{
   await press('Open payment');await press('Edit transaction');
   const note=el.querySelector('textarea')!;
   act(()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(note,'typed');note.dispatchEvent(new Event('input',{bubbles:true}));});
  };
  try{
   history.replaceState(null,'','/app?view=transactions');
   await act(async()=>root.render(createElement(Workspace)));
   await edit();
   const {key}=history.state;
   await moved(()=>history.back());
   expect(confirm).toHaveBeenCalledOnce();
   expect(el.querySelector('textarea')?.value).toBe('typed');
   expect(history.state.key).toBe(key);
   confirm.mockReturnValue(true);
   await moved(()=>history.back());
   expect(confirm).toHaveBeenCalledTimes(2);
   expect(el.querySelector('form')).toBeNull();
   await edit();
   await moved(()=>{el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
   expect(api.mock.calls.some(([path])=>path==='/api/transactions/by-id/edit')).toBe(true);
   expect(el.querySelector('form')).toBeNull();
   expect(confirm).toHaveBeenCalledTimes(2);
  }finally{act(()=>root.unmount());el.remove();confirm.mockRestore();session.mockRestore();history.replaceState(null,'','/');}
 });
 it('keeps the Activity editor visible until its save settles',async()=>{
  const {ActivityPayment}=await import('../src/components/ActivityPayment');
  const el=document.createElement('div'),root=createRoot(el);
  let finish!:()=>void;
  const saved=new Promise<void>(resolve=>{finish=resolve;});
  const api=vi.fn(async(path:string)=>path==='/api/categories'?categories:saved);
  const onClose=vi.fn();
  await act(async()=>root.render(createElement(ActivityPayment,{accounts:[],transaction:{...transaction,editRevision:0},api:api as never,onClose,onChanged:vi.fn()})));
  act(()=>[...el.querySelectorAll('button')].find(button=>button.textContent==='Edit transaction')!.click());
  act(()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  act(()=>el.querySelector('dialog')!.dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true})));
  expect(el.querySelector('form')).not.toBeNull();
  await act(async()=>finish());
  expect(onClose).toHaveBeenCalledOnce();
  act(()=>root.unmount());
 });
 it('reads a scoped payment outside the initial page and rejects a stale row or a foreign owner',async()=>{
  const {ActivityOutlet}=await import('../src/ActivityOutlet');
  const {ledgerSession}=await import('../src/domain/api');
  const {march,today,report}=await import('./fixtures/pulse-chart');
  const snapshot=ledgerSession.snapshot();
  vi.spyOn(ledgerSession,'snapshot').mockReturnValue({...snapshot,identity:{userId:'owner-a',ledgerId:'ledger-0'} as never});
  const el=document.createElement('div'),root=createRoot(el);
  const row={id:'rail',merchant:'rail',date:'2026-03-08',kind:'expense',currency:'CAD',status:'confirmed',source:'statement',category:'Travel',account_id:'ledger-0-bank',amount_minor:-18000,annotation_revision:1,override_revision:2,fingerprint:'rail'};
  const api=vi.fn(async(path:string)=>path==='/api/categories'?categories:path.startsWith('/api/transactions?')?{transactions:[row]}:report(march,today));
  const transactions=Array.from({length:500},(_,index)=>({...transaction,id:`tx-${index}`}));
  const props={accounts:[],transactions,api:api as never,onExport:vi.fn(),onChanged:vi.fn(),openPayment:vi.fn(),closePayment:vi.fn()};
  const show=(ownerId:string,key:string)=>act(async()=>root.render(createElement(ActivityOutlet,{...props,key,entry:{evidence:{paymentId:'rail',selection:{...march,ownerId}}}})));
  await show('owner-a','first');
  expect(el.querySelector('dialog')?.textContent).toContain('−CAD\u00a0180.00');
  row.override_revision=3;
  await show('owner-a','stale');
  expect(el.querySelector('dialog')).toBeNull();
  api.mockClear();
  await show('other','foreign');
  expect(el.querySelector('dialog')).toBeNull();
  expect(el.textContent).not.toContain('Load more');
  expect(api).not.toHaveBeenCalled();
  act(()=>root.unmount());
 });
 it('saves the category and note with the displayed revision',async()=>{
  const calls:unknown[]=[];const api=async <T>(path:string,init?:RequestInit)=>{if(path.startsWith('/api/analysis/receipt-items'))return {receipt:null} as T;if(path==='/api/categories')return categories as T;calls.push([path,init]);return {revision:1} as T;};
  const onChanged=vi.fn(async()=>{}),onClose=vi.fn();const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api,onChanged,onClose})));
  const category=el.querySelector('select[aria-label="Category"]') as HTMLSelectElement;
  act(()=>{category.value='Dining';category.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect((calls as [string][]).filter(([p])=>String(p).includes('/annotation'))).toHaveLength(1);expect((calls as [string][]).find(([p])=>String(p).includes('/annotation'))).toMatchObject(['/api/transactions/tx/annotation',{method:'PATCH',body:expect.stringContaining('Dining')}]);expect(onChanged).toHaveBeenCalled();
  act(()=>root.unmount());
 });
 it('preserves an existing whitespace-bearing category during a note save',async()=>{
  const category=' Food ',writes:RequestInit[]=[];
  const api=async <T,>(path:string,init?:RequestInit):Promise<T>=>{if(path.startsWith('/api/analysis/receipt-items'))return {receipt:null} as T;if(path==='/api/categories')return {categories:[{name:category,archived:false}]} as T;if(init?.body)writes.push(init);return {} as T;};
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction:{...transaction,category},api,onChanged:async()=>{},onClose:()=>{}})));
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(JSON.parse(String(writes[0].body)).category).toBe(category);act(()=>root.unmount());
 });
 it('refreshes and locks the editor after a category cleanup',async()=>{
  const api=vi.fn(async(path:string)=>path.startsWith('/api/analysis/receipt-items')?{receipt:null}:path==='/api/categories'?categories:path.endsWith('/preview')?{from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'a'.repeat(64)}:{ok:true});
  const onChanged=vi.fn(async()=>{}),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api:api as never,onChanged,onClose:()=>{}})));
  act(()=>el.querySelector<HTMLElement>('.category-picker-manage summary')!.click());
  const source=el.querySelector('.category-merge-panel select') as HTMLSelectElement;act(()=>{source.value='Food';source.dispatchEvent(new Event('change',{bubbles:true}));});
  const input=el.querySelector('.category-merge-panel input') as HTMLInputElement;act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Dining');input.dispatchEvent(new Event('input',{bubbles:true}));});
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
  const api=vi.fn(async<T,>(path:string):Promise<T>=>{if(path.startsWith('/api/analysis/receipt-items'))return {receipt:null} as T;if(path==='/api/categories')return categories as T;throw new Error('offline');});const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(TransactionDetail,{transaction,api:api as never,onChanged:async()=>{},onClose:()=>{}})));
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  expect(el.textContent).toContain('Save status is unknown');expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  await act(async()=>el.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));expect(api.mock.calls.filter(([p])=>String(p).includes('/annotation')).length).toBe(1);act(()=>root.unmount());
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
