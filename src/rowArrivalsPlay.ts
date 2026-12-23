import type {ArrivalPlan} from '../shared/arrivals';
import {
  anchorScroll,arrivalTokens,headingByDate,onScreen,playClose,playGlide,playOpen,restGeometry,rowById,scrolled,
  type Geometry,type NewDate,
} from './rowArrivalsMotion';

function playDates(host:HTMLElement,dates:NewDate[],fit:number){
  for(const {id,date} of dates){
    const row=rowById(host,id);
    const heading=headingByDate(host,date);
    if(!heading||!onScreen(heading.row))continue;
    const inside=row?.row.contains(heading.row)||heading.row.contains(row?.row??null);
    if(inside){
      if(typeof heading.row.animate==='function')heading.row.animate([{opacity:0},{opacity:1}],{duration:fit,easing:'cubic-bezier(.2,0,0,1)'});
    }else{
      // Its own heading row: open its height and fade, exactly like the row it arrives with, without the wash.
      playOpen(heading,fit,fit,false);
    }
  }
}

function visibleRow(host:HTMLElement,id:string){
  const target=rowById(host,id);
  return target&&onScreen(target.row)?target:null;
}

function playGlides(host:HTMLElement,plan:ArrivalPlan,before:Geometry,{resting,fit}:{resting:Geometry;fit:number}){
  const direct=new Set([...plan.entering,...plan.exiting]);
  for(const [id,top] of resting){
    if(direct.has(id))continue;
    const target=visibleRow(host,id);
    const old=before.get(id);
    if(target&&old!==undefined)playGlide(target,old-top,fit);
  }
}

/** Plays every movement for one committed change: glides, entrances, date headings and exits, all on screen. */
export function playMotion(host:HTMLElement,motion:{plan:ArrivalPlan;dates:NewDate[]},before:Geometry,leaving:readonly string[]){
  const {fit,fade}=arrivalTokens();
  const resting=restGeometry(host);
  playGlides(host,motion.plan,before,{resting,fit});
  for(const id of motion.plan.entering){
    const target=visibleRow(host,id);
    if(target)playOpen(target,fit,fade,true);
  }
  playDates(host,motion.dates,fit);
  for(const id of leaving){
    const target=visibleRow(host,id);
    if(target)playClose(target,fit);
  }
  return resting;
}

/** When no row moves, remembers where the rows rest and keeps a scrolled reader's place after rows were added above. */
export function rememberRest(host:HTMLElement,anchored:boolean,before:Geometry){
  if(anchored)anchorScroll(host,before);
  return restGeometry(host);
}

export {scrolled};
