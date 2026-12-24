import {accountOptions} from '../../../../shared/activity-accounts';
import {CategoryTile} from './CategoryIcon';
import {activityCopy,exceptionLabel} from '../../../../shared/activity-copy';
import type {IconCategory} from '../../../../shared/category-symbols';
import {pulseText} from '../../components/ui/typography';
import {translatePlural} from '../../../../shared/i18n';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {DayActivity,dayActivityCache} from './DayActivity';
import {CategorySpending} from './CategorySpending';
import {CategoryPicker,useCategoryList,type CategoryCleanup} from './CategoryPicker';
import {useAccessibilityReturnFocus,type FocusTarget} from './accessibilityFocus';
import React,{useEffect,useRef,useState} from 'react';
import {validDateRange} from '../../../../src/domain/reporting';
import {ActivityIndicator,Alert,FlatList,Pressable,StyleSheet,Text,TextInput,View} from 'react-native';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {palette} from '../../components/ui/palette';
import {DateField} from '../../components/ui/DatePicker';
import {DetailModal,hideKeyboard} from '../../components/ui/DetailModal';
import {Copy,copyStyle} from '../../components/ui/FinanceCopy';
import {RefreshMenu} from '../../components/ui/RouteRefresh';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {ActivityArrivalList,ArrivalAnnouncement,ArrivalRow,arrivalMotionModule,useArrivalRows} from './Arrivals';
import {ReportDetails} from './ReportDetails';
import {reportSourceLabel,reportTimestamp} from './reportDetailCopy';
import {GroupedSpendingTrend} from './GroupedSpendingTrend';
import {DailyRows,ScrubMarks,TrendSummary,type TrendLane,type TrendPoint} from './SpendingTrend';
import {spendingGrouping} from './spendingGroups';
import type {ActivityQuery,Report,Snapshot,Transaction,Transactions,Lens,MutationState} from './contracts';
import {transactionStatusLabel,comparableTotals,detailAmounts,displayTransactionAmount,filterActivity,formatMoney,formatReportAmount,periodDate,reloading,reportChartLanes,reportView,shortDate,usable,type LoadState} from './model';
import type {ReportEvidenceRow} from '../../../../shared/report-evidence';

export {Copy,DetailModal};

type Theme={dark:boolean};
type ActionVariant='primary'|'danger'|'disclosure'|'selector'|'row'|'navigate';
export function Card({dark,children}:Theme&{children:React.ReactNode}) {const p=palette(dark);return <View style={[styles.card,{backgroundColor:p.surface,borderColor:p.border}]}>{children}</View>;}
function actionVariants(p:ReturnType<typeof palette>) {
  return {
    standard:{style:{},textColor:p.accent,discloses:false,navigates:false},
    primary:{style:{backgroundColor:p.accent,borderColor:p.accent,minHeight:56,justifyContent:'center' as const},textColor:p.onAccent,discloses:false,navigates:false},
    danger:{style:{backgroundColor:p.dangerSurface,borderColor:p.error},textColor:p.error,discloses:false,navigates:false},
    disclosure:{style:{backgroundColor:'transparent',borderWidth:0,paddingHorizontal:0},textColor:p.accent,discloses:true,navigates:false},
    row:{style:{borderWidth:0},textColor:p.text,discloses:false,navigates:false},
    selector:{style:{backgroundColor:p.surface,borderColor:p.inputBorder,justifyContent:'space-between' as const},textColor:p.accent,discloses:true,navigates:false},
    // Opens a sheet/screen, so a static forward chevron (never rotates, no expanded state).
    navigate:{style:{backgroundColor:'transparent',borderWidth:0,paddingHorizontal:0},textColor:p.accent,discloses:false,navigates:true},
  };
}
const lightActionVariants=actionVariants(palette(false));
const darkActionVariants=actionVariants(palette(true));

function actionStyle(p:ReturnType<typeof palette>,radio:boolean,selected:boolean|undefined,disabled:boolean) {
  return {
    ...styles.action,
    ...(radio?styles.radioAction:undefined),
    borderColor:radio?p.inputBorder:p.accent,
    backgroundColor:selected?p.selected:radio?p.surface:p.secondary,
    opacity:disabled?0.6:1,
  };
}

function SelectionIndicator({color,selected}:{color:string;selected?:boolean}) {
  return <View testID="selection-indicator" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.selectionIndicator,{borderColor:color}]}>
    {selected?<View style={[styles.selectionDot,{backgroundColor:color}]}/>:null}
  </View>;
}

function DisclosureIndicator({color,expanded}:{color:string;expanded?:boolean}) {
  return <View testID="disclosure-indicator" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.disclosureIndicator,expanded?styles.expandedIndicator:styles.collapsedIndicator,{borderColor:color}]}/>;
}

