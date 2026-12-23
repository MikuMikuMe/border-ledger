import {Fragment,useId,useLayoutEffect,useMemo,useReducer,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ArrowUp,ArrowUpRight,CalendarDays,ChevronDown,LockKeyhole,SlidersHorizontal,Square} from 'lucide-react';
import {AskThread,type AskContext,type Turn} from '../../shared/ask-thread';
import {providerNames} from '../../shared/pulse-settings-editor';
import {askCopy} from '../../shared/i18n/ask';
import {answerPayments} from '../../shared/pulse-ask';
import {evidenceAmount} from '../../shared/spending-series';
import type {EvidenceScope} from '../../shared/pulse-navigation';
import {readWebChart} from '../workspace-report-chart';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {CategoryTile} from './CategoryIcon';
import {PublicShop} from './PublicShop';
import type {AskPeriod} from '../../shared/ask-periods';
import {AskDiscovery,DiscoveryChoices,InviteCard} from './AskDiscovery';
import './pulse-controls.css';
import './ask-ledger.css';

type Props={api:LedgerApi;context:AskContext;onEvidence?:(scope:EvidenceScope)=>void;periods?:AskPeriod[];children?:ReactNode};
type AnswerProps={turn:Turn;thread:AskThread;onEvidence:Props['onEvidence']};

function useAskCopy(){
  return askCopy(useWebLanguage().language);
}

function PaymentDetails({row}:{row:Turn['answer']['rows'][number]}){
  const {t,signed,day}=useAskCopy();
  return <>
    <CategoryTile category={{name:row.category}}/>
    <span>{row.merchant}<small>{day(row.date)} · {row.category}{row.status==='provisional'?' · '+t('provisional'):''}</small></span>
    <strong>{signed(-row.spendingMinorUnits,row.currency)}</strong>
  </>;
}

function usePaymentDisclosure(thread:AskThread,turn:Turn,all:Turn['answer']['rows']){
  const restored=thread.returned?.index===thread.turns.indexOf(turn)?thread.returned.paymentId:null;
  const [count,setCount]=useState(()=>Math.max(6,all.findIndex(item=>item.id===restored)+1));
  const target=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{if(target.current){
    target.current.closest('details')!.open=true;
    target.current.focus();
  }},[]);
  return {restored,count,setCount,target};
}

const isPuzzle=({focus}:Turn['answer'])=>focus?.kind==='sum'||focus?.kind==='busiest';

function Payments({turn,thread,onEvidence}:AnswerProps){
  const {t,period}=useAskCopy();
  const {answer}=turn;
  const items=answerPayments(answer),all=items.map(item=>item.row);
  const {restored,count,setCount,target}=usePaymentDisclosure(thread,turn,all);
  if(!all.length)return null;
  return <>
    <details className="ask-payments" open={answer.focus?true:undefined}><summary>{t('rows')} · {all.length}</summary>
      {items.slice(0,count).map(({row,scope,heading})=><Fragment key={row.id}>
        {heading&&<h5 className="ask-period-heading">{period(scope)}</h5>}
        <button className="ask-payment" type="button" data-payment={row.id} disabled={!onEvidence} ref={restored===row.id?target:undefined}
          onClick={()=>{thread.remember(turn,row.id);onEvidence?.({selection:scope,paymentId:row.id});}}>
          <PaymentDetails row={row}/>
        </button>
      </Fragment>)}
      {all.length>count&&<button type="button" onClick={()=>setCount(count+20)}>{t('more')}</button>}
    </details>
    {isPuzzle(answer)&&<button type="button" className="ask-link" disabled={thread.busy} onClick={()=>void thread.ask(t('highest'))}>{t('categories')}<ArrowUpRight aria-hidden="true" size={18}/></button>}
  </>;
}

function MerchantChanges({answer,thread}:{answer:Turn['answer'];thread:AskThread}){
  const {t,signed}=useAskCopy();
  const {currency,comparison}=answer;
  const changes=comparison?.merchants;
  if(!changes)return null;
  return <>
    {changes.changes.map(item=><div className="ask-reason" key={item.name}>
      <span>{item.name} · {signed(item.deltaMinor,currency)}</span>
      <button type="button" disabled={thread.busy} onClick={()=>void thread.ask(t('exclude')+' '+item.name,item.name)}>{t('exclude')} {item.name}</button>
    </div>)}
    {changes.remainderMinor!==0&&<p>{t('other')} · {signed(changes.remainderMinor,currency)}</p>}
  </>;
}

