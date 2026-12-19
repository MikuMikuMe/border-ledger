import {pulseText} from '../../components/ui/typography';
import React,{useMemo,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {DetailModal} from '../../components/ui/DetailModal';
import {Copy} from '../../components/ui/FinanceCopy';
import {palette} from '../../components/ui/palette';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useAccessibilityReturnFocus,type FocusTarget} from './accessibilityFocus';
import {fillReportDays,formatReportAmount,periodDate,reportCalendarDays} from './model';
import {DailyRows,ScrubMarks,TrendSummary,type TrendLane} from './SpendingTrend';
import {spendingGroups,type spendingGrouping,type SpendingGroup} from './spendingGroups';

type Grouping=NonNullable<ReturnType<typeof spendingGrouping>>;
type GroupState={grouping:Grouping;readGroup(index:number):SpendingGroup};
const PAGE_SIZE=7;

function chartPage({grouping,readGroup}:GroupState,page:number) {
  const start=page*PAGE_SIZE;
  return Array.from({length:Math.min(PAGE_SIZE,grouping.count-start)},(_,offset)=>readGroup(start+offset));
}

function largestMark(marks:SpendingGroup[]) {
  return marks.reduce((largest,point)=>{
    const value=BigInt(point.amount??0);
    const absolute=value<0n?-value:value;
    return absolute>largest?absolute:largest;
  },1n);
}

function useGroupLabels(currency:string) {
  const {language,t}=useMobileLanguage();
  return {
    formatRange:({date,end}:SpendingGroup)=>periodDate(date,end,language),
    formatAmount:(amount:string|null)=>amount===null?t('No converted amount'):currency+' '+formatReportAmount(amount,currency,language),
  };
}

type ButtonProps={
  dark:boolean;label:string;value?:string;selected?:boolean;expanded?:boolean;disabled?:boolean;
  onPress():void;trigger?:FocusTarget;
};
function ChartButton({dark,label,value,selected,expanded,disabled,onPress,trigger}:ButtonProps) {
  const p=palette(dark);
  return <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label}
    accessibilityValue={value?{text:value}:undefined} accessibilityState={{selected,expanded,disabled}}
    disabled={disabled} android_ripple={{color:p.ripple}} onPress={onPress} style={styles.button}>
    <Text style={[styles.label,{color:p.accent}]}>{label}</Text>
    {value?<Text style={[styles.value,{color:p.text}]}>{value}</Text>:null}
  </Pressable>;
}

function RangePicker({dark,currency,index,state,onPick,onClose}:{
  dark:boolean;currency:string;index:number;state:GroupState;onPick(group:SpendingGroup):void;onClose():void;
}) {
  const {t}=useMobileLanguage();
  const {formatRange,formatAmount}=useGroupLabels(currency);
  const [page,setPage]=useState(Math.floor(index/PAGE_SIZE));
  const ranges=chartPage(state,page);
  return <DetailModal dark={dark} title={t('Choose chart range')} sheet compactClose dismissOutside onClose={onClose}>
    {ranges.map((group,offset)=><ChartButton key={group.date} dark={dark} label={formatRange(group)} value={formatAmount(group.amount)}
      selected={page*PAGE_SIZE+offset===index} onPress={()=>onPick(group)}/>)}
    {state.grouping.count>PAGE_SIZE?<View style={styles.pager}>
      <ChartButton dark={dark} label={t('Previous ranges')} disabled={page===0} onPress={()=>setPage(page-1)}/>
      <ChartButton dark={dark} label={t('Next ranges')} disabled={(page+1)*PAGE_SIZE>=state.grouping.count} onPress={()=>setPage(page+1)}/>
    </View>:null}
  </DetailModal>;
}

export function GroupedSpendingTrend({dark,lane,grouping,missingRates,selected,highest,include,onSelect}:{
  dark:boolean;lane:TrendLane;grouping:Grouping;missingRates:ReadonlySet<string>;selected:string;highest:TrendLane['points'][number]|null;include:boolean;
  onSelect(date:string):void;
}) {
  const {t}=useMobileLanguage();
  const [picker,setPicker]=useState<'range'|'days'|null>(null);
  const {remember}=useAccessibilityReturnFocus(picker!==null);
  const rangeTrigger=React.useRef<React.ElementRef<typeof View>>(null);
  const daysTrigger=React.useRef<React.ElementRef<typeof View>>(null);
  const {formatRange,formatAmount}=useGroupLabels(lane.currency);
  const readGroup=useMemo(()=>spendingGroups(grouping,lane,missingRates),[grouping,lane,missingRates]);
  const state={grouping,readGroup};
  const index=grouping.index(selected);
  const group=readGroup(index);
  const marks=chartPage(state,Math.floor(index/PAGE_SIZE));
  const {date,end}=group;
  const days=useMemo(()=>fillReportDays(lane,reportCalendarDays(date,end),missingRates),[lane,date,end,missingRates]);
  const current=days.points.find(point=>point.date===selected);
  const close=()=>setPicker(null);
  const pickGroup=({date,end}:SpendingGroup)=>{
    const recorded=lane.points.find(point=>point.date>=date&&point.date<=end);
    const missing=reportCalendarDays(date,end).find(day=>missingRates.has(day));
    onSelect(recorded?.date??missing??date);
    close();
  };
  return <View style={styles.group}>
    <Copy dark={dark} muted>{t(grouping.unit==='week'?'7-day totals':'Monthly totals')}</Copy>
    <ScrubMarks dark={dark} week={marks} currency={lane.currency} selected={date} highest={null} max={largestMark(marks)}
      onSelect={start=>{const mark=marks.find(item=>item.date===start);if(mark&&start!==date)pickGroup(mark);}}/>
    <ChartButton dark={dark} label={t('Choose chart range')} value={`${formatRange(group)} · ${formatAmount(group.amount)}`}
      expanded={picker==='range'} trigger={rangeTrigger} onPress={()=>{remember(rangeTrigger);setPicker('range');}}/>
    {current?<TrendSummary dark={dark} current={current} highest={highest} currency={lane.currency}/>:null}
    <ChartButton dark={dark} label={t('Daily breakdown')} expanded={picker==='days'} trigger={daysTrigger}
      onPress={()=>{remember(daysTrigger);setPicker('days');}}/>
    {picker==='range'?<RangePicker dark={dark} currency={lane.currency} index={index} state={state} onPick={pickGroup} onClose={close}/>:null}
    {picker==='days'?<DetailModal dark={dark} title={t('Daily breakdown')} sheet compactClose dismissOutside onClose={close}>
      <DailyRows dark={dark} lane={days} include={include} onSelect={day=>{onSelect(day);close();}}/>
    </DetailModal>:null}
  </View>;
}

const styles=StyleSheet.create({
  group:{gap:4},
  pager:{flexDirection:'row',flexWrap:'wrap',columnGap:12},
  button:{minHeight:48,justifyContent:'center',paddingVertical:6,flexShrink:1},
  label:pulseText.amount,
  value:pulseText.body,
});
