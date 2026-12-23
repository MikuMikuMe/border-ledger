import {translatePlural} from './i18n';
import type {Locale} from './i18n/locales';

/** Why the list changed. Only a refresh or a hand edit can animate. */
export type ArrivalReason='initial'|'filter'|'search'|'period'|'page'|'load-more'|'return'|'refresh'|'mutation';

export type ArrivalQuery<T>=Readonly<{
  previous: readonly T[]|null|undefined;
  next: readonly T[];
  reason: ArrivalReason;
  /** Rule 5: the person scrolled down, so nothing above may move. */
  scrolled?: boolean;
  /** Rule 6: a finger is on the list or it is still scrolling. */
  resting?: boolean;
  /** Rule 7: reduced motion removes travel and fades. */
  reduceMotion?: boolean;
  /** A second change during the first animation is shown without another animation. */
  animating?: boolean;
  /** Rows on the screen. Off-screen rows never animate. */
  visible?: (id: string)=>boolean;
  same?: (before: T, after: T)=>boolean;
}>;

export type ArrivalPlan=Readonly<{
  reason: ArrivalReason;
  /** The new list waits until the list rests. */
  defer: boolean;
  arrive: readonly string[];
  leave: readonly string[];
  stay: readonly string[];
  /** Staying rows whose relative order changed. */
  moved: readonly string[];
  /** Staying rows whose content changed. A new amount is just replaced, never moved. */
  changed: readonly string[];
  /** Ids whose space opens and that fade in. */
  entering: readonly string[];
  /** Ids whose space closes and that fade out. */
  exiting: readonly string[];
  /** Ids that glide to their new place. */
  gliding: readonly string[];
  /** At least one row moves. */
  animate: boolean;
  /** How many new rows a screen reader should hear about, once. */
  announce: number;
}>;

type MoveGate=Readonly<{scrolled?:boolean;resting?:boolean;reducedMotion?:boolean;animating?:boolean}>;
type Lists=Pick<ArrivalPlan,'arrive'|'leave'|'stay'|'moved'|'changed'>;
type Decision=Readonly<{eligible:boolean;gate:MoveGate;visible?:(id:string)=>boolean}>;

const animatingReasons:ReadonlySet<ArrivalReason>=new Set(['refresh','mutation']);
const empty=Object.freeze([]) as readonly string[];

function relativeMove(before: readonly string[], after: readonly string[], stayed: ReadonlySet<string>){
  const rank=new Map(before.filter(id=>stayed.has(id)).map((id,index)=>[id,index]));
  const moved:string[]=[];
  let index=0;
  for(const id of after){
    if(!stayed.has(id))continue;
    if(rank.get(id)!==index)moved.push(id);
    index++;
  }
  return moved;
}

function changedRows<T extends {id:string}>(previous: readonly T[], next: readonly T[], same?: (before:T,after:T)=>boolean){
  if(!same)return [];
  const old=new Map(previous.map(row=>[row.id,row]));
  return next.filter(row=>old.has(row.id)&&!same(old.get(row.id)!,row)).map(row=>row.id);
}

function extended(previous: readonly string[], next: readonly string[]){
  return previous.length<=next.length&&previous.every((id,index)=>next[index]===id);
}

/** Another list (nothing in common) or a page added only at the end is never an arrival. */
function shuffleEligible(reason: ArrivalReason, before: readonly string[], after: readonly string[], stay: readonly string[]){
  const different=before.length>0&&after.length>0&&stay.length===0;
  const appended=before.length>0&&before.length<after.length&&extended(before,after);
  return animatingReasons.has(reason)&&!different&&!appended;
}

function diff<T extends {id:string}>(previous: readonly T[], next: readonly T[], same?: (before:T,after:T)=>boolean): Lists {
  const before=previous.map(row=>row.id);
  const after=next.map(row=>row.id);
  const older=new Set(before),newer=new Set(after);
  const stay=after.filter(id=>older.has(id));
  return {
    arrive:after.filter(id=>!older.has(id)),
    leave:before.filter(id=>!newer.has(id)),
    stay,
    moved:relativeMove(before,after,new Set(stay)),
    changed:changedRows(previous,next,same),
  };
}

