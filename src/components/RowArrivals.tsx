import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {newPaymentsAnnouncement,type ArrivalReason} from '../../shared/arrivals';
import type {Locale} from '../../shared/i18n/locales';
import {nextFrame,type Motion,type Pending,type Prior} from '../rowArrivalsState';
import {playMotion,rememberRest} from '../rowArrivalsPlay';
import {arrivalTokens,restGeometry,scrolled,type Geometry} from '../rowArrivalsMotion';

export type RowArrivalOptions<T extends {id:string}>={
  rows: T[];
  viewKey: string;
  reason?: ArrivalReason;
  /** The date group of a row; a new date heading arrives with its first row. */
  heading?: (row:T,index:number)=>string;
  locale: Locale;
  same?: (before:T,after:T)=>boolean;
};

type RestState={pressed:{current:boolean};moving:{current:boolean};flush:()=>void};
type RestListeners={events:ReadonlyArray<readonly [string,()=>void]>;scrolling:()=>void;clearTimer:()=>void};
function restListeners({pressed,moving,flush}:RestState){
  const timer={current:null as ReturnType<typeof setTimeout>|null};
  const clearTimer=()=>{ if(timer.current)clearTimeout(timer.current); };
  const down=()=>{pressed.current=true;};
  const up=()=>{pressed.current=false;flush();};
  const scrolling=()=>{
    moving.current=true;
    clearTimer();
    timer.current=setTimeout(()=>{moving.current=false;flush();},160);
  };
  const events=[['pointerdown',down],['touchstart',down],['pointerup',up],['pointercancel',up],['touchend',up],['touchcancel',up]] as const;
  return {events,scrolling,clearTimer} satisfies RestListeners;
}
function addRestListeners(listeners:RestListeners){
  for(const [name,handler] of listeners.events)window.addEventListener(name,handler,true);
  document.addEventListener('scroll',listeners.scrolling,true);
  window.addEventListener('scroll',listeners.scrolling,true);
}
function removeRestListeners(listeners:RestListeners){
  for(const [name,handler] of listeners.events)window.removeEventListener(name,handler,true);
  document.removeEventListener('scroll',listeners.scrolling,true);
  window.removeEventListener('scroll',listeners.scrolling,true);
  listeners.clearTimer();
}
function listenForRest(state:RestState){
  const listeners=restListeners(state);
  addRestListeners(listeners);
  return ()=>removeRestListeners(listeners);
}
function frameInput<T extends {id:string}>(options:RowArrivalOptions<T>,refs:{prior:Prior<T>|null;pending:Pending<T>|null;stable:T[];pressed:{current:boolean};moving:{current:boolean};animating:{current:boolean};heading?:(row:T,index:number)=>string;same?:(before:T,after:T)=>boolean}){
  return {rows:options.rows,viewKey:options.viewKey,reason:options.reason,prior:refs.prior,pending:refs.pending,stable:refs.stable,busy:refs.pressed.current||refs.moving.current,animating:refs.animating.current,heading:refs.heading,same:refs.same};
}
function applyFrame<T extends {id:string}>(frame:ReturnType<typeof nextFrame<T>>,refs:{prior:{current:Prior<T>|null};pending:{current:Pending<T>|null};stable:{current:T[]};queued:{current:Motion|null};queuedLeaving:{current:readonly string[]};queuedAnnounce:{current:number};anchor:{current:boolean}}){
  refs.prior.current=frame.prior;
  refs.pending.current=frame.pending;
  refs.stable.current=frame.stable;
  if(!frame.committed)return;
  refs.queued.current=frame.play;
  refs.queuedLeaving.current=frame.leaving;
  refs.queuedAnnounce.current=frame.announce;
  refs.anchor.current=frame.anchor;
}
function announceQueued(count:{current:number},locale:Locale,sequence:{current:number},setAnnouncement:(value:{text:string;id:number})=>void){
  if(count.current<=0)return;
  const text=newPaymentsAnnouncement(locale,count.current);
  count.current=0;
  if(text)setAnnouncement({text,id:++sequence.current});
}
function settledRows<T extends {id:string}>(refs:{stable:{current:T[]};prior:{current:Prior<T>|null}},restored:T[],nextRows:T[],nextView:string){
  if(refs.stable.current!==restored)return;
  refs.stable.current=nextRows;
  refs.prior.current={rows:nextRows,viewKey:nextView};
}
type AnimationEnd<T extends {id:string}>={refs:{stable:React.MutableRefObject<T[]>;prior:React.MutableRefObject<Prior<T>|null>;timers:React.MutableRefObject<number[]>;animating:React.MutableRefObject<boolean>};restored:T[];nextRows:T[];nextView:string;bump:(updater:(value:number)=>number)=>void};
function scheduleAnimationEnd<T extends {id:string}>(args:AnimationEnd<T>){
  const {refs,restored,nextRows,nextView,bump}=args;
  const id=window.setTimeout(()=>{
    refs.animating.current=false;
    settledRows(refs,restored,nextRows,nextView);
    bump(value=>value+1);
  },arrivalTokens().fit+80);
  refs.timers.current.push(id);
}
function playQueued(args:{host:HTMLElement;motion:Motion;refs:{queued:React.MutableRefObject<Motion|null>;anchor:React.MutableRefObject<boolean>;geometry:React.MutableRefObject<Geometry>;queuedLeaving:React.MutableRefObject<readonly string[]>;animating:React.MutableRefObject<boolean>;stable:React.MutableRefObject<unknown[]>;prior:React.MutableRefObject<Prior<unknown>|null>;timers:React.MutableRefObject<number[]>};rows:unknown[];viewKey:string;bump:(updater:(value:number)=>number)=>void}){
  const {host,motion,refs,rows,viewKey,bump}=args;
  refs.queued.current=null;
  refs.anchor.current=false;
  if(scrolled()){refs.geometry.current=restGeometry(host);return;}
  refs.geometry.current=playMotion({host,motion,before:refs.geometry.current,leaving:refs.queuedLeaving.current});
  refs.animating.current=true;
  scheduleAnimationEnd({refs:refs as never,restored:refs.stable.current as never,nextRows:rows as never,nextView:viewKey,bump});
}

