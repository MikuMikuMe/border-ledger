import {ActivityPayment,DeletedPayments} from './components/ActivityPayment';
import {activityCopy} from '../shared/activity-copy';
import {useCategorySnapshot} from './components/useCategorySnapshot';
import {ledgerSession} from './domain/api';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {readWebChart} from './workspace-report-chart';
import {activityRows,authorizedSelection,matchesPayment,type ActivityRows} from '../shared/activity-evidence';
import {mapApiTransaction} from './workspace-records';
import {type ComponentProps,useCallback,useEffect, useLayoutEffect, useMemo, useState} from 'react';
import type {ExportFilter} from './ledger-export';
import {fileCopy} from '../shared/i18n/pulse-files';
import {FileCheck2, Search, X} from 'lucide-react';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {useWebLanguage} from './i18n/web-language';
import {transactionSourceLabel} from './components/TransactionTable';
import {TransactionDetail} from './components/TransactionDetail';
import {ActivityRecords} from './components/TransactionRecords';
import type {LedgerApi} from './domain/api';
import {filterTransactions} from './domain/ledger';
import type {Transaction} from './domain/types';
import type {CurrencyCode} from './domain/currencies';
import type {AppAccount} from './workspace-records';
import {orderedCurrencies} from './workspace-report-chart';
import type {ActivityFilters} from './workspace-navigation';

type Filters = ActivityFilters & {visible?: number};
type More={base:Transaction[];items:Transaction[];complete:boolean};
type Props = {
  onAsk?:HomeNavigation['ask'];
  accounts:AppAccount[]; transactions:Transaction[]; onExport(filter?:ExportFilter):void; cancelExport?():void; api:LedgerApi; onChanged():Promise<void>;
  entry:{filters?:Filters&{more?:More}; evidence?:EvidenceScope};
  openPayment(id:string):void; closePayment():void;
};

