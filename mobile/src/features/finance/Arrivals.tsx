import React,{useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import * as ReactNative from 'react-native';
import {StyleSheet,Text,View} from 'react-native';
import {planArrivals,withLeaving,newPaymentsAnnouncement,arrivalReason,arrivalsMove,type ArrivalPlan,type ArrivalReason} from '../../../../shared/arrivals';
import {motion} from '../../../../shared/ui/pulse';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {palette} from '../../components/ui/palette';
import {arrivalMotionModule} from './arrivalModule';
import type {Locale} from '../../../../shared/i18n/locales';

export {arrivalMotionModule};
export type RowMotion='enter'|'exit'|'glide'|null;

/**
 * The rows to display now and what each one may do. Every rule about movement lives in shared/arrivals.ts:
 * which rows arrive, wait for rest, glide, or are only replaced.
 *
 * On a device Reanimated animates entering, exiting and item layout on the UI thread. When its module is not
 * loaded (test runners outside Metro, or a platform without the native module) the native layout animation
 * carries the same decision, and the row props still say what would move so tests can read them.
 */
function unchanged<T extends {id:string}>(shown:readonly T[], next:readonly T[], same?:(before:T,after:T)=>boolean){
  if(shown.length!==next.length)return false;
  return shown.every((item,index)=>{
    const other=next[index];
    if(item===other)return true;
    return !!same&&item.id===other.id&&same(item,other);
  });
}

function motionForPlan(plan:ArrivalPlan){
  return (id:string):RowMotion=>{
    if(plan.entering.includes(id))return 'enter';
    if(plan.exiting.includes(id))return 'exit';
    if(plan.gliding.includes(id))return 'glide';
    return plan.animate?'glide':null;
  };
}
function placesIn<T extends {id:string}>(seen:readonly string[],next:readonly T[]){
  const places:number[]=[];
  for(const id of seen){
    const at=next.findIndex(row=>row.id===id);
    if(at>=0)places.push(at);
  }
  return places;
}
function isVisiblePlace(at:number,places:readonly number[]){
  if(!places.length)return true;
  const first=Math.min(...places),last=Math.max(...places);
  return at>=Math.max(0,first-2)&&at<=last+2;
}
function hasPlanMovement(plan:ArrivalPlan){
  return Boolean(plan.arrive.length||plan.leave.length||plan.moved.length);
}
function hasExitingMovement(plan:ArrivalPlan){
  return Boolean(plan.animate&&plan.exiting.length);
}
function keepRows<T extends {id:string}>(plan:ArrivalPlan,previous:readonly T[]|null,next:readonly T[]){
  if(!hasExitingMovement(plan))return [...next];
  if(!previous)return [...next];
  return withLeaving([...previous],[...next],plan.exiting);
}
function livePlan(plan:ArrivalPlan,moving:boolean){
  return moving?{...plan}:{...plan,entering:[],exiting:[],gliding:[],animate:false};
}
type UnchangedRequest<T extends {id:string}>={plan:ArrivalPlan;live:ArrivalPlan;shown:readonly T[]|undefined;keep:readonly T[];same?:(before:T,after:T)=>boolean};
function isUnchangedArrival<T extends {id:string}>(request:UnchangedRequest<T>){
  if(request.live.animate)return false;
  if(hasPlanMovement(request.plan))return false;
  if(!request.shown)return false;
  return unchanged(request.shown,request.keep,request.same);
}
function shouldStartTimer(reduceMotion:boolean,live:ArrivalPlan){
  if(reduceMotion)return false;
  return live.animate;
}
function announcementText(announce:(locale:Locale,count:number)=>string|null,locale:Locale,count:number){
  if(count<=0)return null;
  return announce(locale,count);
}
type AppliedInput<T>={rows:T[];viewKey:string;reason?:ArrivalReason};
type SameAppliedRequest<T extends {id:string}>={last:AppliedInput<T>|null;rows:T[];viewKey:string;reason:ArrivalReason|undefined;same?:(before:T,after:T)=>boolean};
function sameAppliedInput<T extends {id:string}>(request:SameAppliedRequest<T>){
  if(!request.last)return false;
  if(request.last.viewKey!==request.viewKey)return false;
  if(request.last.reason!==request.reason)return false;
  if(!unchanged(request.last.rows,request.rows,request.same))return false;
  return request.last.rows.every((row,index)=>row.id===request.rows[index].id);
}
function resting(touching:boolean,scrolling:boolean){
  return !(touching||scrolling);
}
function busyMoving(plan:ArrivalPlan){
  return hasPlanMovement(plan);
}
function emptyPlan(plan:ArrivalPlan){
  return {...plan,entering:[],exiting:[],gliding:[],animate:false};
}
function visibleIds(info:{viewableItems:{item?:{id?:string}|null;isViewable?:boolean}[]}){
  const ids:string[]=[];
  for(const entry of info.viewableItems){
    if(entry.isViewable===false)continue;
    const id=entry.item?.id;
    if(typeof id==='string')ids.push(id);
  }
  return ids;
}

type ArrivalState<T>={rows:T[];plan:ArrivalPlan};
type PendingArrival<T>={rows:T[];reason:ArrivalReason;viewKey:string};
type ArrivalHandlers={onTouchStart():void;onTouchEnd():void;onTouchCancel():void;onScrollBeginDrag():void;onScrollEndDrag():void;onMomentumScrollBegin():void;onMomentumScrollEnd():void};
type ArrivalApply<T>={next:T[];nextReason:ArrivalReason;nextKey:string;locale:Locale;reduceMotion:boolean;same?:(before:T,after:T)=>boolean;announce:(locale:Locale,count:number)=>string|null};
type ArrivalApplyContext<T>={shownRef:React.MutableRefObject<T[]>;pending:React.MutableRefObject<PendingArrival<T>|null>;previousKey:React.MutableRefObject<string>;busy:React.MutableRefObject<boolean>;touching:React.MutableRefObject<boolean>;scrolling:React.MutableRefObject<boolean>;viewable:React.MutableRefObject<string[]>;timer:React.MutableRefObject<ReturnType<typeof setTimeout>|null>;sequence:React.MutableRefObject<number>;setView:React.Dispatch<React.SetStateAction<ArrivalState<T>>>;setAnnouncement:React.Dispatch<React.SetStateAction<{text:string;sequence:number}|null>>};

function arrivalVisible<T extends {id:string}>(viewable:React.MutableRefObject<string[]>,id:string,next:readonly T[]){
  const seen=viewable.current;
  if(!seen.length)return true;
  const places=placesIn(seen,next);
  if(!places.length)return true;
  const at=next.findIndex(row=>row.id===id);
  return isVisiblePlace(at,places);
}
function previousForKey<T>(context:ArrivalApplyContext<T>,nextKey:string){
  return context.previousKey.current===nextKey?context.shownRef.current:null;
}
function deferArrival<T>(context:ArrivalApplyContext<T>,plan:ArrivalPlan,request:ArrivalApply<T>){
  if(!plan.defer)return false;
  context.pending.current={rows:request.next,reason:request.nextReason,viewKey:request.nextKey};
  return true;
}
function applyWhileBusy<T>(context:ArrivalApplyContext<T>,plan:ArrivalPlan,next:T[]){
  if(!context.busy.current)return false;
  if(!busyMoving(plan))return false;
  // A second refresh during the first animation: the rows are shown where they belong without another animation.
  context.shownRef.current=next;context.setView({rows:next,plan:emptyPlan(plan)});
  return true;
}
type ShowArrival<T>={context:ArrivalApplyContext<T>;request:ArrivalApply<T>;plan:ArrivalPlan;live:ArrivalPlan;keep:T[]};
function showArrival<T>(show:ShowArrival<T>){
  show.context.shownRef.current=show.keep;
  show.context.setView({rows:show.keep,plan:show.live});
  const text=announcementText(show.request.announce,show.request.locale,show.plan.announce);
  if(text)show.context.setAnnouncement({text,sequence:++show.context.sequence.current});
}
function scheduleArrivalFinish<T>(context:ArrivalApplyContext<T>,next:T[],live:ArrivalPlan,keep:T[]){
  context.busy.current=true;
  context.timer.current=setTimeout(()=>{
    context.busy.current=false;context.timer.current=null;
    if(context.shownRef.current===keep){context.shownRef.current=next;context.setView({rows:next,plan:emptyPlan(live)});}
  },motion.exchange+60);
}
function applyArrival<T extends {id:string}>(context:ArrivalApplyContext<T>,request:ArrivalApply<T>){
  const {next,nextReason,nextKey,reduceMotion,same}=request;
  const previous=previousForKey(context,nextKey);
  const plan=planArrivals({
    previous:previous?[...previous]:null,next:[...next],reason:nextReason,
    resting:resting(context.touching.current,context.scrolling.current),
    reduceMotion,animating:context.busy.current,
    visible:id=>arrivalVisible(context.viewable,id,next),same,
  });
  context.previousKey.current=nextKey;
  if(deferArrival(context,plan,request))return;
  context.pending.current=null;
  if(applyWhileBusy(context,plan,next))return;
  const keep=keepRows(plan,previous,next);
  const moving=arrivalsMove(plan,{resting:true,reducedMotion:reduceMotion,animating:context.busy.current});
  const live=livePlan(plan,moving);
  if(isUnchangedArrival({plan,live,shown:context.shownRef.current,keep,same}))return;
  showArrival({context,request,plan,live,keep});
  if(!shouldStartTimer(reduceMotion,live)){
    // Reduced motion or no movement: the rows are simply there.
    return;
  }
  scheduleArrivalFinish(context,next,live,keep);
}
function releaseArrival<T>(touching:React.MutableRefObject<boolean>,scrolling:React.MutableRefObject<boolean>,pending:React.MutableRefObject<PendingArrival<T>|null>,apply:(rows:T[],reason:ArrivalReason,viewKey:string)=>void){
  if(touching.current||scrolling.current)return;
  const next=pending.current;
  if(next){pending.current=null;apply(next.rows,next.reason,next.viewKey);}
}

function useArrivalHandlers(touching:React.RefObject<boolean>,scrolling:React.RefObject<boolean>,onRelease:()=>void):ArrivalHandlers{
  const releaseOnEnd=onRelease;
  return useMemo(()=>({
    onTouchStart:()=>{touching.current=true;},
    onTouchEnd:()=>{touching.current=false;releaseOnEnd();},
    onTouchCancel:()=>{touching.current=false;releaseOnEnd();},
    onScrollBeginDrag:()=>{scrolling.current=true;},
    onScrollEndDrag:()=>{scrolling.current=false;},
    onMomentumScrollBegin:()=>{scrolling.current=true;},
    onMomentumScrollEnd:()=>{scrolling.current=false;releaseOnEnd();},
  }),[touching,scrolling,releaseOnEnd]);
}
function useViewableItems(viewable:React.RefObject<string[]>){
  return useRef((info:{viewableItems:{item?:{id?:string}|null;isViewable?:boolean}[]})=>{
    viewable.current=visibleIds(info);
  }).current;
}

export function useArrivalRows<T extends {id:string}>({rows,viewKey,reason,same,announce=newPaymentsAnnouncement}:{rows:T[];viewKey:string;reason?:ArrivalReason;same?:(before:T,after:T)=>boolean;announce?:(locale:Locale,count:number)=>string|null}){
  const locale=useMobileLanguage().language;
  const reduceMotion=useContext(ReducedMotionContext);
  const shownRef=useRef<T[]>(rows);
  const [view,setView]=useState<ArrivalState<T>>(()=>({rows,plan:planArrivals({previous:null,next:rows,reason:'initial'})}));
  const pending=useRef<PendingArrival<T>|null>(null);
  const previousKey=useRef(viewKey);
  const busy=useRef(false);
  const touching=useRef(false),scrolling=useRef(false);
  const viewable=useRef<string[]>([]);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [announcement,setAnnouncement]=useState<{text:string;sequence:number}|null>(null);
  const sequence=useRef(0);

  const context:ArrivalApplyContext<T>={shownRef,pending,previousKey,busy,touching,scrolling,viewable,timer,sequence,setView,setAnnouncement};
  const apply=useCallback((next:T[],nextReason:ArrivalReason,nextKey:string)=>{
    applyArrival(context,{next,nextReason,nextKey,locale,reduceMotion,same,announce});
  },[locale,reduceMotion,same,announce]);

  const appliedInput=useRef<{rows:T[];viewKey:string;reason?:ArrivalReason}|null>(null);
  useEffect(()=>{
    // A re-render with the same ids and content (for example after our own setView, or a parent passing a fresh
    // array of equal rows) is not a new change.
    const last=appliedInput.current;
    if(sameAppliedInput({last,rows,viewKey,reason,same}))return;
    appliedInput.current={rows,viewKey,reason};
    const changed=viewKey!==previousKey.current;
    const previousIds=changed?null:shownRef.current.map(row=>row.id);
    apply(rows,reason??arrivalReason(previousIds,rows.map(row=>row.id),changed),viewKey);
  },[rows,viewKey,reason,apply,same]);
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);

  const release=useCallback(()=>{
    releaseArrival(touching,scrolling,pending,apply);
  },[apply]);

  const handlers=useArrivalHandlers(touching,scrolling,release);

  const viewabilityConfig=useMemo(()=>({itemVisiblePercentThreshold:1}),[]);
  const onViewableItemsChanged=useViewableItems(viewable);

  const {rows:displayed,plan}=view;
  const motionFor=motionForPlan(plan);
  // A change that waited while a finger or fling was active is applied once the list is free again.
  useEffect(()=>{if(pending.current)release();});
  return {rows:displayed,motion:motionFor,animateLayout:plan.animate,announcement,handlers,onViewableItemsChanged,viewabilityConfig};
}

