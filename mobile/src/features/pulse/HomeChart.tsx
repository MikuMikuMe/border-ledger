import React,{useMemo,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import {Canvas,Group,Path,Line,LinearGradient,DashPathEffect,Circle,vec} from '@shopify/react-native-skia';
import {chartInset,type chartPresentation,plot} from '../../../../shared/pulse-home';
import type {HomeCopy} from '../../../../shared/i18n/pulse-home';
import {ChartSelection} from '../../components/ui/PulseControls';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';

type Series=ReturnType<typeof chartPresentation>;
type Props={dark:boolean;series:Series;copy:HomeCopy;compact:boolean;select(day:string):void};

export function HomeChart(props:Props){
  const {series:{lane,points,index},copy,dark,compact,select}=props;
  return <ChartSelection readOnly={compact} inset={chartInset} allowReselect dark={dark} label={copy.text('spending')} index={index}
    points={compact?[]:points.map(point=>copy.summary(point,lane.currency).join(', '))}
    onSelect={i=>select(points[i].end)}>
    {active=><Trace {...props} active={active}/>}
  </ChartSelection>;
}

const fullHeight=150,compactHeight=64;
function Trace({dark,compact,series,active,copy}:Props&{active:number}){
  const [width,setWidth]=useState(0);
  const {fontScale}=useWindowDimensions();
  const {points,prior}=series;
  const graph=useMemo(()=>plot(points,prior,width,fullHeight),[points,prior,width]);
  const small=useMemo(()=>plot(points,prior,width,compactHeight),[points,prior,width]);

  // A layout offset can resize the Android texture by one pixel when Yoga rounds its edges.
  return <>
    <View accessible={false} onLayout={event=>setWidth(event.nativeEvent.layout.width)}
      style={{height:compact?compactHeight:fullHeight,overflow:'hidden'}}>
      <Canvas style={{height:fullHeight+compactHeight,transform:[{translateY:compact?-fullHeight:0}]}}>
        <Curve {...{dark,points,active,width,graph}} height={fullHeight} top={0}/>
        <Curve {...{dark,points,active,width}} graph={small} height={compactHeight} top={fullHeight}/>
      </Canvas>
    </View>
    {!compact&&<Axis {...{dark,series,width,active,copy,graph,fontScale}}/>}
  </>;
}

function Curve({dark,points,active,width,graph,height,top}:{
  dark:boolean;points:Series['points'];active:number;width:number;graph:ReturnType<typeof plot>;height:number;top:number;
}){
  const p=palette(dark);
  return <Group transform={[{translateY:top}]} clip={{x:0,y:0,width,height}}>
      {[.25,.6,1].map(factor=><Line key={factor} p1={vec(0,(height-8)*factor)} p2={vec(width,(height-8)*factor)}
        color={p.boundary} opacity={.5}><DashPathEffect intervals={[3,5]}/></Line>)}
      {graph.fill&&<Path path={graph.fill}><LinearGradient start={vec(0,0)} end={vec(0,height)}
        colors={[p.accent+'2B',p.accent+'00']}/></Path>}
      {graph.prior&&<Path path={graph.prior} color={p.comparison} style="stroke" strokeCap="round" strokeWidth={2.5}>
        <DashPathEffect intervals={[5,6]}/></Path>}
      {graph.current&&<Path path={graph.current} color={p.accent} style="stroke" strokeCap="round" strokeWidth={3}/>}
      <Marker {...{graph,points,active,dark,height}}/>
  </Group>;
}

function Axis({dark,series,width,active,copy,graph,fontScale}:{
  dark:boolean;series:Series;width:number;active:number;copy:HomeCopy;
  graph:ReturnType<typeof plot>;fontScale:number;
}){
  const p=palette(dark),{points,axis}=series;
  const size=Math.min(width,{dayNumber:36,shortDate:96,monthYear:108,dated:140}[axis]*fontScale);
  const stride=Math.max(1,Math.ceil((points.length-1)*size*1.5/Math.max(1,width-2*chartInset)));
  const leftAt=(index:number)=>Math.max(0,Math.min(width-size,graph.x(index)-size/2));
  const selected=leftAt(active);
  return <View style={{height:40*fontScale}}>
      {points.map((point,i)=>{
        const left=leftAt(i);
        const hidden=i%stride!==0||Math.abs(i-active)<stride||Math.abs(left-selected)<size;
        if(i!==active&&hidden)return null;
        return <View key={point.end} style={{position:'absolute',left,width:size,minHeight:36*fontScale,
          borderRadius:20*fontScale,justifyContent:'center',backgroundColor:i===active?p.selection:'transparent'}}>
          <Text style={[pulseText.support,{textAlign:'center',color:i===active?p.accent:p.muted}]}>
            {copy[axis](point.end)}</Text>
        </View>;
      })}
  </View>;
}

function Marker({graph,points,active,dark,height}:{
  graph:ReturnType<typeof plot>;points:Series['points'];active:number;dark:boolean;height:number;
}){
  const p=palette(dark),value=points[active]?.throughMinor;
  if(value==null){
    const last=points.findIndex(point=>point.throughMinor===null)-1;
    const covered=points[last]?.throughMinor;
    return covered==null?null:<Circle cx={graph.x(last)} cy={graph.y(covered)} r={4} color={p.accent}/>;
  }
  const x=graph.x(active),y=graph.y(value);
  return <>
    <Line p1={vec(x,y)} p2={vec(x,height-8)} color={p.accent} opacity={.4}/>
    <Circle cx={x} cy={y} r={12} color={p.accent} opacity={.15}/>
    <Circle cx={x} cy={y} r={7} color={p.accent}/>
    <Circle cx={x} cy={y} r={4} color={p.canvas}/>
  </>;
}
