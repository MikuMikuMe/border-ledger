import {useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react';
import {MessageCircle} from 'lucide-react';
import {AskThread,type AskContext,type Turn} from '../../shared/ask-thread';
import {askCopy} from '../../shared/i18n/ask';
import type {EvidenceScope} from '../../shared/pulse-navigation';
import {readWebChart} from '../workspace-report-chart';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {CategoryTile} from './CategoryIcon';
import {PublicShop} from './PublicShop';
import {AskDiscovery} from './AskDiscovery';
import './ask-ledger.css';

type Props={api:LedgerApi;context:AskContext;onEvidence?:(scope:EvidenceScope)=>void};

function Payments({turn,thread,onEvidence}:{turn:Turn;thread:AskThread;onEvidence:Props['onEvidence']}){
  const {t,signed}=askCopy(useWebLanguage().language);
  const {answer}=turn;
  const all=[...answer.rows,...answer.previousRows];
  const restored=thread.returned?.index===thread.turns.indexOf(turn)?thread.returned.paymentId:null;
  const [count,setCount]=useState(()=>Math.max(6,all.findIndex(item=>item.id===restored)+1));
  const target=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{if(target.current){
    target.current.closest('details')!.open=true;
    target.current.focus();
  }},[]);
  if(!all.length)return null;
  return <details><summary>{t('rows')} · {all.length}</summary>
    {all.slice(0,count).map((row,i)=>{
      const selection=i<answer.rows.length?answer.scope:answer.comparison!.previousScope;
      return <button className="ask-payment" key={row.id} type="button" data-payment={row.id} disabled={!onEvidence} ref={restored===row.id?target:undefined}
        onClick={()=>{thread.remember(turn,row.id);onEvidence?.({selection,paymentId:row.id});}}>
        <CategoryTile category={{name:row.category}}/>
        <span>{row.merchant}<small>{row.date} · {row.category}{row.status==='provisional'?' · '+t('provisional'):''}</small></span>
        <strong>{signed(-row.spendingMinorUnits,row.currency)}</strong>
      </button>;
    })}
    {all.length>count&&<button type="button" onClick={()=>setCount(count+20)}>{t('more')}</button>}
  </details>;
}

function Answer({turn,thread,onEvidence}:{turn:Turn;thread:AskThread;onEvidence:Props['onEvidence']}){
  const {t,signed,amount,comparison,plan}=askCopy(useWebLanguage().language);
  const {answer,question,explanation}=turn;
  const {scenario,currency,total}=answer;
  if(answer.budget){
    const {basis,outcome}=plan(answer.budget,total,currency);
    return <article className="ask-plan">
      <h3>{question}</h3>
      <p>{basis} <strong>{outcome}</strong></p>
      <Payments turn={turn} thread={thread} onEvidence={onEvidence}/>
    </article>;
  }
  const changes=!scenario&&answer.comparison?.merchants;
  return <article>
    <h3>{question}</h3>
    <small>{scenario?t('scenario'):t('actual')}</small>
    <strong className="ask-total">{amount(total,currency)}</strong>
    <p className="ask-change">{comparison(answer)}</p>
    {changes&&changes.changes.map(item=><div className="ask-reason" key={item.name}>
      <span>{item.name} · {signed(item.deltaMinor,currency)}</span>
      <button type="button" disabled={thread.busy} onClick={()=>void thread.ask(t('exclude')+' '+item.name,item.name)}>{t('exclude')} {item.name}</button>
    </div>)}
    {changes&&changes.remainderMinor!==0&&<p>{t('other')} · {signed(changes.remainderMinor,currency)}</p>}
    {explanation&&<p>{t('ai')} · {explanation}</p>}
    <Payments turn={turn} thread={thread} onEvidence={onEvidence}/>
  </article>;
}

function useThread(api:LedgerApi,context:AskContext){
  const [,render]=useReducer(n=>n+1,0);
  const approvalScope=JSON.stringify([context.config,context.detailsAllowed]);
  const draft=useRef('');
  const thread=useMemo(()=>new AskThread(context,{
    budget:(month,mode,signal)=>api('/api/budget/view?month='+month+'&mode='+mode,{signal}),
    read:(selection,signal)=>readWebChart(path=>api(path,{signal}),selection),
    send:(body,signal)=>api('/api/analysis/pulse',{method:'POST',body:JSON.stringify(body),signal}),
  },render),[api,approvalScope]);
  useLayoutEffect(()=>{
    if(draft.current)thread.edit(draft.current);
    void thread.open();
    return ()=>{draft.current=thread.draft;thread.close();};
  },[thread]);
  return {thread,approvalScope};
}

function AskActions({thread,hasConfig}:{thread:AskThread;hasConfig:boolean}){
  const {t}=askCopy(useWebLanguage().language);
  const empty=!thread.draft.trim();
  if(thread.busy)return <div className="ask-actions"><button type="button" onClick={()=>thread.stop()}>{t('stop')}</button></div>;
  if(thread.review)return <div className="ask-actions">
    <button type="button" onClick={()=>void thread.confirm()}>{t('send')}</button>
    <button type="button" onClick={()=>thread.stop()}>{t('cancel')}</button>
  </div>;
  return <div className="ask-actions">
    <button type="button" disabled={empty} onClick={()=>void thread.ask()}>{t('ask')}</button>
    {hasConfig&&<button type="button" disabled={empty} onClick={()=>void thread.preview()}>{t('preview')}</button>}
  </div>;
}

function AskFields({thread,detailsAllowed}:{thread:AskThread;detailsAllowed:boolean}){
  const {t}=askCopy(useWebLanguage().language);
  return <div className="ask-fields">
    {(['merchantSummary','transactionDetails'] as const).map(field=><label key={field}>
      <input type="checkbox" checked={thread.fields[field]} disabled={thread.busy||!thread.saved[field]} onChange={()=>thread.toggle(field)}/>
      {t(field==='merchantSummary'?'summary':'details')}
    </label>)}
    {!detailsAllowed&&<small>{t('global')}</small>}
  </div>;
}

export function AskLedger({api,context,onEvidence}:Props){
  const {t,scope,details,suggestion}=askCopy(useWebLanguage().language);
  const prompt=suggestion(context.evidence);
  const {thread,approvalScope}=useThread(api,context);
  const {review,busy,status}=thread;
  return <section className="pulse-ask" aria-label={t('title')}>
    <h2><MessageCircle aria-hidden="true" size={22}/>{t('title')}</h2>
    <details className="ask-scope"><summary>{scope(context.evidence)}</summary>{details(context.evidence)}</details>
    {thread.turns.map((turn,index)=><Answer key={index+turn.question} turn={turn} thread={thread} onEvidence={onEvidence}/>)}
    {!thread.turns.length&&<button className="ask-suggestion" type="button" disabled={busy} onClick={()=>void thread.ask(prompt)}>{prompt}</button>}
    <label>{t('input')}<textarea rows={2} maxLength={2000} value={thread.draft} onChange={event=>thread.edit(event.target.value)}/></label>
    {context.config&&<AskFields thread={thread} detailsAllowed={context.detailsAllowed}/>}
    {review&&<div className="ask-disclosure">
      <strong>{review.model} · {review.endpoint}</strong><p>{t('charge')}</p><pre>{review.prompt}</pre>
    </div>}
    <AskActions thread={thread} hasConfig={Boolean(context.config)}/>
    <span role="status" className={status==='done'?'shell-sr':''}>{status&&t(status)}</span>
    <AskDiscovery model={thread.discoveries}/>
    <PublicShop api={api} owner={context.identity} approvalScope={approvalScope}/>
  </section>;
}