/**
 * Web row arrivals. Space opens and closes with the Web Animations API and the selection wash fades;
 * only rows on screen move. The decision itself lives in shared/arrivals.ts.
 */
export function useRowArrivals<T extends {id:string}>({rows,viewKey,reason,heading,locale,same}:RowArrivalOptions<T>){
  const hostRef=useRef<HTMLElement|null>(null);
  const [announcement,setAnnouncement]=useState<{text:string;id:number}|null>(null);
  const [,bump]=useState(0);
  const prior=useRef<Prior<T>|null>(null);
  const stable=useRef<T[]>(rows);
  const pending=useRef<Pending<T>|null>(null);
  const animating=useRef(false);
  const timers=useRef<number[]>([]);
  const geometry=useRef<Geometry>(new Map());
  const pressed=useRef(false);
  const moving=useRef(false);
  const queued=useRef<Motion|null>(null);
  const queuedLeaving=useRef<readonly string[]>([]);
  const queuedAnnounce=useRef(0);
  const anchor=useRef(false);
  const sequence=useRef(0);
  const latest=useRef({heading,same,locale});
  latest.current={heading,same,locale};

  const clearTimers=useCallback(()=>{for(const id of timers.current)clearTimeout(id);timers.current=[];},[]);
  useLayoutEffect(()=>()=>clearTimers(),[clearTimers]);

  const flush=useCallback(()=>{
    if(pressed.current||moving.current)return;
    if(pending.current)bump(value=>value+1);
  },[]);
  // Rule 6 on the web: a finger or a fling holds the change until the list rests.
  useLayoutEffect(()=>listenForRest({pressed,moving,flush}),[flush]);

  const frame=nextFrame(frameInput({rows,viewKey,reason,heading,locale,same},{prior:prior.current,pending:pending.current,stable:stable.current,pressed,moving,animating,heading:latest.current.heading,same:latest.current.same}));
  applyFrame(frame,{prior,pending,stable,queued,queuedLeaving,queuedAnnounce,anchor});

  useLayoutEffect(()=>{
    const host=hostRef.current;
    const motion=queued.current;
    if(!host)return;
    announceQueued(queuedAnnounce,latest.current.locale,sequence,setAnnouncement);
    if(!motion){
      geometry.current=rememberRest(host,anchor.current,geometry.current);
      anchor.current=false;
      return;
    }
    playQueued({host,motion,refs:{queued,anchor,geometry,queuedLeaving,animating,stable:stable as never,prior:prior as never,timers},rows,viewKey,bump});
  });

  useLayoutEffect(()=>{
    const host=hostRef.current;
    if(host&&!geometry.current.size)geometry.current=restGeometry(host);
  },[]);

  return {hostRef,rows:frame.display,announcement};
}

export function ArrivalAnnouncement({announcement}:{announcement:{text:string;id:number}|null}){
  return <p role="status" aria-live="polite" aria-atomic="true" className="row-arrival-announce">{announcement&&<span key={announcement.id}>{announcement.text}</span>}</p>;
}

