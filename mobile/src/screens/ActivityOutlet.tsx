import NativeLedger,{type TransactionOriginal} from '../native/specs/NativeLedger';
import {readMobileChart} from '../features/finance/spendingGroups';
import {activityCopy} from '../../../shared/activity-copy';
import {systemMessage} from '../i18n/system-message';
import {formatMoney} from '../features/finance/model';
import {useCategoryList} from '../features/finance/CategoryPicker';
import {activityRows,authorizedSelection,matchesPayment,type ActivityRows} from '../../../shared/activity-evidence';
import type {HomeNavigation} from '../../../shared/pulse-navigation';
import React,{useState} from 'react';
import {useMobileLanguage} from '../i18n/mobile-language';
import {TransactionEditor} from '../features/finance/TransactionEditor';
import type {FinanceController as FinanceControllerInstance} from '../features/finance/FinanceController';
import type {Transaction} from '../features/finance/contracts';
import type {CategoryCleanup} from '../features/finance/CategoryPicker';
import {RecentlyDeleted} from '../features/finance/RecentlyDeleted';
import {Action,Copy,ActivityView} from '../features/finance/FinanceViews';
import {ManualTransactions,type AddRequest} from '../features/finance/ManualTransactions';
import {confirmTransactionDeletion,operationId,refreshCategoryActivity,refreshCategoryCleanedTransaction} from './financeActions';
import type {EvidenceScope} from '../../../shared/pulse-navigation';

