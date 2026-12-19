import {pulseText} from '../../components/ui/typography';
import React,{useEffect,useRef} from 'react';
import {Animated,Pressable,StyleSheet,Text,View} from 'react-native';
import {copyStyle} from '../../components/ui/FinanceCopy';
import {palette} from '../../components/ui/palette';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {formatReportAmount,periodDate,shortDate,type reportChartLanes} from './model';

export type TrendLane=ReturnType<typeof reportChartLanes>['lanes'][number];
export type TrendPoint=TrendLane['points'][number];
type Mark={date:string;amount:string|null;end?:string};
function TrendBar({dark,point,currency,max,baseline,active,highest,onSelect}:{dark:boolean}&{baseline:number;point:Mark;currency:string;max:bigint;active:boolean;highest:boolean;onSelect():void}) {
  const {language:locale,t}=useMobileLanguage();
  const p=palette(dark),value=BigInt(point.amount??0),negative=value<0n,absolute=negative?-value:value,height=Math.max(2,Number(absolute*BigInt(baseline)/max));
  const amount=point.amount===null?t('No converted amount'):formatReportAmount(point.amount,currency,locale);
  const date=point.end?periodDate(point.date,point.end,locale):shortDate(point.date,locale);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${date}, ${currency}, ${amount}${highest?', '+t('Highest day'):''}`} accessibilityState={{selected:active}} onPress={onSelect} android_ripple={{color:p.ripple,foreground:true}} style={styles.barColumn}>
    {point.amount===null
      ? active&&<View style={[styles.gapMark,{top:baseline-5,borderColor:p.chartAccent,backgroundColor:p.chartField}]}/>
      : <View style={[styles.bar,{height,backgroundColor:active?p.chartAccent:p.chartFieldTrack,top:negative?baseline:baseline-height}]}/>}
  </Pressable>;
}
export function DailyRows({dark,lane,include,onSelect}:{dark:boolean}&{lane:TrendLane;include:boolean;onSelect(date:string):void}) {
  const {t,language:locale}=useMobileLanguage();
  const p=palette(dark);
  const format=(amount:string)=>formatReportAmount(amount,lane.currency,locale);
  return <>{lane.points.map(point=>{
    const amount=point.amount===null?t('No converted amount'):format(point.amount);
    const breakdown=include&&point.confirmed!==null&&point.provisional!==null
      ? `${t('Confirmed')} ${format(point.confirmed)} ${t('· Provisional')} ${format(point.provisional)}` : null;
    return <Pressable key={point.date} accessible accessibilityRole="button" onPress={()=>onSelect(point.date)} accessibilityLabel={[point.date,lane.currency,amount,breakdown].filter(Boolean).join(', ')} style={[styles.dailyRow,{borderColor:p.border}]}>
      <Text style={[styles.copy,{color:p.text}]}>{point.date}</Text>
      <Text style={[styles.copy,styles.dailyAmount,{color:p.text}]}>{amount}</Text>
      {breakdown?<Text style={[styles.reportNote,{color:p.muted}]}>{breakdown}</Text>:null}
    </Pressable>;
  })}</>;
}

export function TrendSummary({dark,current,highest,currency}:{dark:boolean}&{current:TrendPoint;highest:TrendPoint|null;currency:string}) {
  const {language:locale,t}=useMobileLanguage();
  const reducedMotion=React.useContext(ReducedMotionContext);
  const opacity=React.useMemo(()=>new Animated.Value(1),[]);
  useEffect(()=>{
    if(reducedMotion){opacity.setValue(1);return;}
    opacity.setValue(0.65);
    const transition=Animated.timing(opacity,{toValue:1,duration:150,useNativeDriver:true});
    transition.start();
    return ()=>transition.stop();
  },[current.date,opacity,reducedMotion]);
  const p=palette(dark),isHighest=current.date===highest?.date;
  const label=isHighest?t('Highest day'):t('Selected day');
  const amount=current.amount===null?t('No converted amount'):currency+' '+formatReportAmount(current.amount,currency,locale);
  return <Animated.View style={[styles.selectedReadout,{opacity}]} accessible accessibilityLiveRegion="polite" accessibilityLabel={label+' · '+current.date+', '+amount}>
    <Text style={[styles.trendSummary,{color:p.chartInk}]}>{label} · {shortDate(current.date,locale)}</Text>
    <Text style={[styles.trendAmount,{color:p.chartInk}]}>{amount}</Text>
  </Animated.View>;
}

export function ScrubMarks({dark,week,currency,selected,highest,max,onSelect}:{dark:boolean;week:Mark[];currency:string;selected:string;highest:TrendPoint|null;max:bigint;onSelect(date:string):void}){
  const p=palette(dark);
  const baseline=week.some(point=>BigInt(point.amount??0)<0n)?30:60;
  const chart=useRef<React.ElementRef<typeof View>>(null);
  const frame=useRef({left:0,width:1,x:0,y:0});
  const chooseAt=(pageX:number)=>{
    const column=Math.floor((pageX-frame.current.left)*week.length/frame.current.width);
    const point=week[Math.min(week.length-1,Math.max(0,column))];
    if(point&&point.date!==selected)onSelect(point.date);
  };
  return <View ref={chart} collapsable={false} style={styles.chart} onLayout={event=>{frame.current.width=event.nativeEvent.layout.width;chart.current?.measureInWindow?.(x=>{frame.current.left=x;});}}
      onStartShouldSetResponderCapture={event=>{const e=event.nativeEvent;frame.current.x=e.pageX;frame.current.y=e.pageY;return false;}}
      onMoveShouldSetResponderCapture={event=>{const dx=Math.abs(event.nativeEvent.pageX-frame.current.x);return dx>8&&dx>Math.abs(event.nativeEvent.pageY-frame.current.y)*1.5;}}
      onResponderGrant={event=>{chooseAt(event.nativeEvent.pageX);}}
      onResponderMove={event=>chooseAt(event.nativeEvent.pageX)}>
      <View pointerEvents="none" style={[styles.chartBaseline,{top:baseline,borderColor:p.chartFieldTrack}]}/>
      {week.map(point=><TrendBar key={point.date} dark={dark} point={point} currency={currency} max={max} baseline={baseline} active={point.date===selected} highest={point.date===highest?.date} onSelect={()=>onSelect(point.date)}/>)}
    </View>;
}

const styles=StyleSheet.create({
  copy:copyStyle,
  reportNote:pulseText.support,
  bar:{position:'absolute',left:'18%',width:'64%',borderTopLeftRadius:2,borderTopRightRadius:2},
  barColumn:{flex:1,minWidth:0,height:62},
  chart:{height:62,flexDirection:'row',flexGrow:1},
  chartBaseline:{position:'absolute',left:0,right:0,borderTopWidth:1},
  dailyAmount:pulseText.amount,
  dailyRow:{minHeight:48,flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:4,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth},
  gapMark:{position:'absolute',alignSelf:'center',height:9,width:9,borderRadius:5,borderWidth:2},
  selectedReadout:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',columnGap:8},
  trendAmount:{...pulseText.section,maxWidth:'100%',flexShrink:1},
  trendSummary:{...pulseText.support,maxWidth:'100%',flexShrink:1},
});