function Ranking({answer}:{answer:Turn['answer']}){
  const {amount}=useAskCopy(),top=answer.focus!.ranking!;
  return <ol className="ask-ranking">{top.map(item=><li key={item.name}>
    <span>{item.name}</span><strong>{amount(item.amount,answer.currency)}</strong>
    <i aria-hidden="true" style={{inlineSize:Math.max(2,100*Math.max(0,item.amount)/top[0].amount)+'%'}}/>
  </li>)}</ol>;
}

function SpendingFigure({answer}:{answer:Turn['answer']}){
  const {amount,comparison}=useAskCopy();
  if(answer.focus?.ranking)return <Ranking answer={answer}/>;
  return <><strong className="ask-total">{amount(answer.total,answer.currency)}</strong><p className="ask-change">{comparison(answer)}</p></>;
}

function SpendingAnswer({answer,thread}:{answer:Turn['answer'];thread:AskThread}){
  const {t,answered,headline}=useAskCopy();
  const {scenario,focus}=answer,line=headline(answer);
  return <>
    <small>{answered(thread.context.evidence,answer)} · {scenario?t('scenario')+' · '+t('exclude')+' '+scenario:t('actual')}</small>
    {line&&<h4>{line}</h4>}
    <SpendingFigure answer={answer}/>
    {!scenario&&!focus&&<MerchantChanges answer={answer} thread={thread}/>}
  </>;
}

function PuzzleAnswer({answer}:{answer:Turn['answer']}){
  const {headline,puzzleLine}=useAskCopy();
  const [a,b,c]=answer.rows.map(row=>evidenceAmount(row)??0);
  return <>
    <h4>{headline(answer)}</h4>
    {answer.focus!.kind==='sum'&&<div className="ask-bars" aria-hidden="true"><div><i style={{flex:a}}/><i style={{flex:b}}/></div><div><i style={{flex:c}}/></div></div>}
    <p>{puzzleLine(answer)}</p>
  </>;
}

function AnswerBody({turn,thread}:Omit<AnswerProps,'onEvidence'>){
  const {plan}=useAskCopy(),{answer}=turn;
  if(answer.budget){
    const {basis,outcome}=plan(answer.budget,answer.total,answer.currency);
    return <p>{basis} <strong className="ask-outcome">{outcome}</strong></p>;
  }
  return isPuzzle(answer)?<PuzzleAnswer answer={answer}/>:<SpendingAnswer answer={answer} thread={thread}/>;
}

function MemoryCard({turn,thread}:Omit<AnswerProps,'onEvidence'>){
  const {t}=useAskCopy(),text=turn.reply?.remember;
  if(!text||turn.memory==='declined')return null;
  if(turn.memory==='saved')return <small role="status">{t('rememberSaved')}</small>;
  const locked=thread.busy||turn.memory==='saving';
  return <div className="ask-card">
    <small>{t('remember')}</small><strong>{text}</strong>
    {turn.memory==='failed'&&<p role="alert">{t('rememberFailed')}</p>}
    <div className="ask-actions">
      <button type="button" disabled={locked} onClick={()=>void thread.keep(turn,true)}>{t('rememberYes')}</button>
      <button type="button" disabled={locked} onClick={()=>void thread.keep(turn,false)}>{t('rememberNo')}</button>
    </div>
  </div>;
}

function SearchCard({turn,thread}:Omit<AnswerProps,'onEvidence'>){
  const {t}=useAskCopy(),words=turn.reply?.search;
  if(!words||turn.searched)return null;
  if(thread.turns.at(-1)!==turn)return null;
  return <div className="ask-card">
    <small>{t('searchAsk')}</small><strong>{words}</strong><small>{t('searchNote')}</small>
    <div className="ask-actions"><button type="button" disabled={thread.sharingLocked} onClick={()=>void thread.search(turn)}>{t('searchYes')}</button></div>
  </div>;
}

