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

function listenForRest(pressed:{current:boolean},moving:{current:boolean},flush:()=>void){
  const down=()=>{pressed.current=true;};
  const up=()=>{pressed.current=false;flush();};
  const timer={current:null as ReturnType<typeof setTimeout>|null};
  const scrolling=()=>{
    moving.current=true;
    if(timer.current)clearTimeout(timer.current);
    timer.current=setTimeout(()=>{moving.current=false;flush();},160);
  };
  const events=[['pointerdown',down],['touchstart',down],['pointerup',up],['pointercancel',up],['touchend',up],['touchcancel',up]] as const;
  for(const [name,handler] of events)window.addEventListener(name,handler,true);
  document.addEventListener('scroll',scrolling,true);
  window.addEventListener('scroll',scrolling,true);
  return ()=>{
    for(const [name,handler] of events)window.removeEventListener(name,handler,true);
    document.removeEventListener('scroll',scrolling,true);
    window.removeEventListener('scroll',scrolling,true);
    if(timer.current)clearTimeout(timer.current);
  };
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
  useLayoutEffect(()=>listenForRest(pressed,moving,flush),[flush]);

  const frame=nextFrame({rows,viewKey,reason,prior:prior.current,pending:pending.current,stable:stable.current,busy:pressed.current||moving.current,animating:animating.current,heading:latest.current.heading,same:latest.current.same});
  prior.current=frame.prior;
  pending.current=frame.pending;
  stable.current=frame.stable;
  if(frame.committed){
    queued.current=frame.play;queuedLeaving.current=frame.leaving;queuedAnnounce.current=frame.announce;anchor.current=frame.anchor;
  }

  useLayoutEffect(()=>{
    const host=hostRef.current;
    const motion=queued.current;
    if(!host)return;
    if(queuedAnnounce.current>0){
      const text=newPaymentsAnnouncement(latest.current.locale,queuedAnnounce.current);
      queuedAnnounce.current=0;
      if(text)setAnnouncement({text,id:++sequence.current});
    }
    if(!motion){
      geometry.current=rememberRest(host,anchor.current,geometry.current);
      anchor.current=false;
      return;
    }
    queued.current=null;
    anchor.current=false;
    if(scrolled()){geometry.current=restGeometry(host);return;}
    geometry.current=playMotion(host,motion,geometry.current,queuedLeaving.current);
    animating.current=true;
    const restored=stable.current;
    timers.current.push(window.setTimeout(()=>{
      animating.current=false;
      if(stable.current===restored){stable.current=rows;prior.current={rows,viewKey};}
      bump(value=>value+1);
    },arrivalTokens().fit+80));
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