export function Action({dark,label,text,value,onPress,onActivate,actionRef,disabled=false,selected,radio=false,expanded,variant}:Theme&{variant?:ActionVariant;label:string;text?:string;value?:string;onPress():void;actionRef?:FocusTarget;onActivate?(ref:FocusTarget):void;disabled?:boolean;selected?:boolean;radio?:boolean;expanded?:boolean}) {
  const p=palette(dark);
  const localRef=useRef<React.ComponentRef<typeof View>>(null);
  const ref=actionRef??localRef;
  const appearance=(dark?darkActionVariants:lightActionVariants)[variant??'standard'];
  return <Pressable
    ref={ref}
    accessibilityRole={radio?'radio':'button'}
    accessibilityLabel={label}
    accessibilityValue={value?{text:value}:undefined}
    accessibilityState={{disabled,selected,checked:selected,expanded}}
    onPress={()=>{onActivate?.(ref);onPress();}}
    disabled={disabled}
    android_ripple={{color:p.ripple}}
    style={{...actionStyle(p,radio,selected,disabled),...appearance.style}}
  >
    {radio?<SelectionIndicator color={p.accent} selected={selected}/>:null}
    <Text style={[styles.copy,{color:appearance.textColor,flexShrink:1}]}>{text??label}</Text>
    {appearance.discloses?<DisclosureIndicator color={p.accent} expanded={expanded}/>:null}
    {appearance.navigates?<PulseIcon name="next" size={18} color={p.accent}/>:null}
  </Pressable>;
}
export function LedgerRow({dark,label,title,amount,details,accessibilityDetails=details,onPress,onActivate,focusRef}:Theme&{label:string;title:string;amount?:string;details:string[];accessibilityDetails?:string[];focusRef?:React.RefObject<React.ComponentRef<typeof View>|null>;onPress():void;onActivate?(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}) {
  const p=palette(dark);
  const rowRef=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={focusRef??rowRef} accessibilityRole="button" accessibilityLabel={[label,amount,...accessibilityDetails].filter(Boolean).join(' · ')} onPress={()=>{onActivate?.(focusRef??rowRef);onPress();}} style={({pressed})=>[styles.ledgerRow,{borderColor:p.border},pressed&&styles.rowPressed]}>
    <View style={styles.ledgerTop}><Text style={[styles.ledgerTitle,{color:p.text}]}>{title}</Text>{amount?<Text style={[styles.ledgerAmount,{color:p.text}]}>{amount}</Text>:null}</View>
    {details.map((detail,index)=><Text key={index} style={[styles.ledgerMeta,{color:p.muted}]}>{detail}</Text>)}
  </Pressable>;
}
export function Choices({dark,label,values,value,name=v=>v,onChange}:Theme&{name?(value:string):string;label:string;values:string[];value:string|null;onChange(value:string|null):void}) {
  const {t:translateUi}=useMobileLanguage();

  return <View style={styles.section}><Copy dark={dark} heading>{label}</Copy><View style={styles.wrap}>{[null,...new Set([...(value?[value]:[]),...values])].map(v=><Action key={v??'all'} dark={dark} label={`${label}: ${v?name(v):translateUi("All")}`} text={v?name(v):translateUi("All")} selected={v===value} radio onPress={()=>onChange(v)}/>)}</View></View>;
}
export function FilterDisclosure({dark,label,summary,children,modal=false,chips}:Theme&{chips?:{label:string;text:string}[];label:string;summary?:string;children:React.ReactNode;modal?:boolean}) {
  const {t:translateUi}=useMobileLanguage();

  const [expanded,setExpanded]=useState(false),p=palette(dark);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(modal&&expanded);
  return <View>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={summary?{text:summary}:undefined} accessibilityState={{expanded}} onPress={()=>{if(!expanded)rememberOpener(trigger);setExpanded(!expanded);}} android_ripple={{color:p.ripple}} style={styles.filterTrigger}>
      <Text style={[styles.disclosureLabel,{color:p.accent}]}>{modal?label:`${expanded?translateUi("Hide"):translateUi("Show")} ${label.toLowerCase()}`}</Text>
      {summary?<Text style={[styles.reportNote,{color:p.muted}]}>{summary}</Text>:null}
    </Pressable>
    {chips?.length?<View style={styles.wrap}>{chips.map(chip=><Action key={chip.label} dark={dark} variant="selector" label={chip.label} text={chip.text} onActivate={rememberOpener} onPress={()=>setExpanded(true)}/>)}</View>:null}
    {expanded?(modal?<DetailModal dark={dark} title={label} sheet dismissOutside compactClose onClose={()=>setExpanded(false)}>{children}</DetailModal>:children):null}
  </View>;
}

export {reloading,usable};
function StatusNotice({dark,state,message,onRetry,label}:{dark:boolean;state:LoadState<unknown>;message:string;onRetry():void;label:string}) {
  const {t:translateUi}=useMobileLanguage();
  // A failed reload keeps the old data; the message and its retry appear above it without pushing it down.
  const refresh = translateUi("Refresh {value1}", {value1: label});
  return <View style={styles.status} accessibilityLiveRegion="polite" accessibilityRole="alert">
    <Copy dark={dark} error>{systemMessage(translateUi,message)}</Copy>
    <Action dark={dark} label={refresh} onPress={onRetry}/>
  </View>;
}

function isQuietStatus(state:LoadState<unknown>) {
  return state.phase==='ready'&&!state.message||reloading(state);
}
function QuietRefresh({dark,refresh,onRetry,showReadyRefresh}:{dark:boolean;refresh:string;onRetry():void;showReadyRefresh:boolean}) {
  if(!showReadyRefresh)return null;
  const p=palette(dark);
  // A reload with data on screen keeps exactly the ready appearance; only the first load shows the circle.
  return <Pressable accessibilityRole="button" accessibilityLabel={refresh} accessibilityState={{disabled:false}} disabled={false} onPress={onRetry} android_ripple={{color:p.ripple}} style={styles.quietRefresh}><Text key={refresh} style={[styles.disclosureLabel,{color:p.accent}]}>{refresh}</Text></Pressable>;
}
function StatusLoading({dark,label}:{dark:boolean;label:string}) {
  const {t:translateUi}=useMobileLanguage();
  return <ActivityIndicator accessibilityLiveRegion="polite" accessibilityLabel={translateUi("Loading {value1}", {value1: String(label)})} color={palette(dark).accent} style={styles.status}/>;
}
function StatusFallback({dark,state,refresh,onRetry}:{dark:boolean;state:LoadState<unknown>;refresh:string;onRetry():void}) {
  const {t:translateUi}=useMobileLanguage();
  return <View style={styles.status} accessibilityLiveRegion="polite" accessibilityRole={state.message?'alert':undefined}>
    {state.message?<Copy dark={dark} error>{systemMessage(translateUi,state.message)}</Copy>:null}
    <Action dark={dark} label={refresh} onPress={onRetry}/>
  </View>;
}
export function Status({dark,state,onRetry,label,showReadyRefresh=true}:Theme&{state:LoadState<unknown>;onRetry():void;label:string;showReadyRefresh?:boolean}) {
  const {t:translateUi}=useMobileLanguage();

  const refresh = translateUi("Refresh {value1}", {value1: label});
  if(isQuietStatus(state))return <QuietRefresh dark={dark} refresh={refresh} onRetry={onRetry} showReadyRefresh={showReadyRefresh}/>;
  if(state.phase==='loading')return <StatusLoading dark={dark} label={label}/>;
  if(state.message&&state.data!==null)return <StatusNotice dark={dark} state={state} message={state.message} onRetry={onRetry} label={label}/>;
  return <StatusFallback dark={dark} state={state} refresh={refresh} onRetry={onRetry}/>;
}
function SpendingAmounts({dark,values,onOpen}:Theme&{onOpen(ref:FocusTarget):void;values:{currency:string;amount:string}[]}) {
  const {language:locale}=useMobileLanguage();
  const p=palette(dark);
  return <View style={styles.amounts}>{values.map(value=><SpendingAmount key={value.currency} currency={value.currency} amount={formatReportAmount(value.amount,value.currency,locale)} colors={p} onOpen={onOpen}/>)}</View>;
}
function SpendingAmount({currency,amount,colors,onOpen}:{currency:string;amount:string;colors:ReturnType<typeof palette>;onOpen(ref:FocusTarget):void}){
  const trigger=useRef<React.ElementRef<typeof View>>(null);
  return <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={currency+' '+amount} onPress={()=>onOpen(trigger)} style={styles.amountRow}>
    <Text style={[styles.total,{color:colors.ink}]}>{amount}</Text>
    <Text style={[styles.currency,{color:colors.muted}]}>{currency}</Text>
  </Pressable>;
}
function DayArrow({dark,next,disabled,onPress}:Theme&{next:boolean;disabled:boolean;onPress():void}){
  const {t}=useMobileLanguage(),p=palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={next?t('Next days'):t('Previous days')} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:p.ripple}} style={styles.chartArrow}>
    <View importantForAccessibility="no-hide-descendants" style={[styles.chevron,{borderColor:disabled?p.chartFieldTrack:p.chartAccent,opacity:disabled?0.55:1,transform:[{rotate:next?'45deg':'225deg'}]}]}/>
  </Pressable>;
}
function DayNavigator({dark,days,week,group,onSelect,open,onToggle}:Theme&{days:TrendPoint[];week:TrendPoint[];group:number;onSelect(date:string):void;open:boolean;onToggle():void}){
  const {language,t}=useMobileLanguage(),p=palette(dark);
  const formatter=React.useMemo(()=>new Intl.DateTimeFormat(language,{month:'short',day:'numeric',timeZone:'UTC'}),[language]);
  const first=week[0].date,last=week[week.length-1].date;
  const short=(date:string)=>formatter.format(new Date(date+'T12:00:00Z'));
  const range=first===last?short(first):short(first)+' – '+short(last);
  return <View style={styles.chartControls}>
    <DayArrow dark={dark} next={false} disabled={group===0} onPress={()=>onSelect(days[group-7].date)}/>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Daily breakdown')} accessibilityValue={{text:periodDate(first,last,language)}} accessibilityState={{expanded:open}} onPress={onToggle} android_ripple={{color:p.ripple}} style={styles.chartRange}>
      <Text style={[styles.reportNote,{color:p.chartInk,textAlign:'center'}]}>{range}</Text>
      <View style={styles.breakdownLabel}>
        <Text style={[styles.reportNote,{color:p.chartAccent,flexShrink:1}]}>{t('Daily breakdown')}</Text>
        <DisclosureIndicator color={p.chartAccent} expanded={open}/>
      </View>
    </Pressable>
    <DayArrow dark={dark} next disabled={group+7>=days.length} onPress={()=>onSelect(days[group+7].date)}/>
  </View>;
}
function absoluteAmount(point:TrendPoint):bigint {
  const value=BigInt(point.amount??0);
  return value<0n?-value:value;
}
function trendSelection(lane:TrendLane,selected:string|null) {
  const highest=lane.points.reduce<TrendPoint|null>((best,point)=>BigInt(point.amount??0)>BigInt(best?.amount??0)?point:best,null);
  const current=lane.points.find(point=>point.date===selected);
  const max=lane.points.reduce((m,point)=>{const amount=absoluteAmount(point);return amount>m?amount:m;},1n);
  return {highest,current,max};
}
type MonthTotal={first:string;total:bigint};
function monthTotals(points:TrendPoint[]):MonthTotal[] {
  const groups=new Map<string,MonthTotal>();
  for(const point of points){
    const key=point.date.slice(0,7),group=groups.get(key)??{first:point.date,total:0n};
    group.total+=BigInt(point.amount??0);groups.set(key,group);
  }
  return [...groups.values()];
}
function ChartMonths({dark,lane,selected,onSelect}:Theme&{lane:TrendLane;selected:string;onSelect(date:string):void}){
  const {language,t}=useMobileLanguage();
  const [open,setOpen]=useState(false),{remember}=useAccessibilityReturnFocus(open);
  const months=React.useMemo(()=>monthTotals(lane.points),[lane]);
  if(months.length<2)return null;
  const label=t('Choose chart month');
  return <><Action dark={dark} variant="disclosure" label={label} text={selected.slice(0,7)} expanded={open} onActivate={remember} onPress={()=>setOpen(true)}/>
    {open?<DetailModal dark={dark} title={label} sheet compactClose dismissOutside onClose={()=>setOpen(false)}>
      {months.map(month=><Action dark={dark} key={month.first} label={month.first.slice(0,7)} text={month.first.slice(0,7)+' · '+formatMoney(month.total.toString(),lane.currency,'code',language)} onPress={()=>{onSelect(month.first);setOpen(false);}}/>)}
    </DetailModal>:null}</>;

}
function TrendChart({dark,lane,include,selected,onSelect,showCurrency,partial,recordedOnly}:Theme&{lane:TrendLane;include:boolean;selected:string;onSelect(date:string):void;showCurrency:boolean;partial:boolean;recordedOnly:boolean}) {
  const {t}=useMobileLanguage(),[open,setOpen]=useState(false),p=palette(dark);
  const {highest,current,max}=trendSelection(lane,selected);
  const peak=partial?null:highest;
  const month=selected.slice(0,7);
  const days=React.useMemo(()=>lane.points.filter(point=>point.date.startsWith(month)),[lane,month]);
  const index=Math.max(0,days.findIndex(point=>point.date===selected));
  const group=Math.floor(index/7)*7,start=Math.min(group,Math.max(0,days.length-7)),week=days.slice(start,start+7);
  return <View style={[styles.trendLane,{borderColor:p.chartFieldTrack}]}>
    {showCurrency?<Text accessibilityRole="header" style={[styles.laneTitle,{color:p.chartInk}]}>{lane.currency}</Text>:null}
    {recordedOnly?<Copy dark={dark} muted>{t('Only days with recorded amounts are shown.')}</Copy>:null}
    <ScrubMarks dark={dark} week={week} currency={lane.currency} selected={selected} highest={peak} max={max} onSelect={onSelect}/>
    <DayNavigator dark={dark} days={days} week={week} group={group} open={open} onToggle={()=>setOpen(!open)} onSelect={onSelect}/>
    {current?<TrendSummary dark={dark} current={current} highest={peak} currency={lane.currency}/>:null}
    <ChartMonths dark={dark} lane={lane} selected={selected} onSelect={onSelect}/>
    {open?<DailyRows dark={dark} lane={{...lane,points:week}} include={include} onSelect={date=>{onSelect(date);setOpen(false);}}/>:null}
  </View>;
}
function comparisonText(t:ReturnType<typeof useMobileLanguage>['t'],value:{currency:string;previous:string;difference:string},locale?:string) {
  const delta=BigInt(value.difference);
  if(delta===0n)return `${value.currency} · ${formatReportAmount(value.previous,value.currency,locale)} · ${t("No change")}`;
  const wording=delta>0n?t('{amount} more',{amount:formatReportAmount(delta.toString(),value.currency,locale)}):t('{amount} less',{amount:formatReportAmount((-delta).toString(),value.currency,locale)});
  return `${value.currency} · ${formatReportAmount(value.previous,value.currency,locale)} · ${wording}`;
}
function PeriodComparison({dark,current,previous,lens}:Theme&{current:Report;previous:Report;lens:Lens}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const values=comparableTotals(current,previous,lens.include,lens.source),p=palette(dark);
  if(!values.length)return null;
  return <View style={[styles.comparison,{borderColor:p.border}]}><Text accessibilityRole="header" style={[styles.laneTitle,{color:p.text}]}>{translateUi("Previous period")}</Text><Text style={[styles.reportNote,{color:p.muted}]}>{periodDate(previous.from,previous.to, locale)}</Text>{values.map(value=><Text key={value.currency} style={[styles.copy,{color:p.text}]}>{comparisonText(translateUi,value,locale)}</Text>)}</View>;
}
const periodLabels={Today:'Today',Week:'This week',Month:'This month',Custom:'Custom range'} as const;
type ReportRange={start:string;end:string};
function activePeriod(report:Report|null,lens:Lens, locale?: string) {
  if(report)return periodDate(report.from,report.to, locale);
  if(lens.window==='Custom')return periodDate(lens.startDate,lens.endDate, locale);
  return periodLabels[lens.window];
}
function CustomRangeFields({dark,range,onChange,onApply}:Theme&{range:ReportRange;onChange:React.Dispatch<React.SetStateAction<ReportRange|null>>;onApply():void}) {
  const {t:translateUi}=useMobileLanguage();

  const valid=validDateRange(range.start,range.end);
  return <>
    <DateField dark={dark} label={translateUi("Start date (YYYY-MM-DD)")} title={translateUi("Choose start date")} value={range.start} onChange={start=>onChange(current=>current?{...current,start}:current)}/>
    <DateField dark={dark} label={translateUi("End date (YYYY-MM-DD)")} title={translateUi("Choose end date")} value={range.end} onChange={end=>onChange(current=>current?{...current,end}:current)}/>
    {!valid&&(range.start||range.end)?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{translateUi("Enter valid dates with the start on or before the end.")}</Copy></View>:null}
    <Action dark={dark} variant="primary" label={translateUi("Apply range")} disabled={!valid} onPress={()=>{if(valid)onApply();}}/>
  </>;
}
function initialReportRange(lens:Lens,report:Report|null):ReportRange {
  return {start:lens.startDate??report?.from??'',end:lens.endDate??report?.to??''};
}
function rangeMatches(range:ReportRange|null,initial:ReportRange|null) {
  return range?.start===initial?.start&&range?.end===initial?.end;
}
function PeriodTrigger({dark,compactLabel,period,open,onPress}:Theme&{compactLabel?:string;period:string;open:boolean;onPress():void}) {
  const {t:translateUi}=useMobileLanguage();
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember}=useAccessibilityReturnFocus(open);
  const choose=()=>{remember(trigger);onPress();};
  return compactLabel?<Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={translateUi('Choose spending period')}
    accessibilityState={{expanded:open}} accessibilityValue={{text:period}} onPress={choose}
    style={{minHeight:48,minWidth:48,justifyContent:'center',flexShrink:1}} android_ripple={{color:palette(dark).ripple}}>
    <Text style={[pulseText.support,{color:palette(dark).muted}]}>{compactLabel}</Text>
  </Pressable>:<Action dark={dark} variant="disclosure" label={translateUi("Choose spending period")} text={period} value={period} expanded={open} onActivate={remember} onPress={onPress}/>;
}
export function ReportPeriodPicker({dark,report,lens,onLens,compactLabel}:Theme&{compactLabel?:string;report:Report|null;lens:Lens;onLens(value:Lens):void}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const [open,setOpen]=useState(false);
  const [range,setRange]=useState<ReportRange|null>(null),initialRange=useRef<ReportRange|null>(null);
  const period=systemMessage(translateUi,activePeriod(report,lens, locale));
  const dismiss=()=>{setRange(null);setOpen(false);};
  const close=()=>{
    if(!range||rangeMatches(range,initialRange.current)){dismiss();return;}
    Alert.alert(translateUi("Discard changes?"),translateUi("Your date range changes have not been applied."),[{text:translateUi("Keep editing"),style:'cancel'},{text:translateUi("Discard"),style:'destructive',onPress:dismiss}]);
  };
  const choose=(window:Lens['window'])=>{
    if(window==='Custom'){
      const initial=initialReportRange(lens,report);
      initialRange.current=initial;
      setRange(initial);
      return;
    }
    if(window!==lens.window)onLens({...lens,window});
    dismiss();
  };
  const apply=(draft:ReportRange)=>{onLens({...lens,window:'Custom',startDate:draft.start,endDate:draft.end});dismiss();};
  return <>
    <PeriodTrigger dark={dark} compactLabel={compactLabel} period={period} open={open} onPress={()=>setOpen(true)}/>
    {open?<DetailModal dark={dark} sheet title={range?translateUi("Custom date range"):translateUi("Choose reporting period")} onClose={close} dismissOutside compactClose>
      {range?<CustomRangeFields dark={dark} range={range} onChange={setRange} onApply={()=>apply(range)}/>:
        (Object.keys(periodLabels) as Lens['window'][]).map(window=><Action key={window} dark={dark} label={translateUi("Report window: {value1}", {value1: translateUi(window)})} text={translateUi(periodLabels[window])} selected={window===lens.window} radio onPress={()=>choose(window)}/>)}
    </DetailModal>:null}
  </>;
}

