import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {MouseEvent,PointerEvent,TouchEvent} from 'react';
import {categoryDestination} from '../domain/category-tree';
import type {CategoryPlacement,CategoryRow} from '../domain/category-tree';

type Point={clientX:number;clientY:number};
type Destination={parent:string|null;before:string|null};
type Hit={target:string|null;placement:CategoryPlacement};
type Drag=Hit&{name:string;invalid:boolean;overRoot:boolean};
type Observe=(move:(point:Point)=>boolean,release:(point:Point)=>void,cancel:()=>void,signal:AbortSignal)=>void;

function rowControl(target:EventTarget) {
 return target instanceof Element && Boolean(target.closest('button:not(.category-grip),input,select,a'));
}

function rowPlacement(row:HTMLElement,point:Point):CategoryPlacement {
 const {top,height}=row.getBoundingClientRect();
 const fraction=(point.clientY-top)/height;
 if(fraction<.3)return 'before';
 return fraction>.7?'after':'inside';
}

function hitAt(tree:HTMLElement,point:Point):Hit|null {
 const element=document.elementFromPoint?.(point.clientX,point.clientY);
 if(!element||!tree.contains(element))return null;
 if(element.closest('[data-category-root-drop]'))return {target:null,placement:'inside'};
 const row=element.closest<HTMLElement>('[data-category-name]');
 const target=row?.dataset.categoryName;
 return target&&row?{target,placement:rowPlacement(row,point)}:null;
}

function scrollOwner(tree:HTMLElement) {
 for(let parent=tree.parentElement;parent;parent=parent.parentElement){
  if(/auto|scroll/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight)return parent;
 }
 return null;
}

function scrollAtEdge(owner:HTMLElement|null,point:Point) {
 const bounds=owner?.getBoundingClientRect();
 const top=Math.max(bounds?.top??0,0),bottom=Math.min(bounds?.bottom??window.innerHeight,window.innerHeight);
 const delta=point.clientY<top+56?-12:point.clientY>bottom-56?12:0;
 if(!delta)return;
 if(owner)owner.scrollTop+=delta;
 else window.scrollBy(0,delta);
}

function pointerObserver(id:number):Observe {
 return (move,release,cancel,signal)=>{
  window.addEventListener('pointermove',event=>{if(event.pointerId===id)move(event);},{signal});
  window.addEventListener('pointerup',event=>{if(event.pointerId===id)release(event);},{signal});
  window.addEventListener('pointercancel',event=>{if(event.pointerId===id)cancel();},{signal});
 };
}

function touchObserver(id:number):Observe {
 return (move,release,cancel,signal)=>{
  const changed=(event:globalThis.TouchEvent)=>Array.from(event.changedTouches).find(touch=>touch.identifier===id);
  window.addEventListener('touchmove',event=>{
   const touch=changed(event);
   if(!touch)return;
   if(move(touch)&&event.cancelable)event.preventDefault();
  },{passive:false,signal});
  window.addEventListener('touchend',event=>{const touch=changed(event);if(touch)release(touch);},{signal});
  window.addEventListener('touchcancel',cancel,{signal});
 };
}

type Props={
 rows:CategoryRow[];
 treeVersion?:string;
 expanded:ReadonlySet<string>;
 busy:boolean;
 onStart():void;
 onExpand(name:string):void;
 onMove(name:string,destination:Destination):void;
 onNotice(message:string):void;
};

type GestureOptions=Omit<Props,'busy'>&{
 name:string;
 tree:HTMLElement;
 render(value:Drag|null):void;
 onStop(dragged:boolean):void;
};

type GesturePosition={point:Point;hit:Hit|null;hover?:number;active:boolean};

function canExpand(options:GestureOptions,hit:Hit|null,valid:boolean) {
 if(!valid||hit?.placement!=='inside')return null;
 const {target}=hit;
 if(!target||options.expanded.has(target))return null;
 return options.rows.find(row=>row.category.name===target)?.hasChildren?target:null;
}

function shapeDrag(options:GestureOptions,hit:Hit|null):Drag {
 const {name,rows}=options;
 const target=hit?.target??null,placement=hit?.placement??'inside';
 const destination=hit&&categoryDestination(rows,name,target,placement);
 return {name,target,placement,overRoot:hit?.target===null,invalid:!destination};
}

function followPointer(tree:HTMLElement,point:Point) {
 // Only the initial position needs to be inherited while the lift mounts.
 const lift=tree.querySelector<HTMLElement>('.category-lift')??tree;
 lift.style.setProperty('--lift-x',Math.max(8,Math.min(point.clientX-36,window.innerWidth-248))+'px');
 lift.style.setProperty('--lift-y',Math.max(8,point.clientY-84)+'px');
}