/** The Selection colour behind a new row, fading away within about a second. */
export function ArrivalWash({dark}:{dark:boolean}){
  const bundle=arrivalMotionModule();
  const opacity=bundle?.useSharedValue(1)??{value:1};
  useEffect(()=>{
    if(bundle)opacity.value=bundle.withTiming(0,{duration:motion.exchange*5,easing:bundle.Easing.out(bundle.Easing.quad)});
  },[bundle,opacity]);
  const animated=bundle?bundle.useAnimatedStyle(()=>({opacity:opacity.value})):{opacity:opacity.value};
  if(!bundle)return null;
  const AnimatedView=bundle.View;
  return <AnimatedView pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.wash,{backgroundColor:palette(dark).selection},animated]}/>;
}

type ArrivalRowProps={motion:RowMotion;layout:boolean;reduced:boolean;dark:boolean;wash?:boolean;children:React.ReactNode};

function motionAnimation(bundle:ReturnType<typeof arrivalMotionModule>,motion:RowMotion,reduced:boolean,kind:'enter'|'exit'){
  if(!bundle||reduced)return undefined;
  if(kind==='enter')return motion==='enter'?bundle.entering:undefined;
  return motion==='exit'?bundle.exiting:undefined;
}
function layoutAnimation(bundle:ReturnType<typeof arrivalMotionModule>,layout:boolean,reduced:boolean){
  if(!bundle||reduced)return undefined;
  return layout?bundle.gliding:undefined;
}
function showsWash(wash:boolean|undefined,reduced:boolean,motion:RowMotion){
  return Boolean(wash)&&!reduced&&motion==='enter';
}
function ArrivalRowFallback({children}:{children:React.ReactNode}){
  // Without Reanimated's module (web build, plain test runner) the native layout animation already carried
  // the move; the row itself is a plain View and "reduce motion" was decided before it got here.
  return <View style={styles.row}>{children}</View>;
}
function ArrivalRowAnimated({motion,layout,reduced,dark,wash=true,children,bundle}:ArrivalRowProps&{bundle:NonNullable<ReturnType<typeof arrivalMotionModule>>}){
  const AnimatedView=bundle.View;
  return <AnimatedView entering={motionAnimation(bundle,motion,reduced,'enter')} exiting={motionAnimation(bundle,motion,reduced,'exit')} layout={layoutAnimation(bundle,layout,reduced)} style={styles.row}>
    {showsWash(wash,reduced,motion)&&<ArrivalWash dark={dark}/>}
    {children}
  </AnimatedView>;
}

