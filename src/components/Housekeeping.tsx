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

type BrowseRow={key?:string;label:string;meta?:string;metaValue?:string;checked?:boolean;note?:string;run():unknown;longPress?:()=>void};

type LongPressHandlers={onPointerDown(event:React.PointerEvent):void};
function useLongPress(longPress?:()=>void):LongPressHandlers{
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const clear=()=>clearTimeout(timer.current);
  const start=(event:React.PointerEvent)=>{
    if(!longPress)return;
    clear();
    timer.current=setTimeout(()=>{longPress();},450);
    event.currentTarget.addEventListener('pointerup',clear,{once:true});
    event.currentTarget.addEventListener('pointercancel',clear,{once:true});
    event.currentTarget.addEventListener('pointerleave',clear,{once:true});
  };
  return {onPointerDown:start};
}
function isSelecting(row:BrowseRow){ return row.checked!==undefined; }
function spaceSelectsRow(event:React.KeyboardEvent,row:BrowseRow,selecting:boolean){
  return event.key===' '&&Boolean(row.longPress)&&!selecting;
}
function rowAriaLabel(row:BrowseRow){ return row.label; }
function rowAriaDescription(row:BrowseRow){ return row.metaValue??row.meta; }
function BrowseRowMain({row,selecting}:{row:BrowseRow;selecting:boolean}){
  return <span className="review-suggestion-main">
    <strong><bdi>{row.label}</bdi></strong>
    {row.meta&&<small>{row.meta}</small>}
    {row.note&&<small className="review-note">{row.note}</small>}
  </span>;
}
function SelectingCheckbox({row,selecting}:{row:BrowseRow;selecting:boolean}){
  if(!selecting)return null;
  return <input type="checkbox" checked={!!row.checked} readOnly aria-hidden="true" tabIndex={-1}/>;
}
function BrowseRowButton({row}:{row:BrowseRow}){
  const selecting=isSelecting(row);
  const {onPointerDown}=useLongPress(row.longPress);
  const spaceToSelect=(event:React.KeyboardEvent)=>{
    if(!spaceSelectsRow(event,row,selecting))return;
    event.preventDefault();row.longPress!();
  };
  return <button type="button" className="pulse-row review-suggestion"
    aria-selected={selecting?row.checked:undefined} aria-label={rowAriaLabel(row)} title={rowAriaDescription(row)}
    onClick={row.run} onContextMenu={event=>{event.preventDefault();row.longPress?.();}}
    onKeyDown={spaceToSelect}
    onPointerDown={onPointerDown}>
    <SelectingCheckbox row={row} selecting={selecting}/>
    <BrowseRowMain row={row} selecting={selecting}/>
    {!selecting&&<ChevronRight size={20} aria-hidden="true"/>}
  </button>;
}

function BrowseRows({panel}:{panel:Panel}){
  const rows=panel.options as BrowseRow[];
  if(!rows.length)return null;
  return <div className="review-browse" role="listbox" aria-multiselectable="true">
    {rows.map(row=><BrowseRowButton key={row.key??row.label} row={row}/>)}
  </div>;
}

function SelectionBar({panel}:{panel:Panel}){
  const bar=panel.bar??[];
  if(!bar.length)return null;
  return <div className="review-selection-bar" role="toolbar" aria-label={panel.t('selectTogether')}>
    {bar.map((item,index)=><button type="button" key={item.label} className={item.primary?'primary-button':'text-button'}
      aria-label={index===0&&item.label===panel.t('select')?panel.t('selectTogether'):undefined}
      disabled={item.disabled} onClick={item.run}>{item.label}</button>)}
  </div>;
}

function ManyLines({panel}:{panel:Panel}){
  const lines=panel.lines??[];
  if(!lines.length)return null;
  return <div className="review-many">
    {lines.map(line=><div key={line.proposalId} className="review-many-line">
      <span className="review-many-main">
        <strong><bdi>{line.shop}</bdi></strong>
        <small>{line.detail}</small>
      </span>
      <button type="button" className="text-button" onClick={line.remove}>{panel.t('remove')}</button>

    </div>)}
  </div>;
}

