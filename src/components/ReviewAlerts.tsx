import {useCallback,useEffect,useRef,useState} from 'react';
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

type Page=Awaited<ReturnType<typeof readWebReview>>;
type Alert=Page['items'][number];
type Choice='link'|'ignore'|'keep_separate';
const path='/api/review/alerts';

function validMoney(money:Alert['affectedMoney']){
  if(money===null)return true;
  return Number.isSafeInteger(money?.amountMinor)&&getCurrencyMeta(money.currency)!==null;
}

function validCandidate(candidate:Alert['candidates'][number]){
  const target=candidate?.targetTransaction;
  return !!target&&typeof target.merchant==='string'&&typeof target.date==='string'
    &&Array.isArray(candidate.reasonCodes)&&validMoney(target);
}

function validAlert(item:Alert) {
  if(!item?.eventId||!item.sourceEvidence)return false;
  if(!Number.isSafeInteger(item.revision))return false;
  if(![item.candidates,item.reasonCodes,item.links,item.provenance].every(Array.isArray))return false;
  if(![item.affectedMoney,item.countedMoney,item.sourceEvidence.eventMoney].every(validMoney))return false;
  return item.candidates.every(validCandidate)&&item.links.every(link=>validMoney(link?.allocatedMoney));
}

function validPagination(page:Page['page']){
  if(!page||!Number.isSafeInteger(page.limit)||page.limit<1)return false;
  return page.nextCursor===null||typeof page.nextCursor==='string';
}

function validPage(page:Page) {
  if(!Array.isArray(page?.items)||!validPagination(page.page))return false;
  return Number.isSafeInteger(page.reviewCount)&&page.reviewCount>=0&&page.items.every(validAlert);
}

export function useReviewAlerts(api:LedgerApi,transactions:Transaction[]) {
  const [data,setData]=useState<Page>();
  const [phase,setPhase]=useState<'loading'|'ready'|'unavailable'>('loading');
  const sequence=useRef(0);
  const revision=JSON.stringify(transactions.map(row=>[row.id,row.annotationRevision]));
  const refresh=useRouteRevision(phase==='loading');
  const load=useCallback(async(cursor?:string|null)=>{
    const current=++sequence.current;
    setPhase('loading');
    try{
      const page=await api<Page>(cursor?path+'?cursor='+encodeURIComponent(cursor):path);
      if(current!==sequence.current)return;
      if(!validPage(page))throw Error('Invalid review page');
      setData(previous=>{
        if(!cursor||!previous)return page;
        const items=new Map([...previous.items,...page.items].map(item=>[item.eventId,item]));
        return {...page,items:[...items.values()]};
      });
      setPhase('ready');
      return page;
    }catch{
      if(current===sequence.current)setPhase('unavailable');
    }
  },[api]);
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
  return <li><button type="button" className="review-alert" onClick={open}>
    <CategoryTile category={{name:item.annotation?.category??reviewCopy(language,'alert')}}/>
    <span className="review-payment"><strong><bdi>{payment.merchant}</bdi></strong>
      <span className="review-number"><bdi>{payment.amount}</bdi></span>
      <small>{payment.date} · {payment.impact}</small></span>
    <ChevronRight size={18} aria-hidden="true"/>
  </button></li>;
}

