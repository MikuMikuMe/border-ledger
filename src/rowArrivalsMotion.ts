import {arrivalReason,newPaymentsAnnouncement,planArrivals,showWithLeaving,withLeaving,type ArrivalPlan,type ArrivalReason} from '../shared/arrivals';

export {arrivalReason,newPaymentsAnnouncement,planArrivals,showWithLeaving,withLeaving};
export type {ArrivalPlan,ArrivalReason};

// Fallbacks match the tokens in shared/ui/pulse.ts. The wash lasts five times the fit.
export const arrivalMotion={fit:200,fade:1000};
const EASE='cubic-bezier(.2,0,0,1)';

export function motionMs(value:string|undefined,fallback:number){
  const text=(value??'').trim();
  const match=/^([\d.]+)m?s$/.exec(text);
  if(!match)return fallback;
  return text.endsWith('ms')?Number(match[1]):Number(match[1])*1000;
}

export function reduced(){
  return typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A browser that has no Element.animate cannot play the motion, so rows are simply replaced. */
export function browserAnimates(){
  return typeof Element!=='undefined'&&typeof Element.prototype.animate==='function';
}

export function arrivalTokens(){
  if(typeof document==='undefined'||typeof getComputedStyle!=='function')return {...arrivalMotion};
  const fit=motionMs(getComputedStyle(document.documentElement).getPropertyValue('--motion-exchange'),arrivalMotion.fit)||arrivalMotion.fit;
  return {fit,fade:fit*5};
}

export function scrolled(){
  if(typeof window==='undefined')return false;
  const top=typeof window.scrollY==='number'?window.scrollY:(document.scrollingElement?.scrollTop??0);
  return top>1;
}

export function escapeId(value:string){
  return typeof CSS!=='undefined'&&CSS.escape?CSS.escape(value):value.replace(/["\\]/g,'\\$&');
}

/** Without a layout box (hidden panel, jsdom) a row counts as visible; off-screen rows never animate. */
export function onScreen(element:Element){
  if(typeof window==='undefined')return true;
  const rect=element.getBoundingClientRect();
  if(rect.width===0&&rect.height===0)return true;
  const margin=Math.max(rect.height,72);
  return rect.bottom>=-margin&&rect.top<=(window.innerHeight||0)+margin;
}

export type NewDate={id:string;date:string};

/** Dates whose heading is new to the list. Each heading sits inside the first row of its date. */
export function newDates<T extends {id:string}>(next:readonly T[],arrive:readonly string[],heading:(row:T,index:number)=>string,existing:ReadonlySet<string>):NewDate[]{
  const dates:NewDate[]=[];
  const seen=new Set(existing);
  for(const id of arrive){
    const index=next.findIndex(row=>row.id===id);
    if(index<0)continue;
    const label=heading(next[index],index);
    if(!label||seen.has(label))continue;
    seen.add(label);
    dates.push({id,date:label});
  }
  return dates;
}

/** A date heading rendered inside the first row of its date, so it opens and fades with that row. */
export function dateHeading(child:Element|null,date:string){
  if(!child)return;
  child.setAttribute('data-row-heading',date);
  child.animate([{opacity:0},{opacity:1}],{duration:arrivalTokens().fit,easing:EASE});
}

export type RowTarget={row:HTMLElement;fits:HTMLElement[]};

export function targetOf(row:HTMLElement|null):RowTarget|null{
  if(!row)return null;
  const fits=[...row.querySelectorAll<HTMLElement>('[data-row-fit]')];
  if(fits.length)return {row,fits};
  // A table row cannot take a height; its cells open and close together.
  if(row.tagName==='TR')return {row,fits:[...row.children].filter((cell):cell is HTMLElement=>typeof window!=='undefined'&&cell instanceof window.HTMLElement)};
  return {row,fits:[row]};
}

export function rowById(host:HTMLElement,id:string){return targetOf(host.querySelector<HTMLElement>(`[data-row-id="${escapeId(id)}"]`));}
/** A date heading row (Activity's date row) opens its own space together with its first new row. */
export function headingByDate(host:HTMLElement,date:string){return targetOf(host.querySelector<HTMLElement>(`[data-row-heading="${escapeId(date)}"]`));}

export function sizeOf(element:HTMLElement){
  return element.getBoundingClientRect().height||element.scrollHeight||48;
}

function canAnimate(element:HTMLElement){
  return typeof element.animate==='function';
}

/** A new row opens its space from 0 to its height and fades in; the selection wash fades away. */
export function playOpen(target:RowTarget,fit:number,fade:number,wash:boolean){
  if(!canAnimate(target.row))return;
  for(const part of target.fits){
    const height=sizeOf(part);
    part.style.overflow='hidden';
    if(canAnimate(part))part.animate([{height:'0px',opacity:0},{height:height+'px',opacity:1}],{duration:fit,easing:EASE});
  }
  if(wash)target.row.animate([{backgroundColor:'var(--selection)'},{backgroundColor:'transparent'}],{duration:fade,easing:'linear'});
}

/** A gone row closes its space and fades out. */
export function playClose(target:RowTarget,fit:number){
  if(!canAnimate(target.row))return;
  for(const part of target.fits){
    const height=sizeOf(part);
    part.style.overflow='hidden';
    if(canAnimate(part))part.animate([{height:height+'px',opacity:1},{height:'0px',opacity:0}],{duration:fit,easing:EASE,fill:'forwards'});
  }
}

/** A staying row glides from where it was to where it rests now. Transform only. */
export function playGlide(target:RowTarget,deltaTop:number,fit:number){
  if(Math.abs(deltaTop)<0.5||!canAnimate(target.row))return;
  target.row.animate([{transform:`translateY(${deltaTop}px)`},{transform:'translateY(0)'}],{duration:fit,easing:EASE});
}

export type Geometry=ReadonlyMap<string,number>;

/** The resting top of each row that has a box. */
export function restGeometry(host:HTMLElement){
  const map=new Map<string,number>();
  for(const element of host.querySelectorAll<HTMLElement>('[data-row-id]')){
    const id=element.dataset.rowId;
    if(id&&element.getBoundingClientRect().height>0)map.set(id,element.getBoundingClientRect().top);
  }
  return map;
}

function wasVisible(element:HTMLElement,id:string,before:Geometry){
  const old=before.get(id);
  if(old===undefined)return false;
  const height=element.getBoundingClientRect().height;
  return height>0&&old+height>0;
}

function anchorOf(host:HTMLElement,before:Geometry){
  const candidates=[...host.querySelectorAll<HTMLElement>('[data-row-id]')]
    .filter(element=>wasVisible(element,element.dataset.rowId??'',before))
    .map(element=>({id:element.dataset.rowId!,top:before.get(element.dataset.rowId!)!}));
  candidates.sort((a,b)=>a.top-b.top);
  return candidates[0]??null;
}

/** Rule 5: keep the row a scrolled reader is looking at at the same pixel. */
export function anchorScroll(host:HTMLElement,before:Geometry):boolean{
  if(!scrolled())return false;
  const anchor=anchorOf(host,before);
  const current=anchor?rowById(host,anchor.id)?.row:null;
  if(!anchor||!current)return false;
  const moved=current.getBoundingClientRect().top-anchor.top;
  if(Math.abs(moved)<0.5)return false;
  window.scrollBy(0,moved);
  return true;
}