type ReportPresentation=Theme&{report:Report;view:ReturnType<typeof reportView>;lens:Lens};
export type AnalysisPeriod={from:string;to:string;widerScope?:boolean};
type ReportActions={onRemember?(ref:FocusTarget):void;onLocked?():void;onExplainPeriod?(scope:AnalysisPeriod):void;onOpenCategoryActivity?(item:Transaction):void;categoryRefresh?:number;onOpenReview?():void};
export function OverviewView({dark,state,previous,snapshot,lens,currencies,onLens,onRetry,...reportActions}:Theme&ReportActions&{state:LoadState<Report>;previous?:LoadState<Report>;snapshot:Snapshot|null;lens:Lens;currencies:string[];onLens(value:Lens):void;onRetry():void}) {
  const {t:translateUi}=useMobileLanguage();

  const [detailsOpen,setDetailsOpen]=useState(false);
  const {remember}=useAccessibilityReturnFocus(detailsOpen);
  const openDetails=(ref:FocusTarget)=>{remember(ref);setDetailsOpen(true);};
  const report=state.data;
  const presentation=React.useMemo(()=>report?{dark,report,lens,view:reportView(report,lens.include,lens.source)}:null,[dark,report,lens]);
  const showStatus=state.phase!=='ready'||Boolean(state.message);
  return <View style={styles.overview}>
    <View style={[styles.periodRow,{backgroundColor:palette(dark).chartField}]}>
      <ReportPeriodPicker dark={dark} report={report} lens={lens} onLens={onLens}/>
      <RefreshMenu dark={dark} refresh={onRetry}/>
    </View>
    {showStatus?<Status dark={dark} state={state} onRetry={onRetry} label={translateUi("report")}/>:null}
    {presentation?<View style={[styles.spendingHeading,{backgroundColor:palette(dark).chartField}]}>
      <Text style={{color:palette(dark).muted,...pulseText.support}}>{translateUi('Period spending')}</Text>
      <ReportDetails {...presentation} open={detailsOpen} onOpen={openDetails} onClose={()=>setDetailsOpen(false)} snapshot={snapshot} previous={previous}/>
    </View>:null}
    {presentation?<ReportBody onDetails={openDetails} {...presentation} {...reportActions} previous={showStatus?undefined:previous}/>:
      !showStatus?<Copy dark={dark}>{translateUi("No report is available. Connect an account and refresh the report.")}</Copy>:null}
    <View style={{paddingHorizontal:20}}><FilterDisclosure dark={dark} modal label={translateUi("Report filters")}>
      <Action dark={dark} label={translateUi("Include provisional")} selected={lens.include} onPress={()=>onLens({...lens,include:!lens.include})}/>
      <Choices dark={dark} label={translateUi("Source currency")} values={currencies} value={lens.source} onChange={source=>onLens({...lens,source})}/>
    </FilterDisclosure></View>

  </View>;
}
function analysisPeriod(report:Report,lens:Lens){
  if(!report.from||!report.to)return null;
  return {from:report.from,to:report.to,widerScope:Boolean(lens.source||lens.include)};
}
function CategoryEvidence({dark,report,lens,onOpenCategoryActivity,onLocked,categoryRefresh,onRemember}:ReportPresentation&ReportActions){
  const scope=analysisPeriod(report,lens);
  if(!scope||!report.timeZone)return null;
  return <CategorySpending onRemember={onRemember} onLocked={onLocked} dark={dark} from={scope.from} to={scope.to} timeZone={report.timeZone} includeProvisional={lens.include} currency={lens.source} reportingCurrency={report.reportingCurrency} onOpen={onOpenCategoryActivity} refreshVersion={categoryRefresh}/>;
}
function ReportBody({onDetails,dark,report,view,lens,previous,onOpenCategoryActivity,categoryRefresh,onOpenReview,onExplainPeriod,onLocked,onRemember}:ReportPresentation&ReportActions&{onDetails(ref:FocusTarget):void;previous?:LoadState<Report>}) {
  const {t}=useMobileLanguage();
  const scope=analysisPeriod(report,lens);
  return <>
    <ReportSpending onRemember={onRemember} onDetails={onDetails} onOpenReview={onOpenReview} key={[report.from,report.to,report.timeZone,lens.source,report.reportingCurrency,lens.include].join('|')} onOpen={onOpenCategoryActivity} onLocked={onLocked} refresh={categoryRefresh} dark={dark} view={view} report={report} lens={lens}/>
    {previous?.phase==='ready'&&previous.data?<PeriodComparison dark={dark} current={report} previous={previous.data} lens={lens}/>:null}
    {scope&&onExplainPeriod?<Action dark={dark} label={t('Explain this period')} onPress={()=>onExplainPeriod(scope)}/>:null}
    <CategoryEvidence onRemember={onRemember} dark={dark} report={report} view={view} lens={lens} onOpenCategoryActivity={onOpenCategoryActivity} onLocked={onLocked} categoryRefresh={categoryRefresh}/>
  </>;
}
function chartSelection(lane:TrendLane,selected:string|null,grouped:boolean) {
  if(grouped&&selected)return {date:selected,defaultPeak:null};
  const {highest,current}=trendSelection(lane,selected);
  const date=(current??highest??lane.points[0]).date;
  return {date,defaultPeak:selected?null:highest};
}
function useChartSelection(lanes:TrendLane[],grouped:boolean){
  const [selection,select]=useState<{currency:string;date:string}|null>(null);
  const lane=lanes.find(item=>item.currency===selection?.currency)??lanes[0];
  if(!lane)return {active:null,select};
  return {active:{lane,...chartSelection(lane,selection?.date??null,grouped)},select};

}
function ConversionCoverage({dark,report}:Theme&{report:Report}){
  const {t}=useMobileLanguage();
  if(!report.reportingCurrency||report.fx.complete)return null;
  const currencies=report.fx.unavailableSourceCurrencies.join(', ');
  return <Copy dark={dark} muted>{currencies?t('Excludes {currencies} entries without rates.',{currencies}):t('Excludes entries without rates.')}</Copy>;
}
function SpendingBasis({dark,view,lens,report,onDetails}:Theme&Pick<ReportPresentation,'view'|'lens'|'report'>&{onDetails(ref:FocusTarget):void}){
  const {t}=useMobileLanguage();
  return <>
    <SpendingAmounts onOpen={onDetails} dark={dark} values={view.totals}/>
    <View style={{flexDirection:'row',flexWrap:'wrap',columnGap:12}}>
      <Copy dark={dark} muted>{lens.include?t('Includes provisional activity'):t('Confirmed spending')}</Copy>
      {view.notice&&view.notice.message!=='Partial conversion'?<Copy dark={dark} error={view.notice.error}>{!view.notice.error&&lens.source?t('No {value1} spending in this period',{value1:lens.source}):systemMessage(t,view.notice.message)}</Copy>:null}
    </View>
    <ConversionCoverage dark={dark} report={report}/>
    {view.totals.length>0&&lens.source?<Copy dark={dark} muted>{t('{value1} transactions only',{value1:lens.source})}</Copy>:null}
  </>;
}
function LanePicker({dark,lanes,selected,onSelect}:Theme&{lanes:TrendLane[];selected:TrendLane|undefined;onSelect(currency:string):void}){
  if(lanes.length<2)return null;
  return <View style={styles.wrap}>{lanes.map(item=><Action key={item.currency} dark={dark} radio selected={item===selected} label={item.currency} onPress={()=>onSelect(item.currency)}/>)}</View>;
}
function SelectedDayActivity({active,version,cache,dark,report,lens,onRemember,onLocked,onOpen}:Theme&Pick<ReportPresentation,'report'|'lens'>&Pick<ReportActions,'onLocked'|'onRemember'>&{
  active:ReturnType<typeof useChartSelection>['active'];version:string;cache:ReturnType<typeof dayActivityCache>;onOpen?(item:Transaction):void;
}){
  if(!active||!onOpen)return null;
  const {lane,date}=active;
  return <DayActivity includeProvisional={lens.include} key={[date,lane.currency,version].join('|')} version={version} onRemember={onRemember} cache={cache} onLocked={onLocked} dark={dark} date={date} currency={report.reportingCurrency?lens.source:lane.currency} onOpen={onOpen}/>;
}
function SpendingChart({active,dark,grouping,partial,include,missingRates,recordedOnly,showCurrency,onSelect}:Theme&{
  active:ReturnType<typeof useChartSelection>['active'];grouping:ReturnType<typeof spendingGrouping>;
  partial:boolean;include:boolean;missingRates:ReadonlySet<string>;recordedOnly:boolean;showCurrency:boolean;
  onSelect(value:{currency:string;date:string}):void;
}) {
  if(!active)return null;
  const {lane,date}=active;
  const chart={lane,selected:date,include,partial,onSelect:(date:string)=>onSelect({currency:lane.currency,date})};
  return grouping?<GroupedSpendingTrend {...chart} highest={partial?null:active.defaultPeak} dark={dark} grouping={grouping} missingRates={missingRates}/>
    :<TrendChart dark={dark} {...chart} showCurrency={showCurrency} recordedOnly={recordedOnly}/>;
}
function ReportSpending({dark,view,report,lens,onOpen,onOpenReview,refresh,onLocked,onDetails,onRemember}:ReportPresentation&{onRemember?(ref:FocusTarget):void;onDetails(ref:FocusTarget):void;onLocked?():void;onOpen?(item:Transaction):void;refresh?:number;onOpenReview?():void}) {
  const p=palette(dark);
  const cache=React.useMemo(dayActivityCache,[]);
  const version=JSON.stringify([refresh,report.asOf]);
  const {lanes,recordedOnly,missingRates}=React.useMemo(()=>reportChartLanes(report,view.lanes),[report,view.lanes]);
  const grouping=React.useMemo(()=>spendingGrouping(report.from,report.to),[report.from,report.to]);
  const {active,select}=useChartSelection(lanes,Boolean(grouping));
  const partial=Boolean(report.reportingCurrency&&!report.fx.complete);
  return <>
    <View style={{backgroundColor:p.chartField,paddingHorizontal:20,paddingBottom:12,gap:3}}>
      <SpendingBasis dark={dark} report={report} view={view} lens={lens} onDetails={onDetails}/>
      <LanePicker dark={dark} lanes={lanes} selected={active?.lane} onSelect={currency=>select({currency,date:active?.date??''})}/>
      <SpendingChart active={active} dark={dark} grouping={grouping} partial={partial} include={lens.include} missingRates={missingRates}
        recordedOnly={recordedOnly} showCurrency={lanes.length>1} onSelect={select}/>
    </View>
    {report.reviewCount>0?<ReviewCount dark={dark} count={report.reviewCount} onOpen={onOpenReview}/>:null}
    <SelectedDayActivity active={active} version={version} cache={cache} dark={dark} report={report} lens={lens} onRemember={onRemember} onLocked={onLocked} onOpen={onOpen}/>
  </>;
}
function ReviewCount({dark,count,onOpen}:Theme&{count:number;onOpen?():void}) {
  const {language}=useMobileLanguage();
  const label=translatePlural(language,{one:'{count} transaction needs review',other:'{count} transactions need review'},count);
  const p=palette(dark);
  if(!onOpen)return <Text style={[styles.reportNote,{color:p.review}]}>{label}</Text>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen} android_ripple={{color:p.ripple}} style={[styles.reviewLink,{borderColor:p.border}]}>
    <Text style={[styles.copy,{color:p.text}]}>{label}</Text>
    <Text accessible={false} importantForAccessibility="no" style={[styles.disclosureLabel,{color:p.review}]}>›</Text>
  </Pressable>;
}
type ActivityExtras={dateLocked?:boolean;icons?:Map<string,IconCategory>;comparison?:React.ReactNode};
export type ActivityProps=Theme&ActivityExtras&{accounts?:Snapshot['accounts'];refreshing?:boolean;actions?:React.ReactNode;state:LoadState<Transactions>;facetRows?:Transaction[];timeZone?:string;evidenceById?:ReadonlyMap<string,ReportEvidenceRow>;reportingCurrency?:string|null;filters:Partial<ActivityQuery>;selected:Transaction|null;draft?:{category:string;note:string};mutation?:MutationState;onRetry():void;onFilter(value:Partial<ActivityQuery>):void;onOpen(id:string):void;onLoadMore():void;onClose():void;onDraft(value:{category:string;note:string}):void;onSave():void;onEdit?():void;onDelete?():void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>};
type ActivityFacetName='currency'|'category'|'status'|'source';
const activityFacetNames:ActivityFacetName[]=['currency','category','status','source'];
const activityFacetLabels:Record<ActivityFacetName,string>={currency:'Currency',category:'Category',status:'State',source:'Source'};
function activityFacetLabel(name:ActivityFacetName){return activityFacetLabels[name];}
function activityFacetValue(transaction:Transaction,name:ActivityFacetName){return name==='source'?transaction.sourceLabel:transaction[name];}
function activityFacetText(name:string,value:string,t:ReturnType<typeof useMobileLanguage>['t']){
  if(name==='status')return transactionStatusLabel(value,t)||t('Confirmed');
  return name==='source'?systemMessage(t,reportSourceLabel(value)):value;
}
function ActivityFacet({dark,facetRows,filters,onFilter,name}:{dark:boolean;facetRows:Transaction[];filters:Partial<ActivityQuery>;onFilter(value:Partial<ActivityQuery>):void;name:ActivityFacetName}){
  const {t:translateUi}=useMobileLanguage();
  const values=[...new Set(facetRows.map(transaction=>activityFacetValue(transaction,name)).filter((value):value is string=>!!value))].sort();
  return <Choices dark={dark} label={systemMessage(translateUi,activityFacetLabel(name))} value={filters[name]??null} values={values} name={value=>activityFacetText(name,value,translateUi)} onChange={value=>onFilter({...filters,[name]:value})}/>;
}
const ACCOUNT_PAGE_SIZE=10;
type AccountChoicesProps=Theme&{options:ReturnType<typeof accountOptions>;value?:string|null;onChange(id:string|null):void};
function AccountChoices({dark,options,value,onChange}:AccountChoicesProps){
  const {t}=useMobileLanguage(),title=t('Account');
  return <View style={styles.wrap}>
    <Action dark={dark} label={title+': '+t('All')} text={t('All')} selected={value==null} radio onPress={()=>onChange(null)}/>
    {options.map(({id,label})=><Action key={id} dark={dark} label={title+': '+label} text={label} selected={id===value} radio onPress={()=>onChange(id)}/>)}
  </View>;
}
function AccountSearch({dark,options,value,onChange}:AccountChoicesProps){
  const {t}=useMobileLanguage(),p=palette(dark);
  const [query,setQuery]=useState(''),[page,setPage]=useState(0);
  const term=query.trim().toLowerCase();
  const matches=options.filter(option=>option.label.toLowerCase().includes(term));
  const last=Math.max(0,Math.ceil(matches.length/ACCOUNT_PAGE_SIZE)-1),current=Math.min(page,last);
  const start=current*ACCOUNT_PAGE_SIZE,end=Math.min(start+ACCOUNT_PAGE_SIZE,matches.length);
  return <>
    <TextInput accessibilityLabel={t('Search accounts')} placeholder={t('Search accounts')} placeholderTextColor={p.muted}
      value={query} onChangeText={text=>{setQuery(text);setPage(0);}} autoCorrect={false}
      style={[styles.input,{backgroundColor:p.surface,color:p.text,borderColor:p.inputBorder}]} selectionColor={p.accent}/>
    <View accessibilityLiveRegion="polite"><Copy dark={dark}>{matches.length?t('{value1}–{value2} of {value3}',{value1:String(start+1),value2:String(end),value3:String(matches.length)}):t('No matching accounts.')}</Copy></View>
    <AccountChoices dark={dark} options={matches.slice(start,end)} value={value} onChange={onChange}/>
    {last>0?<View style={styles.wrap}>
      <Action dark={dark} label={t('Previous accounts')} disabled={current===0} onPress={()=>setPage(current-1)}/>
      <Action dark={dark} label={t('Next accounts')} disabled={current===last} onPress={()=>setPage(current+1)}/>
    </View>:null}
  </>;
}
function ActivityAccounts(props:AccountChoicesProps){
  const {dark,options,value}=props,{t}=useMobileLanguage();
  const [open,setOpen]=useState(false);
  if(options.length===0&&value==null)return null;
  const title=t('Account');
  if(options.length<=ACCOUNT_PAGE_SIZE)return <View style={styles.section}><Copy dark={dark} heading>{title}</Copy><AccountChoices {...props}/></View>;
  const selected=value==null?t('All'):options.find(option=>option.id===value)?.label??t('Account unavailable');
  return <View style={styles.section}>
    <Action dark={dark} variant="disclosure" label={title} text={title+' · '+selected} value={selected} expanded={open} onPress={()=>setOpen(!open)}/>
    {open?<AccountSearch {...props}/>:null}
  </View>;
}
function ActivityDateRange({dark,filters,onFilter,period}:Pick<ActivityProps,'dark'|'filters'|'onFilter'>&{period:string}){
  const {t}=useMobileLanguage();
  const [range,setRange]=useState<ReportRange|null>(null);
  const {from,to}=filters;
  const apply=(start:string|null,end:string|null)=>{
    setRange(null);
    onFilter({...filters,from:start,to:end});
  };
  return <>
    <Action dark={dark} variant="disclosure" label={t('Custom date range')} expanded={Boolean(range)}
      onPress={()=>setRange(range?null:{start:from??'',end:to??''})}/>
    {range?<CustomRangeFields dark={dark} range={range} onChange={setRange} onApply={()=>apply(range.start,range.end)}/>:null}
    {period?<><Copy dark={dark}>{period}</Copy>
      <Action dark={dark} label={t('Full history')} onPress={()=>apply(null,null)}/></>:null}
  </>;
}
function ActivityFilters({dark,dateLocked,accounts,facetRows,filters,onFilter,actions,status,onRetry}:Theme&{dateLocked?:boolean;accounts:Snapshot['accounts'];facetRows:Transaction[];filters:Partial<ActivityQuery>;onFilter(value:Partial<ActivityQuery>):void;actions?:React.ReactNode;status:React.ReactNode;onRetry():void}){
  const {t:translateUi,language}=useMobileLanguage();

  const p=palette(dark);
  const chips=activityFacetNames.filter(name=>filters[name]).map(name=>{
    const value=String(filters[name]);
    const text=activityFacetText(name,value,translateUi);
    return {label:systemMessage(translateUi,activityFacetLabel(name))+': '+text,text};
  });
  const period=filters.from&&filters.to?periodDate(filters.from,filters.to,language):'';
  if(period&&!dateLocked)chips.push({label:translateUi('Custom date range')+': '+period,text:period});
  const options=React.useMemo(()=>accountOptions(accounts.map(({id,institution,displayName})=>({id,institution,name:displayName}))),[accounts]);
  const accountText=filters.accountId==null?null:(options.find(option=>option.id===filters.accountId)?.label??translateUi('Account unavailable'));
  if(accountText)chips.push({label:translateUi('Account')+' · '+accountText,text:accountText});
  return <>
    <View style={styles.activityToolbar}>
      <TextInput accessibilityLabel={translateUi("Search merchant, account, status")} placeholder={translateUi("Search activity")} placeholderTextColor={p.muted} value={filters.query??''} onChangeText={query=>onFilter({...filters,query})} style={[styles.input,styles.search,{backgroundColor:p.surface,color:p.text,borderColor:p.inputBorder}]} selectionColor={p.accent} returnKeyType="search"/>
      {actions??<RefreshMenu dark={dark} refresh={onRetry}/>}
    </View>
    <View style={styles.activityToolbar}>
      <FilterDisclosure dark={dark} chips={chips} modal label={translateUi("Activity filters")} summary={translatePlural(language, {one:"{count} active filter", other:"{count} active filters"}, chips.length)}>
        {!dateLocked&&<ActivityDateRange period={period} dark={dark} filters={filters} onFilter={onFilter}/>}
        <ActivityAccounts dark={dark} options={options} value={filters.accountId} onChange={accountId=>onFilter({...filters,accountId})}/>
        {activityFacetNames.map(name=><ActivityFacet key={name} dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} name={name}/>)}
      </FilterDisclosure>
      {status}
    </View>
  </>;
}
function activityDate(value:string,formatter:Intl.DateTimeFormat, locale?: string) {
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return shortDate(value, locale);
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:formatter.format(date);
}
const activitySources=new Set(['manual','statement','alert','plaid','lunchflow']);
function activityKindLabel(kind:string,translateUi:ReturnType<typeof useMobileLanguage>['t']){
  if(kind==='refund')return systemMessage(translateUi,'Refund');
  if(kind==='transfer')return systemMessage(translateUi,'Transfer');
  return '';
}
function activitySourceName(source:string,locale:string,translateUi:ReturnType<typeof useMobileLanguage>['t']){
  if(locale==='en')return source;
  if(!activitySources.has(source))return source;
  return systemMessage(translateUi,reportSourceLabel(source));
}
function isActivityKind(kind:string){return ['transfer','refund'].includes(kind);}

