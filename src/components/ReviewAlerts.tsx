import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Check,ChevronRight} from 'lucide-react';
import {alertImpact,linkImpact,reviewCopy} from '../../shared/i18n/pulse-review';
import type {readWebReview} from '../../worker/web-review';
import {getCurrencyMeta} from '../domain/currencies';
import {LedgerApiError,type LedgerApi} from '../domain/api';
import type {Transaction} from '../domain/types';
import {useWebFormats} from '../i18n/web-formats';
import {useWebLanguage} from '../i18n/web-language';
import {CategoryTile} from './CategoryIcon';
import {PulseSheet} from './PulseControls';
import './review-alerts.css';
import {useRouteRevision} from '../workspace-refresh';
import {ArrivalAnnouncement,useRowArrivals} from './RowArrivals';

type Page=Awaited<ReturnType<typeof readWebReview>>;
type Alert=Page['items'][number];
type Choice='link'|'ignore'|'keep_separate';
const path='/api/review/alerts';

function moneyIsValid(money:Alert['affectedMoney']){
  if(money===null)return true;
  if(!Number.isSafeInteger(money?.amountMinor))return false;
  return getCurrencyMeta(money.currency)!==null;
}
function validMoney(money:Alert['affectedMoney']){ return moneyIsValid(money); }
function targetIsValid(candidate:Alert['candidates'][number]){
  const target=candidate?.targetTransaction;
  if(!target)return false;
  if(typeof target.merchant!=='string')return false;
  return typeof target.date==='string';
}
function validCandidate(candidate:Alert['candidates'][number]){
  if(!targetIsValid(candidate))return false;
  if(!Array.isArray(candidate.reasonCodes))return false;
  return validMoney(candidate.targetTransaction);
}
function alertArraysValid(item:Alert){
  return [item.candidates,item.reasonCodes,item.links,item.provenance].every(Array.isArray);
}
function alertMoneyValid(item:Alert){
  const monies=[item.affectedMoney,item.countedMoney,item.sourceEvidence.eventMoney];
  return monies.every(validMoney);
}
function alertLinksValid(item:Alert){
  return item.links.every(link=>validMoney(link?.allocatedMoney));
}
function alertCandidatesValid(item:Alert){
  return item.candidates.every(validCandidate);
}
function validAlert(item:Alert) {
  if(!item?.eventId||!item.sourceEvidence)return false;
  if(!Number.isSafeInteger(item.revision))return false;
  if(!alertArraysValid(item))return false;
  if(!alertMoneyValid(item))return false;
  if(!alertCandidatesValid(item))return false;
  return alertLinksValid(item);
}
function validPagination(page:Page['page']){
  if(!page||!Number.isSafeInteger(page.limit)||page.limit<1)return false;
  return page.nextCursor===null||typeof page.nextCursor==='string';
}
function validPage(page:Page) {
  if(!Array.isArray(page?.items)||!validPagination(page.page))return false;
  if(!Number.isSafeInteger(page.reviewCount)||page.reviewCount<0)return false;
  return page.items.every(validAlert);
}

function mergeAlertPages(previous:Page|undefined,page:Page,cursor?:string|null){
  if(!cursor||!previous)return page;
  const items=new Map([...previous.items,...page.items].map(item=>[item.eventId,item]));
  return {...page,items:[...items.values()]};
}

function alertsUrl(cursor?:string|null){
  return cursor?path+'?cursor='+encodeURIComponent(cursor):path;
}

function alertRevisionKey(transactions:Transaction[]){ return JSON.stringify(transactions.map(row=>[row.id,row.annotationRevision])); }
export function useReviewAlerts(api:LedgerApi,transactions:Transaction[]) {
  const [data,setData]=useState<Page>();
  const [phase,setPhase]=useState<'loading'|'ready'|'unavailable'>('loading');
  const sequence=useRef(0);
  const revision=alertRevisionKey(transactions);
  const refresh=useRouteRevision(phase==='loading');
  const loadOne=useCallback(async(cursor:string|null|undefined,current:number)=>{
    const page=await api<Page>(alertsUrl(cursor));
    if(current!==sequence.current)return undefined;
    if(!validPage(page))throw Error('Invalid review page');
    setData(previous=>mergeAlertPages(previous,page,cursor));
    setPhase('ready');
    return page;
  },[api]);
  const load=useCallback(async(cursor?:string|null)=>{
    const current=++sequence.current;
    setPhase('loading');
    try{
      return await loadOne(cursor,current);
    }catch{
      if(current===sequence.current)setPhase('unavailable');
    }
  },[loadOne]);
  useEffect(()=>{void load();return ()=>{sequence.current++;};},[load,revision,refresh]);
  return {data,phase,load};
}

