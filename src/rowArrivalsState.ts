import {arrivalReason,planArrivals,showWithLeaving,type ArrivalPlan,type ArrivalReason} from '../shared/arrivals';
import {browserAnimates,newDates,reduced,scrolled,type NewDate} from './rowArrivalsMotion';

export type Prior<T>={rows:T[];viewKey:string};
export type Pending<T>={rows:T[];viewKey:string;reason?:ArrivalReason};
export type Motion={plan:ArrivalPlan;dates:NewDate[]};

export type ArrivalFrame<T>={
  display:T[];
  prior:Prior<T>;
  stable:T[];
  pending:Pending<T>|null;
  /** Set when this render starts or ends a movement; null keeps the previous frame's motion. */
  play:Motion|null;
  leaving:readonly string[];
  announce:number;
  anchor:boolean;
  committed:boolean;
};

export type FrameInput<T>={
  rows:T[]; viewKey:string; reason?:ArrivalReason;
  prior:Prior<T>|null; pending:Pending<T>|null; stable:T[];
  /** A finger is down or the list is still scrolling. */
  busy:boolean;
  animating:boolean;
  heading?: (row:T,index:number)=>string;
  same?: (before:T,after:T)=>boolean;
};

type Change<T>={before:readonly T[]|null;rows:readonly T[];viewKey:string;reason?:ArrivalReason};

function sameList<T extends {id:string}>(a:readonly T[], b:readonly T[]){
  return a.length===b.length&&a.every((row,index)=>row===b[index]);
}

function browserPlan(plan:ArrivalPlan){
  // Without the Web Animations API nothing can move: the rows are just replaced.
  return browserAnimates()&&!reduced()?plan:{...plan,entering:[],exiting:[],gliding:[],animate:false};
}

function existingDates<T extends {id:string}>(before:readonly T[]|null,heading?: (row:T,index:number)=>string){
  const dates=new Set<string>();
  if(heading)for(const [index,row] of (before??[]).entries())dates.add(heading(row,index));
  return dates;
}

function motionOf<T extends {id:string}>(plan:ArrivalPlan,rows:readonly T[],before:readonly T[]|null,heading?: (row:T,index:number)=>string){
  if(!plan.animate)return null;
  return {plan,dates:heading?newDates({next:rows,arrive:plan.entering,heading,existing:existingDates(before,heading)}):[]};
}

function still<T extends {id:string}>(display:T[],prior:Prior<T>,stable:T[],pending:Pending<T>|null):ArrivalFrame<T>{
  return {display,prior,stable,pending,play:null,leaving:[],announce:0,anchor:false,committed:false};
}

function decide<T extends {id:string}>(input:FrameInput<T>,{before,rows,reason}:Change<T>){
  const changedView=before===null;
  const effective=reason??arrivalReason(before?.map(row=>row.id)??null,rows.map(row=>row.id),changedView);
  const decided=planArrivals({previous:before,next:rows,reason:effective,scrolled:scrolled(),resting:true,reduceMotion:reduced(),animating:input.animating,same:input.same});
  return {decided,plan:browserPlan(decided)};
}

function keptRows<T extends {id:string}>(before:readonly T[]|null,next:readonly T[],plan:ArrivalPlan){
  return plan.animate&&plan.exiting.length&&before?showWithLeaving(before,next,plan.exiting):[...next];
}

function applyChange<T extends {id:string}>(input:FrameInput<T>,prior:Prior<T>,pending:Pending<T>|null):ArrivalFrame<T>{
  const {rows,viewKey,reason,heading}=input;
  const changedView=prior.viewKey!==viewKey;
  const nextRows=pending?.rows??rows,nextView=pending?.viewKey??viewKey,nextReason=pending?.reason??reason;
  const before=changedView?null:prior.rows;
  const {decided,plan}=decide(input,{before,rows:nextRows,viewKey:nextView,reason:nextReason});
  const keep=keptRows(before,nextRows,plan);
  const moves=[decided.arrive,decided.leave,decided.moved].some(list=>list.length>0);
  return {
    display:keep,prior:{rows:nextRows,viewKey:nextView},stable:keep,pending:null,
    play:motionOf(plan,nextRows,before,heading),leaving:plan.exiting,announce:decided.announce,
    anchor:scrolled()&&!!before&&moves,committed:true,
  };
}

type WaitState<T>={input:FrameInput<T>;prior:Prior<T>;pending:Pending<T>|null;changedView:boolean;unchanged:boolean};

function waits<T extends {id:string}>({input,prior,pending,changedView,unchanged}: WaitState<T>){
  if(changedView)return null;
  if(pending)return input.busy||unchanged?still(prior.rows,prior,input.stable,pending):null;
  if(input.busy&&!unchanged)return still(prior.rows,prior,input.stable,{rows:input.rows,viewKey:input.viewKey,reason:input.reason});
  return null;
}

/** Chooses the rows to paint for this render and, when a change moves rows, the motion to play after it. */
export function nextFrame<T extends {id:string}>(input:FrameInput<T>):ArrivalFrame<T>{
  const {rows,viewKey,prior,stable}=input;
  if(prior===null)return still(rows,{rows,viewKey},rows,input.pending);
  const changedView=prior.viewKey!==viewKey;
  // Another view (filter, search, period) replaces a waiting change: it is never applied later.
  const pending=changedView?null:input.pending;
  const unchanged=!changedView&&sameList(prior.rows,rows);
  if(unchanged&&!pending)return still(stable,{rows,viewKey},stable,null);
  const waiting=waits({input,prior,pending,changedView,unchanged});
  return waiting??applyChange(input,prior,pending);
}