function updateTarget(options:GestureOptions,position:GesturePosition) {
 const {hit,point}=position;
 const next=hitAt(options.tree,point);
 if(next?.target===hit?.target&&next?.placement===hit?.placement)return;
 position.hit=next;
 window.clearTimeout(position.hover);
 const drag=shapeDrag(options,next);
 options.render(drag);
 const folder=canExpand(options,next,!drag.invalid);
 if(folder)position.hover=window.setTimeout(()=>options.onExpand(folder),475);
}

function dropAt(options:GestureOptions,point:Point) {
 const target=hitAt(options.tree,point);
 return target&&categoryDestination(options.rows,options.name,target.target,target.placement);
}

function startGesture(options:GestureOptions,start:Point,observe:Observe) {
 const controller=new window.AbortController();
 const {signal}=controller;
 const owner=scrollOwner(options.tree);
 const position:GesturePosition={point:start,hit:null,active:false};
 let scrollTimer:number|undefined;

 function dispose() {
  window.clearTimeout(holdTimer);
  window.clearTimeout(position.hover);
  window.clearInterval(scrollTimer);
  controller.abort();
 }

 function finish(destination:Destination|null,message?:string) {
  dispose();
  options.onStop(position.active);
  if(!position.active)return;
  options.render(null);
  if(destination)options.onMove(options.name,destination);
  else if(message)options.onNotice(message);
 }

 function move(point:Point) {
  position.point=point;
  if(position.active){followPointer(options.tree,point);updateTarget(options,position);return true;}
  if(Math.hypot(point.clientX-start.clientX,point.clientY-start.clientY)>10)finish(null);
  return false;
 }

 function activate() {
  position.active=true;
  options.onStart();
  followPointer(options.tree,position.point);
  options.render(shapeDrag(options,null));
  scrollTimer=window.setInterval(()=>{
   scrollAtEdge(owner,position.point);
   updateTarget(options,position);
  },35);
 }

 const holdTimer=window.setTimeout(activate,350);
 observe(move,end=>{
  const destination=dropAt(options,end);
  finish(destination,destination?undefined:'Choose a different drop location.');
 },()=>finish(null),signal);
 window.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  finish(null,'Category move cancelled.');
  const grip=options.tree.querySelector<HTMLElement>('.category-grip:focus');
  if(position.active)grip?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'});
 },{signal});
 window.addEventListener('blur',()=>finish(null),{signal});
 window.addEventListener('scroll',()=>{if(!position.active)finish(null);},{capture:true,signal});
 window.addEventListener('touchstart',event=>{if(event.touches.length>1)finish(null);},{signal});
 return dispose;
}

type Begin=(name:string,start:Point,observe:Observe)=>void;

function startPointer(event:PointerEvent<HTMLDivElement>,name:string,begin:Begin) {
 if(event.button!==0||event.pointerType==='touch')return;
 if(!rowControl(event.target))begin(name,event,pointerObserver(event.pointerId));
}

function startTouch(event:TouchEvent<HTMLDivElement>,name:string,begin:Begin) {
 if(event.touches.length!==1||rowControl(event.target))return;
 const touch=event.changedTouches[0];
 if(touch)begin(name,touch,touchObserver(touch.identifier));
}

export function focusGrip(tree:HTMLElement|null,name:string,preventScroll=false) {
 const rows=tree?.querySelectorAll<HTMLElement>('[data-category-name]');
 const row=Array.from(rows??[]).find(node=>node.dataset.categoryName===name);
 (row??tree)?.querySelector<HTMLButtonElement>('.category-grip')?.focus({preventScroll});
}

export function useCategoryDrag(options:Props) {
 const tree=useRef<HTMLDivElement>(null);
 const stop=useRef<(()=>void)|null>(null);
 const suppressRelease=useRef(false);
 const [drag,setDrag]=useState<Drag|null>(null);
 useEffect(()=>()=>stop.current?.(),[]);
 useLayoutEffect(()=>{
  if(!stop.current)return;
  stop.current();stop.current=null;setDrag(null);
  options.onNotice('Categories changed while you were editing. The list was refreshed; review the action and try again.');
 },[options.treeVersion,options.busy]);

 function begin(name:string,start:Point,observe:Observe) {
  const list=tree.current;
  if(!list||options.busy)return;
  if(stop.current)return;
  focusGrip(list,name,true);
  stop.current=startGesture({
   ...options,name,tree:list,render:setDrag,
   onStop:dragged=>{stop.current=null;suppressRelease.current=dragged;},
  },start,observe);
 }


 function clickCapture(event:MouseEvent<HTMLDivElement>) {
  if(event.detail===0||!suppressRelease.current)return;
  suppressRelease.current=false;
  event.preventDefault();
  event.stopPropagation();
 }

 return {
  tree,drag,clickCapture,handling:()=>Boolean(stop.current),
  resetRelease:()=>{suppressRelease.current=false;},
  pointerDown:(event:PointerEvent<HTMLDivElement>,name:string)=>startPointer(event,name,begin),
  touchStart:(event:TouchEvent<HTMLDivElement>,name:string)=>startTouch(event,name,begin),
 };
}
