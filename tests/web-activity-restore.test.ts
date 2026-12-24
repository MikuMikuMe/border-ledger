// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {act,createElement,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {ActivityOutlet} from '../src/ActivityOutlet';
import {ledgerSession} from '../src/domain/api';
import type {Transaction} from '../src/domain/types';
import {useWorkspaceNavigation} from '../src/workspace-navigation';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {march,purchase,report} from './fixtures/pulse-chart';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
const selection={...march,filters:{category:'Travel',currency:null}};
const fresh={...selection,revision:'after-restore'};
const original=purchase('tx',7362,{merchant:'Juniper Bakery',revision:0});
const restored={...original,revision:2};
const outside={...restored,id:'outside',date:march.to,requestedDate:march.to};
const transaction:Transaction={id:'tx',accountId:original.accountId,date:original.date,merchant:original.merchant,
  category:original.category,amountMinor:-7362,currency:'CAD',kind:'expense',source:'manual',status:'confirmed',
  fingerprint:'tx',annotationRevision:1,editRevision:2};
const deleted={id:'tx',merchant:original.merchant,accountName:'Bank',amountMinor:-7362,currency:'CAD',
  date:original.date,revision:1,deletedAt:march.to};
let root:Root;
afterEach(()=>{act(()=>root.unmount());document.body.innerHTML='';vi.restoreAllMocks();});
const button=(label:string)=>[...document.querySelectorAll('button')].find(item=>item.textContent===label);
const click=(label:string)=>act(async()=>button(label)!.click());
const rows=()=>document.querySelectorAll('.activity-record');

type Server={evidence:(path:string)=>Promise<unknown>;page:()=>Promise<unknown>;write:(init?:RequestInit)=>Promise<unknown>;written:()=>boolean};
function fakeApi({evidence,page,write,written}:Server){
  return async(path:string,init?:RequestInit)=>{
    if(path==='/api/transactions?offset=500')return page();
    if(path.startsWith('/api/reports/summary?'))return evidence(path);
    if(path==='/api/transactions/deleted')return {items:written()?[]:[deleted]};
    if(['/api/transactions/by-id/restore','/api/transactions/by-id/delete'].includes(path))return write(init);
    if(path==='/api/categories')return {categories:[]};
    throw Error(path);
  };
}
let refreshFails=false;
async function setup(from='overview',scope:EvidenceScope={selection,day:original.date}, first?:Transaction[],initial:Transaction[]=[]){
  history.replaceState(null,'','/app?view='+from);
  const identity={userId:march.ownerId,ledgerId:march.ledgerId,session:'synthetic'};
  const session={...ledgerSession.snapshot(),identity};
  const auth=vi.spyOn(ledgerSession,'snapshot').mockReturnValue(session);
  const evidence=vi.fn(async(_path:string)=>report(fresh,[restored,outside]))
    .mockResolvedValueOnce(report(selection,[original,outside]));
  const write=vi.fn(async(init?:RequestInit)=>({revision:JSON.parse(String(init?.body)).expectedRevision+1}));
  const record={...transaction,account_id:transaction.accountId,amount_minor:transaction.amountMinor,override_revision:2,annotation_revision:1};
  const page=vi.fn(async()=>({transactions:[record,{...record,id:'outside',date:march.to}]}));
  const api=fakeApi({evidence,page,write,written:()=>write.mock.calls.length>0});
  const onAsk=vi.fn(),opened=vi.fn();
  function Workspace(){
    const {entry,navigate,closePayment}=useWorkspaceNavigation();
    const [transactions,setTransactions]=useState(initial);
    if(entry.view!=='transactions')return createElement('button',{onClick:()=>navigate('transactions',scope)},'See all');
    return createElement(ActivityOutlet,{key:entry.key,entry,api:api as never,transactions,onAsk,
      accounts:[{id:transaction.accountId,name:'Everyday',institution:'Bank',kind:'chequing',currency:'CAD',status:'connected',lastSyncedAt:null,provider:null}],
      onChanged:async()=>{if(refreshFails)throw Error('offline');setTransactions(first??[transaction,{...transaction,id:'outside',date:march.to}]);},
      onExport:vi.fn(),openPayment:paymentId=>{
        opened(paymentId,entry.evidence);
        navigate('transactions',{...entry.evidence,paymentId});
      },closePayment});
  }
  root=createRoot(document.body.appendChild(document.createElement('div')));
  await act(async()=>root.render(createElement(Workspace)));
  await click('See all');
  const search=document.querySelector<HTMLInputElement>('[data-focus=search]')!;
  act(()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'Juniper');
    search.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await click('Recently deleted');
  return {evidence,write,onAsk,opened,auth,session,page};
}