function ActivityRow({dark,transaction,date,onOpen,onActivate,icons}:{icons:Map<string,IconCategory>;dark:boolean;transaction:Transaction;date:string|null;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const title=transaction.merchant??translateUi('Merchant unavailable');
  const status=exceptionLabel(transaction.status,locale)??transactionStatusLabel(transaction.status,translateUi);
  const kind=activityKindLabel(transaction.kind,translateUi);
  const category=transaction.category??translateUi('Uncategorized');
  const tile=icons.get(category)??{name:category};
  const details=[category,kind,status].filter(Boolean).join(' · ');
  const source=transaction.sourceLabel??translateUi('unavailable');
  const sourceName=activitySourceName(source,locale,translateUi);
  const provenance=[translateUi('Account: ')+(transaction.accountLabel??translateUi('unavailable')),translateUi('Source: ')+sourceName];
  const kindDetail=isActivityKind(transaction.kind)?null:systemMessage(translateUi,transaction.kind);
  const accessibilityDetails=[...(date?[date]:[]),details,kindDetail,...provenance];
  const amount=displayTransactionAmount(transaction,locale),p=palette(dark);
  const ref=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={ref} accessibilityRole="button" android_ripple={{color:p.ripple}}
    accessibilityLabel={[translateUi('Open activity: ')+title,amount,...accessibilityDetails].filter(Boolean).join(' · ')}
    onPress={()=>{
      // A search keyboard left open returns after the payment closes, and its Enter key opens the row again.
      hideKeyboard();onActivate(ref);onOpen(transaction.id);
    }} style={[styles.activityRow,{borderColor:p.border}]}>
    <CategoryTile dark={dark} category={tile} parent={tile.parent?icons.get(tile.parent):undefined}/>
    <View style={styles.activityIdentity}>
      <Text style={[pulseText.amount,{color:p.text}]}>{title}</Text>
      <Text style={[pulseText.support,{color:p.muted}]}>{details}</Text>
    </View>
    <Text style={[styles.ledgerAmount,{color:p.text}]}>{amount}</Text>
  </Pressable>;
}
function useScrollPagination(cursor:string|null,ready:boolean,onLoadMore:()=>void){
  const dragged=useRef(false),requested=useRef<string|null>(null);
  useEffect(()=>{requested.current=null;},[cursor]);
  const reachEnd=()=>{
    if(!dragged.current||requested.current===cursor)return;
    requested.current=cursor;onLoadMore();
  };
  return {onScrollBeginDrag:()=>{dragged.current=true;},onEndReached:cursor&&ready?reachEnd:undefined};
}
function sameActivityRow(a:Transaction,b:Transaction){
  return a.occurredAt===b.occurredAt&&a.signedMinorUnits===b.signedMinorUnits&&a.merchant===b.merchant&&a.category===b.category&&a.status===b.status&&a.currency===b.currency;
}
type ActivityResultsProps={icons:Map<string,IconCategory>;refreshing:boolean;dark:boolean;state:LoadState<Transactions>;rows:Transaction[];timeZone:string;onLoadMore():void;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void;header:React.ReactElement;onRefresh():void;filters?:unknown};
function ActivityListFooter({dark,state,onLoadMore,t}:{dark:boolean;state:LoadState<Transactions>;onLoadMore():void;t:ReturnType<typeof useMobileLanguage>['t']}){
  if(!state.data?.nextCursor)return null;
  return <Action dark={dark} label={t('Load more Activity')} disabled={!usable(state)} onPress={onLoadMore}/>;
}
function ActivityListEmpty({dark,state,cursor,t}:{dark:boolean;state:LoadState<Transactions>;cursor:string|null;t:ReturnType<typeof useMobileLanguage>['t']}){
  if(!state.data||cursor)return null;
  return <Copy dark={dark}>{t('No activity matches this search.')}</Copy>;
}
function ActivityResultRow({icons,dark,muted,reduced,item,date,previousDate,motion,layout,onOpen,onActivate}:{
  icons:Map<string,IconCategory>;dark:boolean;muted:string;reduced:boolean;item:Transaction;date:string|null;previousDate:string|null;
  motion:ReturnType<typeof useArrivalRows<Transaction>>['motion'] extends (id:string)=>infer R?R:null;layout:boolean;
  onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void;
}){
  return <ArrivalRow motion={motion} layout={layout} reduced={reduced} dark={dark}>
    {date!==previousDate?<Text accessibilityRole="header" style={[styles.activityDay,{color:muted}]}>{date}</Text>:null}
    <ActivityRow icons={icons} dark={dark} transaction={item} date={date} onOpen={onOpen} onActivate={onActivate}/>
  </ArrivalRow>;
}
function ActivityResults({icons,dark,state,rows,timeZone,onLoadMore,onOpen,onActivate,header,onRefresh,refreshing,filters}:ActivityResultsProps){
  const {t,language:locale}=useMobileLanguage(),p=palette(dark);
  const reduced=React.useContext(ReducedMotionContext);
  const arrivals=useArrivalRows({rows,viewKey:JSON.stringify(filters??{}),same:sameActivityRow});
  const shown=arrivals.rows;
  const formatter=React.useMemo(()=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone}),[timeZone,locale]);
  const dates=React.useMemo(()=>shown.map(row=>activityDate(row.occurredAt,formatter,locale)),[shown,formatter,locale]);
  const cursor=state.data?.nextCursor??null;
  const pagination=useScrollPagination(cursor,usable(state),onLoadMore);
  const List=ActivityArrivalList;
  const hasMore=Boolean(state.data?.nextCursor);
  return <><ArrivalAnnouncement announcement={arrivals.announcement}/><List data={shown} keyboardShouldPersistTaps="handled" keyExtractor={(item:Transaction)=>item.id} contentContainerStyle={{paddingHorizontal:20,paddingBottom:32}}
    {...pagination} {...arrivals.handlers} onScrollBeginDrag={()=>{pagination.onScrollBeginDrag();arrivals.handlers.onScrollBeginDrag();}} onViewableItemsChanged={arrivals.onViewableItemsChanged} viewabilityConfig={arrivals.viewabilityConfig} itemLayoutAnimation={arrivals.animateLayout?arrivalMotionModule()?.gliding:undefined}
    maintainVisibleContentPosition={{minIndexForVisible:0}} onEndReachedThreshold={0.35}
    ListHeaderComponent={header} onRefresh={onRefresh} refreshing={refreshing&&Boolean(state.data)}
    ListEmptyComponent={state.data&&!cursor?<ActivityListEmpty dark={dark} state={state} cursor={cursor} t={t}/>:undefined}
    ListFooterComponent={hasMore?<ActivityListFooter dark={dark} state={state} onLoadMore={onLoadMore} t={t}/>:undefined}
    renderItem={({item,index}:{item:Transaction;index:number})=><ActivityResultRow icons={icons} dark={dark} muted={p.muted} reduced={reduced} item={item} date={dates[index]??null} previousDate={dates[index-1]??null} motion={arrivals.motion(item.id)} layout={arrivals.animateLayout} onOpen={onOpen} onActivate={onActivate}/>}/></>;
}
export function confirmDiscardChanges(translateUi:ReturnType<typeof useMobileLanguage>['t'],onClose:()=>void){
  Alert.alert(translateUi('Discard changes?'),translateUi('Your local category and note changes may be lost. Check the operation status before trying again.'),[{text:translateUi('Keep editing'),style:'cancel'},{text:translateUi('Discard'),style:'destructive',onPress:onClose}]);
}
function ReceiptFact({dark,label,value}:Theme&{label:string;value:string|number}) {
  return <View accessible style={styles.receiptFact}>
    <Copy dark={dark} muted>{label}</Copy>
    <Copy dark={dark}>{value}</Copy>
  </View>;
}