function ReplyNotes({reply}:{reply:NonNullable<Turn['reply']>}){
  const {t,looked}=useAskCopy(),steps=looked(reply);
  return <>
    {reply.unchecked.length>0&&<p className="ask-unchecked">{t('unchecked').replace('{}',reply.unchecked.join(', '))}</p>}
    {steps&&<small>{steps}</small>}
    {reply.sources.length>0&&<ul className="ask-sources" aria-label={t('sources')}>{reply.sources.map(item=><li key={item.url}>
      <a href={item.url} target="_blank" rel="noopener noreferrer nofollow">{item.title}</a> <small>{new URL(item.url).hostname}</small></li>)}</ul>}
  </>;
}

function NextQuestions({thread,questions}:{thread:AskThread;questions:string[]}){
  if(!questions.length)return null;
  return <div className="ask-next">{questions.map(question=><button type="button" key={question} disabled={thread.sharingLocked} onClick={()=>void thread.follow(question)}>{question}</button>)}</div>;
}

// The person's question gets a person's answer first. The ledger's own figures stay one click away.
function SpokenAnswer(props:AnswerProps){
  const {turn,thread}=props,reply=turn.reply;
  const {t}=useAskCopy();
  return <>
    <p className="ask-spoken">{turn.explanation}</p>
    {reply&&<ReplyNotes reply={reply}/>}
    <SearchCard turn={turn} thread={thread}/>
    <MemoryCard turn={turn} thread={thread}/>
    <details className="ask-numbers"><summary>{t('numbers')}</summary><AnswerBody turn={turn} thread={thread}/><Payments {...props}/></details>
    {reply&&thread.turns.at(-1)===turn&&<NextQuestions thread={thread} questions={reply.next}/>}
  </>;
}

function LedgerAnswer(props:AnswerProps&{last:boolean}){
  const {turn,thread,last}=props;
  const {t,limit}=useAskCopy();
  const note=limit(turn,thread.context.evidence);
  return <>
    {note&&<p>{note}</p>}
    <AnswerBody turn={turn} thread={thread}/>
    <Payments {...props}/>
    {last&&thread.context.config&&!turn.answer.budget&&<button type="button" className="ask-link" disabled={thread.sharingLocked} onClick={()=>void thread.explain(turn.question)}>{t('explain')}<ArrowUpRight aria-hidden="true" size={18}/></button>}
  </>;
}

function Answer(props:AnswerProps){
  const {turn,thread}=props;
  const last=thread.turns.at(-1)===turn;
  const top=useRef<HTMLElement>(null);
  // Bring a new question to the top, with its answer below it.
  useLayoutEffect(()=>{if(last&&!thread.returned)top.current?.scrollIntoView?.({block:'start'});},[]);
  return <article ref={top}>
    <h3 className="ask-question">{turn.question}</h3>
    {turn.explanation?<SpokenAnswer {...props}/>:<LedgerAnswer {...props} last={last}/>}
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
    const recheck=()=>{if(document.visibilityState==='visible')void thread.recheck();};
    window.addEventListener('focus',recheck);
    document.addEventListener('visibilitychange',recheck);
    return ()=>{
      window.removeEventListener('focus',recheck);
      document.removeEventListener('visibilitychange',recheck);
      thread.close();draft.current=thread.draft;
    };
  },[thread]);
  return {thread,approvalScope};
}

const sharingFields=[
  {field:'merchantSummary',labelKey:'summary',helpKey:'summaryHelp',grant:'shareMerchant'},
  {field:'transactionDetails',labelKey:'details',helpKey:'detailsHelp',grant:'shareDetails'},
] as const;

function AskFields({thread,detailsAllowed}:{thread:AskThread;detailsAllowed:boolean}){
  const {t}=useAskCopy();
  return <div className="ask-fields">
    {sharingFields.map(({field,labelKey,helpKey})=><label key={field}>
      <input type="checkbox" role="switch" className="pulse-switch" checked={thread.fields[field]} disabled={thread.sharingLocked} onChange={()=>thread.toggle(field)}/>
      <span>{t(labelKey)}<small>{t(helpKey)}</small></span>
    </label>)}
    {thread.context.evidence.budgetMode&&<label>
      <input type="checkbox" role="switch" className="pulse-switch" checked={thread.shareBudget} disabled={!thread.draft.trim()||thread.sharingLocked} onChange={()=>thread.toggleBudget()}/>
      {t('shareBudget')}
    </label>}
    {!detailsAllowed&&<small>{t('global')}</small>}
  </div>;
}