it.each(['Delete','Close'])('renews Overview history only after a successful payment change: %s',async action=>{
  const {evidence,onAsk}=await setup('overview',{selection},[],[{...transaction,editRevision:0}]);
  await click('Close');
  evidence.mockResolvedValueOnce(report(selection,[original,outside])).mockResolvedValueOnce(report(fresh,[outside]));
  await act(async()=>document.querySelector<HTMLButtonElement>('[data-focus="payment:tx"]')!.click());
  if(action==='Delete')await click('Delete transaction');
  const back=new Promise<void>(resolve=>window.addEventListener('popstate',()=>resolve(),{once:true}));
  await act(async()=>{button(action)!.click();await back;});
  if(action==='Close'){
    expect(document.querySelector('[role=alert]')?.textContent).toContain('This selection changed');
    return;
  }
  expect(button('Recently deleted')).toBeDefined();
  expect(rows()).toHaveLength(0);
  expect(document.querySelector<HTMLInputElement>('[data-focus=search]')?.value).toBe('Juniper');
  await click('Ask your ledger');
  expect(onAsk).toHaveBeenCalledWith(fresh);
});

it('retains account, date and search after restore and focuses the matching payment on the next page', async () => {
  const first = Array.from({length:500}, (_, index) => ({...transaction, id:'other-'+index}));
  const {page, onAsk, write} = await setup('overview', {selection}, first);
  await click('Close');
  act(() => document.querySelector<HTMLElement>('.transaction-tools summary')!.click());
  const account = document.querySelector<HTMLSelectElement>('.filter-selects select[aria-label=Account]')!;
  act(() => {
    account.value = transaction.accountId;
    account.dispatchEvent(new Event('change', {bubbles:true}));
    for (const input of document.querySelectorAll<HTMLInputElement>('.filter-selects input[type=date]')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, transaction.date);
      input.dispatchEvent(new Event('input', {bubbles:true}));
    }
  });
  await click('Apply range');
  await click('Recently deleted');
  await click('Restore');
  await click('Close');
  expect(write).toHaveBeenCalledOnce();
  expect(account.value).toBe(transaction.accountId);
  expect(document.querySelector('.transaction-tools summary')?.textContent).toContain('2 active');
  expect(document.querySelector<HTMLInputElement>('[data-focus=search]')?.value).toBe('Juniper');
  expect(rows()).toHaveLength(0);
  button('Load more')!.focus();
  await click('Load more');
  expect(page).toHaveBeenCalledOnce();
  expect(rows()).toHaveLength(1);
  expect(document.activeElement).toBe(document.querySelector('[data-focus="payment:tx"]'));
  expect(rows()[0].textContent).toContain('−CAD\u00a073.62');
  await click('Ask your ledger');
  expect(onAsk).toHaveBeenCalledWith(fresh);
  await click('Clear filters');
  expect(rows()).toHaveLength(2);
  expect(document.querySelectorAll('[data-focus="payment:tx"]')).toHaveLength(1);
});

it.each(['march','after-restore'])('restores the scoped row with revision %s and retains search, Ask and payment evidence',async revision=>{
  const {evidence,write,onAsk,opened}=await setup();
  const renewed={...fresh,revision};
  evidence.mockResolvedValueOnce(report(renewed,[restored,outside]));
  expect(rows()).toHaveLength(0);
  await click('Restore');
  expect(write).toHaveBeenCalledOnce();
  expect(JSON.parse(String(write.mock.calls[0][0]?.body))).toMatchObject({transactionId:'tx',expectedRevision:1});
  expect(rows()).toHaveLength(1);
  expect(evidence).toHaveBeenCalledTimes(2);
  expect(evidence.mock.calls[1]).toEqual(evidence.mock.calls[0]);
  expect(document.querySelector('dialog')?.textContent).toContain('No recently deleted transactions.');
  await click('Close');
  expect(document.querySelector<HTMLInputElement>('[data-focus=search]')?.value).toBe('Juniper');
  expect(rows()[0].textContent).toContain('−CAD\u00a073.62');
  await click('Ask your ledger');
  expect(onAsk).toHaveBeenCalledWith(renewed);
  act(()=>document.querySelector<HTMLButtonElement>('[data-focus="payment:tx"]')!.click());
  expect(opened).toHaveBeenCalledWith('tx',expect.objectContaining({selection:renewed,day:original.date}));
  expect(selection.revision).toBe('march');
});
function changedReport(reason:string) {
  const scope={...fresh,ownerId:reason==='foreign owner'?'other':fresh.ownerId,
    accountIds:reason==='accounts'?['other']:fresh.accountIds,filters:reason==='filters'?{category:null,currency:null}:fresh.filters};
  return report(scope,[restored]);
}