function OriginalRecord({dark,id,controller}:{dark:boolean;id:string;controller:FinanceControllerInstance}){
  const {language,t}=useMobileLanguage(),text=activityCopy(language);
  const [open,setOpen]=useState(false),[source,setSource]=useState<TransactionOriginal|null>(null),[failed,setFailed]=useState(false);
  React.useEffect(()=>{
    if(!open)return;
    let active=true;
    setFailed(false);setSource(null);
    void NativeLedger.readTransactionOriginal(id).then(row=>{if(active)setSource(row);}).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[open,id]);
  const account=controller.snapshot.current().data?.accounts.find(row=>row.id===source?.accountId)?.displayName;
  return <>
    <Action dark={dark} variant="disclosure" label={text('original')} expanded={open} onPress={()=>setOpen(value=>!value)}/>
    {open&&(source?<><Copy dark={dark}>{source.merchant} · {formatMoney(source.amountMinor,source.currency,'code',language)}</Copy>
      <Copy dark={dark} muted>{[source.date,account??t('Unavailable'),systemMessage(t,source.kind.charAt(0).toUpperCase()+source.kind.slice(1))].join(' · ')}</Copy></>:
      <Copy dark={dark} error={failed}>{failed?text('unavailable'):t('Loading')}</Copy>)}
  </>;
}

type ScopeProps={identity:HomeNavigation['identity'];onAsk?:HomeNavigation['ask'];evidence?:EvidenceScope};

function useActivityEvidence({identity,evidence}:ScopeProps):ActivityRows{
  const selection=authorizedSelection(identity,evidence);
  const [snapshot,setSnapshot]=useState<{scope?:EvidenceScope;rows:ActivityRows}>();
  React.useEffect(()=>{
    if(!selection)return;
    let active=true;
    void readMobileChart(NativeLedger,selection).catch(()=>null).then(chart=>{
      if(active)setSnapshot({scope:evidence,rows:activityRows(chart,evidence)});
    });
    return ()=>{active=false;};
  },[evidence,selection]);
  if(!selection)return selection;
  return snapshot?.scope===evidence?snapshot?.rows:'loading';
}

function matchesEvidence(row:Transaction,rows:ActivityRows){
  if(rows===undefined)return true;
  return matchesPayment({...row,date:row.occurredAt.slice(0,10),annotationRevision:row.revision,amountMinor:row.sourceAmountMinor},rows);
}

export function ActivityOutlet({identity,onAsk,dark,controller,selected,draft,setSelected,setDraft,addRequest,evidence}:ScopeProps&{dark:boolean;controller:FinanceControllerInstance;selected:Transaction|null;draft:{category:string;note:string};setSelected(value:Transaction|null):void;setDraft(value:{category:string;note:string}):void;addRequest:AddRequest|null}) {
  const {t:translateUi,language}=useMobileLanguage(),text=activityCopy(language);
  const rows=useActivityEvidence({identity,evidence});
  const {categories}=useCategoryList(rows!==null);
  const icons=React.useMemo(()=>new Map(categories.map(item=>[item.name,item])),[categories]);
  const activity=controller.activity.current();
  const state=rows===undefined||!activity.data?activity:{...activity,data:{...activity.data,items:activity.data.items.filter(row=>matchesEvidence(row,rows))}};
  const selection=evidence?.selection;
  const visible=selected&&matchesEvidence(selected,rows)?selected:null;
  const ask=onAsk&&selection&&rows instanceof Map?()=>onAsk(selection,visible?{paymentId:visible.id}:undefined):undefined;
  const [editing,setEditing]=useState(false);
  const paymentId=evidence?.paymentId;
  React.useEffect(()=>{
    if(!paymentId||(rows!==undefined&&(!(rows instanceof Map)||!rows.has(paymentId))))return;
    let current=true;
    void controller.refreshTransaction(paymentId).then(row=>{
      if(!current||!row||!matchesEvidence(row,rows))return;
      setSelected(row);
      setDraft({category:row.category??'',note:row.note??''});
    }).catch(()=>{if(current)controller.revalidate();});
    return ()=>{current=false;};
  },[controller,paymentId,setSelected,setDraft,rows]);
  const openTransaction=(id:string)=>{
    const transaction=controller.activity.current().data?.items.find(row=>row.id===id);
    if(!transaction||!matchesEvidence(transaction,rows))return;
    setSelected(transaction);
    setDraft({category:transaction.category??'',note:transaction.note??''});
    void controller.recover();
  };
  const saveTransaction=()=>{
    if(!selected)return;
    void controller.annotate(operationId(),selected,draft).then(()=>{
      if(controller.mutation.current().status==='completed')setSelected(null);
    });
  };
  const deleteTransaction=()=>confirmTransactionDeletion(translateUi,selected,controller,()=>setSelected(null));
  const categoryCleanup=async(cleanup:CategoryCleanup)=>{if(!selected)return refreshCategoryActivity(controller,cleanup);const transaction=await refreshCategoryCleanedTransaction(controller,selected,cleanup);if(!transaction)return false;setSelected(transaction);if(draft.category===cleanup.from)setDraft({...draft,category:cleanup.to});return true;};
  const comparison=visible&&<>
    <OriginalRecord key={visible.id} dark={dark} id={visible.id} controller={controller}/>
    {ask&&<Action dark={dark} label={text('ask')} onPress={ask}/>}
  </>;
  return <><ManualTransactions owner={identity} dark={dark} controller={controller} operationId={operationId} addRequest={addRequest} onCategoryCleanup={categoryCleanup}/>
    {rows==='loading'&&<Copy dark={dark}>{text('loading')}</Copy>}
    {rows===null&&<Copy dark={dark}>{text('stale')}</Copy>}
    {ask&&!visible&&selection?.filters.category&&<Action dark={dark} label={text('ask')} onPress={ask}/>}
    <ActivityView icons={icons} comparison={comparison} dark={dark} refreshing={controller.refreshing} state={state} facetRows={controller.activityFacetRows.filter(row=>matchesEvidence(row,rows))} timeZone={controller.report.current().data?.timeZone??controller.snapshot.current().data?.timeZone} filters={controller.activityFilters} selected={editing?null:visible} draft={draft} mutation={controller.mutation.current()}
    actions={<RecentlyDeleted dark={dark} controller={controller} operationId={operationId}/>}
    onRetry={()=>{void controller.reload();}} onFilter={filters=>{void controller.filterActivity(filters);}} onOpen={openTransaction}
    onLoadMore={()=>{void controller.loadActivity(true);}} onEdit={()=>setEditing(true)} onDelete={deleteTransaction} onClose={()=>setSelected(null)} onDraft={setDraft} onSave={saveTransaction} onCategoryCleanup={categoryCleanup}/>{editing&&visible?<TransactionEditor key={visible.id} dark={dark} transaction={visible} controller={controller} operationId={operationId} onClose={()=>{setEditing(false);setSelected(null);}} onCategoryCleanup={categoryCleanup}/>:null}</>;
}
