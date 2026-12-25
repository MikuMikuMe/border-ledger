import {accountOptions} from '../shared/activity-accounts';
import {ActivityPayment,DeletedPayments} from './components/ActivityPayment';
import {activityCopy} from '../shared/activity-copy';
import {useCategorySnapshot} from './components/useCategorySnapshot';
import {ledgerSession,LedgerApiError,type LedgerApi} from './domain/api';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {readWebChart} from './workspace-report-chart';
import {activityRows,authorizedSelection,matchesPayment,type ActivityRows} from '../shared/activity-evidence';
import {mapApiTransaction} from './workspace-records';
import {type ComponentProps,useCallback,useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {ExportFilter} from './ledger-export';
import {fileCopy} from '../shared/i18n/pulse-files';
import {FileCheck2, Search, X} from 'lucide-react';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {useWebLanguage} from './i18n/web-language';
import {transactionSourceLabel} from './components/TransactionTable';
import {TransactionDetail} from './components/TransactionDetail';
import {scopeLabel} from '../shared/i18n/ask-scope';
import {ActivityRecords} from './components/TransactionRecords';
import {DateField} from './components/DateField';
import {validDateRange} from './domain/reporting';
import {filterTransactions} from './domain/ledger';
import type {Transaction} from './domain/types';
import type {CurrencyCode} from './domain/currencies';
import type {AppAccount} from './workspace-records';
import {orderedCurrencies} from './workspace-report-chart';
import {restoreWorkspace,type ActivityFilters,type DeletedPayment,type PaymentChange,type PaymentNotice} from './workspace-navigation';
import {focusPage} from './workspace-refresh';

type Filters = ActivityFilters & {visible?: number};
type More={base:Transaction[];items:Transaction[];complete:boolean};
type Props = {
  status?:'loading'|'ready'|'error';
  onAsk?:HomeNavigation['ask'];
  accounts:AppAccount[]; transactions:Transaction[]; onExport(filter?:ExportFilter):void; cancelExport?():void; api:LedgerApi; onChanged():Promise<void>;
  entry:{fromOverview?:boolean;refreshActivity?:boolean;filters?:Filters&{more?:More}; evidence?:EvidenceScope; focus?:string; scroll?:number; notice?:PaymentNotice; deletedPayment?:DeletedPayment};
  openPayment(id:string):void; closePayment(change?:PaymentChange):void;
};

type ScopeRead={rows:ActivityRows;refresh?:()=>Promise<void>};
type ScopeResult=ScopeRead&{entry:Props['entry'];epoch:number};

function renewsOverview(entry:Props['entry'],scope:EvidenceScope){
  return Boolean(entry.fromOverview)&&!scope.paymentId&&!scope.budgetMode&&scope.budgetRevision===undefined;
}

function currentScopeResult(result:ScopeResult|undefined,entry:Props['entry'],epoch:number):result is ScopeResult{
  return result?.entry===entry&&result.epoch===epoch;
}

function verifiedScopeRows(entry:Props['entry'],scope:EvidenceScope,epoch:number,chart:Parameters<typeof activityRows>[0],renew:boolean){
  const session=ledgerSession.snapshot();
  const fresh=session.epoch===epoch&&Boolean(authorizedSelection(session.identity,scope));
  if(!fresh)return null;
  const rows=activityRows(chart,scope);
  // Keep the new pin on this in-memory history entry for Ask, detail and Back.
  if(renew&&chart&&rows instanceof Map)entry.evidence={...scope,selection:chart.scope};
  return rows;
}

// A lost connection says nothing about the selection. A refusal means it is no longer valid.
function readScope(api:LedgerApi,selection:Parameters<typeof readWebChart>[1]){
  return readWebChart(api,selection).catch((error:unknown)=>error instanceof LedgerApiError&&error.status<500?null:'failed' as const);
}

function useScope(api:LedgerApi,entry:Props['entry']):ScopeRead{
  const {epoch,identity}=ledgerSession.snapshot();
  const selection=authorizedSelection(identity,entry.evidence);
  const [result,setResult]=useState<ScopeResult>();
  useEffect(()=>{
    const scope=entry.evidence;
    const pin=authorizedSelection(ledgerSession.snapshot().identity,scope);
    if(!pin||!scope)return;
    let active=true,sequence=0;
    const renew=renewsOverview(entry,scope);
    const next=renew?{...pin,revision:undefined,coverage:undefined}:pin;
    const read=async(changed=false):Promise<void>=>{
      if(!active||ledgerSession.snapshot().epoch!==epoch)return;
      const request=++sequence;
      const chart=await readScope(api,changed?next:pin);
      if(!active||request!==sequence)return;
      if(chart==='failed')return setResult({entry,epoch,rows:chart,refresh:()=>{setResult(undefined);return read(changed);}});
      const rows=verifiedScopeRows(entry,scope,epoch,chart,changed&&Boolean(renew));
      entry.refreshActivity=false;
      setResult({entry,epoch,rows,refresh});
    };
    const refresh=()=>{
      if(active)setResult({entry,epoch,rows:'loading',refresh});
      return read(true);
    };
    void read(entry.refreshActivity);
    return ()=>{active=false;};
  },[api,entry,epoch]);
  if(!selection)return {rows:selection};
  return currentScopeResult(result,entry,epoch)?result:{rows:'loading'};
}

async function matchingPayment(api:LedgerApi,id:string,scope:ActivityRows){
  const data=await api<{transactions:Record<string,unknown>[]}>('/api/transactions?id='+encodeURIComponent(id));
  const row=data.transactions.map(mapApiTransaction).find(item=>item?.id===id);
  return row&&matchesPayment(row,scope)?row:null;
}

function pageEvidence(id:string|undefined,scope:ActivityRows){
  if(!id||scope==='loading')return undefined;
  if(!(scope instanceof Map))return null;
  return scope.get(id)??null;
}

function currentPage(more:More|undefined,transactions:Transaction[]){
  return more?.base===transactions?more:undefined;
}

function legacyTransaction(transaction:Transaction){
  return transaction.editRevision===undefined||transaction.annotationRevision===undefined;
}

function usePayment(api:LedgerApi,id:string|undefined,loaded:Transaction[],scope:ActivityRows){
  const current=loaded.find(row=>row.id===id);
  const evidence=current?undefined:pageEvidence(id,scope);
  const [result,setResult]=useState<{evidence:typeof evidence;row:Transaction|null}>();
  useEffect(()=>{
    if(!evidence)return;
    let active=true;
    void matchingPayment(api,evidence.id,scope).catch(()=>null).then(row=>{
      if(active)setResult({evidence,row});
    });
    return ()=>{active=false;};
  },[api,evidence,scope]);
  if(!evidence)return current??evidence;
  return result?.evidence===evidence?result.row:undefined;
}

function checkedPage(rows:Transaction[],page:Record<string,unknown>[]){
  const parsed=page.map(mapApiTransaction);
  if(parsed.some(row=>!row))throw Error();
  const items=rows.concat(parsed as Transaction[]);
  if(new Set(items.map(row=>row.id)).size!==items.length)throw Error();
  return items;
}

function usePages(api:LedgerApi,transactions:Transaction[],initial?:More){
  const [more,setMore]=useState(initial),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const current=currentPage(more,transactions);
  const rows=current?.items??transactions;
  async function load(){
    if(busy)return;
    setBusy(true);setFailed(false);
    try{
      const {transactions:page}=await api<{transactions:Record<string,unknown>[]}>('/api/transactions?offset='+rows.length);
      setMore({base:transactions,items:checkedPage(rows,page),complete:page.length<500});
    }catch{setFailed(true);}
    finally{setBusy(false);}
  }
  return {rows,more,load,busy,failed,hasMore:rows.length>=500&&!current?.complete};
}

function PaymentDialog({transaction,accounts,api,onChanged,onClose,onAsk}:ComponentProps<typeof ActivityPayment>){
  if(!legacyTransaction(transaction)){
    return <ActivityPayment transaction={transaction} accounts={accounts} api={api} onChanged={onChanged} onClose={onClose} onAsk={onAsk}/>;
  }
  const account=accounts.find(item=>item.id===transaction.accountId);
  return <TransactionDetail transaction={transaction} account={account} api={api} onChanged={onChanged} onClose={onClose}/>;
}

function askAbout(scope:ActivityRows,onAsk:Props['onAsk'],evidence?:EvidenceScope){
  const selection=evidence?.selection;
  if(!onAsk||!selection||!(scope instanceof Map))return;
  const {paymentId}=evidence;
  if(paymentId)return ()=>onAsk(selection,{paymentId});
  if(selection.filters.category)return ()=>onAsk(selection);
}

const batchSize = 32;
const allRecords = {accountId:undefined,dateRange:undefined,currency:'all',category:'all',status:'all',source:'all'} as const;

function useRestoredFocus(entry:Props['entry']){
  useLayoutEffect(()=>{
    // Scoped rows arrive after history restoration. Respect focus moved during loading.
    if(entry.focus&&entry.scroll!==undefined&&document.activeElement?.id==='workspace')
      restoreWorkspace({focus:entry.focus,scroll:entry.scroll});
  },[entry]);
}

function useActivityRows(scoped: Transaction[], accounts: AppAccount[], entry: Props['entry'], pages: ReturnType<typeof usePages>) {
  useRestoredFocus(entry);
  const [filters, setFilters] = useState<Filters>(entry.filters ?? {query:'',...allRecords,expanded:false});
  useLayoutEffect(() => {entry.filters = {...filters, more: pages.more};}, [entry, filters, pages.more]);
  const select = useCallback((items: Transaction[]) => {
    if (accountMissing(filters.accountId,accounts)) return [];
    return filterTransactions(items, filters);
  }, [accounts, filters]);
  const filtered = useMemo(() => select(scoped), [scoped, select]);
  const limit = filters.visible ?? batchSize;
  function reveal() {
    setFilters(current => current === filters ? {...current, visible: limit + batchSize} : current);
  }
  const rows = limit < filtered.length ? {limit, reveal} : undefined;
  return {filters, setFilters, filtered, select, rows, canLoad: !rows && pages.hasMore};
}

export function ActivityOutlet(props:Props){
  const {language,t}=useWebLanguage(),text=activityCopy(language);
  const {rows:scope,refresh}=useScope(props.api,props.entry);
  if(scope===null)return <p role="alert">{text('stale')}</p>;
  if(scope==='failed')return <div className="transactions-page">
    <h1 className="compact-page-title">{t('Transactions')}</h1>
    <p role="alert">{text('notLoaded')}</p>
    <button type="button" className="outline-button" onClick={()=>{focusPage();void refresh?.();}}>{t('Retry')}</button>
  </div>;
  if(scope==='loading'&&!refresh)return <p role="status">{text('loading')}</p>;
  return <ActivityPage {...props} scope={scope} refreshScope={refresh}/>;
}

// The entry hands the message over once, so a later visit does not repeat it.
function useNotice(entry:Props['entry']){
  const state=useState<PaymentNotice|undefined>(entry.notice);
  useEffect(()=>{entry.notice=undefined;},[entry]);
  return state;
}

function useDeletedPayment(entry:Props['entry']){
  const state=useState<DeletedPayment|undefined>(entry.deletedPayment);
  useEffect(()=>{entry.deletedPayment=undefined;},[entry]);
  return state;
}

async function undoDelete(args:{payment:DeletedPayment;api:LedgerApi;onChanged:()=>Promise<void>;refreshScope?:()=>Promise<void>;showNotice:(notice:PaymentNotice)=>void;clear:(payment:undefined)=>void}){
  const {payment,api,onChanged,refreshScope,showNotice,clear}=args;
  // One press only. After a lost reply the payment may already be back.
  clear(undefined);
  try{
    await api('/api/transactions/by-id/restore',{method:'POST',body:JSON.stringify({transactionId:payment.id,expectedRevision:payment.revision,requestId:crypto.randomUUID()})});
  }catch{showNotice('undoFailed');return;}
  showNotice('restoredDone');
  // The payment is back. A failed refresh has its own message with Retry.
  await onChanged().catch(()=>undefined);
  await refreshScope?.().catch(()=>undefined);
}

function PageNotice({notice,deletedPayment,onUndo}:{notice?:PaymentNotice;deletedPayment?:DeletedPayment;onUndo?:(payment:DeletedPayment)=>void}){
  const {language}=useWebLanguage(),text=activityCopy(language);
  const showUndo=notice==='deletedDone'&&deletedPayment&&onUndo;
  return <div role="status" className={notice?'notice-banner activity-sticky-notice':'activity-notice'}>{notice?<><span>{text(notice)}</span>{showUndo&&<button type="button" className="text-button" onClick={()=>{focusPage();onUndo(deletedPayment);}}>{text('undo')}</button>}</>:null}</div>;
}

function ActivityDialogs({notice,deleted,api,onChanged,onRestored,closeDeleted,selectedTransaction,accounts,closePayment,ask}:{
  notice?:PaymentNotice;deleted:boolean;api:LedgerApi;onChanged():Promise<void>;onRestored():Promise<void>;closeDeleted():void;
  selectedTransaction:Transaction|null|undefined;accounts:AppAccount[];closePayment(change?:PaymentChange):void;ask?:()=>void;
}){
  return <>
    {deleted&&<DeletedPayments notice={notice} api={api} onChanged={onRestored} onClose={closeDeleted}/>}
    {selectedTransaction&&<PaymentDialog key={selectedTransaction.id} transaction={selectedTransaction}
      accounts={accounts} api={api} onChanged={onChanged} onClose={closePayment} onAsk={ask}/>}
  </>;
}

function pageFocus(button:HTMLButtonElement){
  const records=pageRecords(button);
  if(!records||document.activeElement!==button)return;
  const seen=new Set(records.querySelectorAll('.transaction-open'));
  return {button,records,seen};
}

function pageRecords(button:HTMLButtonElement){
  return button.closest('section')?.querySelector<HTMLElement>('.activity-records');
}

function pageFallback(button:HTMLButtonElement,records:HTMLElement,canLoad:boolean){
  if(canLoad)return button;
  const next=records.querySelector<HTMLElement>('button.text-button');
  if(next)return next;
  return records.querySelector<HTMLElement>('.activity-record-count')??undefined;
}

function focusLoadedPage({button,records,seen}:NonNullable<ReturnType<typeof pageFocus>>,canLoad:boolean){
  if(document.activeElement!==button)return;
  const added=[...records.querySelectorAll<HTMLButtonElement>('.transaction-open')].find(row=>!seen.has(row));
  const target=added??pageFallback(button,records,canLoad);
  target?.focus();
}

function settlePendingFocus({pending,busy,failed,canLoad,clear}:{
  pending:ReturnType<typeof pageFocus>;busy:boolean;failed:boolean;canLoad:boolean;clear(value:undefined):void;
}){
  if(!pending)return;
  if(busy)return;
  if(!failed)focusLoadedPage(pending,canLoad);
  clear(undefined);
}

function ActivityFooter({failed,canLoad,busy,moreText,onLoad}:{
  failed:boolean;canLoad:boolean;busy:boolean;moreText:string;onLoad():void;
}){
  const [pending,setPending]=useState<ReturnType<typeof pageFocus>>();
  useLayoutEffect(()=>{
    settlePendingFocus({pending,busy,failed,canLoad,clear:setPending});
  },[pending,busy,failed,canLoad]);
  function load(button:HTMLButtonElement){
    if(busy)return;
    setPending(pageFocus(button));
    onLoad();
  }
  return <>
    {(canLoad||pending)&&<button type="button" className="text-button" aria-disabled={busy} onClick={event=>load(event.currentTarget)}>{moreText}</button>}
  </>;
}

function useAvailableAccounts(accounts:AppAccount[], evidence?:EvidenceScope) {
  const ids = evidence?.selection?.accountIds;
  return useMemo(() => ids ? accounts.filter(account => ids.includes(account.id)) : accounts, [accounts, ids]);
}

function useCategoryIcons(api:LedgerApi){
  const {snapshot}=useCategorySnapshot(api);
  return useMemo(()=>new Map(snapshot?.categories.map(category=>[category.name,category])),[snapshot]);
}

function ScopeNote({evidence}:{evidence?:EvidenceScope}){
  const {language}=useWebLanguage();
  if(!evidence?.selection||evidence.paymentId)return null;
  return <p className="activity-scope">{scopeLabel(language,evidence)}</p>;
}

function recordReason(entry:Props['entry']){
  // A hand edit or delete of a payment, an add, a delete undo and a refresh are arrivals.
  // A filter, search, period, scope or page change is not; the list's own ids and view key say which one it is.
  const byHand=entry.notice!==undefined||entry.deletedPayment!==undefined;
  return byHand?'mutation' as const:'refresh' as const;
}

function PageRecords({status='ready',entry,...records}:Pick<Props,'status'>&ComponentProps<typeof ActivityRecords>&{entry:Props['entry']}){
  const text=activityCopy(useWebLanguage().language);
  const reason=recordReason(entry);
  if(status==='ready')return <ActivityRecords {...records} reason={reason}/>;
  return <p role="status">{text(status==='loading'?'loading':'notLoaded')}</p>;
}

function pageFailedText(failed:boolean,text:(name:'pageFailed')=>string){
  return failed?text('pageFailed'):undefined;
}

function activityViewKey(entry:Props['entry'],filters:Filters){
  return JSON.stringify([entry.evidence?.selection,entry.evidence?.day,filters.query,filters.currency,filters.category,filters.status,filters.source,filters.accountId,filters.dateRange??null]);
}

function ActivityPage({status,scope,refreshScope,onAsk,accounts,transactions,onExport,cancelExport,api,onChanged,entry,openPayment,closePayment}:Props&{scope:ActivityRows;refreshScope?:()=>Promise<void>}) {
  const {t,language}=useWebLanguage(),text=activityCopy(language);
  const [deleted,setDeleted]=useState(false);
  const [notice,showNotice]=useNotice(entry);
  const [deletedPayment,setDeletedPayment]=useDeletedPayment(entry);
  const icons=useCategoryIcons(api);
  const pages=usePages(api,transactions,entry.filters?.more);
  const scoped=useMemo(()=>pages.rows.filter(row=>matchesPayment(row,scope)),[pages.rows,scope]);

  const paymentId=entry.evidence?.paymentId;
  const selectedTransaction=usePayment(api,paymentId,scoped,scope);
  const ask=askAbout(scope,onAsk,entry.evidence);
  const available = useAvailableAccounts(accounts, entry.evidence);
  const {filters, setFilters, filtered, select, rows, canLoad} = useActivityRows(scoped, available, entry, pages);
  const onOpen = useCallback((row: Transaction) => openPayment(row.id), [openPayment]);
  return <div className="transactions-page">
    <h1 className="compact-page-title">{t("Transactions")}</h1>
    <ScopeNote evidence={entry.evidence}/>
    <section className="transaction-entry" aria-label={t('Transaction records')}>
      <ActivityToolbar accounts={available} filters={filters} setFilters={setFilters} scoped={scoped} onExport={onExport} cancelExport={cancelExport}
        filtered={()=>onExport(list=>select(list.filter(row=>matchesPayment(row,scope))))}
        hasScope={scope instanceof Map}
        ask={paymentId?undefined:ask} showDeleted={()=>setDeleted(true)}/>
      <PageNotice notice={notice} deletedPayment={deletedPayment} onUndo={payment=>void undoDelete({payment,api,onChanged,refreshScope,showNotice,clear:setDeletedPayment})}/>
      {selectedTransaction===null&&<p role="alert">{text('stale')}</p>}
      <PageRecords status={status} entry={entry} hasMore={pages.hasMore} failedText={pageFailedText(pages.failed&&canLoad,text)} icons={icons} transactions={filtered} rows={rows} onOpen={onOpen} viewKey={activityViewKey(entry,filters)}/>
      <ActivityFooter failed={pages.failed && canLoad} canLoad={canLoad} busy={pages.busy} moreText={text('more')} onLoad={()=>void pages.load()}/>
    </section>
    <ActivityDialogs notice={notice} deleted={deleted} api={api} onChanged={onChanged} onRestored={async()=>{await onChanged();showNotice('restoredDone');await refreshScope?.();}} closeDeleted={()=>setDeleted(false)}
      selectedTransaction={selectedTransaction} accounts={accounts} closePayment={closePayment} ask={ask}/>
  </div>;
}

function SearchBox({query,update}:{query:string;update(change:Partial<ActivityFilters>):void}){
  const {t}=useWebLanguage();
  return <div className="filter-search">
    <Search size={16} aria-hidden="true" />
    <input data-focus="search" value={query} onChange={(event) => update({query:event.target.value})} placeholder={t("Search")} aria-label={t("Search transactions")} />
    {query ? <button type="button" className="clear-search" onClick={() => update({query:''})} aria-label={t("Clear search")}><X size={15} /></button> : null}
  </div>;
}

function FilterSelect<T extends string>({label,value,ariaLabel,allLabel,options,onChange}:{
  label:string;value:T;ariaLabel?:string;allLabel:string;options:readonly {value:T;label:string}[];onChange(value:T):void;
}){
  return <label><span>{label}</span><select value={value} aria-label={ariaLabel} onChange={(event)=>onChange(event.target.value as T)}>
    <option value="all">{allLabel}</option>
    {options.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}
  </select></label>;
}

function stringOptions(items:string[],selected:string){
  const values = new Set(items).add(selected);
  values.delete('all');
  return Array.from(values, value=>({value,label:value}));
}

function FilterSelects({filters,scoped,update}:{filters:Filters;scoped:Transaction[];update(change:Partial<ActivityFilters>):void}){
  const {t}=useWebLanguage();
  const categories = Array.from(new Set(scoped.map((transaction) => transaction.category))).sort();
  const currencies = orderedCurrencies(scoped.map((transaction) => transaction.currency));
  const sources = (['plaid','statement','alert','manual','lunchflow'] as const).map(value=>({value,label:transactionSourceLabel(value,t)}));
  const statuses = [
    {value:'confirmed' as const,label:t("Confirmed")},
    {value:'provisional' as const,label:t("Provisional")},
    {value:'needs_review' as const,label:t("Needs review")},
  ];
  return <>
    <FilterSelect label={t("Currency")} value={filters.currency} allLabel={t("All currencies")} options={stringOptions(currencies,filters.currency)} onChange={currency=>update({currency:currency as CurrencyCode | 'all'})}/>
    <FilterSelect label={t("Category")} value={filters.category} allLabel={t("All categories")} options={stringOptions(categories,filters.category)} onChange={category=>update({category})}/>
    <FilterSelect label={t("State")} value={filters.status} allLabel={t("All states")} options={statuses} onChange={status=>update({status})}/>
    <FilterSelect label={t("Source")} ariaLabel={t("Source")} value={filters.source} allLabel={t("All sources")} options={sources} onChange={source=>update({source})}/>
  </>;
}

function ExportActions({cancelExport,showFiltered,filtered,onExport}:{
  cancelExport?():void;showFiltered:boolean;filtered():void;onExport:Props['onExport'];
}){
  const {t,language}=useWebLanguage();
  const trigger=useRef<HTMLButtonElement>(null);
  const ledger=useRef<HTMLButtonElement>(null);
  const returnFocus=useCallback((cancel:HTMLButtonElement|null)=>()=>{
    if(document.activeElement!==cancel)return;
    (trigger.current?.isConnected?trigger.current:ledger.current)?.focus();
  },[]);
  function start(button:HTMLButtonElement,save:()=>void){
    if(cancelExport)return;
    trigger.current=button;
    save();
  }
  return <>
    {showFiltered&&<button type="button" className="outline-button" aria-disabled={!!cancelExport} onClick={event=>start(event.currentTarget,filtered)}>{fileCopy(language,'filtered')}</button>}
    <button ref={ledger} type="button" className="outline-button" aria-disabled={!!cancelExport} onClick={event=>start(event.currentTarget,onExport)}><FileCheck2 size={16} /> {t("Export ledger")}</button>
    {cancelExport&&<>
      <span role="status">{fileCopy(language,'preparing')}</span>
      <button ref={returnFocus} type="button" className="text-button" onClick={cancelExport}>{t('Cancel')}</button>
    </>}
  </>;
}

function ActivityDates({range,apply}:{range:ActivityFilters['dateRange'];apply(start:string,end:string):void}){
  const {t}=useWebLanguage();
  const [start,setStart]=useState(range?.start??'');
  const [end,setEnd]=useState(range?.end??'');
  const valid=validDateRange(start,end);
  return <form className="custom-window-form" onSubmit={event=>{
    event.preventDefault();
    if(valid)apply(start,end);
  }}>
    <DateField label={t('Start date')} value={start} onValueChange={setStart} required/>
    <DateField label={t('End date')} value={end} onValueChange={setEnd} required/>
    {datesInvalid(start,end,valid)&&<p role="alert">{t('Enter valid dates with the start on or before the end.')}</p>}
    <button className="outline-button" type="submit" disabled={!valid}>{t('Apply range')}</button>
  </form>;
}

function datesInvalid(start:string,end:string,valid:boolean){
  return Boolean(start&&end&&!valid);
}

function accountMissing(selected:string|undefined,options:{id:string}[]){
  if(!selected)return false;
  return !options.some(option=>option.id===selected);
}

function AccountFilter({accounts, selected, update}:{
  accounts: AppAccount[]; selected?: string; update(change: Partial<ActivityFilters>): void;
}) {
  const {t} = useWebLanguage();
  const options = useMemo(() => accountOptions(accounts), [accounts]);
  if (!options.length && !selected) return null;
  const missing = accountMissing(selected,options);
  return <label className="activity-account"><span>{t('Account')}</span>
    <select aria-label={t('Account')} value={selected ?? ''} onChange={event => update({accountId: event.target.value || undefined})}>
      <option value="">{t('All')}</option>
      {missing && <option value={selected} disabled>{t('Account unavailable')}</option>}
      {options.map(({id, label}) => <option key={id} value={id}>{label}</option>)}
    </select>
  </label>;
}

function activeFilterCount({currency,category,status,source,dateRange,accountId}:Filters){
  const facets = [currency, category, status, source].filter(value => value !== 'all');
  return facets.length + Number(Boolean(accountId)) + Number(Boolean(dateRange));
}

function ActivityToolbar({accounts,filters,setFilters,scoped,onExport,cancelExport,filtered,hasScope,ask,showDeleted}:{
  accounts:AppAccount[];filters:Filters;setFilters:React.Dispatch<React.SetStateAction<Filters>>;scoped:Transaction[];onExport:Props['onExport'];cancelExport?():void;filtered():void;hasScope:boolean;ask?:()=>void;showDeleted():void;
}){
  const {t,language}=useWebLanguage(),text=activityCopy(language);
  const {query,expanded}=filters;
  const summary=useRef<HTMLElement>(null);
  const update=(change:Partial<ActivityFilters>)=>setFilters(current=>({...current,visible:undefined,...change}));
  function applyFilters(change:Partial<ActivityFilters>){
    update(change);
    summary.current?.focus();
  }
  const filterCount = activeFilterCount(filters);
  const summarySuffix = filterCount ? ` (${t('{value1} active', {value1: filterCount})})` : '';
  return <>
      <SearchBox query={query} update={update}/>
      <div className="activity-actions"><details className="transaction-tools" open={expanded}>
        <summary ref={summary} onClick={event=>{event.preventDefault();setFilters(current=>({...current,expanded:!expanded}));}}>{t("Filters and export")}{summarySuffix}</summary>
        <div className="filter-selects">
          <FilterSelects filters={filters} scoped={scoped} update={update}/>
          <AccountFilter accounts={accounts} selected={filters.accountId} update={update}/>
          <ActivityDates key={filters.dateRange?'filtered':'all'} range={filters.dateRange} apply={(start,end)=>applyFilters({dateRange:{start,end}})}/>
          {filterCount>0&&<button type="button" className="text-button clear-filters" onClick={()=>applyFilters(allRecords)}>{text('clearFilters')}</button>}
          <ExportActions cancelExport={cancelExport} showFiltered={Boolean(query||filterCount>0||hasScope)} filtered={filtered} onExport={onExport}/>
        </div>
      </details>
        {ask&&<button className="text-button" onClick={ask}>{text('ask')}</button>}
        <button className="text-button" data-focus="deleted" onClick={showDeleted}>{text('deleted')}</button>
      </div>
  </>;
}