function SavedBar({panel}:{panel:Panel}){
  const saved=panel.saved;
  if(!saved)return null;
  return <div className="review-saved" role="status">
    <span>{saved.text}</span>
    {saved.options.map(item=><button type="button" key={item.label} className={item.primary?'primary-button':'text-button'}
      disabled={item.disabled} onClick={item.run}>{item.label}</button>)}
  </div>;
}

function isBrowsePanel(panel:Panel){
  return panel.options.some(item=>Object.hasOwn(item,'meta')||Object.hasOwn(item,'metaValue'));
}
function PagedOptionButtons({panel,limit}:{panel:Panel;limit:number}){
  return <>{panel.options.slice(0,limit).map(option=><button type="button" key={option.key??option.label}
    className={option.primary?'primary-button':option.key?'pulse-row':'text-button'} disabled={option.disabled} onClick={option.run}>
    {option.label}{option.key&&<ChevronRight size={20} aria-hidden="true"/>}
  </button>)}</>;
}
function Actions({panel,session}:{panel:Panel;session:HousekeepingSession}){
  const [limit,setLimit]=useState(20);
  const isBrowse=isBrowsePanel(panel);
  return <>
    {isBrowse&&<BrowseRows panel={panel}/>}
    {!isBrowse&&<PagedOptionButtons panel={panel} limit={limit}/>}
    {!isBrowse&&limit<panel.options.length&&<button type="button" className="text-button" onClick={()=>setLimit(limit+20)}>{panel.t('more')}</button>}
    <SelectionBar panel={panel}/>
  </>;
}

function ReviewBody({panel,api,session}:{panel:Panel;api:LedgerApi;session:HousekeepingSession}){
  const focus=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    focus.current?.focus({preventScroll:true});
    focus.current?.closest('dialog')?.scrollTo?.(0,0);
  },[panel.detail?.impact.length,panel.status]);
  return <div ref={focus} tabIndex={-1} className="housekeeping">
    {panel.status&&<div role="alert">{panel.status}</div>}
    {panel.notice&&<p role="status">{panel.notice}</p>}
    {panel.detail&&<Evidence detail={panel.detail} api={api}/>}
    <ManyLines panel={panel}/>
    <SavedBar panel={panel}/>
    <Actions panel={panel} session={session}/>
  </div>;
}

type HousekeepingProps={api:LedgerApi;onChanged():Promise<void>;autoOpen?:boolean;openSignal?:number};

function useOpenSignal(session:HousekeepingSession,autoOpen:boolean,openSignal:number){
  const opened=useRef(0);
  useEffect(()=>{
    if(!autoOpen&&!openSignal)return;
    if(openSignal===opened.current)return;
    opened.current=openSignal;
    void session.load('list');
  },[autoOpen,openSignal,session]);
}

function LaunchButtons({panel}:{panel:Panel}){
  return <>{panel.launch.map(item=><button type="button" className="review-alert" key={item.label} onClick={item.run}>
    <strong>{item.label}</strong><ChevronRight size={20} aria-hidden="true"/>
  </button>)}</>;
}

export function Housekeeping({api,onChanged,autoOpen=false,openSignal=0}:HousekeepingProps){
  const {language}=useWebLanguage();
  const [,render]=useReducer(n=>n+1,0);
  const session=useMemo(()=>new HousekeepingSession((request,signal)=>api('/api/analysis/pulse',{
    method:'POST',body:JSON.stringify(request),signal,
  }),render),[api]);
  useEffect(()=>()=>session.dispose(),[session]);
  useOpenSignal(session,autoOpen,openSignal);
  const panel=reviewPanel(session,language,onChanged);
  const closeSheet=()=>{
    if(session.back())return;
    session.close();
  };
  return <>
    <LaunchButtons panel={panel}/>
    {!session.page&&<p role="status">{panel.status}</p>}
    {!session.page&&panel.saved&&<SavedBar panel={panel}/>}
    {session.page&&<PulseSheet label={panel.label} onClose={closeSheet}>
      <ReviewBody panel={panel} api={api} session={session}/>
      <button type="button" className="text-button" disabled={session.busy&&!!session.preview} onClick={closeSheet}>{panel.t('close')}</button>
    </PulseSheet>}
  </>;
}