function usePayment(item:Alert) {
  const {language}=useWebLanguage();
  const {formatOriginalAmount,formatMoney,unavailable}=useWebFormats();
  const amount=item.affectedMoney??item.countedMoney;
  function signedAmount(value:NonNullable<typeof amount>) {
    if(item.direction==='outflow')return formatOriginalAmount(-value.amountMinor,value.currency);
    if(item.direction==='inflow')return formatOriginalAmount(value.amountMinor,value.currency);
    return formatMoney(value.amountMinor,value.currency,{currencyDisplay:'code'});
  }
  return {
    merchant:item.sourceEvidence?.merchant||reviewCopy(language,'alert'),
    amount:amount?signedAmount(amount):unavailable,
    signedAmount,
    date:item.reportingDate??unavailable,
    impact:reviewCopy(language,alertImpact(item)),
  };
}

function AlertRow({item,open}:{item:Alert;open():void}){
  const payment=usePayment(item);
  const {language}=useWebLanguage();
  return <li data-row-id={item.eventId}><button type="button" className="review-alert" onClick={open}>
    <CategoryTile category={{name:item.annotation?.category??reviewCopy(language,'alert')}}/>
    <span className="review-payment"><strong><bdi>{payment.merchant}</bdi></strong>
      <span className="review-number"><bdi>{payment.amount}</bdi></span>
      <small>{payment.date} · {payment.impact}</small></span>
    <ChevronRight size={18} aria-hidden="true"/>
  </button></li>;
}

function EvidenceCandidates({candidates}:{candidates:Alert['candidates']}){
  return <>{candidates.map(candidate=><p key={candidate.id}>{[candidate.id,candidate.statementTransactionId,candidate.candidateTransactionId,
    candidate.status,candidate.evidenceBasis,candidate.score+'%',candidate.relation,...candidate.reasonCodes].filter(Boolean).join(' · ')}</p>)}</>;
}

function EvidenceLinks({links}:{links:Alert['links']}){
  const {formatMoney}=useWebFormats();
  return <>{links.map(link=><p key={link.id}>{link.relation} · {link.targetTransactionId??link.targetEventId}
    {link.allocatedMoney&&formatMoney(link.allocatedMoney.amountMinor,link.allocatedMoney.currency,{currencyDisplay:'code'})}</p>)}</>;
}

function EvidenceProvenance({provenance,revisionLabel}:{provenance:Alert['provenance'];revisionLabel:string}){
  return <>{provenance.map((entry,index)=><p key={index}>{entry.sourceKind} · {entry.sourceId} · {entry.basis} · {revisionLabel} {entry.revision}</p>)}</>;
}

function Evidence({item}:{item:Alert}){
  const {language}=useWebLanguage();
  const {signedAmount}=usePayment(item);
  const source=item.sourceEvidence;
  const revisionLabel=reviewCopy(language,'revision');
  return <details className="review-originals">
    <summary>{reviewCopy(language,'technical')}</summary>
    <p>{reviewCopy(language,'source')} · <time>{source.notificationPostedAt}</time></p>
    <p>{reviewCopy(language,'captured')} · <time>{source.capturedAt}</time></p>
    {source.eventMoney&&<p>{reviewCopy(language,'source')} · {signedAmount(source.eventMoney)}</p>}
    <p>{[source.sourceProfileId,source.parserVersion,source.eventTimeBasis,source.bankReference].filter(Boolean).join(' · ')}</p>
    <p>{[item.eventId,item.eventType,item.state,revisionLabel+' '+item.revision,...item.reasonCodes].join(' · ')}</p>
    <EvidenceCandidates candidates={item.candidates}/>
    <EvidenceLinks links={item.links}/>
    <EvidenceProvenance provenance={item.provenance} revisionLabel={revisionLabel}/>
  </details>;
}

function Candidates({item}:{item:Alert}){
  const {language}=useWebLanguage();
  const {formatOriginalAmount}=useWebFormats();
  if(!item.candidates.length)return null;
  return <section className="review-comparison">
    <h3>{reviewCopy(language,'match')}</h3>
    {item.candidates.map(({id,targetTransaction:row})=><div key={id} className="review-payment">
      <strong><bdi>{row.merchant}</bdi></strong><bdi className="review-number">{formatOriginalAmount(row.amountMinor,row.currency)}</bdi>
      <small>{row.date}</small></div>)}
  </section>;
}

type Feed=ReturnType<typeof useReviewAlerts>;
type Actions={api:LedgerApi;feed:Feed;onChanged():Promise<void>};
type SheetProps=Actions&{selected:Alert;close():void;openRecord?:()=>void};