function SharingGrant({thread}:{thread:AskThread}){
  const {t}=useAskCopy();
  const pending=thread.sharingReview;
  if(!pending)return null;
  const name=providerNames[pending.disclosure.provider];
  const grants=sharingFields.filter(({field})=>pending.disclosure[field]);
  return <div className="ask-disclosure ask-sharing-grant">
    <strong>{t('shareGrant')} · {name}</strong>
    {grants.map(({field,grant})=><p key={field}>{t(grant).replace('{provider}',name)}</p>)}
    <div className="ask-actions">
      <button type="button" disabled={thread.busy} onClick={()=>thread.confirmSharing()}>{t('confirm')}</button>
      <button type="button" disabled={thread.busy} onClick={()=>thread.cancelSharing()}>{t('cancel')}</button>
    </div>
  </div>;
}

function ThreadStatus({thread}:{thread:AskThread}){
  const {t,unanswered}=useAskCopy();
  const {status,notice}=thread;
  if(status==='provider'&&notice)return <p className="ask-provider-error" role="alert">
    {t(notice)} {t('unknown')}
  </p>;
  if(status==='waiting')return <p role="status" className="ask-thinking">{t('thinking')}</p>;
  if(status==='unanswered')return <div><p role="status">{unanswered(thread.context)}</p>
    {thread.context.config&&thread.canPreview&&<button type="button" className="ask-link" onClick={()=>void thread.preview()}>{t('preview')}<ArrowUpRight aria-hidden="true" size={18}/></button>}</div>;
  return <span role="status" className={status==='done'?'shell-sr':''}>{status&&t(status)}</span>;
}

function RequestReview({thread,review}:{thread:AskThread;review:NonNullable<AskThread['review']>}){
  const {t,outgoing}=useAskCopy();
  const top=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{top.current?.scrollIntoView?.({block:'start'});},[]);
  return <article ref={top}>
    <h3 className="ask-question">{thread.draft}</h3>
    <div className="ask-card ask-disclosure">
      <p>{outgoing(providerNames[review.change.provider],review.prompt)}</p>
      <small>{t('charge')}</small>
      <details><summary>{t('exact')}</summary><small>{review.model} · {review.endpoint}</small><pre>{review.prompt}</pre></details>
      <div className="ask-actions">
        <button type="button" onClick={()=>void thread.confirm()}>{t('send')}</button>
        <button type="button" onClick={()=>thread.stop()}>{t('cancel')}</button>
      </div>
    </div>
  </article>;
}

function PeriodSelect({label,periods,disabled}:{label:string;periods:AskPeriod[];disabled:boolean}){
  const {t}=useAskCopy();
  const selected=periods.find(item=>item.selected);
  return <select aria-label={t('period')} disabled={disabled} value={selected?.key??''}
    onChange={event=>periods.find(item=>item.key===event.target.value)?.onSelect()}>
    {!selected&&<option value="">{label}</option>}
    {periods.map(item=><option key={item.key} value={item.key}>{item.selected?label:t(item.label)}</option>)}
  </select>;
}

function PeriodChoice({thread,periods}:{thread:AskThread;periods?:AskPeriod[]}){
  const {scope}=useAskCopy(),label=scope(thread.context.evidence);
  if(!periods)return <span className="ask-period"><CalendarDays aria-hidden="true" size={18}/>{label}</span>;
  return <label className="ask-period"><CalendarDays aria-hidden="true" size={18}/><PeriodSelect label={label} periods={periods} disabled={thread.busy}/><ChevronDown aria-hidden="true" size={16}/></label>;
}