it.each(['analysis','budget','detail','foreign owner','accounts','filters','offline'])('fails closed on %s',async reason=>{
  const {evidence}=await setup(reason==='analysis'?'analysis':'overview',
    {selection,day:original.date,budgetRevision:reason==='budget'?1:undefined,paymentId:reason==='detail'?'missing':undefined});
  if(reason==='offline')evidence.mockRejectedValueOnce(Error('offline'));
  else evidence.mockResolvedValueOnce(changedReport(reason));
  await click('Restore');
  expect(evidence).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[role=alert]')?.textContent).toContain(reason==='offline'?'Your payments could not be loaded.':'This selection changed');
  expect(rows()).toHaveLength(0);
  expect(button('Ask your ledger')).toBeUndefined();
  if(reason!=='offline')return;
  evidence.mockResolvedValueOnce(report(fresh,[restored]));
  await click('Retry');
  expect(document.querySelector('[role=alert]')).toBeNull();
  expect(rows()).toHaveLength(1);
});
it('rejects a restored row that disagrees with the freshly pinned report',async()=>{
  const {evidence}=await setup();
  evidence.mockResolvedValueOnce(report(fresh,[original]));
  await click('Restore');
  expect(evidence).toHaveBeenCalledTimes(2);
  expect(rows()).toHaveLength(0);
});
it('ignores a late report after session replacement',async()=>{
  const {evidence,auth,session}=await setup();
  let finish!:(value:ReturnType<typeof report>)=>void;
  evidence.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await click('Restore');
  expect(evidence).toHaveBeenCalledTimes(2);
  expect(button('Ask your ledger')).toBeUndefined();
  auth.mockReturnValue({...session,epoch:session.epoch+1,identity:{...session.identity,userId:'other'}});
  await act(async()=>finish(report(fresh,[restored])));
  expect(rows()).toHaveLength(0);
  expect(button('Ask your ledger')).toBeUndefined();
});
it('does not renew the report after a rejected restore',async()=>{
  const {evidence,write}=await setup();
  write.mockRejectedValueOnce(Error('conflict'));
  await click('Restore');
  expect(evidence).toHaveBeenCalledOnce();
  expect(rows()).toHaveLength(0);
  expect(document.querySelector('dialog [role=alert]')).not.toBeNull();
});
it('retains ordinary unscoped restore without reading chart evidence',async()=>{
  const {evidence}=await setup('overview',{});
  await click('Restore');
  await click('Close');
  expect(evidence).not.toHaveBeenCalled();
  expect(rows()).toHaveLength(2);
});

it('confirms a restore, then replaces it with the confirmation of a delete',async()=>{
  await setup('overview',{},undefined,[{...transaction,editRevision:0}]);
  const statusNode=document.querySelector('.transactions-page [role="status"]');
  const notices=()=>[...document.querySelectorAll('.activity-notice,.activity-sticky-notice')].map(node=>node.textContent).filter(Boolean);
  await click('Restore');
  expect(notices()).toContain('Transaction restored.');
  expect(document.querySelector('.activity-sticky-notice')).toBe(statusNode);
  await click('Close');
  expect(notices()).toEqual(['Transaction restored.']);
  await act(async()=>document.querySelector<HTMLButtonElement>('[data-focus="payment:tx"]')!.click());
  await click('Delete transaction');
  const back=new Promise<void>(resolve=>window.addEventListener('popstate',()=>resolve(),{once:true}));
  await act(async()=>{button('Delete')!.click();await back;});
  expect(notices()).toEqual(['Transaction deleted.Undo']);
  const banner=document.querySelector('.activity-sticky-notice');
  expect(banner?.tagName).toBe('DIV');
  expect(banner?.getAttribute('role')).toBe('status');
  expect(banner?.classList.contains('notice-banner')).toBe(true);
});

async function deletePayment(){
  await click('Close');
  await act(async()=>document.querySelector<HTMLButtonElement>('[data-focus="payment:tx"]')!.click());
  await click('Delete transaction');
  const back=new Promise<void>(resolve=>window.addEventListener('popstate',()=>resolve(),{once:true}));
  await act(async()=>{button('Delete')!.click();await back;});
}

it('says that the payment is back when only the refresh after Undo fails, and keeps the focus on the page',async()=>{
  await setup('overview',{},undefined,[{...transaction,editRevision:0}]);
  await deletePayment();
  const page=document.body.appendChild(document.createElement('div'));page.id='workspace';page.tabIndex=-1;
  refreshFails=true;
  try{
    await click('Undo');
    expect(document.querySelector('.activity-sticky-notice')?.textContent).toBe('Transaction restored.');
    expect(document.activeElement).toBe(page);
  }finally{refreshFails=false;page.remove();}
});

