import React,{useContext,useEffect,useState} from 'react';
import {View} from 'react-native';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {CategoryServicesContext,type CategoryServices} from './categoryServices';
import type {Transaction,Transactions} from './contracts';
import {Action,Copy,LedgerRow} from './FinanceViews';
import type {FocusTarget} from './accessibilityFocus';
import {errorState,formatMoney,mergeRows,spendingRowLabels} from './model';
import {reportTimestamp} from './reportDetailCopy';

export function dayActivityCache(){return {versions:new Map<string,string>(),pages:new Map<string,Transactions>(),reads:new Map<string,Promise<Transactions>>()};}
type Props={includeProvisional:boolean;version:string;onRemember?(ref:FocusTarget):void;cache:ReturnType<typeof dayActivityCache>;onLocked?():void;dark:boolean;date:string;currency:string|null;onOpen(item:Transaction):void};
function readDay(service:CategoryServices,cache:Props['cache'],date:string,currency:string|null,cursor:string|null,version:string){
  const requestKey=JSON.stringify([date,currency,cursor,version]);
  const existing=cache.reads.get(requestKey);
  if(existing)return existing;
  const read=service.readTransactions({from:date,to:date,category:null,currency,source:null,status:null,query:null,cursor,limit:50}).finally(()=>cache.reads.delete(requestKey));
  cache.reads.set(requestKey,read);return read;
}
function mergeDayPage(cache:Props['cache'],key:string,cursor:string|null,result:Transactions){
  const previous=cursor?cache.pages.get(key)?.items??[]:[];
  const next={...result,items:mergeRows(previous,result.items)};
  cache.pages.set(key,next);return next;
}
function useDayActivity({date,currency,cache,onLocked,version}:Props){
  const service=useContext(CategoryServicesContext);
  const key=JSON.stringify([date,currency]);
  const [page,setPage]=useState<Transactions|null>(()=>cache.pages.get(key)??null);
  const [cursor,setCursor]=useState<string|null>(null);
  const [attempt,retry]=useState(0);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(true);
  useEffect(()=>{
    if(!cursor&&cache.versions.get(key)===version){setBusy(false);return;}
    let active=true;
    setBusy(true);setMessage('');
    const timer=setTimeout(()=>{
      void readDay(service,cache,date,currency,cursor,version).then(result=>{
        if(!active)return;
        cache.versions.set(key,version);
        setPage(mergeDayPage(cache,key,cursor,result));
      }).catch(error=>{
        if(!active)return;
        const failure=errorState(error);
        if(failure.phase==='locked'){cache.pages.clear();cache.versions.clear();setPage(null);onLocked?.();}
        setMessage(failure.message);
      }).finally(()=>{if(active)setBusy(false);});
    },90);
    return ()=>{active=false;clearTimeout(timer);};
  },[service,date,currency,cursor,attempt,cache,key,onLocked,version]);
  return {page,setCursor,busy,message,retry};
}
export function ReportActivityRow({dark,item,onOpen,onRemember,includeProvisional,dateZone}:{dateZone?:string;item:Transaction}&Pick<Props,'dark'|'onOpen'|'onRemember'|'includeProvisional'>){
  const {t,language}=useMobileLanguage();
  const title=item.merchant??t('Merchant unavailable');
  const kind=item.kind.charAt(0).toUpperCase()+item.kind.slice(1);
  const details=[dateZone?systemMessage(t,reportTimestamp(item.occurredAt,dateZone,language)):null,item.accountLabel,dateZone?systemMessage(t,kind):item.category,...spendingRowLabels(item,includeProvisional,t)].filter((v):v is string=>Boolean(v));
  return <LedgerRow onActivate={onRemember} dark={dark} label={t('Open activity: {value1}',{value1:title})} title={title} amount={formatMoney(item.signedMinorUnits,item.currency,'code',language)} details={details} onPress={()=>onOpen(item)}/>;
}
function DayStatus({dark,busy,message,empty,retry}:{dark:boolean;busy:boolean;message:string;empty:boolean;retry():void}){
  const {t}=useMobileLanguage();
  if(busy)return <Copy dark={dark}>{t('Loading activity…')}</Copy>;
  if(message)return <><Copy dark={dark} error>{systemMessage(t,message)}</Copy><Action dark={dark} label={t('Retry')} onPress={retry}/></>;
  return empty?<Copy dark={dark}>{t('No activity on this day.')}</Copy>:null;
}
export function DayActivity(props:Props) {
  const {dark,onOpen,onRemember}=props,{t}=useMobileLanguage();
  const {page,setCursor,busy,message,retry}=useDayActivity(props);
  return <View style={{gap:6,paddingHorizontal:20,paddingVertical:16}}>
    <Copy dark={dark} heading>{t('Transactions')}</Copy>
    {page?.items.map(item=><ReportActivityRow includeProvisional={props.includeProvisional} onRemember={onRemember} key={item.id} item={item} dark={dark} onOpen={onOpen}/>)}
    <DayStatus dark={dark} busy={busy} message={message} empty={!page?.items.length} retry={()=>retry(value=>value+1)}/>
    {page?.nextCursor&&!message?<Action dark={dark} label={t('Load more Activity')} disabled={busy} onPress={()=>setCursor(page.nextCursor)}/>:null}
  </View>;
}
