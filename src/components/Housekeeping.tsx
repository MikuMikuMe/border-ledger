import {useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {HousekeepingSession} from '../../shared/housekeeping-session';
import {reviewPanel} from '../../shared/i18n/housekeeping';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {CategoryTile} from './CategoryIcon';
import {PublicShop} from './PublicShop';
import {PulseSheet} from './PulseControls';
import './housekeeping.css';

type Panel=ReturnType<typeof reviewPanel>;
type Detail=NonNullable<Panel['detail']>;

function Payments({detail}:{detail:Detail}){
  return <div className="review-comparison">
    <h3>{detail.count}</h3>
    {detail.rows.map(row=><label key={row.id} className="review-payment">
      {row.checked!==undefined?<input type="checkbox" checked={row.checked} onChange={row.toggle}/>:<CategoryTile category={{name:row.category}}/>}
      <strong><bdi>{row.name}</bdi></strong><bdi className="review-number">{row.amount}</bdi>
      <small>{row.detail}</small>
    </label>)}
  </div>;
}

function Evidence({detail,api}:{detail:Detail;api:LedgerApi}){
  return <>
    <p>{detail.reason}</p>
    {detail.spelling.map(option=><label key={option.label}>
      <input type="radio" name="spelling" checked={option.checked} onChange={option.run}/>{option.label}
    </label>)}
    <Payments detail={detail}/>
    {detail.spelling.length>0&&<PublicShop api={api} identityOnly/>}
    {detail.impact.length>0&&<div className="review-impact">{detail.impact.map(line=><div key={line}>{line}</div>)}</div>}
  </>;
}

function Actions({panel}:{panel:Panel}){
  const [limit,setLimit]=useState(20);
  return <>
    {panel.options.slice(0,limit).map(option=><button type="button" key={option.key??option.label}
      className={option.primary?'primary-button':option.key?'pulse-row':'text-button'} disabled={option.disabled} onClick={option.run}>
      {option.label}{option.key&&<ChevronRight size={20} aria-hidden="true"/>}
    </button>)}
    {limit<panel.options.length&&<button type="button" className="text-button" onClick={()=>setLimit(limit+20)}>{panel.t('more')}</button>}
  </>;
}

function ReviewBody({panel,api}:{panel:Panel;api:LedgerApi}){
  const focus=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    focus.current?.focus({preventScroll:true});
    focus.current?.closest('dialog')?.scrollTo?.(0,0);
  },[panel.detail?.impact.length,panel.status]);
  return <div ref={focus} tabIndex={-1} className="housekeeping">
    {panel.status&&<div role="alert">{panel.status}</div>}
    {panel.notice&&<p role="status">{panel.notice}</p>}
    {panel.detail&&<Evidence detail={panel.detail} api={api}/>}
    <Actions panel={panel}/>
  </div>;
}

export function Housekeeping({api,onChanged}:{api:LedgerApi;onChanged():Promise<void>}){
  const {language}=useWebLanguage();
  const [,render]=useReducer(n=>n+1,0);
  const session=useMemo(()=>new HousekeepingSession((request,signal)=>api('/api/analysis/pulse',{
    method:'POST',body:JSON.stringify(request),signal,
  }),render),[api]);
  useEffect(()=>()=>session.dispose(),[session]);
  const panel=reviewPanel(session,language,onChanged);
  return <>
    {panel.launch.map(item=><button type="button" className="review-alert" key={item.label} onClick={item.run}>
      <strong>{item.label}</strong><ChevronRight size={20} aria-hidden="true"/>
    </button>)}
    {!session.page&&<p role="status">{panel.status}</p>}
    {session.page&&<PulseSheet label={panel.label} onClose={()=>session.close()}>
      <ReviewBody panel={panel} api={api}/>
      <button type="button" className="text-button" disabled={session.busy&&!!session.preview} onClick={()=>session.close()}>{panel.t('close')}</button>
    </PulseSheet>}
  </>;
}