it('says so when an undo fails',async()=>{
  const {write}=await setup('overview',{},undefined,[{...transaction,editRevision:0}]);
  await deletePayment();
  expect(button('Undo')).toBeDefined();
  write.mockRejectedValueOnce(Error('offline'));
  await click('Undo');
  expect(document.querySelector('.activity-sticky-notice')?.textContent).toBe('Could not undo. Open Recently deleted to restore it.');
  expect(button('Undo')).toBeUndefined();
});

type PlainWrite=(init?:RequestInit)=>Promise<unknown>;
function plainListApi(write:PlainWrite){
  return vi.fn(async(path:string,init?:RequestInit)=>{
    if(path==='/api/transactions/deleted')return {items:[]};
    if(['/api/transactions/by-id/restore','/api/transactions/by-id/delete'].includes(path))return write(init);
    if(path==='/api/categories')return {categories:[]};
    throw Error(path);
  });
}
function plainListAccounts(){
  return [{id:transaction.accountId,name:'Everyday',institution:'Bank',kind:'chequing' as const,currency:'CAD',status:'connected' as const,lastSyncedAt:null,provider:null}];
}
async function deleteViaRealNavigation(deleted:boolean){
  await act(async()=>document.querySelector<HTMLButtonElement>('[data-focus="payment:tx"]')!.click());
  await click('Delete transaction');
  deleted=true;
  const back=new Promise<void>(resolve=>window.addEventListener('popstate',()=>resolve(),{once:true}));
  await act(async()=>{button('Delete')!.click();await back;});
  return deleted;
}
it('offers Undo after a plain-list delete reached through the real navigation hook',async()=>{
  history.replaceState(null,'','/app');
  const identity={userId:march.ownerId,ledgerId:march.ledgerId,session:'synthetic'};
  vi.spyOn(ledgerSession,'snapshot').mockReturnValue({...ledgerSession.snapshot(),identity});
  const write=vi.fn(async(init?:RequestInit)=>({revision:JSON.parse(String(init?.body)).expectedRevision+1}));
  const api=plainListApi(write);
  let gone=false;
  function Workspace(){
    const nav=useWorkspaceNavigation();
    const [rows,setRows]=useState<Transaction[]>([transaction]);
    if(nav.entry.view!=='transactions')return createElement('button',{onClick:()=>nav.navigate('transactions')},'Go transactions');
    const openPayment=(paymentId:string)=>nav.navigate('transactions',{...nav.entry.evidence,paymentId});
    return createElement(ActivityOutlet,{key:nav.entry.key,entry:nav.entry,api:api as never,transactions:rows,
      accounts:plainListAccounts(),
      onChanged:async()=>{await new Promise(resolve=>setTimeout(resolve,5));setRows(gone?[]:[transaction]);},
      onExport:vi.fn(),openPayment,closePayment:nav.closePayment});
  }
  root=createRoot(document.body.appendChild(document.createElement('div')));
  await act(async()=>root.render(createElement(Workspace)));
  await click('Go transactions');
  gone=await deleteViaRealNavigation(gone);
  expect(document.querySelector('.activity-sticky-notice')?.textContent).toBe('Transaction deleted.Undo');
  const undo=button('Undo')!;
  expect(undo).toBeDefined();
  act(()=>undo.focus());
  expect(document.activeElement).toBe(undo);
  await click('Undo');
  expect(write.mock.calls.map(call=>JSON.parse(String((call[0] as RequestInit)?.body))).at(-1)).toMatchObject({transactionId:'tx',expectedRevision:3});
  expect(document.querySelector('.activity-sticky-notice')?.textContent).toBe('Transaction restored.');
  expect(button('Undo')).toBeUndefined();
});

it('undoes a delete from the Transactions message through the restore call',async()=>{
  const {write}=await setup('overview',{},undefined,[{...transaction,editRevision:0}]);
  await deletePayment();
  const writesBefore=write.mock.calls.length;
  await click('Undo');
  expect(write.mock.calls.length).toBeGreaterThan(writesBefore);
  const bodies=write.mock.calls.map(call=>JSON.parse(String((call[0] as RequestInit)?.body)));
  expect(bodies.at(-1)).toMatchObject({transactionId:'tx',expectedRevision:1});
  expect(document.querySelector('.activity-sticky-notice')?.textContent).toBe('Transaction restored.');
  expect(button('Undo')).toBeUndefined();
});