function Evidence({item}:{item:Alert}){
  const {language}=useWebLanguage();
  const {formatMoney}=useWebFormats();
  const {signedAmount}=usePayment(item);
  const source=item.sourceEvidence;
  return <details className="review-originals">
    <summary>{reviewCopy(language,'technical')}</summary>
    <p>{reviewCopy(language,'source')} · <time>{source.notificationPostedAt}</time></p>
    <p>{reviewCopy(language,'captured')} · <time>{source.capturedAt}</time></p>
    {source.eventMoney&&<p>{reviewCopy(language,'source')} · {signedAmount(source.eventMoney)}</p>}
    <p>{[source.sourceProfileId,source.parserVersion,source.eventTimeBasis,source.bankReference].filter(Boolean).join(' · ')}</p>
    <p>{[item.eventId,item.eventType,item.state,reviewCopy(language,'revision')+' '+item.revision,...item.reasonCodes].join(' · ')}</p>
    {item.candidates.map(candidate=><p key={candidate.id}>{[candidate.id,candidate.statementTransactionId,candidate.candidateTransactionId,
      candidate.status,candidate.evidenceBasis,candidate.score+'%',candidate.relation,...candidate.reasonCodes].filter(Boolean).join(' · ')}</p>)}
    {item.links.map(link=><p key={link.id}>{link.relation} · {link.targetTransactionId??link.targetEventId}
      {link.allocatedMoney&&formatMoney(link.allocatedMoney.amountMinor,link.allocatedMoney.currency,{currencyDisplay:'code'})}</p>)}
    {item.provenance.map((entry,index)=><p key={index}>{entry.sourceKind} · {entry.sourceId} · {entry.basis} · {reviewCopy(language,'revision')} {entry.revision}</p>)}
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

function DecisionButtons({decision,linkable}:{decision:ReturnType<typeof useDecision>;linkable:boolean}){
  const {item,choice,choose,blocked}=decision;
  const {language}=useWebLanguage();
  const resolution=item.state==='needs_review';
  const option=(value:Choice)=><button type="button" aria-pressed={value===choice} disabled={blocked}
    onClick={()=>choose(value)}>{value===choice&&<Check aria-hidden="true" size={16}/>}{reviewCopy(language,value==='keep_separate'?'separate':value)}</button>;
  return <div className="review-options">
    {linkable&&option('link')}
    {resolution&&option('keep_separate')}
    {resolution&&option('ignore')}
  </div>;
}

function DecisionOptions({decision,original}:{decision:ReturnType<typeof useDecision>;original?:Alert}){
  const {item,choice,blocked,confirm}=decision;
  const {language}=useWebLanguage();
  const impact=impactFor(choice,item);
  const linkable=!!item.linkAction&&(linkImpact(item.linkAction.relation)!=='reverse'||!!original);
  return <>
    <DecisionButtons decision={decision} linkable={linkable}/>
    {original&&<OriginalPayment item={original}/>}
    {choice&&<>
      <p className="review-impact" role="status">{reviewCopy(language,impact)}</p>
      <button type="button" className="primary-button" disabled={blocked||(choice==='link'&&!linkable)} onClick={()=>void confirm()}>{reviewCopy(language,'confirm')}</button>
    </>}
  </>;
}

function reversalTarget(feed:Feed,item:Alert){
  const action=item.linkAction;
  if(!action||linkImpact(action.relation)!=='reverse')return;
  return feed.data?.items.find(row=>row.eventId===action.targetId&&row.transactionId===action.candidateTransactionId);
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
    {status!=='ready'&&!saving&&<div role="alert">{reviewCopy(language,status)}
      <button type="button" className="text-button" disabled={props.feed.phase==='loading'} onClick={()=>void refresh()}>{reviewCopy(language,'reload')}</button>
    </div>}
    {saving&&<p role="status">{t('Saving…')}</p>}
    <Evidence item={item}/>
    {props.openRecord&&<button type="button" className="text-button" disabled={saving} onClick={props.openRecord}>{reviewCopy(language,'record')}</button>}
    <button type="button" className="text-button" disabled={saving} onClick={props.close}>{t('Cancel')}</button>
  </PulseSheet>;
}

function FeedStatus({feed}:{feed:Feed}){
  const {language}=useWebLanguage();
  const {data,phase,load}=feed;
  if(phase==='loading')return <p role="status">{reviewCopy(language,'waiting')}</p>;
  if(phase==='unavailable')return <div role="alert">{reviewCopy(language,'unavailable')}
    <button type="button" className="text-button" onClick={()=>void load()}>{reviewCopy(language,'reload')}</button></div>;
  return data?.page.nextCursor?<button type="button" className="text-button" onClick={()=>void load(data.page.nextCursor)}>{reviewCopy(language,'more')}</button>:null;
}

export function ReviewAlerts({api,feed,onChanged,transactions,onOpen}:Actions&{transactions:Transaction[];onOpen(row:Transaction):void}){
  const [selected,setSelected]=useState<Alert>();
  const {language}=useWebLanguage();
  const items=feed.data?.items??[];
  const history=items.filter(item=>item.state!=='needs_review');
  const record=transactions.find(row=>row.id===selected?.transactionId);
  const rows=(list:Alert[])=><ul className="ledger-review-list">{list.map(item=><AlertRow key={item.eventId} item={item} open={()=>setSelected(item)}/>)}</ul>;
  return <>
    {rows(items.filter(item=>item.state==='needs_review'))}
    {history.length>0&&<><h3>{reviewCopy(language,'history')}</h3>{rows(history)}</>}
    <FeedStatus feed={feed}/>
    {selected&&<EvidenceSheet selected={selected} api={api} feed={feed} onChanged={onChanged} close={()=>setSelected(undefined)}
      openRecord={record?()=>{setSelected(undefined);onOpen(record);}:undefined}/>}
  </>;
}
