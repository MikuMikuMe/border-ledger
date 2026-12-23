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

export function useArrivalRows<T extends {id:string}>({rows,viewKey,reason,same,announce=newPaymentsAnnouncement}:{rows:T[];viewKey:string;reason?:ArrivalReason;same?:(before:T,after:T)=>boolean;announce?:(locale:Locale,count:number)=>string|null}){
  const locale=useMobileLanguage().language;
  const reduceMotion=useContext(ReducedMotionContext);
  const shownRef=useRef<T[]>(rows);
  const [view,setView]=useState<{rows:T[];plan:ArrivalPlan}>(()=>({rows,plan:planArrivals({previous:null,next:rows,reason:'initial'})}));
  const pending=useRef<{rows:T[];reason:ArrivalReason;viewKey:string}|null>(null);
  const previousKey=useRef(viewKey);
  const busy=useRef(false);
  const touching=useRef(false),scrolling=useRef(false);
  const viewable=useRef<string[]>([]);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [announcement,setAnnouncement]=useState<{text:string;sequence:number}|null>(null);
  const sequence=useRef(0);

  const visible=(id:string,next:readonly T[])=>{
    const seen=viewable.current;
    if(!seen.length)return true;
    const places=seen.map(item=>next.findIndex(row=>row.id===item)).filter(at=>at>=0);
    if(!places.length)return true;
    const first=Math.min(...places),last=Math.max(...places);
    const at=next.findIndex(row=>row.id===id);
    return at>=Math.max(0,first-2)&&at<=last+2;
  };

  const apply=useCallback((next:T[],nextReason:ArrivalReason,nextKey:string)=>{
    const changed=previousKey.current!==nextKey;
    const previous=changed?null:shownRef.current;
    const plan=planArrivals({
      previous,next,reason:nextReason,
      resting:!(touching.current||scrolling.current),
      reduceMotion,animating:busy.current,
      visible:id=>visible(id,next),same,
    });
    previousKey.current=nextKey;
    if(plan.defer){pending.current={rows:next,reason:nextReason,viewKey:nextKey};return;}
    pending.current=null;
    if(busy.current&&(plan.arrive.length||plan.leave.length||plan.moved.length)){
      // A second refresh during the first animation: the rows are shown where they belong without another animation.
      shownRef.current=next;setView({rows:next,plan:{...plan,entering:[],exiting:[],gliding:[],animate:false}});
      return;
    }
    const keep=plan.animate&&plan.exiting.length&&previous?withLeaving(previous,next,plan.exiting):next;
    const moving=arrivalsMove(plan,{resting:true,reducedMotion:reduceMotion,animating:busy.current});
    const live=moving?{...plan}:{...plan,entering:[],exiting:[],gliding:[],animate:false};
    if(!live.animate&&!plan.arrive.length&&!plan.leave.length&&!plan.moved.length&&unchanged(shownRef.current,keep,same))return;
    shownRef.current=keep;
    setView({rows:keep,plan:live});
    if(plan.announce>0){
      const text=announce(locale,plan.announce);
      if(text)setAnnouncement({text,sequence:++sequence.current});
    }
    if(reduceMotion||!live.animate){
      // Reduced motion or no movement: the rows are simply there.
      return;
    }
    busy.current=true;
    timer.current=setTimeout(()=>{
      busy.current=false;timer.current=null;
      if(shownRef.current===keep){shownRef.current=next;setView({rows:next,plan:{...live,entering:[],exiting:[],gliding:[],animate:false}});}
    },motion.exchange+60);
  },[locale,reduceMotion,same,announce]);

  const appliedInput=useRef<{rows:T[];viewKey:string;reason?:ArrivalReason}|null>(null);
  useEffect(()=>{
    // A re-render with the same ids and content (for example after our own setView, or a parent passing a fresh
    // array of equal rows) is not a new change.
    const last=appliedInput.current;
    if(last&&last.viewKey===viewKey&&last.reason===reason&&unchanged(last.rows,rows,same)&&last.rows.every((row,index)=>row.id===rows[index].id))return;
    appliedInput.current={rows,viewKey,reason};
    const changed=viewKey!==previousKey.current;
    const previousIds=changed?null:shownRef.current.map(row=>row.id);
    apply(rows,reason??arrivalReason(previousIds,rows.map(row=>row.id),changed),viewKey);
  },[rows,viewKey,reason,apply,same]);
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);

  const release=useCallback(()=>{
    if(touching.current||scrolling.current)return;
    const next=pending.current;
    if(next){pending.current=null;apply(next.rows,next.reason,next.viewKey);}
  },[apply]);

  const handlers=useMemo(()=>({
    onTouchStart:()=>{touching.current=true;},
    onTouchEnd:()=>{touching.current=false;release();},
    onTouchCancel:()=>{touching.current=false;release();},
    onScrollBeginDrag:()=>{scrolling.current=true;},
    onScrollEndDrag:()=>{scrolling.current=false;},
    onMomentumScrollBegin:()=>{scrolling.current=true;},
    onMomentumScrollEnd:()=>{scrolling.current=false;release();},
  }),[release]);

  const viewabilityConfig=useMemo(()=>({itemVisiblePercentThreshold:1}),[]);
  const onViewableItemsChanged=useRef((info:{viewableItems:{item?:{id?:string}|null;isViewable?:boolean}[]})=>{
    viewable.current=info.viewableItems.filter(entry=>entry.isViewable!==false).map(entry=>entry.item?.id).filter((id):id is string=>typeof id==='string');
  }).current;

  const {rows:displayed,plan}=view;
  const motionFor=(id:string):RowMotion=>{
    if(plan.entering.includes(id))return 'enter';
    if(plan.exiting.includes(id))return 'exit';
    if(plan.gliding.includes(id))return 'glide';
    return plan.animate?'glide':null;
  };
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

/** One row: opens its space and fades in, closes it when gone, or glides to a new place. */
export function ArrivalRow({motion,layout,reduced,dark,wash=true,children}:ArrivalRowProps){
  const bundle=arrivalMotionModule();
  // Without Reanimated's module (web build, plain test runner) the native layout animation already carried
  // the move; the row itself is a plain View and "reduce motion" was decided before it got here.
  if(!bundle)return <View style={styles.row}>{children}</View>;
  const AnimatedView=bundle.View;
  const entering=!reduced&&motion==='enter'?bundle.entering:undefined;
  const exiting=!reduced&&motion==='exit'?bundle.exiting:undefined;
  const layoutProp=!reduced&&layout?bundle.gliding:undefined;
  return <AnimatedView entering={entering} exiting={exiting} layout={layoutProp} style={styles.row}>
    {wash&&!reduced&&motion==='enter'&&<ArrivalWash dark={dark}/>}
    {children}
  </AnimatedView>;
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