async function publishDecision(api:LedgerApi,item:Alert,choice:Choice){
  const body={eventId:item.eventId,expectedRevision:item.revision,decision:choice,...(choice==='link'?item.linkAction:null)};
  const ack=await api<{id:string;revision:number}>(path,{method:'PATCH',body:JSON.stringify(body)});
  if(ack.id!==item.eventId||ack.revision!==item.revision+1)throw Error('Missing review receipt');
}

function writeError(error:unknown){
  return error instanceof LedgerApiError&&error.status===409?'conflict':'unknown';
}

async function freshAlert(feed:Feed,eventId:string){
  const limit=feed.data?.page.limit??50;
  const pages=Math.max(1,Math.ceil((feed.data?.items.length??0)/limit));
  let page=await feed.load();
  for(let index=1;index<pages;index++){
    if(!page?.page.nextCursor||page.items.some(row=>row.eventId===eventId))break;
    page=await feed.load(page.page.nextCursor);
  }
  return page?.items.find(row=>row.eventId===eventId);
}

function useDecision({api,feed,onChanged,selected,close}:SheetProps){
  const [item,setItem]=useState(selected);
  const [choice,choose]=useState<Choice>();
  const [status,setStatus]=useState<'ready'|'saving'|'conflict'|'unknown'|'unavailable'>('ready');
  const busy=useRef(false);
  const refresh=async()=>{
    const fresh=await freshAlert(feed,item.eventId);
    if(!fresh){setStatus('unavailable');return;}
    setItem(fresh);
    if(choice!=='keep_separate'||fresh.state!=='needs_review')choose(undefined);
    setStatus('ready');
  };
  const blocked=status!=='ready'||feed.phase!=='ready';
  const confirm=async()=>{
    if(!choice)return;
    if(busy.current||blocked)return;
    busy.current=true;
    setStatus('saving');
    try{
      await publishDecision(api,item,choice);
      await onChanged();
      await feed.load();
      close();
    }catch(error){
      setStatus(writeError(error));
    }finally{busy.current=false;}
  };
  return {item,choice,choose,status,blocked,confirm,refresh};
}

function impactFor(choice:Choice|undefined,item:Alert){
  if(choice==='link')return linkImpact(item.linkAction?.relation);
  return choice==='ignore'?'ignoreImpact':'keepImpact';
}

function OriginalPayment({item}:{item:Alert}){
  const {merchant,date,amount}=usePayment(item);
  return <div className="review-comparison"><strong>{merchant}</strong> · {date} · <bdi>{amount}</bdi></div>;
}

function DecisionOptionButton({value,choice,blocked,onChoose}:{value:Choice;choice?:Choice;blocked:boolean;onChoose(value:Choice):void}){
  const {language}=useWebLanguage();
  const selected=value===choice;
  return <button type="button" aria-pressed={selected} disabled={blocked} onClick={()=>onChoose(value)}>
    {selected&&<Check aria-hidden="true" size={16}/>}{reviewCopy(language,value==='keep_separate'?'separate':value)}
  </button>;
}

function DecisionButtons({decision,linkable}:{decision:ReturnType<typeof useDecision>;linkable:boolean}){
  const {item,choice,choose,blocked}=decision;
  const resolution=item.state==='needs_review';
  return <div className="review-options">
    {linkable&&<DecisionOptionButton value="link" choice={choice} blocked={blocked} onChoose={choose}/>}
    {resolution&&<DecisionOptionButton value="keep_separate" choice={choice} blocked={blocked} onChoose={choose}/>}
    {resolution&&<DecisionOptionButton value="ignore" choice={choice} blocked={blocked} onChoose={choose}/>}
  </div>;
}

function DecisionConfirm({impact,disabled,onConfirm}:{impact:ReturnType<typeof impactFor>;disabled:boolean;onConfirm():void}){
  const {language}=useWebLanguage();
  return <>
    <p className="review-impact" role="status">{reviewCopy(language,impact)}</p>
    <button type="button" className="primary-button" disabled={disabled} onClick={onConfirm}>{reviewCopy(language,'confirm')}</button>
  </>;
}

function DecisionOptions({decision,original}:{decision:ReturnType<typeof useDecision>;original?:Alert}){
  const {item,choice,blocked,confirm}=decision;
  const linkable=!!item.linkAction&&(linkImpact(item.linkAction.relation)!=='reverse'||!!original);
  return <>
    <DecisionButtons decision={decision} linkable={linkable}/>
    {original&&<OriginalPayment item={original}/>}
    {choice&&<DecisionConfirm impact={impactFor(choice,item)} disabled={blocked||(choice==='link'&&!linkable)} onConfirm={()=>void confirm()}/>}
  </>;
}

function reversalTarget(feed:Feed,item:Alert){
  const action=item.linkAction;
  if(!action||linkImpact(action.relation)!=='reverse')return;
  return feed.data?.items.find(row=>row.eventId===action.targetId&&row.transactionId===action.candidateTransactionId);
}