function useScope(api:LedgerApi,scope?:EvidenceScope):ActivityRows{
  const selection=authorizedSelection(ledgerSession.snapshot().identity,scope);
  const [result,setResult]=useState<{scope:EvidenceScope|undefined;rows:ActivityRows}>();
  useEffect(()=>{
    if(!selection)return;
    let active=true;
    void readWebChart(api,selection).catch(()=>null).then(chart=>{
      if(active)setResult({scope,rows:activityRows(chart,scope)});
    });
    return ()=>{active=false;};
  },[selection,scope,api]);
  if(!selection)return selection;
  return result?.scope===scope?result?.rows:'loading';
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
  const current=more?.base===transactions?more:undefined;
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
  if(transaction.editRevision!==undefined&&transaction.annotationRevision!==undefined){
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

function useActivityRows(scoped: Transaction[], entry: Props['entry'], pages: ReturnType<typeof usePages>) {
  const [filters, setFilters] = useState<Filters>(entry.filters ?? {query:'',currency:'all',category:'all',status:'all',source:'all',expanded:false});
  useLayoutEffect(() => {entry.filters = {...filters, more: pages.more};}, [entry, filters, pages.more]);
  const filtered = useMemo(() => filterTransactions(scoped, filters), [scoped, filters]);
  const limit = filters.visible ?? batchSize;
  function reveal() {
    setFilters(current => current === filters ? {...current, visible: limit + batchSize} : current);
  }
  const rows = limit < filtered.length ? {limit, reveal} : undefined;
  return {filters, setFilters, filtered, rows, canLoad: !rows && pages.hasMore};
}

export function ActivityOutlet(props:Props){
  const {language}=useWebLanguage(),text=activityCopy(language);
  const scope=useScope(props.api,props.entry.evidence);
  if(scope===null)return <p role="alert">{text('stale')}</p>;
  if(scope==='loading')return <p role="status">{text('loading')}</p>;
  return <ActivityPage {...props} scope={scope}/>;
}

function ActivityDialogs({deleted,api,onChanged,closeDeleted,selectedTransaction,accounts,closePayment,ask}:{
  deleted:boolean;api:LedgerApi;onChanged():Promise<void>;closeDeleted():void;
  selectedTransaction:Transaction|null|undefined;accounts:AppAccount[];closePayment():void;ask?:()=>void;
}){
  return <>
    {deleted&&<DeletedPayments api={api} onChanged={onChanged} onClose={closeDeleted}/>}
    {selectedTransaction&&<PaymentDialog key={selectedTransaction.id} transaction={selectedTransaction}
      accounts={accounts} api={api} onChanged={onChanged} onClose={closePayment} onAsk={ask}/>}
  </>;
}

function ActivityFooter({failed,unavailableText,canLoad,busy,moreText,onLoad}:{
  failed:boolean;unavailableText:string;canLoad:boolean;busy:boolean;moreText:string;onLoad():void;
}){
  return <>
    {failed&&<p role="alert">{unavailableText}</p>}
    {canLoad&&<button type="button" className="text-button" disabled={busy} onClick={onLoad}>{moreText}</button>}
  </>;
}

function ActivityPage({scope,onAsk,accounts,transactions,onExport,cancelExport,api,onChanged,entry,openPayment,closePayment}:Props&{scope:ActivityRows}) {
  const {t,language}=useWebLanguage(),text=activityCopy(language);
  const [deleted,setDeleted]=useState(false);
  const {snapshot}=useCategorySnapshot(api);
  const icons=useMemo(()=>new Map(snapshot?.categories.map(category=>[category.name,category])),[snapshot]);
  const pages=usePages(api,transactions,entry.filters?.more);
  const scoped=useMemo(()=>pages.rows.filter(row=>matchesPayment(row,scope)),[pages.rows,scope]);

  const paymentId=entry.evidence?.paymentId;
  const selectedTransaction=usePayment(api,paymentId,scoped,scope);
  const ask=askAbout(scope,onAsk,entry.evidence);
  const {filters, setFilters, filtered, rows, canLoad} = useActivityRows(scoped, entry, pages);
  const onOpen = useCallback((row: Transaction) => openPayment(row.id), [openPayment]);
  return <div className="transactions-page">
    <h1 className="compact-page-title">{t("Transactions")}</h1>
    <section className="transaction-entry" aria-label={t('Transaction records')}>
      <ActivityToolbar filters={filters} setFilters={setFilters} scoped={scoped} onExport={onExport} cancelExport={cancelExport}
        filtered={()=>onExport(list=>filterTransactions(list.filter(row=>matchesPayment(row,scope)),filters))}
        hasScope={scope instanceof Map}
        ask={paymentId?undefined:ask} showDeleted={()=>setDeleted(true)}/>
      {selectedTransaction===null&&<p role="alert">{text('stale')}</p>}
      <ActivityRecords icons={icons} transactions={filtered} rows={rows} onOpen={onOpen} />
      <ActivityFooter failed={pages.failed} unavailableText={text('unavailable')} canLoad={canLoad} busy={pages.busy} moreText={text('more')} onLoad={()=>void pages.load()}/>
    </section>
    <ActivityDialogs deleted={deleted} api={api} onChanged={onChanged} closeDeleted={()=>setDeleted(false)}
      selectedTransaction={selectedTransaction} accounts={accounts} closePayment={closePayment} ask={ask}/>
  </div>;
}

function SearchBox({query,update}:{query:string;update(change:Partial<ActivityFilters>):void}){
  const {t}=useWebLanguage();
  return <div className="filter-search">
    <Search size={16} aria-hidden="true" />
    <input data-focus="search" value={query} onChange={(event) => update({query:event.target.value})} placeholder={t("Search transactions")} aria-label={t("Search transactions")} />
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

function stringOptions(items:string[]){
  return items.map(value=>({value,label:value}));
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
    <FilterSelect label={t("Currency")} value={filters.currency} allLabel={t("All currencies")} options={stringOptions(currencies)} onChange={currency=>update({currency:currency as CurrencyCode | 'all'})}/>
    <FilterSelect label={t("Category")} value={filters.category} allLabel={t("All categories")} options={stringOptions(categories)} onChange={category=>update({category})}/>
    <FilterSelect label={t("State")} value={filters.status} allLabel={t("All states")} options={statuses} onChange={status=>update({status})}/>
    <FilterSelect label={t("Source")} ariaLabel={t("Source")} value={filters.source} allLabel={t("All sources")} options={sources} onChange={source=>update({source})}/>
  </>;
}

function ExportActions({cancelExport,showFiltered,filtered,onExport}:{
  cancelExport?():void;showFiltered:boolean;filtered():void;onExport:Props['onExport'];
}){
  const {t,language}=useWebLanguage();
  if(cancelExport)return <>
    <span role="status">{fileCopy(language,'preparing')}</span>
    <button type="button" className="text-button" onClick={cancelExport}>{t('Cancel')}</button>
  </>;
  return <>
    {showFiltered&&<button type="button" className="outline-button" onClick={filtered}>{fileCopy(language,'filtered')}</button>}
    <button type="button" className="outline-button" onClick={()=>onExport()}><FileCheck2 size={16} /> {t("Export ledger")}</button>
  </>;
}

function activeFilterCount({currency,category,status,source}:Filters){
  return [currency, category, status, source].filter((value) => value !== 'all').length;
}

function ActivityToolbar({filters,setFilters,scoped,onExport,cancelExport,filtered,hasScope,ask,showDeleted}:{
  filters:Filters;setFilters:React.Dispatch<React.SetStateAction<Filters>>;scoped:Transaction[];onExport:Props['onExport'];cancelExport?():void;filtered():void;hasScope:boolean;ask?:()=>void;showDeleted():void;
}){
  const {t,language}=useWebLanguage(),text=activityCopy(language);
  const {query,expanded}=filters;
  const update=(change:Partial<ActivityFilters>)=>setFilters(current=>({...current,visible:undefined,...change}));
  const filterCount = activeFilterCount(filters);
  const summarySuffix = filterCount ? ` (${t('{value1} active', {value1: filterCount})})` : '';
  return <>
      <SearchBox query={query} update={update}/>
      <div className="activity-actions"><details className="transaction-tools" open={expanded}>
        <summary onClick={event=>{event.preventDefault();setFilters(current=>({...current,expanded:!expanded}));}}>{t("Filters and export")}{summarySuffix}</summary>
        <div className="filter-selects">
          <FilterSelects filters={filters} scoped={scoped} update={update}/>
          <ExportActions cancelExport={cancelExport} showFiltered={Boolean(query||filterCount>0||hasScope)} filtered={filtered} onExport={onExport}/>
        </div>
      </details>
        {ask&&<button className="text-button" onClick={ask}>{text('ask')}</button>}
        <button className="text-button" data-focus="deleted" onClick={showDeleted}>{text('deleted')}</button>
      </div>
  </>;
}
