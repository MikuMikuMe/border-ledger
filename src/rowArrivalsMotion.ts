import {arrivalReason,newPaymentsAnnouncement,planArrivals,showWithLeaving,withLeaving,type ArrivalPlan,type ArrivalReason} from '../shared/arrivals';

export {arrivalReason,newPaymentsAnnouncement,planArrivals,showWithLeaving,withLeaving};
export type {ArrivalPlan,ArrivalReason};

// Fallbacks match the tokens in shared/ui/pulse.ts. The wash lasts five times the fit.
export const arrivalMotion={fit:200,fade:1000};
const EASE='cubic-bezier(.2,0,0,1)';

export type MotionToken={value?:string;fallback:number};
function motionNumber(match:RegExpExecArray,text:string){
  return text.endsWith('ms')?Number(match[1]):Number(match[1])*1000;
}
export function motionMs(token:MotionToken){
  const text=(token.value??'').trim();
  const match=/^([\d.]+)m?s$/.exec(text);
  if(!match)return token.fallback;
  const value=motionNumber(match,text);
  return value||token.fallback;
}
function motionFitValue(){
  return getComputedStyle(document.documentElement).getPropertyValue('--motion-exchange');
}

export function reduced(){
  return typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** A browser that has no Element.animate cannot play the motion, so rows are simply replaced. */
export function browserAnimates(){
  return typeof Element!=='undefined'&&typeof Element.prototype.animate==='function';
}

export type ArrivalTokens={fit:number;fade:number};
export function arrivalTokens():ArrivalTokens{
  if(typeof document==='undefined'||typeof getComputedStyle!=='function')return {...arrivalMotion};
  const fit=motionMs({value:motionFitValue(),fallback:arrivalMotion.fit});
  return {fit,fade:fit*5};
}

export function scrolled(){
  if(typeof window==='undefined')return false;
  const top=typeof window.scrollY==='number'?window.scrollY:(document.scrollingElement?.scrollTop??0);
  return top>1;
}

export type EscapeToken={value:string};
function cssEscapes(){ return typeof CSS!=='undefined'&&typeof CSS.escape==='function'; }
function fallbackEscape(value:string){ return value.replace(/["\\]/g,'\\$&'); }
export function escapeId(token:EscapeToken){
  if(cssEscapes())return CSS.escape(token.value);
  return fallbackEscape(token.value);
}

/** Without a layout box (hidden panel, jsdom) a row counts as visible; off-screen rows never animate. */
export function onScreen(element:Element){
  if(typeof window==='undefined')return true;
  const rect=element.getBoundingClientRect();
  if(rect.width===0&&rect.height===0)return true;
  const margin=Math.max(rect.height,72);
  const bottomVisible=rect.bottom>=-margin;
  const topVisible=rect.top<=(window.innerHeight||0)+margin;
  return bottomVisible&&topVisible;
}

export type NewDate={id:string;date:string};
export type NewDatesInput<T extends {id:string}>={next:readonly T[];arrive:readonly string[];heading:(row:T,index:number)=>string;existing:ReadonlySet<string>};
function newDateLabel<T extends {id:string}>(input:NewDatesInput<T>,seen:Set<string>,id:string):NewDate|null{
  const index=input.next.findIndex(row=>row.id===id);
  if(index<0)return null;
  const label=input.heading(input.next[index],index);
  if(!label||seen.has(label))return null;
  seen.add(label);
  return {id,date:label};
}
/** Dates whose heading is new to the list. Each heading sits inside the first row of its date. */
export function newDates<T extends {id:string}>(input:NewDatesInput<T>):NewDate[]{
  const dates:NewDate[]=[];
  const seen=new Set<string>(input.existing);
  for(const id of input.arrive){
    const entry=newDateLabel(input,seen,id);
    if(entry)dates.push(entry);
  }
  return dates;
}

/** A date heading rendered inside the first row of its date, so it opens and fades with that row. */
export function dateHeading(target:{child:Element|null;date:string}){
  if(!target.child)return;
  target.child.setAttribute('data-row-heading',target.date);
  target.child.animate([{opacity:0},{opacity:1}],{duration:arrivalTokens().fit,easing:EASE});
}

export type RowTarget={row:HTMLElement;fits:HTMLElement[]};
export type RowQuery={host:HTMLElement;attribute:string;value:string};
function isElement(cell:Element):cell is HTMLElement{
  return typeof window!=='undefined'&&cell instanceof window.HTMLElement;
}
function tableFits(row:HTMLElement){ return [...row.children].filter(isElement); }
function rowFits(row:HTMLElement):HTMLElement[]{
  const fits=[...row.querySelectorAll<HTMLElement>('[data-row-fit]')];
  if(fits.length)return fits;
  // A table row cannot take a height; its cells open and close together.
  if(row.tagName==='TR')return tableFits(row);
  return [row];
}
export function targetOf(row:HTMLElement|null):RowTarget|null{
  if(!row)return null;
  return {row,fits:rowFits(row)};
}
function targetByQuery(query:RowQuery){
  const escaped=escapeId({value:query.value});
  const selector=`[${query.attribute}="${escaped}"]`;
  return targetOf(query.host.querySelector<HTMLElement>(selector));
}
export function rowById(host:HTMLElement,id:string){return targetByQuery({host,attribute:'data-row-id',value:id});}
/** A date heading row (Activity's date row) opens its own space together with its first new row. */
export function headingByDate(host:HTMLElement,date:string){return targetByQuery({host,attribute:'data-row-heading',value:date});}

export function sizeOf(element:HTMLElement){
  return element.getBoundingClientRect().height||element.scrollHeight||48;
}

function canAnimate(element:HTMLElement){
  return typeof element.animate==='function';
}

export type OpenOptions={target:RowTarget;fit:number;fade:number;wash:boolean};
export type CloseOptions={target:RowTarget;fit:number};
export type GlideOptions={target:RowTarget;deltaTop:number;fit:number};
function preparePart(part:HTMLElement){
  part.style.overflow='hidden';
  return sizeOf(part);
}
function animateRowWash(target:HTMLElement,fade:number){
  target.animate([{backgroundColor:'var(--selection)'},{backgroundColor:'transparent'}],{duration:fade,easing:'linear'});
}
/** A new row opens its space from 0 to its height and fades in; the selection wash fades away. */
export function playOpen(options:OpenOptions){
  const {target,fit,fade,wash}=options;
  if(!canAnimate(target.row))return;
  for(const part of target.fits){
    const height=preparePart(part);
    if(canAnimate(part))part.animate([{height:'0px',opacity:0},{height:height+'px',opacity:1}],{duration:fit,easing:EASE});
  }
  if(wash)animateRowWash(target.row,fade);
}

/** A gone row closes its space and fades out. */
export function playClose(options:CloseOptions){
  const {target,fit}=options;
  if(!canAnimate(target.row))return;
  for(const part of target.fits){
    const height=preparePart(part);
    if(canAnimate(part))part.animate([{height:height+'px',opacity:1},{height:'0px',opacity:0}],{duration:fit,easing:EASE,fill:'forwards'});
  }
}

/** A staying row glides from where it was to where it rests now. Transform only. */
export function playGlide(options:GlideOptions){
  const {target,deltaTop,fit}=options;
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
  if(height<=0)return false;
  return old+height>0;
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
