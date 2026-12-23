import type {ArrivalPlan} from '../shared/arrivals';
import {
  anchorScroll,arrivalTokens,headingByDate,onScreen,playClose,playGlide,playOpen,restGeometry,rowById,scrolled,
  type Geometry,type NewDate,type RowTarget,
} from './rowArrivalsMotion';

type PlayContext={host:HTMLElement;fit:number;fade:number;before:Geometry;leaving:readonly string[]};
type DatePlayInput={context:PlayContext;date:NewDate};
function headingInsideRow(row:RowTarget|null,heading:RowTarget){
  if(!row)return false;
  return row.row.contains(heading.row)||heading.row.contains(row.row);
}
function fadeHeading(heading:RowTarget,fit:number){
  if(typeof heading.row.animate!=='function')return;
  heading.row.animate([{opacity:0},{opacity:1}],{duration:fit,easing:'cubic-bezier(.2,0,0,1)'});
}
function playDateEntry(input:DatePlayInput){
  const {host,fit}=input.context;
  const {id,date}=input.date;
  const row=rowById(host,id);
  const heading=headingByDate(host,date);
  if(!heading||!onScreen(heading.row))return;
  if(headingInsideRow(row,heading)){
    fadeHeading(heading,fit);
    return;
  }
  // Its own heading row: open its height and fade, exactly like the row it arrives with, without the wash.
  playOpen({target:heading,fit,fade:fit,wash:false});
}
function playDates(context:PlayContext,dates:NewDate[]){
  for(const date of dates)playDateEntry({context,date});
}
function visibleRow(host:HTMLElement,id:string){
  const target=rowById(host,id);
  if(!target)return null;
  return onScreen(target.row)?target:null;
}
function glideDistance(before:Geometry,id:string,top:number){
  const old=before.get(id);
  return old===undefined?null:old-top;
}
function playGlideRow(context:PlayContext,id:string,top:number){
  const target=visibleRow(context.host,id);
  if(!target)return;
  const delta=glideDistance(context.before,id,top);
  if(delta===null)return;
  playGlide({target,deltaTop:delta,fit:context.fit});
}
function playGlides(context:PlayContext,plan:ArrivalPlan,resting:Geometry){
  const direct=new Set([...plan.entering,...plan.exiting]);
  for(const [id,top] of resting){
    if(direct.has(id))continue;
    playGlideRow(context,id,top);
  }
}
function playEntering(context:PlayContext,plan:ArrivalPlan){
  for(const id of plan.entering){
    const target=visibleRow(context.host,id);
    if(target)playOpen({target,fit:context.fit,fade:context.fade,wash:true});
  }
}
function playLeaving(context:PlayContext){
  for(const id of context.leaving){
    const target=visibleRow(context.host,id);
    if(target)playClose({target,fit:context.fit});
  }
}
function playContext(host:HTMLElement,before:Geometry,leaving:readonly string[]):PlayContext{
  const {fit,fade}=arrivalTokens();
  return {host,fit,fade,before,leaving};
}

/** Plays every movement for one committed change: glides, entrances, date headings and exits, all on screen. */
export function playMotion(args:{host:HTMLElement;motion:{plan:ArrivalPlan;dates:NewDate[]};before:Geometry;leaving:readonly string[]}){
  const {host,motion,before,leaving}=args;
  const context=playContext(host,before,leaving);
  const resting=restGeometry(host);
  playGlides(context,motion.plan,resting);
  playEntering(context,motion.plan);
  playDates(context,motion.dates);
  playLeaving(context);
  return resting;
}

/** When no row moves, remembers where the rows rest and keeps a scrolled reader's place after rows were added above. */
export function rememberRest(host:HTMLElement,anchored:boolean,before:Geometry){
  if(anchored)anchorScroll(host,before);
  return restGeometry(host);
}

export {scrolled};