/** One row: opens its space and fades in, closes it when gone, or glides to a new place. */
export function ArrivalRow(props:ArrivalRowProps){
  const bundle=arrivalMotionModule();
  if(!bundle)return <ArrivalRowFallback>{props.children}</ArrivalRowFallback>;
  return <ArrivalRowAnimated {...props} bundle={bundle}/>;
}

export function ArrivalAnnouncement({announcement}:{announcement:{text:string;sequence:number}|null}){
  return <View accessibilityLiveRegion="polite" style={styles.sr}>{announcement?<Text key={announcement.sequence}>{announcement.text}</Text>:null}</View>;
}

type ListComponent=(props:Record<string,unknown>)=>React.ReactElement;
function nativeList():ListComponent|null{
  try{return ((ReactNative as unknown as {FlatList?:ListComponent}).FlatList)??null;}catch{return null;}
}

/** The list stays a FlatList with recycling; Reanimated only adds item layout and entering/exiting. */
export function ActivityArrivalList(props:Record<string,unknown>){
  const bundle=arrivalMotionModule();
  const List=bundle?.FlatList??nativeList();
  if(List)return <List {...(props as Record<string,unknown>)}/>;
  // Test runners whose react-native stand-in has no FlatList still get the same rows and wrappers.
  const data=(props.data as {id?:string}[]|undefined)??[];
  const keyExtractor=props.keyExtractor as ((item:unknown,index:number)=>string)|undefined;
  const renderItem=props.renderItem as ((info:{item:unknown;index:number})=>React.ReactNode)|undefined;
  return <View>
    {props.ListHeaderComponent as React.ReactNode}
    {data.map((item,index)=><React.Fragment key={keyExtractor?keyExtractor(item,index):index}>{renderItem?.({item,index})}</React.Fragment>)}
    {!data.length?(props.ListEmptyComponent as React.ReactNode):null}
    {props.ListFooterComponent as React.ReactNode}
  </View>;
}

const styles=StyleSheet.create({
  row:{position:'relative'},
  wash:{position:'absolute',top:0,right:0,bottom:0,left:0,borderRadius:12},
  sr:{position:'absolute',width:1,height:1,overflow:'hidden'},
});
