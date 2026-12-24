import React,{memo,useMemo,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import {Canvas,Group,Path,Line,LinearGradient,DashPathEffect,vec} from '@shopify/react-native-skia';
import {chartInset,type chartPresentation,plot} from '../../../../shared/pulse-home';
import type {HomeCopy} from '../../../../shared/i18n/pulse-home';
import {ChartSelection} from '../../components/ui/PulseControls';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';

type Series=ReturnType<typeof chartPresentation>;
type Props={dark:boolean;series:Series;copy:HomeCopy;select(day:string):void};

// One chart height for the chart and its loading skeleton, so the placeholder
// the skeleton reserves cannot drift from the chart that replaces it.
export function chartBlockHeight(height:number){
  return height<700?96:150;
}

export function HomeChart(props:Props){
  const {series:{lane,points,index},copy,dark,select}=props;
  return <ChartSelection inset={chartInset} allowReselect dark={dark} label={copy.text('spending')} index={index}
    points={points.map(point=>copy.summary(point,lane.currency).join(', '))}
    onSelect={i=>select(points[i].end)}>
    {active=><Trace {...props} active={active}/>}
  </ChartSelection>;
}

function Trace({dark,series,active,copy}:Props&{active:number}){
  const [width,setWidth]=useState(0);
  const {fontScale,height}=useWindowDimensions();
  const fullHeight=chartBlockHeight(height);
  const {points,prior}=series;
  const graph=useMemo(()=>plot(points,prior,width,fullHeight),[points,prior,width,fullHeight]);

  // Only the marker moves while somebody scrubs. Drawing the curves again for each day made older phones late.
  return <>
    <View accessible={false} onLayout={event=>setWidth(event.nativeEvent.layout.width)}
      style={{height:fullHeight,overflow:'hidden'}}>
      <Curves {...{dark,width,graph}} height={fullHeight}/>
      <Marker {...{graph,points,active,dark}} height={fullHeight}/>
    </View>
    <Axis {...{dark,series,width,active,copy,graph,fontScale}}/>
  </>;
}

const Curves=memo(function Curves({dark,width,graph,height}:{dark:boolean;width:number;graph:ReturnType<typeof plot>;height:number}){
  const p=palette(dark);
  return <Canvas style={{height}}><Group clip={{x:0,y:0,width,height}}>
      {[.25,.6,1].map(factor=><Line key={factor} p1={vec(0,(height-8)*factor)} p2={vec(width,(height-8)*factor)}
        color={p.boundary} opacity={.5}><DashPathEffect intervals={[3,5]}/></Line>)}
      {graph.fill&&<Path path={graph.fill}><LinearGradient start={vec(0,0)} end={vec(0,height)}
        colors={[p.accent+'2B',p.accent+'00']}/></Path>}
      {graph.prior&&<Path path={graph.prior} color={p.comparison} style="stroke" strokeCap="round" strokeWidth={2.5}>
        <DashPathEffect intervals={[5,6]}/></Path>}
      {graph.current&&<Path path={graph.current} color={p.accent} style="stroke" strokeCap="round" strokeWidth={3}/>}
  </Group></Canvas>;
});

type LabelProps={left:number;size:number;scale:number;text:string|number;dark:boolean;on?:boolean;shown?:boolean};
const AxisLabel=memo(function AxisLabel({left,size,scale,text,dark,on=false,shown=true}:LabelProps){
  const p=palette(dark);
  return <View style={{position:'absolute',left:0,width:size,minHeight:36*scale,transform:[{translateX:left}],
    borderRadius:20*scale,justifyContent:'center',backgroundColor:on?p.selection:'transparent',opacity:shown?1:0}}>
    <Text style={[pulseText.support,{textAlign:'center',color:on?p.accent:p.muted}]}>{text}</Text>
  </View>;
});

function Axis({dark,series,width,active,copy,graph,fontScale}:{
  dark:boolean;series:Series;width:number;active:number;copy:HomeCopy;
  graph:ReturnType<typeof plot>;fontScale:number;
}){
  const {points,axis}=series;
  const size=Math.min(width,{dayNumber:36,shortDate:96,monthYear:108,dated:140}[axis]*fontScale);
  const stride=Math.max(1,Math.ceil((points.length-1)*size*1.5/Math.max(1,width-2*chartInset)));
  const leftAt=(index:number)=>Math.max(0,Math.min(width-size,graph.x(index)-size/2));
  const selected=leftAt(active);
  // The chart itself says each day and amount, so bare axis labels would only be extra stops.
  // Every label stays mounted. Adding and removing views for each day made scrubbing late on older phones.
  return <View importantForAccessibility="no-hide-descendants" style={{height:40*fontScale}}>
      {points.map((point,i)=>i%stride===0&&<AxisLabel key={point.end} {...{dark,size}} scale={fontScale} text={copy[axis](point.end)} left={leftAt(i)}
        shown={Math.abs(i-active)>=stride&&Math.abs(leftAt(i)-selected)>=size}/>)}
      {points[active]&&<AxisLabel on {...{dark,size}} scale={fontScale} text={copy[axis](points[active].end)} left={selected}/>}
  </View>;
}

// A see-through colour, not a see-through view. The view would need its own layer in every frame.
function Dot({x,y,radius,color}:{x:number;y:number;radius:number;color:string}){
  return <View style={{position:'absolute',left:-radius,top:-radius,width:2*radius,height:2*radius,borderRadius:radius,backgroundColor:color,transform:[{translateX:x},{translateY:y}]}}/>;
}

function Marker({graph,points,active,dark,height}:{
  graph:ReturnType<typeof plot>;points:Series['points'];active:number;dark:boolean;height:number;
}){
  const p=palette(dark),value=points[active]?.throughMinor;
  if(value==null){
    const last=points.findIndex(point=>point.throughMinor===null)-1;
    const covered=points[last]?.throughMinor;
    return covered==null?null:<Dot x={graph.x(last)} y={graph.y(covered)} radius={4} color={p.accent}/>;
  }
  const x=graph.x(active),y=graph.y(value);
  return <>
    <View style={{position:'absolute',left:-.5,top:0,width:1,height:Math.max(0,height-8-y),backgroundColor:p.accent+'66',transform:[{translateX:x},{translateY:y}]}}/>
    <Dot x={x} y={y} radius={12} color={p.accent+'26'}/>
    <Dot x={x} y={y} radius={7} color={p.accent}/>
    <Dot x={x} y={y} radius={4} color={p.canvas}/>
  </>;
}
