import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useRef,useState} from 'react';
import {ScrollView,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {organizerCopy} from '../../../../shared/category-organizer';
import {categoryDestination,type CategoryRow,type CategoryPlacement} from '../../../../src/domain/category-tree';

type PanEvent={x:number;y:number;canceled?:boolean};
type GestureConfig={activateAfterLongPress:number;runOnJS:boolean;shouldCancelWhenOutside:boolean;onBegin(event:PanEvent):void;onActivate(event:PanEvent):void;onUpdate(event:PanEvent):void;onDeactivate(event:PanEvent):void;onFinalize(event:PanEvent):void};
type GestureHandlerModule={GestureDetector:React.ComponentType<{gesture:unknown;children:React.ReactNode}>;GestureHandlerRootView?:React.ComponentType<{style?:object;children:React.ReactNode}>;usePanGesture(config:GestureConfig):unknown};
let gestureHandler:GestureHandlerModule|undefined;
try { gestureHandler=require('react-native-gesture-handler') as GestureHandlerModule; } catch { gestureHandler=undefined; }
const GestureDetector=gestureHandler?.GestureDetector??(({children}: {gesture:unknown;children:React.ReactNode})=><>{children}</>);
const GestureRoot=gestureHandler?.GestureHandlerRootView??(({children}: {style?:object;children:React.ReactNode})=><>{children}</>);
const usePanGesture=gestureHandler?.usePanGesture??((_config:GestureConfig) => ({}));

export type DragHighlight={name:string;zone:CategoryPlacement}|null;
const TOP_LEVEL_TARGET='';
type Frame={top:number;bottom:number};
type Props={
 dark?:boolean;
 rows:CategoryRow[];
 allRows:CategoryRow[];
 treeVersion?:string;
 busy:boolean;
 header:React.ReactNode;
 children:React.ReactNode;
 onDrop(source:string,target:string|null,zone:CategoryPlacement):void;
 onHighlight(value:DragHighlight):void;
 onHoverExpand(name:string):void;
 onCancel():void;
};

export function dragZone(offset:number,height:number):CategoryPlacement {
 const edge=Math.max(18,Math.min(height*.28,42));
 return offset<=edge?'before':offset>=height-edge?'after':'inside';
}

type Layout={
 frames:Map<string,Frame>;
 names:Set<string>;
 offset:number;
 height:number;
 width:number;
 contentHeight:number;
};
type Gesture={
 source:string|null;
 startY:number;
 startOffset:number;
 startVersion?:string;
 x:number;
 y:number;
 target:DragHighlight;
 hover?:ReturnType<typeof setTimeout>;
 edge?:ReturnType<typeof setInterval>;
 direction:number;
};
type Effects={
 highlight(value:DragHighlight):void;
 expand(name:string):void;
 drop(source:string,target:string|null,zone:CategoryPlacement):void;
 cancel():void;
 active(value:boolean):void;
 follow(x:number,y:number):void;
 valid(name:string,hit:NonNullable<DragHighlight>):boolean;
 scroll(y:number):void;
};
type Drag={layout:Layout;gesture:Gesture;effects:Effects};

function frameAt(layout:Layout,y:number) {
 for(const [name,frame] of layout.frames){
  if(!layout.names.has(name))continue;
  if(y>=frame.top&&y<frame.bottom)return {name,frame};
 }
 return null;
}

function within(point:number,size:number){return point>=0&&point<=size;}

function hitAt({layout,gesture}:Drag):DragHighlight {
 const {x,y,source}=gesture;
 if(!within(x,layout.width)||!within(y,layout.height))return null;
 const point=y+layout.offset;
 const hit=frameAt(layout,point);
 if(!hit||hit.name===source)return null;
 if(hit.name===TOP_LEVEL_TARGET)return {name:hit.name,zone:'inside'};
 return {name:hit.name,zone:dragZone(point-hit.frame.top,hit.frame.bottom-hit.frame.top)};
}

function sameTarget(left:DragHighlight,right:DragHighlight) {
 return left?.name===right?.name&&left?.zone===right?.zone;
}

function validTarget(drag:Drag){
 const hit=hitAt(drag),name=drag.gesture.source;
 if(!hit||!name)return null;
 return drag.effects.valid(name,hit)?hit:null;
}

function setTarget(drag:Drag) {
 const {gesture,effects}=drag;
 const before=gesture.target,after=validTarget(drag);
 if(sameTarget(before,after))return;
 clearTimeout(gesture.hover);
 gesture.target=after;
 effects.highlight(after);
 if(after?.zone!=='inside')return;
 if(after.name!==TOP_LEVEL_TARGET)gesture.hover=setTimeout(()=>effects.expand(after.name),500);
}

function stopEdge(gesture:Gesture) {
 clearInterval(gesture.edge);
 gesture.edge=undefined;
 gesture.direction=0;
}

function scrollTick(drag:Drag) {
 const {gesture,layout,effects}=drag;
 const limit=Math.max(0,layout.contentHeight-layout.height);
 const offset=Math.max(0,Math.min(limit,layout.offset+gesture.direction*12));
 if(offset===layout.offset)return;
 layout.offset=offset;
 effects.scroll(offset);
 setTarget(drag);
}

function trackEdge(drag:Drag) {
 const {gesture,layout}=drag;
 const distance=Math.min(56,layout.height/4);
 const direction=gesture.y<distance?-1:gesture.y>layout.height-distance?1:0;
 if(gesture.direction===direction)return;
 stopEdge(gesture);
 if(!direction)return;
 gesture.direction=direction;
 gesture.edge=setInterval(()=>scrollTick(drag),50);
}

function activate({layout,gesture,effects}:Drag) {
 const hit=frameAt(layout,gesture.startY);
 if(gesture.startOffset!==layout.offset){effects.cancel();return;}
 if(!hit?.name){effects.cancel();return;}
 gesture.source=hit.name;
 effects.active(true);
}

function update(drag:Drag,event:PanEvent) {
 if(!drag.gesture.source)return;
 drag.gesture.x=event.x;
 drag.gesture.y=event.y;
 drag.effects.follow(event.x,event.y);
 setTarget(drag);
 trackEdge(drag);
}

function deactivate(drag:Drag,event:PanEvent) {
 const {gesture,effects}=drag;
 stopEdge(gesture);
 if(event.canceled||!gesture.source)return;
 gesture.x=event.x;gesture.y=event.y;
 const target=validTarget(drag);
 if(!target)return;
 effects.drop(gesture.source,target.name===TOP_LEVEL_TARGET?null:target.name,target.zone);
}

function reset({gesture,effects}:Drag) {
 stopEdge(gesture);
 clearTimeout(gesture.hover);
 gesture.source=null;
 gesture.target=null;
 effects.highlight(null);
 effects.active(false);
}

function useCategoryDrag(props:Props) {
 const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
 const layout=useRef<Layout>({frames:new Map(),names:new Set(),offset:0,height:0,width:0,contentHeight:0}).current;
 const gesture=useRef<Gesture>({source:null,startY:0,startOffset:0,x:0,y:0,target:null,direction:0}).current;
 const [dragging,setDragging]=useState(false);
 const lift=useRef<React.ComponentRef<typeof View>>(null);
 const currentVersion=useRef(props.treeVersion);
 currentVersion.current=props.treeVersion;
 const [highlight,setHighlight]=useState<DragHighlight>(null);
 const available=()=>!props.busy&&gesture.startVersion===currentVersion.current;
 layout.names=new Set([TOP_LEVEL_TARGET,...props.rows.map(row=>row.category.name)]);
 const effects:Effects={
  highlight:value=>{setHighlight(value);props.onHighlight(value);},
  expand:props.onHoverExpand,drop:props.onDrop,cancel:props.onCancel,active:setDragging,
  valid:(name,hit)=>available()&&Boolean(categoryDestination(props.allRows,name,hit.name||null,hit.zone)),
  follow:(x,y)=>lift.current?.setNativeProps({style:liftPosition(layout,x,y)}),
  scroll:y=>scroll.current?.scrollTo({y,animated:false}),
 };
 const drag={layout,gesture,effects};
 useEffect(()=>()=>{stopEdge(gesture);clearTimeout(gesture.hover);},[gesture]);
 useEffect(()=>{
  if(gesture.source&&!available())reset(drag);
 },[props.treeVersion,props.busy]);
 const pan=usePanGesture({
  activateAfterLongPress:350,runOnJS:true,shouldCancelWhenOutside:false,
  onBegin:event=>{
   gesture.startY=event.y+layout.offset;gesture.startOffset=layout.offset;gesture.startVersion=props.treeVersion;
   gesture.x=event.x;gesture.y=event.y;
  },
  onActivate:()=>{if(available())activate(drag);},
  onUpdate:event=>update(drag,event),
  onDeactivate:event=>deactivate(drag,event),
  onFinalize:()=>reset(drag),
 });
 const register=(name:string)=>(event:{nativeEvent:{layout:{y:number;height:number}}})=>{
  const {y,height}=event.nativeEvent.layout;
  layout.frames.set(name,{top:y,bottom:y+height});
 };
 return {lift,gesture,scroll,layout,pan,dragging,highlight,register};
}

type RowLayout=(event:{nativeEvent:{layout:{y:number;height:number}}})=>void;

function liftPosition(layout:Layout,x:number,y:number){
 return {left:Math.max(0,Math.min(x-60,layout.width-216)),top:Math.max(0,y-80)};
}

function TopLevelDrop({dark,highlighted,onLayout}:{dark:boolean;highlighted:boolean;onLayout:RowLayout}) {
  const {t:translateUi}=useMobileLanguage();

 const colors=palette(dark);
 return <View onLayout={onLayout} accessibilityLabel={translateUi("Top level drop target")} style={{
  minHeight:48,borderRadius:12,paddingHorizontal:12,justifyContent:'center',
  backgroundColor:highlighted?colors.selection:'transparent',
 }}>
  <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
   <Text style={{...pulseText.support,color:colors.muted}}>{translateUi("Top level")}</Text>
   {highlighted?<Text accessibilityLiveRegion="polite" style={{color:colors.accent}}>{translateUi("Release to move here")}</Text>:null}
  </View>
 </View>;
}

export function CategoryOrganizer(props:Props) {
  const {t:translateUi}=useMobileLanguage();

 const {lift,gesture,scroll,layout,pan,dragging,highlight,register}=useCategoryDrag(props);
 const colors=palette(Boolean(props.dark)),copy=organizerCopy(useMobileLanguage().language);
 const path=highlight&&props.rows.find(row=>row.category.name===highlight.name)?.path.join(' / ');
 return <GestureRoot style={{flex:1}}><GestureDetector gesture={pan}>
  <View accessibilityLabel={translateUi("Category organizer")} style={{flex:1}}>
   <ScrollView ref={scroll} scrollEnabled={!dragging} nestedScrollEnabled keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
    onLayout={event=>{layout.height=event.nativeEvent.layout.height;layout.width=event.nativeEvent.layout.width;}}
    onContentSizeChange={(_width,height)=>{layout.contentHeight=height;}}
    onScroll={event=>{layout.offset=event.nativeEvent.contentOffset.y;}}>
    {props.header}
    {React.Children.map(props.children,(child,index)=>{
     const row=props.rows[index];
     return row?<View key={row.category.name} onLayout={register(row.category.name)}>{child}</View>:child;
    })}
    {dragging&&<TopLevelDrop dark={Boolean(props.dark)} highlighted={highlight?.name===TOP_LEVEL_TARGET} onLayout={register(TOP_LEVEL_TARGET)}/>}
   </ScrollView>
   {dragging&&<View ref={lift} pointerEvents="none" style={{...liftPosition(layout,gesture.x,gesture.y),position:'absolute',width:216,maxWidth:'100%',padding:12,borderWidth:1,borderRadius:12,borderColor:colors.boundary,backgroundColor:colors.surface,elevation:4}}>
    <Text style={{...pulseText.amount,color:colors.text}}>{gesture.source}</Text>
    {highlight&&<Text accessibilityLiveRegion="polite" style={{...pulseText.support,color:colors.accent}}>{path?copy(highlight.zone)+' · '+path:translateUi('Top level')}</Text>}
   </View>}
  </View>
 </GestureDetector></GestureRoot>;
}