function SheetStatusNotice({status,disabled,refresh}:{status:ReturnType<typeof useDecision>['status'];disabled:boolean;refresh():void}){
  const {t,language}=useWebLanguage();
  if(status==='saving')return <p role="status">{t('Saving…')}</p>;
  if(status==='ready')return null;
  return <div role="alert">{reviewCopy(language,status)}
    <button type="button" className="text-button" disabled={disabled} onClick={refresh}>{reviewCopy(language,'reload')}</button>
  </div>;
}

function EvidenceSheet(props:SheetProps) {
  const decision=useDecision(props);
  const {item,status,refresh}=decision;
  const {t,language}=useWebLanguage();
  const payment=usePayment(item);
  const saving=status==='saving';
  const original=reversalTarget(props.feed,item);
  return <PulseSheet label={payment.merchant} onClose={()=>{if(!saving)props.close();}}>
    <div className="review-facts"><strong>{payment.amount}</strong><span>{payment.date}</span><p>{payment.impact}</p></div>
    <Candidates item={item}/>
    <DecisionOptions decision={decision} original={original}/>
    <SheetStatusNotice status={status} disabled={props.feed.phase==='loading'} refresh={()=>void refresh()}/>
    <Evidence item={item}/>
    {props.openRecord&&<button type="button" className="text-button" disabled={saving} onClick={props.openRecord}>{reviewCopy(language,'record')}</button>}
    <button type="button" className="text-button" disabled={saving} onClick={props.close}>{t('Cancel')}</button>
  </PulseSheet>;
}

function FeedStatus({feed}:{feed:Feed}){
  const {language}=useWebLanguage();
  const {data,phase,load}=feed;
  // A reload with alerts already on screen adds no line above them.
  if(phase==='loading'&&!data)return <p role="status">{reviewCopy(language,'waiting')}</p>;
  if(phase==='loading')return null;
  if(phase==='unavailable')return <div role="alert">{reviewCopy(language,'unavailable')}
    <button type="button" className="text-button" onClick={()=>void load()}>{reviewCopy(language,'reload')}</button></div>;
  return data?.page.nextCursor?<button type="button" className="text-button" onClick={()=>void load(data.page.nextCursor)}>{reviewCopy(language,'more')}</button>:null;
}

function AlertList({items,onSelect,kinds}:{items:Alert[];onSelect(item:Alert):void;kinds?:'live'|'history'}){
  const {language}=useWebLanguage();
  const rows=useMemo(()=>items.map(item=>({id:item.eventId,item})),[items]);
  // Alerts open rows on a refresh, like payments. History and the first load never animate.
  const arrivals=useRowArrivals({rows:kinds==='live'?rows:[],viewKey:kinds??'plain',reason:kinds==='live'?'refresh':'initial',locale:language,
    same:(a,b)=>a.item.revision===b.item.revision&&a.item.state===b.item.state});
  if(!kinds)return <ul className="ledger-review-list">{items.map(item=><AlertRow key={item.eventId} item={item} open={()=>onSelect(item)}/>)}</ul>;
  const shown=kinds==='live'?arrivals.rows:rows;
  return <>
    {kinds==='live'&&<ArrivalAnnouncement announcement={arrivals.announcement}/>}
    <ul ref={kinds==='live'?arrivals.hostRef as React.RefObject<HTMLUListElement>:undefined} className="ledger-review-list">{shown.map(({item})=><AlertRow key={item.eventId} item={item} open={()=>onSelect(item)}/>)}</ul>
  </>;
}

function openRecordHandler(record:Transaction|undefined,close:()=>void,onOpen:(row:Transaction)=>void){
  if(!record)return;
  return ()=>{close();onOpen(record);};
}

export function ReviewAlerts({api,feed,onChanged,transactions,onOpen}:Actions&{transactions:Transaction[];onOpen(row:Transaction):void}){
  const [selected,setSelected]=useState<Alert>();
  const {language}=useWebLanguage();
  const items=feed.data?.items??[];
  const history=items.filter(item=>item.state!=='needs_review');
  const record=transactions.find(row=>row.id===selected?.transactionId);
  const close=()=>setSelected(undefined);
  return <>
    <AlertList items={items.filter(item=>item.state==='needs_review')} onSelect={setSelected} kinds="live"/>
    {history.length>0&&<><h3>{reviewCopy(language,'history')}</h3><AlertList items={history} onSelect={setSelected} kinds="history"/></>}
    <FeedStatus feed={feed}/>
    {selected&&<EvidenceSheet selected={selected} api={api} feed={feed} onChanged={onChanged} close={close}
      openRecord={openRecordHandler(record,close,onOpen)}/>}
  </>;
}

