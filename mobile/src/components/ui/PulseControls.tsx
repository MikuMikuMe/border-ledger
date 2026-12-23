import {pointIndex} from '../../../../shared/pulse-home';
import React,{useState} from 'react';
import {Pressable,Switch,Text,View,type SwitchProps,type ViewProps} from 'react-native';
import {focus,shape,space} from '../../../../shared/ui/pulse';
import {palette} from './palette';
import {pulseText} from './typography';
import type {FocusTarget} from '../../features/finance/accessibilityFocus';

type Theme={dark:boolean};
type Action={label:string;onPress():void};

export function Money({dark,amount,currency,hero}:Theme&{amount:string;currency:string;hero?:boolean}){
  const p=palette(dark);
  return <Text accessible accessibilityLabel={amount+' '+currency} style={[hero?pulseText.hero:pulseText.amount,{color:p.ink,flexShrink:1}]}>
    {amount.replace(/,/g,',\u200b')} <Text style={[hero?pulseText.section:pulseText.amount,{color:p.muted}]}>{currency}</Text>
  </Text>;
}

export function PulseSwitch({dark,...props}:Theme&SwitchProps){
  const p=palette(dark);
  return <Switch {...props} trackColor={{true:p.accent+'66',false:p.boundary}} thumbColor={props.value?p.accent:p.ink}/>;
}

type RowProps=Theme&Action&{selected?:boolean;primary?:boolean;buttonRef?:FocusTarget;children?:React.ReactNode};
export function PulseRow({dark,label,onPress,selected,primary,buttonRef,children}:RowProps){
  const p=palette(dark),[focused,setFocused]=useState(false);
  return <Pressable accessibilityLabel={label} accessibilityRole="button" accessibilityState={{selected}}
    ref={buttonRef} onPress={onPress} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
    android_ripple={{color:p.ripple}} style={({pressed})=>({
      flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:primary?'center':'space-between',
      minHeight:shape.target,minWidth:shape.target,padding:space.related,gap:space.related,borderRadius:shape.control,
      borderWidth:focus.width,borderColor:focused?p.comparison:'transparent',
      backgroundColor:primary?p.accent:pressed||selected?p.selection:'transparent',
    })}>
    <Text style={[pulseText.amount,{flexShrink:1,color:primary?p.onAccent:p.accent}]}>{selected?'✓ ':''}{label}</Text>
    {children}
  </Pressable>;
}

export function ActionMenu({dark,actions}:Theme&{actions:Action[]}){
  return <View>{actions.map(action=><PulseRow key={action.label} dark={dark} {...action}/>)}</View>;
}

export function Status({dark,message,undo}:Theme&{message:string;undo?:Action}){
  return <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:space.related}}>
    <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink,flexShrink:1}]}>{message}</Text>
    {undo?<PulseRow dark={dark} {...undo}/>:null}
  </View>;
}

type Selection=Theme&{inset?:number;allowReselect?:boolean;label:string;points:string[];index:number;onSelect(index:number):void;children?:React.ReactNode|((index:number)=>React.ReactNode)};
function chartContent({dark,children,points,index}:Selection,preview:number|null){
  const active=preview??index;
  if(typeof children==='function')return children(active);
  return <>{children}<Text style={[pulseText.body,{color:palette(dark).ink}]}>{points[active]}</Text></>;
}

function choosePoint({points,index,allowReselect,onSelect}:Selection,next:number){
  if(points[next]===undefined)return;
  if(allowReselect||next!==index)onSelect(next);
}

export function ChartSelection(props:Selection){
  const {label,points,index,inset}=props;
  const [preview,setPreview]=useState<number|null>(null);
  const width=React.useRef(0);
  const point=(x:number)=>pointIndex(x,width.current,points.length,inset);
  const start=React.useRef({x:0,y:0});
  if(!points.length)return null;
  const gesture:ViewProps={
    accessible:true,accessibilityRole:'adjustable',accessibilityLabel:label,
    accessibilityValue:{min:0,max:points.length-1,now:index,text:points[index]},
    accessibilityActions:[{name:'increment'},{name:'decrement'}],
    onAccessibilityAction:event=>choosePoint(props,index+(event.nativeEvent.actionName==='increment'?1:-1)),
    onTouchStart:({nativeEvent:{pageX:x,pageY:y}})=>{start.current={x,y};},
    onMoveShouldSetResponder:({nativeEvent:{pageX,pageY}})=>Math.abs(pageX-start.current.x)>Math.max(6,Math.abs(pageY-start.current.y)),
    onTouchEnd:({nativeEvent:{pageX,pageY,locationX}})=>{
      if(Math.hypot(pageX-start.current.x,pageY-start.current.y)<6&&preview===null)choosePoint(props,point(locationX));
    },
    onResponderGrant:event=>setPreview(point(event.nativeEvent.locationX)),
    onResponderMove:event=>setPreview(point(event.nativeEvent.locationX)),
    onResponderRelease:event=>{setPreview(null);choosePoint(props,point(event.nativeEvent.locationX));},
    onResponderTerminate:()=>setPreview(null),onResponderTerminationRequest:()=>true,
  };
  return <View {...gesture} collapsable={false} onLayout={event=>{width.current=event.nativeEvent.layout.width;}}
    style={{minHeight:shape.target,justifyContent:'center'}}>
    <View pointerEvents="none">{chartContent(props,preview)}</View>
  </View>;
}