function listMoves(lists: Lists){
  return lists.arrive.length>0||lists.leave.length>0||lists.moved.length>0;
}

function waitsForRest(lists: Lists, {eligible,gate}: Decision){
  return eligible&&listMoves(lists)&&gate.resting===false&&!gate.reducedMotion;
}

function freeToMove({reducedMotion,scrolled,animating,resting}: MoveGate){
  return !reducedMotion&&!scrolled&&!animating&&resting!==false;
}

function onScreen(ids: readonly string[], visible?: (id:string)=>boolean){
  return visible?ids.filter(visible):ids;
}

function chosen(moving: boolean, ids: readonly string[], visible?: (id:string)=>boolean){
  return moving?onScreen(ids,visible):empty;
}

function animate(lists: Lists, decision: Decision, reason: ArrivalReason): ArrivalPlan {
  const defer=waitsForRest(lists,decision);
  const moving=decision.eligible&&listMoves(lists)&&!defer&&freeToMove(decision.gate);
  const entering=chosen(moving,lists.arrive,decision.visible);
  const exiting=chosen(moving,lists.leave,decision.visible);
  const gliding=chosen(moving,lists.moved,decision.visible);
  const any=entering.length+exiting.length+gliding.length>0;
  return {
    reason,defer,...lists,entering,exiting,gliding,animate:any,
    announce:decision.eligible&&!defer?lists.arrive.length:0,
  };
}

function idle(reason: ArrivalReason, stay: readonly string[]): ArrivalPlan{
  return {...emptyPlan,reason,stay};
}

const emptyPlan: ArrivalPlan={reason:'initial',defer:false,arrive:empty,leave:empty,stay:empty,moved:empty,changed:empty,entering:empty,exiting:empty,gliding:empty,animate:false,announce:0};

/** Every rule about what moves is decided here, once for Android and the website. */
export function planArrivals<T extends {id:string}>({previous,next,reason,scrolled,resting,reduceMotion,animating,visible,same}: ArrivalQuery<T>): ArrivalPlan {
  if(!previous)return idle(reason,next.map(row=>row.id));
  const lists=diff(previous,next,same);
  const eligible=shuffleEligible(reason,previous.map(row=>row.id),next.map(row=>row.id),lists.stay);
  return animate(lists,{eligible,gate:{scrolled,resting,reducedMotion:reduceMotion,animating},visible},reason);
}

/** Rules 5 to 7 on one plan: whether this change may move rows at all. */
export function arrivalsMove(plan: ArrivalPlan, gate: MoveGate = {}): boolean {
  return plan.animate&&!gate.scrolled&&!gate.reducedMotion&&gate.resting!==false&&!gate.animating;
}

/** A caller that cannot name the cause still keeps "load more" and "another view" away from arrivals. */
export function arrivalReason(previous: readonly string[]|null, next: readonly string[], viewChanged: boolean): ArrivalReason {
  if(previous===null)return viewChanged?'filter':'initial';
  if(viewChanged)return 'filter';
  if(previous.length<next.length&&extended(previous,next))return 'load-more';
  return 'refresh';
}

/** Holds rows that are leaving at their old places until their space has closed. */
export function withLeaving<T extends {id:string}>(previous: readonly T[], next: readonly T[], leaving: readonly string[]): T[] {
  if(!leaving.length)return [...next];
  const ids=new Set(leaving),shown=[...next];
  for(const [index,row] of previous.entries()){
    if(ids.has(row.id))shown.splice(Math.min(index,shown.length),0,row);
  }
  return shown;
}

export {withLeaving as showWithLeaving};

function real(count: number){return Number.isFinite(count)&&count>0;}

/** The polite sentence once per change, in the person's language. Null when nothing arrived. */
export function newPaymentsAnnouncement(locale: Locale, count: number): string|null {
  return real(count)?translatePlural(locale,{one:'{count} new payment',other:'{count} new payments'},Math.floor(count)):null;
}

/** The same one polite count for new review alerts. */
export function newAlertsAnnouncement(locale: Locale, count: number): string|null {
  return real(count)?translatePlural(locale,{one:'{count} new alert',other:'{count} new alerts'},Math.floor(count)):null;
}