function ReceiptAmounts({dark,amounts}:Theme&{amounts:ReturnType<typeof detailAmounts>}) {
  const {t:translateUi}=useMobileLanguage();
  const showReporting=amounts.reportingText!==null&&amounts.reportingText!==amounts.originalText;
  if(showReporting)return <>
    <Text style={{...pulseText.page,color:palette(dark).text}}>{amounts.reportingText}</Text>
    <Copy dark={dark} muted>{translateUi('Converted')}</Copy>
  </>;
  return amounts.rateUnavailable?<Copy dark={dark} muted>{translateUi('No converted amount')}</Copy>:null;
}
function ActivityReceipt({dark,selected,timeZone,readOnly,evidence,reportingCurrency}:Theme&{selected:Transaction;timeZone:string;readOnly:boolean;evidence?:ReportEvidenceRow;reportingCurrency?:string|null}) {
  const {t:translateUi,language:locale}=useMobileLanguage();
  const p=palette(dark);
  const when=systemMessage(translateUi,reportTimestamp(selected.occurredAt,timeZone,locale));
  const kind=systemMessage(translateUi,selected.kind.charAt(0).toUpperCase()+selected.kind.slice(1));
  const status=transactionStatusLabel(selected.status,translateUi);
  const amounts=detailAmounts(selected,evidence,reportingCurrency??null,locale);
  return <>
    <Copy dark={dark} heading>{selected.merchant??translateUi("Merchant unavailable")}</Copy>
    <Text style={{...pulseText.page,color:p.text}}>{amounts.originalText}</Text>
    <ReceiptAmounts dark={dark} amounts={amounts}/>
    <Copy dark={dark} muted>{[when,kind,status].filter(Boolean).join(' · ')}</Copy>
    <View style={[styles.receiptFacts,{borderColor:p.border}]}>
      {selected.status==='confirmed'?<ReceiptFact dark={dark} label={translateUi('State')} value={activityCopy(locale)('confirmed')}/>:null}
      <ReceiptFact dark={dark} label={translateUi("Account")} value={selected.accountLabel??translateUi("Unavailable")}/>
      {readOnly?<ReceiptFact dark={dark} label={translateUi("Category")} value={selected.category??translateUi("Uncategorized")}/>:null}
      {readOnly&&selected.note?.trim()?<ReceiptFact dark={dark} label={translateUi("Note")} value={selected.note}/>:null}
    </View>
  </>;
}

