import {useLayoutEffect,useReducer,useRef,useState} from 'react';
import {ChevronRight,ExternalLink} from 'lucide-react';
import {PublicShopSession} from '../../shared/public-shop-session';
import {regions,type PublicEvidence} from '../../shared/public-shop';
import {shopCopy} from '../../shared/i18n/public-shop';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {webPulsePreferences} from '../pulse-preferences';
import {createAiConsentStore,aiConsentMessage} from '../../shared/ai-consent';
import {openAiConfigurationRevision} from './PurchaseDescription';
import {PulseSheet} from './PulseControls';
import './public-shop.css';

type Props={api:LedgerApi;owner?:{userId:string;ledgerId:string};identityOnly?:boolean;approvalScope?:string};
type Labels=ReturnType<typeof shopCopy>;

function Finding({result,copy}:{result:PublicEvidence;copy:Labels}){
  const {title,host,checked,dates}=copy.finding(result);
  return <div className="public-finding">
    <strong tabIndex={-1}>{title}</strong>{dates&&<span>{dates}</span>}
    <a href={result.url} rel="noreferrer noopener" target="_blank">{host}<ExternalLink size={20} aria-hidden="true"/></a>
    <small>{checked}</small>
  </div>;
}

function PublicFields({session,copy}:{session:PublicShopSession;copy:Labels}){
  const {name,topic,region,offerConsent}=session.input;
  const {t}=copy;
  return <>
    {topic!=='identity'&&<div className="public-topics">
      {(['history','offers'] as const).map(item=><button type="button" key={item} aria-pressed={topic===item}
        onClick={()=>session.edit({topic:item})}>{t(item)}</button>)}
    </div>}
    <small>{t('help')}</small>
    <label>{t('name')}<input type="text" maxLength={80} autoComplete="off" value={name}
      onChange={event=>session.edit({name:event.target.value})}/></label>
    <label>{t('region')}<select value={region} onChange={event=>session.edit({region:event.target.value})}>
      <option value="" disabled>—</option>
      {regions.map(item=><option key={item} value={item}>{item}</option>)}
    </select></label>
    {topic==='offers'?<>
      <label className="public-opt"><input type="checkbox" checked={offerConsent}
        onChange={event=>session.edit({offerConsent:event.target.checked})}/>{t('consent')}</label>
      <small>{t('follow')}</small>
    </>:<small>{t(topic==='identity'?'corroborate':'learn')}</small>}
  </>;
}

function SearchAction({session,copy}:{session:PublicShopSession;copy:Labels}){
  const {t}=copy;
  const plan=session.review?.plan;
  if(session.busy)return <button type="button" className="public-stop" onClick={()=>session.stop()}>{t('stop')}</button>;
  return <>
    {plan&&<div className="public-finding">
      <strong tabIndex={-1}>{t('model')} · {plan.model}</strong>
      <span>{plan.endpoint}</span><span>{t('charge')}</span>
      <details><summary>{t('exact')}</summary><pre>{plan.prompt}</pre></details>
    </div>}
    {!session.result&&<button key={plan?'send':'review'} type="button" className="public-primary" disabled={!session.ready}
      onClick={()=>void session.submit()}>{t(plan?'send':'review')}</button>}
    {plan&&<button type="button" onClick={()=>session.stop()}>{t('cancel')}</button>}
  </>;
}

function useShopFocus(){
  const root=useRef<HTMLDivElement>(null);
  const previous=useRef<Element|null>(null);
  const [,update]=useReducer(n=>n+1,0);
  function render(){
    const active=document.activeElement;
    previous.current=root.current?.contains(active)?active:null;
    update();
  }
  useLayoutEffect(()=>{
    const opener=previous.current;
    previous.current=null;
    if(!opener||opener.isConnected)return;
    if(document.activeElement!==document.body)return;
    // The disclosure precedes approval so a repeated Enter cannot confirm a search.
    const next=root.current?.querySelector<HTMLElement>('.public-finding strong, .public-stop, .public-primary:enabled');
    (next??root.current?.querySelector<HTMLButtonElement>('.public-toggle'))?.focus();
  });
  return {root,render};
}

export function PublicShop({api,owner,identityOnly,approvalScope}:Props){
  const {root,render}=useShopFocus();
  const {t,language}=useWebLanguage();
  const [open,setOpen]=useState(false);
  const toggle=useRef<HTMLButtonElement>(null);
  const [session]=useState(()=>{const created=new PublicShopSession((request,signal)=>api('/api/analysis/pulse',{
    method:'POST',body:JSON.stringify(request),signal,
  }),render,owner,identityOnly);const preferences=webPulsePreferences(api);created.setConsent({
    store:createAiConsentStore(preferences),
    read:()=>preferences.read(),
    revision:()=>openAiConfigurationRevision(api),
    prompt:async question=>window.confirm(`${question.title}\n\n${question.message}`),
    labels:{title:t('Allow AI?'),message:aiConsentMessage('openai',language),allow:t('Allow'),cancel:t('Cancel')},
  });return created;});
  useLayoutEffect(()=>{
    if(approvalScope)session.edit({});
    return ()=>session.dispose();
  },[session,approvalScope]);
  const copy=shopCopy(useWebLanguage().language,session);
  function closeSheet(){
    session.stop();
    setOpen(false);
  }
  return <div ref={root} className="public-shop">
    <button type="button" className="public-toggle" aria-label={copy.launch} aria-haspopup="dialog" ref={toggle}
      onClick={()=>setOpen(true)}>{copy.launch}<ChevronRight size={20} aria-hidden="true"/></button>
    {open&&<PulseSheet label={copy.launch} onClose={closeSheet}>
      <div className="public-shop-sheet">
        <PublicFields session={session} copy={copy}/>
        <SearchAction session={session} copy={copy}/>
        <div role="status">{copy.message}{session.result&&<Finding result={session.result} copy={copy}/>}</div>
      </div>
    </PulseSheet>}
  </div>;
}