function ScopeRow({thread,periods}:{thread:AskThread;periods?:AskPeriod[]}){
  const {t,details,included}=useAskCopy();
  const {evidence,config,detailsAllowed}=thread.context;
  const [fields,setFields]=useState(false),open=fields||Boolean(thread.sharingReview);
  const id=useId();
  return <div className="ask-scope">
    <div>
      <PeriodChoice thread={thread} periods={periods}/>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>setFields(!open)}><SlidersHorizontal aria-hidden="true" size={18}/>{t(open?'hideFields':'fields')}</button>
    </div>
    <div id={id} hidden={!open} className="ask-panel">
      <div>{config&&<small>{included(evidence,thread.fields)}</small>}<small>{details(evidence)}</small></div>
      {config?<><AskFields thread={thread} detailsAllowed={detailsAllowed}/><SharingGrant thread={thread}/></>:<small>{t('onDevice')}</small>}
      {thread.discoveries&&<DiscoveryChoices model={thread.discoveries}/>}
    </div>
  </div>;
}

function PuzzleCard({thread}:{thread:AskThread}){
  const {t}=useAskCopy(),puzzle=thread.discoveries?.puzzle;
  if(!puzzle)return null;
  const question=t(puzzle.kind==='sum'?'sumCard':'busiestCard');
  return <InviteCard title={question} note={t('puzzleNote')} disabled={thread.busy} onClick={()=>void thread.solve(question)}/>;
}

function Welcome({thread}:{thread:AskThread}){
  const {starters,welcome}=useAskCopy(),{evidence}=thread.context;
  return <div className="ask-welcome">
    <h3>{welcome(evidence)}</h3>
    <PuzzleCard thread={thread}/>
    <ul>{starters(evidence).map(question=><li key={question}><button type="button" disabled={thread.busy} onClick={()=>void thread.ask(question)}><span>{question}</span><ArrowUpRight aria-hidden="true" size={18}/></button></li>)}</ul>
  </div>;
}

function useGrowingField(draft:string){
  const input=useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(()=>{const field=input.current;if(field){field.style.blockSize='auto';field.style.blockSize=Math.min(field.scrollHeight,160)+'px';}},[draft]);
  return input;
}

function pressedSend(event:KeyboardEvent){
  if(event.key!=='Enter'||event.shiftKey)return false;
  return !event.nativeEvent.isComposing;
}

function Composer({thread}:{thread:AskThread}){
  const {t}=useAskCopy(),{busy,draft}=thread;
  const input=useGrowingField(draft);
  const ready=busy||Boolean(draft.trim())&&!thread.review&&!thread.sharingReview;
  const act=()=>{if(!ready)return;if(busy)thread.stop();else void thread.send();};
  const pressed=(event:KeyboardEvent)=>{
    if(!pressedSend(event))return;
    event.preventDefault();
    if(!busy)act();
  };
  return <div className="ask-foot">
    <ThreadStatus thread={thread}/>
    <form className="ask-composer" onSubmit={event=>{event.preventDefault();act();}}>
      <textarea ref={input} rows={1} maxLength={2000} aria-label={t('composer')} placeholder={t('composer')} enterKeyHint="send" value={draft} onChange={event=>thread.edit(event.target.value)}
        onKeyDown={pressed}/>
      <button type="submit" disabled={!ready} aria-label={t(busy?'stop':'sendQuestion')}>{busy?<Square aria-hidden="true" size={20}/>:<ArrowUp aria-hidden="true" size={23}/>}</button>
    </form>
    <p><LockKeyhole aria-hidden="true" size={15}/>{t(thread.context.config?'reviewFirst':'onDevice')}</p>
  </div>;
}

export function AskLedger({api,context,onEvidence,periods,children}:Props){
  const {t}=useAskCopy();
  const {thread,approvalScope}=useThread(api,context);
  const {review,outgoing,turns}=thread;
  return <section className="pulse-ask" aria-label={t('title')}>
    <ScopeRow thread={thread} periods={periods}/>
    <div className="ask-story">
      {!turns.length&&!review&&!outgoing&&<Welcome thread={thread}/>}
      {turns.map((turn,index)=><Answer key={index+turn.question} turn={turn} thread={thread} onEvidence={onEvidence}/>)}
      {review&&<RequestReview thread={thread} review={review}/>}
      {outgoing&&<article><h3 className="ask-question">{outgoing}</h3></article>}
      <AskDiscovery model={thread.discoveries}/>
      {turns.length>0&&<PuzzleCard thread={thread}/>}
    </div>
    <Composer thread={thread}/>
    <div className="ask-tools"><PublicShop api={api} owner={context.identity} approvalScope={approvalScope}/>{children}</div>
  </section>;
}
