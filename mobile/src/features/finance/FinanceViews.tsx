import {CategorySpending} from './CategorySpending';
import {CategoryPicker,type CategoryCleanup} from './CategoryPicker';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import React,{useContext,useEffect,useRef,useState} from 'react';
import {validDateRange} from '../../../../src/domain/reporting';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {AccessibilityInfo,ActivityIndicator,Alert,findNodeHandle,KeyboardAvoidingView,Modal,NativeModules,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import type {ActivityQuery,Report,Snapshot,Transaction,Transactions,Stream,Lens,RecurringData,MutationState} from './contracts';
import {comparableTotals,fillReportDays,filterActivity,formatMoney,recurringMessage,reportView,type LoadState} from './model';

type Theme={dark:boolean};
type ActionVariant='primary'|'danger'|'disclosure'|'selector';
export function Copy({dark,children,heading=false,error=false,muted=false}:Theme&{children:React.ReactNode;heading?:boolean;error?:boolean;muted?:boolean}) {
  const p=palette(dark);return <Text accessibilityRole={heading?'header':undefined} style={[styles.copy,{color:error?p.error:muted?p.muted:p.text},heading&&styles.heading]}>{children}</Text>;
}
export function Card({dark,children}:Theme&{children:React.ReactNode}) {const p=palette(dark);return <View style={[styles.card,{backgroundColor:p.surface,borderColor:p.border}]}>{children}</View>;}
export function DetailModal({dark,title,onClose,children,dismissOutside=false,compactClose=false,closeLabel,sheet=false}:Theme&{title:string;onClose():void;children:React.ReactNode;dismissOutside?:boolean;compactClose?:boolean;closeLabel?:string;sheet?:boolean}) {
  const heading=useRef<React.ElementRef<typeof Text>>(null);
  const previousTitle=useRef(title);
  const reducedMotion=useContext(ReducedMotionContext),p=palette(dark);
  const focusHeading=()=>{const node=findNodeHandle(heading.current);if(node)AccessibilityInfo.setAccessibilityFocus(node);};
  useEffect(()=>{
    if(previousTitle.current!==title)focusHeading();
    previousTitle.current=title;
  },[title]);
  return <Modal transparent visible animationType={reducedMotion?'none':sheet?'slide':'fade'} onRequestClose={onClose} onShow={focusHeading}>
    <KeyboardAvoidingView behavior="padding" style={[sheet?styles.sheetBackdrop:styles.dialogBackdrop,{backgroundColor:p.scrim}]}>
      {dismissOutside?<Pressable accessibilityRole="button" accessibilityLabel={`Dismiss ${title}`} onPress={onClose} style={StyleSheet.absoluteFill}/>:null}
      <View accessibilityViewIsModal style={[sheet?styles.sheet:styles.dialog,{backgroundColor:p.surface}]}>
        <View style={styles.sheetHeader}>
          <Text ref={heading} accessible accessibilityRole="header" style={[styles.modalTitle,{color:p.text}]}>{title}</Text>
          {compactClose?<Pressable accessibilityRole="button" accessibilityLabel={closeLabel??`Close ${title}`} onPress={onClose} android_ripple={{color:p.ripple}} style={styles.sheetClose}><Text style={[styles.disclosureLabel,{color:p.accent}]}>Close</Text></Pressable>:null}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{flexShrink:1}} contentContainerStyle={styles.sheetContent}>{children}</ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
function actionBackground(dark:boolean,radio:boolean,selected?:boolean,variant?:ActionVariant) {
  const p=palette(dark);
  if(variant==='disclosure')return 'transparent';
  if(variant==='selector')return p.surface;
  if(variant==='primary')return p.accent;
  if(variant==='danger')return p.danger;
  if(selected)return p.selected;
  return radio?p.surface:p.secondary;
}
function actionTextColor(dark:boolean,variant?:ActionVariant) {
  if(variant==='primary')return palette(dark).onAccent;
  return variant==='danger'?palette(dark).error:palette(dark).accent;
}
function actionBorderColor(dark:boolean,radio:boolean,variant?:ActionVariant) {
  if(variant==='danger')return palette(dark).error;
  if(variant==='selector')return palette(dark).inputBorder;
  return radio?palette(dark).inputBorder:palette(dark).accent;
}
function ActionIndicator({dark,radio,selected,variant,expanded}:{dark:boolean;radio:boolean;selected?:boolean;variant?:ActionVariant;expanded?:boolean}) {
  const color=palette(dark).accent;
  if(radio)return <View testID="selection-indicator" accessible={false} importantForAccessibility="no-hide-descendants" style={{width:16,height:16,borderWidth:2,borderRadius:8,borderColor:color,alignItems:'center',justifyContent:'center'}}>{selected?<View style={{width:6,height:6,borderRadius:3,backgroundColor:color}}/>:null}</View>;
  if(variant==='disclosure'||variant==='selector')return <View testID="disclosure-indicator" accessible={false} importantForAccessibility="no-hide-descendants" style={{width:9,height:9,borderRightWidth:2,borderBottomWidth:2,borderColor:color,transform:[{rotate:expanded?'225deg':'45deg'}],marginLeft:4,marginBottom:expanded?-3:3}}/>;
  return null;
}
function actionStyle({dark,radio,selected,variant,disabled}:{dark:boolean;radio:boolean;selected?:boolean;variant?:ActionVariant;disabled:boolean}) {
  return {...styles.action,flexDirection:'row' as const,alignItems:'center' as const,justifyContent:variant==='selector'?'space-between' as const:'flex-start' as const,gap:radio?6:8,borderWidth:variant==='disclosure'?0:1,paddingHorizontal:variant==='disclosure'?0:radio?10:14,borderColor:actionBorderColor(dark,radio,variant),backgroundColor:actionBackground(dark,radio,selected,variant),opacity:disabled?0.6:1};
}
function actionState(disabled:boolean,selected?:boolean,expanded?:boolean){return {disabled,...(selected===undefined?{}:{selected,checked:selected}),...(expanded===undefined?{}:{expanded})};}
export function Action({dark,label,text,value,onPress,onActivate,disabled=false,selected,radio=false,expanded,variant}:Theme&{variant?:ActionVariant;label:string;text?:string;value?:string;onPress():void;onActivate?(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void;disabled?:boolean;selected?:boolean;radio?:boolean;expanded?:boolean}) {
  const p=palette(dark),ref=useRef<React.ComponentRef<typeof View>>(null);return <Pressable ref={ref} accessibilityRole={radio?'radio':'button'} accessibilityLabel={label} accessibilityValue={value?{text:value}:undefined} accessibilityState={actionState(disabled,selected,expanded)} onPress={()=>{onActivate?.(ref);onPress();}} disabled={disabled} android_ripple={{color:p.ripple}} style={actionStyle({dark,radio,selected,variant,disabled})}>{radio?<ActionIndicator dark={dark} radio selected={selected}/>:null}<Text style={[styles.copy,{color:actionTextColor(dark,variant),flexShrink:1}]}>{text??label}</Text><ActionIndicator dark={dark} radio={false} variant={variant} expanded={expanded}/></Pressable>;
}
export function LedgerRow({dark,label,title,amount,details,accessibilityDetails=details,onPress,onActivate}:Theme&{label:string;title:string;amount?:string;details:string[];accessibilityDetails?:string[];onPress():void;onActivate?(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}) {
  const p=palette(dark);
  const rowRef=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={rowRef} accessibilityRole="button" accessibilityLabel={[label,amount,...accessibilityDetails].filter(Boolean).join(' · ')} onPress={()=>{onActivate?.(rowRef);onPress();}} style={({pressed})=>[styles.ledgerRow,{borderColor:p.border},pressed&&styles.rowPressed]}>
    <View style={styles.ledgerTop}><Text style={[styles.ledgerTitle,{color:p.text}]}>{title}</Text>{amount?<Text style={[styles.ledgerAmount,{color:p.text}]}>{amount}</Text>:null}</View>
    {details.map((detail,index)=><Text key={index} style={[styles.ledgerMeta,{color:p.muted}]}>{detail}</Text>)}
  </Pressable>;
}
function Choices({dark,label,values,value,onChange}:Theme&{label:string;values:string[];value:string|null;onChange(value:string|null):void}) {
  return <View style={styles.section}><Copy dark={dark} heading>{label}</Copy><View style={styles.wrap}>{[null,...new Set([...(value?[value]:[]),...values])].map(v=><Action key={v??'all'} dark={dark} label={`${label}: ${v??'All'}`} text={v??'All'} selected={v===value} radio onPress={()=>onChange(v)}/>)}</View></View>;
}
function FilterDisclosure({dark,label,summary,children,modal=false}:Theme&{label:string;summary:string;children:React.ReactNode;modal?:boolean}) {
  const [expanded,setExpanded]=useState(false),p=palette(dark);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(modal&&expanded);
  return <View>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{text:summary}} accessibilityState={{expanded}} onPress={()=>{if(!expanded)rememberOpener(trigger);setExpanded(!expanded);}} android_ripple={{color:p.ripple}} style={styles.filterTrigger}>
      <Text style={[styles.disclosureLabel,{color:p.accent}]}>{modal?label:`${expanded?'Hide':'Show'} ${label.toLowerCase()}`}</Text>
      <Text style={[styles.reportNote,{color:p.muted}]}>{summary}</Text>
    </Pressable>
    {expanded?(modal?<DetailModal dark={dark} title={label} sheet dismissOutside compactClose onClose={()=>setExpanded(false)}>{children}</DetailModal>:children):null}
  </View>;
}

export function Status({dark,state,onRetry,label}:Theme&{state:LoadState<unknown>;onRetry():void;label:string}) {
  if(state.phase==='ready'&&!state.message)return <Pressable accessibilityRole="button" accessibilityLabel={`Refresh ${label}`} accessibilityState={{disabled:false}} disabled={false} onPress={onRetry} android_ripple={{color:palette(dark).ripple}} style={styles.quietRefresh}><Text style={[styles.disclosureLabel,{color:palette(dark).accent}]}>Refresh {label}</Text></Pressable>;
  return <View style={styles.status} accessibilityLiveRegion="polite" accessibilityRole={state.message?'alert':undefined}>
    {state.phase==='loading'?<><ActivityIndicator accessibilityLabel={`Loading ${label}`} color={palette(dark).accent}/><Copy dark={dark}>Loading {label}…</Copy></>:null}
    {state.message?<Copy dark={dark} error>{state.message}</Copy>:null}
    <Action dark={dark} label={`Refresh ${label}`} onPress={onRetry} disabled={state.phase==='loading'}/>
  </View>;
}
function formatReportAmount(amount:string,currency:string) {
  return formatMoney(amount,currency,'code').replace(currency,'').trim();
}
function SpendingAmounts({dark,values,label,emptyMessage}:Theme&{values:{currency:string;amount:string}[];label:string;emptyMessage:string}) {
  const p=palette(dark);
  return <View style={styles.amounts}>
    <Text accessibilityRole="header" style={[styles.reportNote,{color:p.muted}]}>{label}</Text>
    {values.length?values.map(value=>{
      const amount=formatReportAmount(value.amount,value.currency);
      return <View key={value.currency} accessible accessibilityLabel={`${value.currency} ${amount}`} style={styles.amountRow}>
        <Text style={[styles.currency,{color:p.text}]}>{value.currency}</Text>
        <Text style={[styles.total,{color:p.text}]}>{amount}</Text>
      </View>;
    }):<Copy dark={dark}>{emptyMessage}</Copy>}
  </View>;
}
function SourceNote({dark,report,sourceTotals,convertedTotal}:{dark:boolean;report:Report;sourceTotals:{currency:string;amount:string}[];convertedTotal:string|null}) {
  const target=report.reportingCurrency;
  const foreign=sourceTotals.filter(value=>value.currency!==target);
  if(!target||!foreign.length)return null;
  const unavailable=report.fx.unavailableSourceCurrencies;
  const covered=foreign.filter(value=>!unavailable.includes(value.currency));
  const sourceText=covered.map(value=>`${formatReportAmount(value.amount,value.currency)} ${value.currency}`).join(' · ');
  const nativeTotal=sourceTotals.find(value=>value.currency===target)?.amount??'0';
  if(convertedTotal===null)return null;
  const foreignContribution=(BigInt(convertedTotal)-BigInt(nativeTotal)).toString();
  return <Text style={[styles.reportNote,{color:palette(dark).muted}]}>
    {`Foreign spending included: ${formatReportAmount(foreignContribution,target)} ${target}.${sourceText?` Covered sources: ${sourceText}.`:''}`}
  </Text>;
}
function shortDate(value:string|null) {
  if(!value)return null;
  const date=new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(date);
}
function periodDate(from:string|null,to:string|null) {
  return from&&from===to?shortDate(from)??from:`${shortDate(from)??'Full history'} – ${shortDate(to)??'today'}`;
}
function RecurringMoneySummary({dark,summary}:Theme&{summary:RecurringData['summary']}) {
  if(!summary)return null;
  const groups=[{label:'Expected monthly',values:summary.monthlyByCurrency},{label:'Expected yearly',values:summary.yearlyByCurrency},{label:'Subscriptions',values:summary.subscriptionByCurrency},{label:'Actual posted cost',values:summary.actualCostByCurrency}].map(group=>({...group,values:group.values.filter(value=>BigInt(value.amountMinor)!==0n)}));
  const p=palette(dark);
  return <Card dark={dark}>{groups.map((group,index)=><View key={group.label} style={[styles.moneySummaryRow,index>0&&{borderTopWidth:1,borderColor:p.border}]}>
    <Text accessibilityRole="header" style={[styles.copy,{color:p.muted}]}>{group.label}</Text>
    {group.values.length?group.values.map(value=><Text key={value.currency} style={[styles.moneySummaryValue,{color:p.text}]}>{formatMoney(value.amountMinor,value.currency)} {value.currency}</Text>):<Text style={[styles.ledgerMeta,{color:p.muted}]}>No non-zero totals.</Text>}
  </View>)}</Card>;
}
type TrendLane=ReturnType<typeof reportView>['lanes'][number];
type TrendPoint=TrendLane['points'][number];
function TrendBar({dark,point,currency,max,active,highest,onSelect}:Theme&{point:TrendPoint;currency:string;max:bigint;active:boolean;highest:boolean;onSelect():void}) {
  const p=palette(dark),value=BigInt(point.amount),negative=value<0n,absolute=negative?-value:value,height=Number(absolute*100n/max);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${shortDate(point.date)}, ${currency}, ${formatReportAmount(point.amount,currency)}${highest?', highest spending day':''}`} accessibilityState={{selected:active}} onPress={onSelect} android_ripple={{color:p.ripple,foreground:true}} style={[styles.barColumn,{borderColor:active?p.accent:'transparent'}]}><View style={[styles.bar,{height:Math.max(2,height/2),backgroundColor:negative?p.muted:p.accent,opacity:active||highest?1:0.85,top:negative?50:50-height/2}]}/></Pressable>;
}
function DailyBreakdown({dark,lane,include}:Theme&{lane:TrendLane;include:boolean}) {
  const p=palette(dark);
  return <FilterDisclosure dark={dark} label="Daily breakdown" summary={`${lane.points.length} days`}>{lane.points.map(point=><View key={point.date} accessible accessibilityLabel={`${point.date}, ${lane.currency}, ${formatReportAmount(point.amount,lane.currency)}, confirmed ${formatReportAmount(point.confirmed,lane.currency)}${include?`, provisional ${formatReportAmount(point.provisional,lane.currency)}`:''}`} style={[styles.dailyRow,{borderColor:p.border}]}><Text style={[styles.copy,{color:p.text}]}>{point.date}</Text><Text style={[styles.copy,styles.dailyAmount,{color:p.text}]}>{formatReportAmount(point.amount,lane.currency)}</Text>{include?<Text style={[styles.reportNote,{color:p.muted}]}>Confirmed {formatReportAmount(point.confirmed,lane.currency)} · Provisional {formatReportAmount(point.provisional,lane.currency)}</Text>:null}</View>)}</FilterDisclosure>;
}
function trendSelection(lane:TrendLane,selected:string|null) {
  const highest=lane.points.reduce<TrendPoint|null>((best,point)=>BigInt(point.amount)>0n&&(!best||BigInt(point.amount)>BigInt(best.amount))?point:best,null);
  const current=lane.points.find(point=>point.date===selected)??highest??lane.points[0];
  const max=lane.points.reduce((m,point)=>{const value=BigInt(point.amount),absolute=value<0n?-value:value;return absolute>m?absolute:m;},1n);
  return {highest,current,max};
}
function TrendSummary({dark,current,highest,selected,currency}:Theme&{current:TrendPoint;highest:TrendPoint|null;selected:string|null;currency:string}) {
  const p=palette(dark),isHighest=current.date===highest?.date;
  const label=isHighest?'Highest day':selected?'Selected day':'First day';
  return <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${current.date}, ${currency}, ${formatReportAmount(current.amount,currency)}${isHighest?', highest spending day':''}`}><Text style={[styles.trendSummary,{color:p.text}]}>{label} · {shortDate(current.date)}</Text><Text style={[styles.trendAmount,{color:p.text}]}>{formatReportAmount(current.amount,currency)}</Text></View>;
}
function usePeakScroll(lane:TrendLane,highest:TrendPoint|null) {
  const scroll=useRef<React.ElementRef<typeof ScrollView>>(null);
  const index=lane.points.findIndex(point=>point.date===highest?.date);
  useEffect(()=>{if(index>=0)scroll.current?.scrollTo({x:Math.max(0,index*48-96),animated:false});},[index,lane.currency]);
  return scroll;
}
function TrendChart({dark,lane,include,converted}:Theme&{lane:TrendLane;include:boolean;converted:boolean}) {
  const [selected,setSelected]=useState<string|null>(null),p=palette(dark);
  const {highest,current,max}=trendSelection(lane,selected),scroll=usePeakScroll(lane,highest);
  return <View style={[styles.trendLane,{borderColor:p.border}]}>
    <Text style={[styles.laneTitle,{color:p.text}]}>{lane.currency} <Text style={[styles.reportNote,{color:p.muted}]}>· {converted?'Converted':'Source currency'}</Text></Text>
    {current?<TrendSummary dark={dark} current={current} highest={highest} selected={selected} currency={lane.currency}/>:null}
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.chartScroll}>
      <View style={styles.chartContent}><View style={styles.chart}><View style={[styles.chartBaseline,{borderColor:p.chartTrack}]}/>{lane.points.map(point=><TrendBar key={point.date} dark={dark} point={point} currency={lane.currency} max={max} active={Boolean(selected||highest)&&point.date===current?.date} highest={point.date===highest?.date} onSelect={()=>setSelected(point.date)}/>)}</View>
      <View style={styles.chartDates}><Text style={[styles.reportNote,{color:p.muted}]}>{shortDate(lane.points[0]?.date??null)}</Text><Text style={[styles.reportNote,{color:p.muted}]}>{shortDate(lane.points[lane.points.length-1]?.date??null)}</Text></View></View>
    </ScrollView>
    <DailyBreakdown dark={dark} lane={lane} include={include}/>
  </View>;
}
function PeriodComparison({dark,current,previous,lens}:Theme&{current:Report;previous:Report;lens:Lens}) {
  const values=comparableTotals(current,previous,lens.include,lens.source),p=palette(dark);
  if(!values.length)return null;
  return <View style={[styles.comparison,{borderColor:p.border}]}><Text accessibilityRole="header" style={[styles.laneTitle,{color:p.text}]}>Previous period</Text><Text style={[styles.reportNote,{color:p.muted}]}>{periodDate(previous.from,previous.to)}</Text>{values.map(value=>{const delta=BigInt(value.difference);return <Text key={value.currency} style={[styles.copy,{color:p.text}]}>{value.currency} · {formatReportAmount(value.previous,value.currency)} · {delta===0n?'No change':`${formatReportAmount((delta<0n?-delta:delta).toString(),value.currency)} ${delta>0n?'more':'less'}`}</Text>;})}</View>;
}
const periodLabels={Today:'Today',Week:'This week',Month:'This month',Custom:'Custom range'} as const;
type ReportRange={start:string;end:string};
function activePeriod(report:Report|null,lens:Lens) {
  if(report)return periodDate(report.from,report.to);
  if(lens.window==='Custom')return periodDate(lens.startDate,lens.endDate);
  return periodLabels[lens.window];
}
function DateField({dark,label,value,onChange,onPickerError}:Theme&{label:'Start'|'End';value:string;onChange(value:string):void;onPickerError(failed:boolean):void}) {
  const p=palette(dark),inputLabel=`${label} date (YYYY-MM-DD)`;
  const choose=async()=>{
    try {
      onPickerError(false);
      const date:string|null=await NativeModules.NativeDatePicker.pick(value);
      if(date)onChange(date);
    } catch {onPickerError(true);}
  };
  return <>
    <Copy dark={dark}>{inputLabel}</Copy>
    <TextInput accessibilityLabel={inputLabel} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" placeholderTextColor={p.muted} selectionColor={p.accent} autoCapitalize="none" style={[styles.input,{color:p.text,borderColor:p.inputBorder}]}/>
    <Action dark={dark} label={`Choose ${label.toLowerCase()} date`} onPress={()=>{void choose();}}/>
  </>;
}
function CustomRangeFields({dark,range,onChange,onApply}:Theme&{range:ReportRange;onChange:React.Dispatch<React.SetStateAction<ReportRange|null>>;onApply():void}) {
  const [pickerError,setPickerError]=useState(false);
  const valid=validDateRange(range.start,range.end);
  return <>
    <DateField dark={dark} label="Start" value={range.start} onChange={start=>onChange(current=>current?{...current,start}:current)} onPickerError={setPickerError}/>
    <DateField dark={dark} label="End" value={range.end} onChange={end=>onChange(current=>current?{...current,end}:current)} onPickerError={setPickerError}/>
    {pickerError?<Copy dark={dark} error>Could not open the calendar. Enter the date above.</Copy>:null}
    {!valid?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>Enter valid dates with the start on or before the end.</Copy></View>:null}
    <Action dark={dark} variant="primary" label="Apply range" disabled={!valid} onPress={()=>{if(valid)onApply();}}/>
  </>;
}
function initialReportRange(lens:Lens,report:Report|null):ReportRange {
  return {start:lens.startDate??report?.from??'',end:lens.endDate??report?.to??''};
}
function rangeMatches(range:ReportRange|null,initial:ReportRange|null) {
  return range?.start===initial?.start&&range?.end===initial?.end;
}
function ReportPeriodPicker({dark,report,lens,onLens}:Theme&{report:Report|null;lens:Lens;onLens(value:Lens):void}) {
  const [open,setOpen]=useState(false);
  const [range,setRange]=useState<ReportRange|null>(null),initialRange=useRef<ReportRange|null>(null);
  const {remember}=useAccessibilityReturnFocus(open),period=activePeriod(report,lens);
  const dismiss=()=>{setRange(null);setOpen(false);};
  const close=()=>{
    if(!range||rangeMatches(range,initialRange.current)){dismiss();return;}
    Alert.alert('Discard changes?','Your date range changes have not been applied.',[{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:dismiss}]);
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
    <Action dark={dark} variant="disclosure" label="Choose spending period" text={period} value={period} expanded={open} onActivate={remember} onPress={()=>setOpen(true)}/>
    {open?<DetailModal dark={dark} sheet title={range?'Custom date range':'Choose reporting period'} onClose={close} dismissOutside compactClose>
      {range?<CustomRangeFields dark={dark} range={range} onChange={setRange} onApply={()=>apply(range)}/>:
        (Object.keys(periodLabels) as Lens['window'][]).map(window=><Action key={window} dark={dark} label={`Report window: ${window}`} text={periodLabels[window]} selected={window===lens.window} radio onPress={()=>choose(window)}/>)}
    </DetailModal>:null}
  </>;
}

export function OverviewView({dark,state,previous,snapshot,lens,currencies,onLens,onRetry,onOpenCategoryActivity,categoryRefresh,onOpenReview}:Theme&{state:LoadState<Report>;previous?:LoadState<Report>;snapshot:Snapshot|null;lens:Lens;currencies:string[];onLens(value:Lens):void;onRetry():void;onOpenCategoryActivity?(item:Transaction):void;categoryRefresh?:number;onOpenReview?():void}) {
  const report=state.data,view=report?reportView(report,lens.include,lens.source):null,p=palette(dark);
  const reportFilters = <FilterDisclosure dark={dark} modal label="Report filters" summary={`${lens.source??'All source currencies'} · ${lens.include?'Including provisional':'Confirmed only'}`}><Action dark={dark} label="Include provisional" selected={lens.include} onPress={()=>onLens({...lens,include:!lens.include})}/>
    <Choices dark={dark} label="Source currency" values={currencies} value={lens.source} onChange={source=>onLens({...lens,source})}/></FilterDisclosure>;
  return <View style={styles.overview}>
    <ReportPeriodPicker dark={dark} report={report} lens={lens} onLens={onLens}/>
    {state.phase!=='ready'||!report?<Status dark={dark} state={state} onRetry={onRetry} label="report"/>:null}
    {!report?reportFilters:null}
    {report&&view?<>
      <SpendingAmounts dark={dark} label={report.reportingCurrency?'Converted net spending':'Net spending'} values={view.totals} emptyMessage={view.unavailable?'Converted total unavailable.':'No supported amount is available.'}/>
      <Text style={[styles.reportNote,{color:p.muted}]}>{lens.include?'Includes provisional activity':'Confirmed activity only'}</Text>
      {report.reportingCurrency?<Copy dark={dark} error={!report.fx.complete}>{report.fx.complete
        ? 'Locked to purchase dates using Frankfurter daily rates.'
        : report.fx.unavailableSourceCurrencies.length
          ? `${view.unavailable?'':'Partial conversion. '}Entries without rates were excluded in ${report.fx.unavailableSourceCurrencies.join(', ')}.`
          : 'Some locked rates are unavailable. See Report details.'}</Copy>:null}
      <SourceNote dark={dark} report={report} sourceTotals={view.sourceTotals} convertedTotal={view.totals[0]?.amount??null}/>
      {state.phase==='ready'&&previous?.phase==='ready'&&previous.data?<PeriodComparison dark={dark} current={report} previous={previous.data} lens={lens}/>:null}
      {previous&&['offline','error','locked'].includes(previous.phase)?<Text style={[styles.reportNote,{color:p.muted}]}>Previous period unavailable. Refresh the report to try again.</Text>:null}
      {report.reviewCount>0?<ReviewCount dark={dark} count={report.reviewCount} onOpen={onOpenReview}/>:null}
      {report.reportingCurrency&&view.sourceTotals.length?<SpendingAmounts dark={dark} label="Spending by source currency" values={view.sourceTotals} emptyMessage="No source amounts are available."/>:null}
      <Text style={[styles.sectionHeading,{color:p.text}]} accessibilityRole="header">Spending over time</Text>
      {lens.window==='Custom'?<Text style={[styles.reportNote,{color:p.muted}]}>For ranges longer than 31 days, the chart shows dates with recorded activity.</Text>:null}
      {view.unavailable?<Copy dark={dark} error>Chart unavailable: conversion rates are not available for the locked purchase dates.</Copy>:null}
      {!view.lanes.length&&!view.unavailable?<Copy dark={dark}>No daily totals are available for this reporting lens.</Copy>:null}
      {view.lanes.map(lane=><TrendChart key={lane.currency} dark={dark} lane={report.reportingCurrency&&!report.fx.complete?lane:fillReportDays(lane,report.from,report.to)} include={lens.include} converted={Boolean(report.reportingCurrency)}/>)}
      {report.fx.chineseBankBand?<Card dark={dark}><Copy dark={dark} heading>Chinese bank estimate band</Copy><Copy dark={dark}>{report.fx.chineseBankBand.eligible?`${formatMoney(report.fx.chineseBankBand.lowerMinorUnits,report.fx.chineseBankBand.currency)} – ${formatMoney(report.fx.chineseBankBand.upperMinorUnits,report.fx.chineseBankBand.currency)}`:'Not eligible for an estimate band.'}</Copy><Copy dark={dark}>Estimate only · {report.fx.chineseBankBand.percentageBasisPoints/100}% · actual bank settlement may differ.</Copy></Card>:null}
      {report.from&&report.to&&report.timeZone?<CategorySpending dark={dark} from={report.from} to={report.to} timeZone={report.timeZone} includeProvisional={lens.include} currency={lens.source} reportingCurrency={report.reportingCurrency} onOpen={onOpenCategoryActivity} refreshVersion={categoryRefresh}/>:null}
      {reportFilters}
      {state.phase==='ready'&&!state.message?<Status dark={dark} state={state} onRetry={onRetry} label="report"/>:null}
      <FilterDisclosure dark={dark} label="Report details" summary="Dates, coverage and exclusions"><Copy dark={dark}>Account coverage may differ between periods.</Copy><Copy dark={dark}>Server snapshot only; unsent capture records are not included.</Copy><Copy dark={dark}>As of {report.asOf??'unavailable'} · {report.timeBasis} · {report.timeZone??snapshot?.timeZone??'Timezone unavailable'}</Copy>{snapshot?<Copy dark={dark}>Snapshot {snapshot.snapshotAt} · {snapshot.accounts.length} account(s)</Copy>:null}<Copy dark={dark}>Excluded: {report.excludedCount}</Copy><Copy dark={dark} heading>Source coverage</Copy>{[...report.sourceCoverage].sort((a,b)=>a.source.localeCompare(b.source)).map(s=><Copy key={s.source} dark={dark}>{s.source}: {s.count}</Copy>)}
      <Copy dark={dark}>FX provider {report.fx.provider} · {report.fx.lockedDateCount} locked date(s) · {report.fx.earliest??'unavailable'} to {report.fx.latest??'unavailable'}</Copy></FilterDisclosure>
    </>:state.phase==='ready'?<Copy dark={dark}>No report is available. Connect an account and refresh the owner snapshot.</Copy>:null}
  </View>;
}
function ReviewCount({dark,count,onOpen}:Theme&{count:number;onOpen?():void}) {
  const label=count===1?'1 transaction needs review':`${count} transactions need review`;
  const p=palette(dark);
  if(!onOpen)return <Text style={[styles.reportNote,{color:p.review}]}>{label}</Text>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onOpen} android_ripple={{color:p.ripple}} style={[styles.reviewLink,{backgroundColor:p.surface}]}>
    <Text style={[styles.copy,{color:p.text}]}>{label}</Text>
    <Text accessible={false} importantForAccessibility="no" style={[styles.disclosureLabel,{color:p.review}]}>›</Text>
  </Pressable>;
}
export type ActivityProps=Theme&{actions?:React.ReactNode;state:LoadState<Transactions>;facetRows?:Transaction[];timeZone?:string;filters:Partial<ActivityQuery>;selected:Transaction|null;draft?:{category:string;note:string};mutation?:MutationState;onRetry():void;onFilter(value:Partial<ActivityQuery>):void;onOpen(id:string):void;onLoadMore():void;onClose():void;onDraft(value:{category:string;note:string}):void;onSave():void;onEdit?():void;onDelete?():void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>};
type ActivityFacetName='currency'|'category'|'status'|'source';
const activityFacetNames:ActivityFacetName[]=['currency','category','status','source'];
function activityFacetLabel(name:ActivityFacetName){return name==='status'?'State':name[0].toUpperCase()+name.slice(1);}
function activityFacetValue(transaction:Transaction,name:ActivityFacetName){return name==='source'?transaction.sourceLabel:transaction[name];}
function ActivityFacet({dark,facetRows,filters,onFilter,name}:{dark:boolean;facetRows:Transaction[];filters:Partial<ActivityQuery>;onFilter(value:Partial<ActivityQuery>):void;name:ActivityFacetName}){
  const values=[...new Set(facetRows.map(transaction=>activityFacetValue(transaction,name)).filter((value):value is string=>!!value))].sort();
  return <Choices dark={dark} label={activityFacetLabel(name)} value={filters[name]??null} values={values} onChange={value=>onFilter({...filters,[name]:value})}/>;
}
function ActivityFilters({dark,facetRows,filters,onFilter,actions,status}:Theme&{facetRows:Transaction[];filters:Partial<ActivityQuery>;onFilter(value:Partial<ActivityQuery>):void;actions?:React.ReactNode;status:React.ReactNode}){
  const p=palette(dark);
  return <>
    <View style={styles.activityToolbar}>
      <TextInput accessibilityLabel="Search merchant, account, status" placeholder="Search activity" placeholderTextColor={p.muted} value={filters.query??''} onChangeText={query=>onFilter({...filters,query})} style={[styles.input,styles.search,{backgroundColor:p.surface,color:p.text,borderColor:p.inputBorder}]} selectionColor={p.accent} returnKeyType="search"/>
      {actions}
    </View>
    <View style={styles.activityToolbar}>
      <FilterDisclosure dark={dark} modal label="Activity filters" summary={`${activityFacetNames.filter(name=>filters[name]).length} active`}>{activityFacetNames.map(name=><ActivityFacet key={name} dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} name={name}/>)}</FilterDisclosure>
      {status}
    </View>
  </>;
}
function activityDate(value:string,formatter:Intl.DateTimeFormat) {
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return shortDate(value);
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:formatter.format(date);
}
function ActivityRow({dark,transaction,date,onOpen,onActivate}:{dark:boolean;transaction:Transaction;date:string|null;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const title=transaction.merchant??'Merchant unavailable';
  const status=transaction.status.replaceAll('_',' ');
  const details=[[transaction.category??'Uncategorized',status==='confirmed'?null:status].filter(Boolean).join(' · ')];
  const provenance=['Account: '+(transaction.accountLabel??'unavailable'),'Source: '+(transaction.sourceLabel??'unavailable')];
  const accessibilityDetails=[...(date?[date]:[]),...details,...(status==='confirmed'?[status]:[]),transaction.kind,...provenance];
  return <LedgerRow dark={dark} label={'Open activity: '+title} title={title} amount={formatMoney(transaction.signedMinorUnits,transaction.currency,'code')} details={details} accessibilityDetails={accessibilityDetails} onActivate={onActivate} onPress={()=>onOpen(transaction.id)}/>;
}
function ActivityResults({dark,state,rows,timeZone,onLoadMore,onOpen,onActivate}:{dark:boolean;state:LoadState<Transactions>;rows:Transaction[];timeZone:string;onLoadMore():void;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const formatter=React.useMemo(()=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeZone}),[timeZone]);
  const p=palette(dark),dates=rows.map(row=>activityDate(row.occurredAt,formatter));
  return <>
    {state.data&&rows.length===0?<Copy dark={dark}>No activity matches this search.</Copy>:null}
    {rows.map((transaction,index)=><React.Fragment key={transaction.id}>
      {dates[index]!==dates[index-1]?<Text accessibilityRole="header" style={[styles.activityDay,{color:p.muted}]}>{dates[index]}</Text>:null}
      <ActivityRow dark={dark} transaction={transaction} date={dates[index]} onOpen={onOpen} onActivate={onActivate}/>
    </React.Fragment>)}
    {state.data?.nextCursor?<Action dark={dark} label="Load more Activity" onPress={onLoadMore} disabled={state.phase==='loading'}/>:null}
  </>;
}
export function confirmDiscardChanges(onClose:()=>void){
  Alert.alert('Discard changes?','Your local category and note changes may be lost. Check the operation status before trying again.',[{text:'Keep editing',style:'cancel'},{text:'Discard',style:'destructive',onPress:onClose}]);
}
export function ActivityDetail({dark,selected,draft,mutation,onDraft,onSave,onClose,onCategoryCleanup,onEdit,onDelete}:{dark:boolean;selected:Transaction;draft:{category:string;note:string};mutation:MutationState;onDraft(value:{category:string;note:string}):void;onSave():void;onClose():void;onEdit?():void;onDelete?():void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>}){
  const p=palette(dark),[categoryCleanupStatus,setCategoryCleanupStatus]=useState('ready' as 'ready'|'refreshing'|'failed');
  const refreshCategoryCleanup=async(cleanup:CategoryCleanup)=>{setCategoryCleanupStatus('refreshing');try{const refreshed=await onCategoryCleanup?.(cleanup);setCategoryCleanupStatus(refreshed===false?'failed':'ready');return refreshed!==false;}catch{setCategoryCleanupStatus('failed');return false;}};
  const blocked=mutation.blocked||categoryCleanupStatus!=='ready';
  const close=()=>{
    if(mutation.status==='saving'||categoryCleanupStatus==='refreshing')return;
    if(draft.category!==(selected.category??'')||draft.note!==(selected.note??'')){
      confirmDiscardChanges(onClose);return;
    }
    onClose();
  };
  return <DetailModal dark={dark} title="Activity detail" onClose={close} dismissOutside compactClose>
    <Copy dark={dark}>{selected.merchant??'Merchant unavailable'} · {formatMoney(selected.signedMinorUnits,selected.currency,'code')}</Copy>
    <Copy dark={dark}>{selected.occurredAt} · {selected.status} · {selected.kind}</Copy>
    <Copy dark={dark}>Account: {selected.accountLabel??'unavailable'} · Source: {selected.sourceLabel??'unavailable'} · Revision {selected.revision}</Copy>
    {onEdit?<Action dark={dark} variant="primary" label="Edit transaction" onPress={onEdit} disabled={blocked||selected.editRevision==null||selected.sourceAmountMinor==null||!selected.accountId}/>:null}
    {onDelete?<Action dark={dark} variant="danger" label="Delete transaction" onPress={onDelete} disabled={blocked||selected.editRevision==null}/>:null}
    {onEdit&&(selected.editRevision==null||selected.sourceAmountMinor==null||!selected.accountId)?<Copy dark={dark}>Refresh Activity and reopen this transaction to edit it.</Copy>:null}
    {onEdit?<><Copy dark={dark}>Category: {selected.category??'Uncategorized'}</Copy><Copy dark={dark}>Note: {selected.note||'None'}</Copy><MutationStatus dark={dark} mutation={mutation}/></>:<>
    <CategoryPicker dark={dark} disabled={blocked} value={draft.category} onChange={category=>onDraft({...draft,category})} onCleanup={refreshCategoryCleanup}/>
    <Copy dark={dark}>Note</Copy><TextInput accessibilityLabel="Note" editable={!blocked} value={draft.note} multiline maxLength={1000} onChangeText={note=>onDraft({...draft,note})} selectionColor={p.accent} style={[styles.input,{color:p.text,borderColor:p.inputBorder}]}/>
    {categoryCleanupStatus==='failed'?<Copy dark={dark} error>Category updated, but the transaction could not be refreshed. Refresh Activity and reopen before saving.</Copy>:null}<MutationStatus dark={dark} mutation={mutation}/><Copy dark={dark}>Changes affect only the category and note.</Copy>
    <Action dark={dark} label="Save annotation" onPress={onSave} disabled={blocked||mutation.status==='revision_conflict'||!draft.category.trim()}/>
    </>}

  </DetailModal>;
}
export function ActivityView({dark,state,actions,facetRows=state.data?.items??[],timeZone="UTC",filters,selected,draft={category:'',note:''},mutation={blocked:true,status:'checking'},onRetry,onFilter,onOpen,onLoadMore,onClose,onDraft,onSave,onCategoryCleanup,onEdit,onDelete}:ActivityProps) {
  const rows=state.data?.items??[],visibleRows=filterActivity(rows,filters);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(Boolean(selected));
  const status=<Status dark={dark} state={state} onRetry={onRetry} label="Activity"/>;
  const ready=state.phase==='ready'&&!state.message;
  return <View style={styles.activity}>
    <ActivityFilters dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} actions={actions} status={ready?status:null}/>
    {!ready?status:null}
    <ActivityResults dark={dark} state={state} rows={visibleRows} timeZone={timeZone} onLoadMore={onLoadMore} onOpen={onOpen} onActivate={rememberOpener}/>
    {selected?<ActivityDetail dark={dark} selected={selected} draft={draft} mutation={mutation} onDraft={onDraft} onSave={onSave} onClose={onClose} onCategoryCleanup={onCategoryCleanup} onEdit={onEdit} onDelete={onDelete}/>:null}
  </View>;
}
export function MutationStatus({dark,mutation}:Theme&{mutation:MutationState}) {
  const message=mutationMessage(mutation.status);
  return message?<View accessibilityLiveRegion="polite"><Copy dark={dark} error={mutationError(mutation.status)}>{message}</Copy></View>:null;
}
const mutationMessages:Record<string,string>={
  revision_conflict:'This record changed elsewhere. Your draft is preserved; close and refresh before saving again.',
  rejected:'The server rejected this request. Refresh the data and review before trying again.',
  canceled:'The change was canceled.',
  failed_local:'The change could not be submitted. Check your connection and try again.',
  completed:'Saved. Refresh to read the current server revision.',
  ready:'',
  checking:'Checking native operation receipts…',
  saving:'Saving…',
  reconciliation_required:'The submitted operation needs reconciliation. Refresh status; do not submit it again.',
};
function mutationMessage(status:string){return mutationMessages[status]??mutationMessages.reconciliation_required;}
function mutationError(status:string){return status==='revision_conflict'||status==='rejected'||status==='reconciliation_required';}
export function RecurringView({dark,state,filters,currencies,onRetry,onFilter,onOpen,onLoadMore,selected,onClose,onClassify,mutation}:Theme&{state:LoadState<RecurringData>;filters:{currency?:string|null;classification?:string|null};currencies:string[];onRetry():void;onFilter(value:{currency?:string|null;classification?:string|null}):void;onOpen(id:string):void;onLoadMore():void;selected?:Stream|null;onClose?():void;onClassify?(classification:string):void;mutation?:MutationState}) {
  const page=state.data?.page,summary=state.data?.summary;
  const {remember:rememberRecurring}=useAccessibilityReturnFocus(Boolean(selected));
  const warnings=[...new Set([...(page?.coverageWarnings??[]),...(summary?.coverageWarnings??[])])];
  const errors=[...new Set([page?.lastError,summary?.lastError].filter(Boolean))];
  const rows=(s:Stream,key:string,support?:string)=><LedgerRow dark={dark} key={key} label={`Open recurring: ${s.merchantName??'Merchant unavailable'}`} title={s.merchantName??'Merchant unavailable'} amount={s.averageAmountMinor===null?'Unavailable':formatMoney(s.averageAmountMinor,s.currency)} details={[`${s.currency} · ${s.classification} · ${s.frequency} · Source ${s.sourceStatus}`,`Next expected: ${s.predictedNextDate??'unavailable'}${support?` · ${support}`:''}`]} onActivate={rememberRecurring} onPress={()=>onOpen(s.id)}/>;
  return <View style={styles.section}>
    <Copy dark={dark} heading>Detected payments</Copy>
    <Status dark={dark} state={state} onRetry={onRetry} label="Recurring"/>
    {page&&(page.state!=='ready'||!page.items.length)?<Copy dark={dark}>{recurringMessage(page.state)}</Copy>:null}
    {summary&&summary.state!=='ready'&&summary.state!==page?.state?<Copy dark={dark}>{recurringMessage(summary.state)}</Copy>:null}
    {warnings.map(w=><Copy key={w} dark={dark}>{w}</Copy>)}
    {errors.map(error=><Copy key={error} dark={dark} error>Source error: {error}</Copy>)}
    <RecurringMoneySummary dark={dark} summary={summary??null}/>
    <FilterDisclosure dark={dark} modal label="Recurring filters" summary={`${filters.currency??'All currencies'} / ${filters.classification??'All classifications'}`}><Choices dark={dark} label="Recurring currency" values={currencies} value={filters.currency??null} onChange={currency=>onFilter({...filters,currency})}/>
    <Choices dark={dark} label="Classification" values={['unclassified','subscription','bill','other','excluded']} value={filters.classification??null} onChange={classification=>onFilter({...filters,classification})}/></FilterDisclosure>
    {summary?<>
      <Copy dark={dark} heading>Upcoming · next 30 days</Copy>{summary.upcoming.map((u,i)=>rows(u.stream,`upcoming-${i}`,`Expected ${u.nextExpectedAmountMinor===null?'amount unavailable':formatMoney(u.nextExpectedAmountMinor,u.stream.currency)}`))}
      {summary.latestPaymentChanges.length?<Copy dark={dark} heading>Latest payment changes</Copy>:null}
      {summary.latestPaymentChanges.map(s=>rows(s,`change-${s.id}`,'Amount changed'))}
    </>:null}
    {page?.items.map(s=>rows(s,s.id))}
    {page?.checkedAt||page?.sourceUpdatedAt?<Copy dark={dark}>Checked {page.checkedAt??'unavailable'} · Source updated {page.sourceUpdatedAt??'unavailable'}</Copy>:null}
    {page?.nextCursor?<Action dark={dark} label="Load more Recurring" disabled={state.phase==='loading'} onPress={onLoadMore}/>:null}
    {selected?<DetailModal dark={dark} title={selected.merchantName??'Merchant unavailable'} onClose={()=>{if(mutation?.status!=='saving')onClose?.();}} dismissOutside compactClose closeLabel={'Close recurring selection'}><Copy dark={dark}>{selected.currency} · {selected.classification} · Revision {selected.revision}</Copy><Copy dark={dark}>Classification</Copy><View style={styles.wrap}>{['unclassified','subscription','bill','other','excluded'].map(c=><Action key={c} dark={dark} label={`Classify as ${c}`} selected={selected.classification===c} disabled={(mutation?.blocked??true)||mutation?.status==='revision_conflict'} onPress={()=>onClassify?.(c)}/>)}</View>{mutation?<MutationStatus dark={dark} mutation={mutation}/>:null}</DetailModal>:null}
  </View>;
}
const styles=StyleSheet.create({
  moneySummaryRow:{paddingVertical:12,gap:4},
  moneySummaryValue:{fontFamily:'DMSans',fontSize:18,lineHeight:25,fontWeight:'600',fontVariant:['tabular-nums']},
  quietRefresh:{minHeight:48,alignSelf:'flex-start',justifyContent:'center',paddingVertical:8},
  status:{gap:12,marginVertical:8},
  activity:{gap:4},
  activityToolbar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8},
  search:{flexGrow:1,flexBasis:180},
  activityDay:{fontFamily:'DMSans',fontWeight:'600',fontSize:14,lineHeight:20,marginTop:16},
  ledgerRow:{minHeight:56,paddingVertical:10,borderBottomWidth:StyleSheet.hairlineWidth,gap:2},
  ledgerTop:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',columnGap:12},
  ledgerTitle:{fontFamily:'DMSans',fontSize:17,lineHeight:24,fontWeight:'600',flexGrow:1,flexBasis:'38%'},
  ledgerAmount:{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600',fontVariant:['tabular-nums'],flexShrink:1,maxWidth:'100%',marginLeft:'auto',textAlign:'right'},
  ledgerMeta:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
  rowPressed:{opacity:0.65},
  dailyRow:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:4,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth},
  dailyAmount:{fontVariant:['tabular-nums']},
  sheetBackdrop:{flex:1,justifyContent:'flex-end'},
  dialogBackdrop:{flex:1,justifyContent:'center',padding:18},
  sheet:{maxHeight:'85%',borderTopLeftRadius:20,borderTopRightRadius:20},
  dialog:{maxHeight:'90%',borderRadius:16},
  sheetHeader:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:20,paddingTop:12,paddingBottom:8},
  modalTitle:{flex:1,fontFamily:'Newsreader',fontSize:26,lineHeight:32},
  sheetClose:{minHeight:48,minWidth:48,justifyContent:'center',alignItems:'center',paddingHorizontal:8},
  sheetContent:{paddingHorizontal:20,paddingBottom:24,gap:10},
  disclosureLabel:{fontFamily:'DMSans',fontSize:15,lineHeight:22,fontWeight:'600'},
  filterTrigger:{minHeight:48,paddingVertical:6},
  overview:{gap:8},
  reportNote:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
  sectionHeading:{fontFamily:'Newsreader',fontSize:26,lineHeight:32,marginTop:16},
  laneTitle:{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600'},
  trendLane:{paddingTop:12,gap:8,borderTopWidth:StyleSheet.hairlineWidth},
  chartDates:{flexDirection:'row',justifyContent:'space-between'},
  comparison:{borderTopWidth:StyleSheet.hairlineWidth,paddingTop:12,gap:4,marginTop:4},
  reviewLink:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingHorizontal:12,paddingVertical:8,borderRadius:10,marginTop:6},
  trendSummary:{fontFamily:'DMSans',fontSize:14,lineHeight:20,fontWeight:'600'},
  trendAmount:{fontFamily:'DMSans',fontSize:22,lineHeight:30,fontWeight:'600',fontVariant:['tabular-nums']},
  chartScroll:{flexGrow:1},
  chartContent:{flexGrow:1,gap:8},
  amounts:{gap:2},
  amountRow:{flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',columnGap:12},
  total:{fontFamily:'DMSans',fontSize:40,lineHeight:48,fontWeight:'500',fontVariant:['tabular-nums'],marginLeft:'auto',textAlign:'right',flexShrink:1},
  currency:{fontFamily:'DMSans',fontSize:16,lineHeight:22,fontWeight:'600'},
  section:{gap:12,marginTop:16},
  copy:{fontFamily:'DMSans',fontSize:16,lineHeight:23,flexShrink:1},
  heading:{fontFamily:'Newsreader',fontSize:24,lineHeight:30,marginTop:12},
  card:{padding:16,borderWidth:StyleSheet.hairlineWidth,borderRadius:14,gap:8},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
  action:{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:14,paddingVertical:10,justifyContent:'center',flexShrink:1},
  input:{minHeight:48,borderWidth:1,borderRadius:10,paddingHorizontal:12,paddingVertical:8,fontFamily:'DMSans',fontSize:16},
  chart:{height:100,flexDirection:'row',flexGrow:1},
  chartBaseline:{position:'absolute',left:0,right:0,top:50,borderTopWidth:1},
  barColumn:{flex:1,minWidth:48,height:100,borderWidth:1,borderRadius:4},
  bar:{position:'absolute',left:'15%',width:'70%'},
});