function ActivityTechnicalDetails({dark,selected}:Theme&{selected:Transaction}) {
  const {t:translateUi}=useMobileLanguage();
  const [expanded,setExpanded]=useState(false);
  return <>
    <Action dark={dark} label={translateUi("Technical details")} variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={styles.activity}>
      <ReceiptFact dark={dark} label={translateUi("Source")} value={selected.sourceLabel?systemMessage(translateUi,reportSourceLabel(selected.sourceLabel)):translateUi("Unavailable")}/>
      <ReceiptFact dark={dark} label={translateUi("Stored timestamp")} value={selected.occurredAt}/>
    </View>:null}
  </>;
}

type ActivityDetailProps=ActivityExtras&{dark:boolean;selected:Transaction;timeZone?:string;evidence?:ReportEvidenceRow;reportingCurrency?:string|null;draft:{category:string;note:string};mutation:MutationState;onDraft(value:{category:string;note:string}):void;onSave():void;onClose():void;onEdit?():void;onDelete?():void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>};
function canEdit(selected:Transaction){return selected.editRevision!=null&&selected.sourceAmountMinor!=null&&Boolean(selected.accountId);}
function isDraftDirty(selected:Transaction,draft:{category:string;note:string}){return draft.category!==(selected.category??'')||draft.note!==(selected.note??'');}
function AnnotationEditor({dark,draft,mutation,onDraft,onSave,picker}:Theme&{draft:{category:string;note:string};mutation:MutationState;onDraft(value:{category:string;note:string}):void;onSave():void;picker:React.ComponentProps<typeof CategoryPicker>}){
  const {t:translateUi}=useMobileLanguage();
  const p=palette(dark),blocked=mutation.blocked;
  return <>
    <CategoryPicker {...picker} open={false}/>
    <Copy dark={dark}>{translateUi("Note")}</Copy><TextInput accessibilityLabel={translateUi("Note")} editable={!blocked} value={draft.note} multiline maxLength={1000} onChangeText={note=>onDraft({...draft,note})} selectionColor={p.accent} style={[styles.input,{color:p.text,borderColor:p.inputBorder}]}/>
    <MutationStatus dark={dark} mutation={mutation}/><Copy dark={dark}>{translateUi("Changes affect only the category and note.")}</Copy>
    <Action dark={dark} label={translateUi("Save annotation")} onPress={onSave} disabled={blocked||mutation.status==='revision_conflict'||!draft.category.trim()}/>
  </>;
}
function EditorActions({dark,mutation,onEdit,editAvailable}:Theme&{mutation:MutationState;onEdit():void;editAvailable:boolean}){
  const {t:translateUi}=useMobileLanguage();
  return <>
    <Action dark={dark} variant="primary" label={translateUi("Edit transaction")} onPress={onEdit} disabled={mutation.blocked||!editAvailable}/>
    {!editAvailable?<Copy dark={dark}>{translateUi("Refresh Activity and reopen this transaction to edit it.")}</Copy>:null}
    <MutationStatus dark={dark} mutation={mutation}/>
  </>;
}
function DeleteAction({dark,selected,mutation,onDelete}:Theme&{selected:Transaction;mutation:MutationState;onDelete():void}){
  const {t:translateUi}=useMobileLanguage();
  return <Action dark={dark} variant="danger" label={translateUi("Delete transaction")} onPress={onDelete} disabled={mutation.blocked||selected.editRevision==null}/>;
}
export function ActivityDetail({comparison,dark,selected,timeZone='UTC',draft,mutation,onDraft,onSave,onClose,onEdit,onDelete,evidence,reportingCurrency}:ActivityDetailProps){
  const {t:translateUi}=useMobileLanguage();

  const [choosingCategory,setChoosingCategory]=useState(false);
  const blocked=mutation.blocked;
  const list=useCategoryList(!onEdit);
  const {trigger}=useAccessibilityReturnFocus(choosingCategory);
  const picker={triggerRef:trigger,list,dark,disabled:blocked,value:draft.category,onChange:(category:string)=>onDraft({...draft,category}),onOpenChange:setChoosingCategory};
  const editAvailable=canEdit(selected);
  const draftDirty=isDraftDirty(selected,draft);
  const close=()=>{
    if(choosingCategory){setChoosingCategory(false);return;}
    if(mutation.status==='saving')return;
    if(draftDirty){confirmDiscardChanges(translateUi,onClose);return;}
    onClose();
  };
  return <DetailModal dark={dark} title={choosingCategory?translateUi("Choose category"):translateUi("Activity detail")} onClose={close} sheet dismissOutside={!choosingCategory} compactClose fullScreen={choosingCategory} closeLabel={choosingCategory?translateUi("Back"):undefined} childStep={choosingCategory?<CategoryPicker {...picker} open/>:undefined}>
    <ActivityReceipt dark={dark} selected={selected} timeZone={timeZone} readOnly={Boolean(onEdit)} evidence={evidence} reportingCurrency={reportingCurrency}/>
    {onEdit?<EditorActions dark={dark} mutation={mutation} onEdit={onEdit} editAvailable={editAvailable}/>:
    <AnnotationEditor dark={dark} draft={draft} mutation={mutation} onDraft={onDraft} onSave={onSave} picker={picker}/>}
    {comparison}
    {onDelete?<DeleteAction dark={dark} selected={selected} mutation={mutation} onDelete={onDelete}/>:null}
    <ActivityTechnicalDetails key={selected.id} dark={dark} selected={selected}/>
  </DetailModal>;
}
export function ActivityView({dateLocked,accounts=[],icons=new Map(),comparison,dark,state,refreshing=state.phase==='loading',actions,facetRows=state.data?.items??[],timeZone="UTC",evidenceById,reportingCurrency,filters,selected,draft={category:'',note:''},mutation={blocked:true,status:'checking'},onRetry,onFilter,onOpen,onLoadMore,onClose,onDraft,onSave,onCategoryCleanup,onEdit,onDelete}:ActivityProps) {
  const {t:translateUi}=useMobileLanguage();

  const visibleRows=React.useMemo(()=>filterActivity(state.data?.items??[],filters),[state.data,filters]);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(Boolean(selected));
  // The list header has no refresh button of its own at rest, so Status shows nothing there until a load fails.
  const status=<Status dark={dark} state={state} onRetry={onRetry} label={translateUi("Activity")} showReadyRefresh={false}/>;
  const header=<ActivityFilters accounts={accounts} dateLocked={dateLocked} dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} actions={actions} status={status} onRetry={onRetry}/>;
  return <View style={{flex:1}}>
    <ActivityResults icons={icons} dark={dark} state={state} rows={visibleRows} timeZone={timeZone} onLoadMore={onLoadMore} onOpen={onOpen} onActivate={rememberOpener} header={header} refreshing={refreshing} onRefresh={onRetry} filters={filters}/>
    {selected?<ActivityDetail comparison={comparison} dark={dark} selected={selected} timeZone={timeZone} evidence={evidenceById?.get(selected.id)} reportingCurrency={reportingCurrency} draft={draft} mutation={mutation} onDraft={onDraft} onSave={onSave} onClose={onClose} onCategoryCleanup={onCategoryCleanup} onEdit={onEdit} onDelete={onDelete}/>:null}
  </View>;
}
export function MutationStatus({dark,mutation}:Theme&{mutation:MutationState}) {
  const {t:translateUi}=useMobileLanguage();
  const message=mutationMessage(mutation.status);
  return message?<View accessibilityLiveRegion="polite"><Copy dark={dark} error={mutationError(mutation.status)}>{systemMessage(translateUi,message)}</Copy></View>:null;
}
const mutationMessages:Record<string,string>={
  revision_conflict:'This record changed elsewhere. Your draft is preserved; close and refresh before saving again.',
  rejected:'This change was not accepted. Refresh, check the details, then try again.',
  canceled:'The change was canceled.',
  failed_local:'The change could not be submitted. Check your connection and try again.',
  completed:'Saved. Refresh to see the latest data.',
  ready:'',
  checking:'Checking for unfinished changes…',
  saving:'Saving…',
  reconciliation_required:'We can’t tell yet whether your last change was saved. Check before you save it again.',
};
function mutationMessage(status:string){return mutationMessages[status]??mutationMessages.reconciliation_required;}
function mutationError(status:string){return status==='revision_conflict'||status==='rejected'||status==='reconciliation_required';}
export {RecurringView} from './RecurringView';
const styles=StyleSheet.create({
  quietRefresh:{width:'100%',minHeight:48,alignSelf:'stretch',justifyContent:'center',paddingVertical:8},
  status:{gap:12,marginVertical:8},
  activity:{gap:4},
  receiptFacts:{gap:6,borderTopWidth:StyleSheet.hairlineWidth,paddingTop:10},
  receiptFact:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',columnGap:12,rowGap:2},
  activityToolbar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8},
  search:{flexGrow:1,flexBasis:180},
  activityDay:{...pulseText.support,marginTop:20,marginBottom:4},
  activityRow:{minHeight:72,flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:12,rowGap:4,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth},
  activityIdentity:{flexGrow:1,flexShrink:1,flexBasis:100,gap:2},
  ledgerRow:{minHeight:56,paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,gap:2},
  ledgerTop:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',columnGap:12},
  ledgerTitle:{...pulseText.amount,flexGrow:1,flexBasis:'38%'},
  ledgerAmount:{...pulseText.amount,flexShrink:1,maxWidth:'100%',marginLeft:'auto',textAlign:'right'},
  ledgerMeta:pulseText.support,
  rowPressed:{opacity:0.65},
  disclosureLabel:{fontFamily:'Manrope-650',fontSize:15},
  filterTrigger:{minHeight:48,paddingVertical:6},
  overview:{gap:0},
  spendingHeading:{paddingHorizontal:20,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:8},
  periodRow:{paddingHorizontal:20,paddingTop:8,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8},
  reportNote:pulseText.support,
  laneTitle:pulseText.amount,
  trendLane:{paddingTop:6,gap:0,borderTopWidth:StyleSheet.hairlineWidth},
  chartControls:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  chartArrow:{width:48,minHeight:48,alignItems:'center',justifyContent:'center'},
  chevron:{width:9,height:9,borderTopWidth:2,borderRightWidth:2},
  chartRange:{flex:1,minHeight:48,alignItems:'center',justifyContent:'center'},
  breakdownLabel:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8},
  comparison:{marginHorizontal:20,borderTopWidth:StyleSheet.hairlineWidth,paddingTop:12,gap:4,marginTop:4},
  reviewLink:{marginHorizontal:20,minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth},
  chartScroll:{flexGrow:1},
  chartContent:{flexGrow:1,gap:8},
  amounts:{gap:2},
  amountRow:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',columnGap:8},
  total:{...pulseText.hero,flexShrink:1},
  currency:pulseText.section,
  section:{gap:12,marginTop:16},
  copy:copyStyle,
  card:{padding:16,borderWidth:StyleSheet.hairlineWidth,borderRadius:14,gap:8},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
  action:{minHeight:48,borderWidth:1,borderRadius:20,paddingHorizontal:14,paddingVertical:10,flexDirection:'row',alignItems:'center',justifyContent:'flex-start',flexShrink:1,gap:8},
  radioAction:{paddingHorizontal:10,gap:6},
  selectionIndicator:{width:16,height:16,borderWidth:2,borderRadius:8,alignItems:'center',justifyContent:'center'},
  selectionDot:{width:6,height:6,borderRadius:3},
  disclosureIndicator:{width:9,height:9,borderRightWidth:2,borderBottomWidth:2,marginLeft:4},
  expandedIndicator:{transform:[{rotate:'225deg'}],marginBottom:-3},
  collapsedIndicator:{transform:[{rotate:'45deg'}],marginBottom:3},
  input:{minHeight:48,borderWidth:1,borderRadius:10,paddingHorizontal:12,paddingVertical:8,fontFamily:'Manrope-500',fontSize:16},
});


