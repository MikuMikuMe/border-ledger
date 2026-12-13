import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {CategorySpending} from './CategorySpending';
import {CategoryPicker,type CategoryCleanup} from './CategoryPicker';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import React,{useEffect,useRef,useState} from 'react';
import {validDateRange} from '../../../../src/domain/reporting';
import {ActivityIndicator,Alert,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {DateField} from '../../components/ui/DatePicker';
import {DetailModal} from '../../components/ui/DetailModal';
import {Copy,copyStyle} from '../../components/ui/FinanceCopy';
import {ReportDetails} from './ReportDetails';
import type {ActivityQuery,Report,Snapshot,Transaction,Transactions,Stream,Lens,RecurringData,MutationState} from './contracts';
import {comparableTotals,filterActivity,formatMoney,formatReportAmount,periodDate,recurringMessage,reportChartLanes,reportView,shortDate,type LoadState} from './model';

export {Copy,DetailModal};

type Theme={dark:boolean};
type ActionVariant='primary'|'danger'|'disclosure'|'selector';
export function Card({dark,children}:Theme&{children:React.ReactNode}) {const p=palette(dark);return <View style={[styles.card,{backgroundColor:p.surface,borderColor:p.border}]}>{children}</View>;}
function actionVariants(p:ReturnType<typeof palette>) {
  return {
    standard:{style:{},textColor:p.accent,discloses:false},
    primary:{style:{backgroundColor:p.accent},textColor:p.onAccent,discloses:false},
    danger:{style:{backgroundColor:p.danger,borderColor:p.error},textColor:p.error,discloses:false},
    disclosure:{style:{backgroundColor:'transparent',borderWidth:0,paddingHorizontal:0},textColor:p.accent,discloses:true},
    selector:{style:{backgroundColor:p.surface,borderColor:p.inputBorder,justifyContent:'space-between' as const},textColor:p.accent,discloses:true},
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

export function Action({dark,label,text,value,onPress,onActivate,disabled=false,selected,radio=false,expanded,variant}:Theme&{variant?:ActionVariant;label:string;text?:string;value?:string;onPress():void;onActivate?(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void;disabled?:boolean;selected?:boolean;radio?:boolean;expanded?:boolean}) {
  const p=palette(dark);
  const ref=useRef<React.ComponentRef<typeof View>>(null);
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
  </Pressable>;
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
  const {t:translateUi}=useMobileLanguage();

  return <View style={styles.section}><Copy dark={dark} heading>{label}</Copy><View style={styles.wrap}>{[null,...new Set([...(value?[value]:[]),...values])].map(v=><Action key={v??'all'} dark={dark} label={`${label}: ${v??translateUi("All")}`} text={v??translateUi("All")} selected={v===value} radio onPress={()=>onChange(v)}/>)}</View></View>;
}
function FilterDisclosure({dark,label,summary,children,modal=false}:Theme&{label:string;summary?:string;children:React.ReactNode;modal?:boolean}) {
  const {t:translateUi}=useMobileLanguage();

  const [expanded,setExpanded]=useState(false),p=palette(dark);
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(modal&&expanded);
  return <View>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={summary?{text:summary}:undefined} accessibilityState={{expanded}} onPress={()=>{if(!expanded)rememberOpener(trigger);setExpanded(!expanded);}} android_ripple={{color:p.ripple}} style={styles.filterTrigger}>
      <Text style={[styles.disclosureLabel,{color:p.accent}]}>{modal?label:`${expanded?translateUi("Hide"):translateUi("Show")} ${label.toLowerCase()}`}</Text>
      {summary?<Text style={[styles.reportNote,{color:p.muted}]}>{summary}</Text>:null}
    </Pressable>
    {expanded?(modal?<DetailModal dark={dark} title={label} sheet dismissOutside compactClose onClose={()=>setExpanded(false)}>{children}</DetailModal>:children):null}
  </View>;
}

export function Status({dark,state,onRetry,label}:Theme&{state:LoadState<unknown>;onRetry():void;label:string}) {
  const {t:translateUi}=useMobileLanguage();

  if(state.phase==='ready'&&!state.message)return <Pressable accessibilityRole="button" accessibilityLabel={translateUi("Refresh {value1}", {value1: String(label)})} accessibilityState={{disabled:false}} disabled={false} onPress={onRetry} android_ripple={{color:palette(dark).ripple}} style={styles.quietRefresh}><Text style={[styles.disclosureLabel,{color:palette(dark).accent}]}>{translateUi("Refresh")} {label}</Text></Pressable>;
  return <View style={styles.status} accessibilityLiveRegion="polite" accessibilityRole={state.message?'alert':undefined}>
    {state.phase==='loading'?<><ActivityIndicator accessibilityLabel={translateUi("Loading {value1}", {value1: String(label)})} color={palette(dark).accent}/><Copy dark={dark}>{translateUi("Loading")} {label}…</Copy></>:null}
    {state.message?<Copy dark={dark} error>{systemMessage(translateUi,state.message)}</Copy>:null}
    <Action dark={dark} label={translateUi("Refresh {value1}", {value1: String(label)})} onPress={onRetry} disabled={state.phase==='loading'}/>
  </View>;
}
function SpendingAmounts({dark,values}:Theme&{values:{currency:string;amount:string}[]}) {
  const {language:locale}=useMobileLanguage();
  const p=palette(dark);
  return <View style={styles.amounts}>
    {values.map(value=>{
      const amount=formatReportAmount(value.amount,value.currency, locale);
      return <View key={value.currency} accessible accessibilityLabel={`${value.currency} ${amount}`} style={styles.amountRow}>
        <Text style={[styles.currency,{color:p.text}]}>{value.currency}</Text>
        <Text style={[styles.total,{color:p.text}]}>{amount}</Text>
      </View>;
    })}
  </View>;
}
type TrendLane=ReturnType<typeof reportView>['lanes'][number];
type TrendPoint=TrendLane['points'][number];
function TrendBar({dark,point,currency,max,active,highest,onSelect}:Theme&{point:TrendPoint;currency:string;max:bigint;active:boolean;highest:boolean;onSelect():void}) {
  const {language:locale}=useMobileLanguage();
  const p=palette(dark),value=BigInt(point.amount),negative=value<0n,absolute=negative?-value:value,height=Number(absolute*100n/max);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${shortDate(point.date, locale)}, ${currency}, ${formatReportAmount(point.amount,currency, locale)}${highest?', highest spending day':''}`} accessibilityState={{selected:active}} onPress={onSelect} android_ripple={{color:p.ripple,foreground:true}} style={[styles.barColumn,{borderColor:active?p.accent:'transparent'}]}><View style={[styles.bar,{height:Math.max(2,height/2),backgroundColor:negative?p.muted:p.accent,opacity:active||highest?1:0.85,top:negative?50:50-height/2}]}/></Pressable>;
}
function DailyBreakdown({dark,lane,include}:Theme&{lane:TrendLane;include:boolean}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const p=palette(dark);
  return <FilterDisclosure dark={dark} label={translateUi("Daily breakdown")}>{lane.points.map(point=><View key={point.date} accessible accessibilityLabel={translateUi("{value1}, {value2}, {value3}, confirmed {value4}{value5}", {value1: String(point.date), value2: String(lane.currency), value3: String(formatReportAmount(point.amount,lane.currency, locale)), value4: String(formatReportAmount(point.confirmed,lane.currency, locale)), value5: String(include?`, provisional ${formatReportAmount(point.provisional,lane.currency, locale)}`:'')})} style={[styles.dailyRow,{borderColor:p.border}]}><Text style={[styles.copy,{color:p.text}]}>{point.date}</Text><Text style={[styles.copy,styles.dailyAmount,{color:p.text}]}>{formatReportAmount(point.amount,lane.currency, locale)}</Text>{include?<Text style={[styles.reportNote,{color:p.muted}]}>{translateUi("Confirmed")} {formatReportAmount(point.confirmed,lane.currency, locale)} {translateUi("· Provisional")} {formatReportAmount(point.provisional,lane.currency, locale)}</Text>:null}</View>)}</FilterDisclosure>;
}
function trendSelection(lane:TrendLane,selected:string|null) {
  const highest=lane.points.reduce<TrendPoint|null>((best,point)=>BigInt(point.amount)>0n&&(!best||BigInt(point.amount)>BigInt(best.amount))?point:best,null);
  const current=lane.points.find(point=>point.date===selected);
  const max=lane.points.reduce((m,point)=>{const value=BigInt(point.amount),absolute=value<0n?-value:value;return absolute>m?absolute:m;},1n);
  return {highest,current,max};
}
function TrendSummary({dark,current,highest,currency}:Theme&{current:TrendPoint;highest:TrendPoint|null;currency:string}) {
  const {language:locale}=useMobileLanguage();
  const p=palette(dark),isHighest=current.date===highest?.date;
  const label=isHighest?'Highest day':'Selected day';
  return <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${current.date}, ${currency}, ${formatReportAmount(current.amount,currency, locale)}${isHighest?', highest spending day':''}`}><Text style={[styles.trendSummary,{color:p.text}]}>{label} · {shortDate(current.date, locale)}</Text><Text style={[styles.trendAmount,{color:p.text}]}>{formatReportAmount(current.amount,currency, locale)}</Text></View>;
}
function usePeakScroll(lane:TrendLane,highest:TrendPoint|null) {
  const scroll=useRef<React.ElementRef<typeof ScrollView>>(null);
  const index=lane.points.findIndex(point=>point.date===highest?.date);
  useEffect(()=>{if(index>=0)scroll.current?.scrollTo({x:Math.max(0,index*48-96),animated:false});},[index,lane.currency]);
  return scroll;
}
function TrendChart({dark,lane,include,showCurrency}:Theme&{lane:TrendLane;include:boolean;showCurrency:boolean}) {
  const {language:locale}=useMobileLanguage();
  const [selected,setSelected]=useState<string|null>(null),p=palette(dark);
  const {highest,current,max}=trendSelection(lane,selected),scroll=usePeakScroll(lane,highest);
  return <View style={[styles.trendLane,{borderColor:p.border}]}>
    {showCurrency?<Text accessibilityRole="header" style={[styles.laneTitle,{color:p.text}]}>{lane.currency}</Text>:null}
    <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.chartScroll}>
      <View style={styles.chartContent}><View style={styles.chart}><View style={[styles.chartBaseline,{borderColor:p.chartTrack}]}/>{lane.points.map(point=><TrendBar key={point.date} dark={dark} point={point} currency={lane.currency} max={max} active={point.date===current?.date} highest={point.date===highest?.date} onSelect={()=>setSelected(point.date===selected?null:point.date)}/>)}</View>
      <View style={styles.chartDates}><Text style={[styles.reportNote,{color:p.muted}]}>{shortDate(lane.points[0]?.date??null, locale)}</Text><Text style={[styles.reportNote,{color:p.muted}]}>{shortDate(lane.points[lane.points.length-1]?.date??null, locale)}</Text></View></View>
    </ScrollView>
    {current?<TrendSummary dark={dark} current={current} highest={highest} currency={lane.currency}/>:null}
    <DailyBreakdown dark={dark} lane={lane} include={include}/>
  </View>;
}
function PeriodComparison({dark,current,previous,lens}:Theme&{current:Report;previous:Report;lens:Lens}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const values=comparableTotals(current,previous,lens.include,lens.source),p=palette(dark);
  if(!values.length)return null;
  return <View style={[styles.comparison,{borderColor:p.border}]}><Text accessibilityRole="header" style={[styles.laneTitle,{color:p.text}]}>{translateUi("Previous period")}</Text><Text style={[styles.reportNote,{color:p.muted}]}>{periodDate(previous.from,previous.to, locale)}</Text>{values.map(value=>{const delta=BigInt(value.difference);return <Text key={value.currency} style={[styles.copy,{color:p.text}]}>{value.currency} · {formatReportAmount(value.previous,value.currency, locale)} · {delta===0n?translateUi("No change"):translateUi(delta>0n?'{amount} more':'{amount} less',{amount:formatReportAmount((delta<0n?-delta:delta).toString(),value.currency, locale)})}</Text>;})}</View>;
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
    {!valid?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{translateUi("Enter valid dates with the start on or before the end.")}</Copy></View>:null}
    <Action dark={dark} variant="primary" label={translateUi("Apply range")} disabled={!valid} onPress={()=>{if(valid)onApply();}}/>
  </>;
}
function initialReportRange(lens:Lens,report:Report|null):ReportRange {
  return {start:lens.startDate??report?.from??'',end:lens.endDate??report?.to??''};
}
function rangeMatches(range:ReportRange|null,initial:ReportRange|null) {
  return range?.start===initial?.start&&range?.end===initial?.end;
}
function ReportPeriodPicker({dark,report,lens,onLens}:Theme&{report:Report|null;lens:Lens;onLens(value:Lens):void}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const [open,setOpen]=useState(false);
  const [range,setRange]=useState<ReportRange|null>(null),initialRange=useRef<ReportRange|null>(null);
  const {remember}=useAccessibilityReturnFocus(open),period=systemMessage(translateUi,activePeriod(report,lens, locale));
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
    <Action dark={dark} variant="disclosure" label={translateUi("Choose spending period")} text={period} value={period} expanded={open} onActivate={remember} onPress={()=>setOpen(true)}/>
    {open?<DetailModal dark={dark} sheet title={range?translateUi("Custom date range"):translateUi("Choose reporting period")} onClose={close} dismissOutside compactClose>
      {range?<CustomRangeFields dark={dark} range={range} onChange={setRange} onApply={()=>apply(range)}/>:
        (Object.keys(periodLabels) as Lens['window'][]).map(window=><Action key={window} dark={dark} label={translateUi("Report window: {value1}", {value1: translateUi(window)})} text={translateUi(periodLabels[window])} selected={window===lens.window} radio onPress={()=>choose(window)}/>)}
    </DetailModal>:null}
  </>;
}

type ReportPresentation=Theme&{report:Report;view:ReturnType<typeof reportView>;lens:Lens};
type ReportActions={onOpenCategoryActivity?(item:Transaction):void;categoryRefresh?:number;onOpenReview?():void};
export function OverviewView({dark,state,previous,snapshot,lens,currencies,onLens,onRetry,...reportActions}:Theme&ReportActions&{state:LoadState<Report>;previous?:LoadState<Report>;snapshot:Snapshot|null;lens:Lens;currencies:string[];onLens(value:Lens):void;onRetry():void}) {
  const {t:translateUi}=useMobileLanguage();

  const report=state.data;
  const presentation=report?{dark,report,lens,view:reportView(report,lens.include,lens.source)}:null;
  const showStatus=state.phase!=='ready'||Boolean(state.message);
  return <View style={styles.overview}>
    <View style={styles.periodRow}>
      <ReportPeriodPicker dark={dark} report={report} lens={lens} onLens={onLens}/>
      {presentation?<ReportDetails {...presentation} snapshot={snapshot} previous={previous}/>:null}
    </View>
    {showStatus?<Status dark={dark} state={state} onRetry={onRetry} label={translateUi("report")}/>:null}
    {presentation?<ReportBody {...presentation} {...reportActions} previous={showStatus?undefined:previous}/>:
      !showStatus?<Copy dark={dark}>{translateUi("No report is available. Connect an account and refresh the report.")}</Copy>:null}
    <FilterDisclosure dark={dark} modal label={translateUi("Report filters")}>
      <Action dark={dark} label={translateUi("Include provisional")} selected={lens.include} onPress={()=>onLens({...lens,include:!lens.include})}/>
      <Choices dark={dark} label={translateUi("Source currency")} values={currencies} value={lens.source} onChange={source=>onLens({...lens,source})}/>
    </FilterDisclosure>
    {!showStatus?<Status dark={dark} state={state} onRetry={onRetry} label={translateUi("report")}/>:null}
  </View>;
}
function ReportBody({dark,report,view,lens,previous,onOpenCategoryActivity,categoryRefresh,onOpenReview}:ReportPresentation&ReportActions&{previous?:LoadState<Report>}) {
  return <>
    <ReportSpending dark={dark} view={view} report={report} lens={lens}/>
    {previous?.phase==='ready'&&previous.data?<PeriodComparison dark={dark} current={report} previous={previous.data} lens={lens}/>:null}
    {report.reviewCount>0?<ReviewCount dark={dark} count={report.reviewCount} onOpen={onOpenReview}/>:null}
    {report.from&&report.to&&report.timeZone?<CategorySpending dark={dark} from={report.from} to={report.to} timeZone={report.timeZone} includeProvisional={lens.include} currency={lens.source} reportingCurrency={report.reportingCurrency} onOpen={onOpenCategoryActivity} refreshVersion={categoryRefresh}/>:null}
  </>;
}
function ReportSpending({dark,view,report,lens}:ReportPresentation) {
  const {totals,notice,activeFilters}=view;
  return <>
    {totals.length>0?<SpendingAmounts dark={dark} values={totals}/>:null}
    {notice?<Copy dark={dark} error={notice.error}>{notice.message}</Copy>:null}
    {activeFilters?<Text style={[styles.reportNote,{color:palette(dark).muted}]}>{activeFilters}</Text>:null}
    {reportChartLanes(report,view.lanes).map(lane=><TrendChart key={`${lane.currency}:${report.from}:${report.to}`} dark={dark} lane={lane} include={lens.include} showCurrency={totals.length>1}/>)}
  </>;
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
  const {t:translateUi}=useMobileLanguage();
  const values=[...new Set(facetRows.map(transaction=>activityFacetValue(transaction,name)).filter((value):value is string=>!!value))].sort();
  return <Choices dark={dark} label={systemMessage(translateUi,activityFacetLabel(name))} value={filters[name]??null} values={values} onChange={value=>onFilter({...filters,[name]:value})}/>;
}
function ActivityFilters({dark,facetRows,filters,onFilter,actions,status}:Theme&{facetRows:Transaction[];filters:Partial<ActivityQuery>;onFilter(value:Partial<ActivityQuery>):void;actions?:React.ReactNode;status:React.ReactNode}){
  const {t:translateUi}=useMobileLanguage();

  const p=palette(dark);
  return <>
    <View style={styles.activityToolbar}>
      <TextInput accessibilityLabel={translateUi("Search merchant, account, status")} placeholder={translateUi("Search activity")} placeholderTextColor={p.muted} value={filters.query??''} onChangeText={query=>onFilter({...filters,query})} style={[styles.input,styles.search,{backgroundColor:p.surface,color:p.text,borderColor:p.inputBorder}]} selectionColor={p.accent} returnKeyType="search"/>
      {actions}
    </View>
    <View style={styles.activityToolbar}>
      <FilterDisclosure dark={dark} modal label={translateUi("Activity filters")} summary={translateUi("{value1} active", {value1: String(activityFacetNames.filter(name=>filters[name]).length)})}>{activityFacetNames.map(name=><ActivityFacet key={name} dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} name={name}/>)}</FilterDisclosure>
      {status}
    </View>
  </>;
}
function activityDate(value:string,formatter:Intl.DateTimeFormat, locale?: string) {
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return shortDate(value, locale);
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:formatter.format(date);
}
function ActivityRow({dark,transaction,date,onOpen,onActivate}:{dark:boolean;transaction:Transaction;date:string|null;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const title=transaction.merchant??'Merchant unavailable';
  const status=transaction.status.replaceAll('_',' ');
  const details=[[transaction.category??'Uncategorized',status==='confirmed'?null:status].filter(Boolean).join(' · ')];
  const provenance=['Account: '+(transaction.accountLabel??'unavailable'),'Source: '+(transaction.sourceLabel??'unavailable')];
  const accessibilityDetails=[...(date?[date]:[]),...details,...(status==='confirmed'?[status]:[]),transaction.kind,...provenance];
  return <LedgerRow dark={dark} label={translateUi("Open activity: ")+title} title={title} amount={formatMoney(transaction.signedMinorUnits,transaction.currency,'code', locale)} details={details} accessibilityDetails={accessibilityDetails} onActivate={onActivate} onPress={()=>onOpen(transaction.id)}/>;
}
function ActivityResults({dark,state,rows,timeZone,onLoadMore,onOpen,onActivate}:{dark:boolean;state:LoadState<Transactions>;rows:Transaction[];timeZone:string;onLoadMore():void;onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const formatter=React.useMemo(()=>new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeZone}),[timeZone,locale]);
  const p=palette(dark),dates=rows.map(row=>activityDate(row.occurredAt,formatter, locale));
  return <>
    {state.data&&rows.length===0?<Copy dark={dark}>{translateUi("No activity matches this search.")}</Copy>:null}
    {rows.map((transaction,index)=><React.Fragment key={transaction.id}>
      {dates[index]!==dates[index-1]?<Text accessibilityRole="header" style={[styles.activityDay,{color:p.muted}]}>{dates[index]}</Text>:null}
      <ActivityRow dark={dark} transaction={transaction} date={dates[index]} onOpen={onOpen} onActivate={onActivate}/>
    </React.Fragment>)}
    {state.data?.nextCursor?<Action dark={dark} label={translateUi("Load more Activity")} onPress={onLoadMore} disabled={state.phase==='loading'}/>:null}
  </>;
}
export function confirmDiscardChanges(translateUi:ReturnType<typeof useMobileLanguage>['t'],onClose:()=>void){
  Alert.alert(translateUi('Discard changes?'),translateUi('Your local category and note changes may be lost. Check the operation status before trying again.'),[{text:translateUi('Keep editing'),style:'cancel'},{text:translateUi('Discard'),style:'destructive',onPress:onClose}]);
}
export function ActivityDetail({dark,selected,draft,mutation,onDraft,onSave,onClose,onCategoryCleanup,onEdit,onDelete}:{dark:boolean;selected:Transaction;draft:{category:string;note:string};mutation:MutationState;onDraft(value:{category:string;note:string}):void;onSave():void;onClose():void;onEdit?():void;onDelete?():void;onCategoryCleanup?(cleanup:CategoryCleanup):Promise<boolean>}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const p=palette(dark),[categoryCleanupStatus,setCategoryCleanupStatus]=useState('ready' as 'ready'|'refreshing'|'failed');
  const refreshCategoryCleanup=async(cleanup:CategoryCleanup)=>{setCategoryCleanupStatus('refreshing');try{const refreshed=await onCategoryCleanup?.(cleanup);setCategoryCleanupStatus(refreshed===false?'failed':'ready');return refreshed!==false;}catch{setCategoryCleanupStatus('failed');return false;}};
  const blocked=mutation.blocked||categoryCleanupStatus!=='ready';
  const editAvailable=selected.editRevision!=null&&selected.sourceAmountMinor!=null&&Boolean(selected.accountId);
  const close=()=>{
    if(mutation.status==='saving'||categoryCleanupStatus==='refreshing')return;
    if(draft.category!==(selected.category??'')||draft.note!==(selected.note??'')){
      confirmDiscardChanges(translateUi,onClose);return;
    }
    onClose();
  };
  return <DetailModal dark={dark} title={translateUi("Activity detail")} onClose={close} dismissOutside compactClose>
    <Copy dark={dark}>{selected.merchant??translateUi("Merchant unavailable")} · {formatMoney(selected.signedMinorUnits,selected.currency,'code', locale)}</Copy>
    <Copy dark={dark}>{selected.occurredAt} · {selected.status} · {selected.kind}</Copy>
    <Copy dark={dark}>{translateUi("Account:")} {selected.accountLabel??'unavailable'} {translateUi("· Source:")} {selected.sourceLabel??'unavailable'} {translateUi("· Revision")} {selected.revision}</Copy>
    {onEdit?<Action dark={dark} variant="primary" label={translateUi("Edit transaction")} onPress={onEdit} disabled={blocked||!editAvailable}/>:null}
    {onDelete?<Action dark={dark} variant="danger" label={translateUi("Delete transaction")} onPress={onDelete} disabled={blocked||selected.editRevision==null}/>:null}
    {onEdit?<>
      {!editAvailable?<Copy dark={dark}>{translateUi("Refresh Activity and reopen this transaction to edit it.")}</Copy>:null}
      <Copy dark={dark}>{translateUi("Category:")} {selected.category??translateUi("Uncategorized")}</Copy>
      <Copy dark={dark}>{translateUi("Note:")} {selected.note||translateUi("None")}</Copy>
      <MutationStatus dark={dark} mutation={mutation}/>
    </>:<>
    <CategoryPicker dark={dark} disabled={blocked} value={draft.category} onChange={category=>onDraft({...draft,category})} onCleanup={refreshCategoryCleanup}/>
    <Copy dark={dark}>{translateUi("Note")}</Copy><TextInput accessibilityLabel={translateUi("Note")} editable={!blocked} value={draft.note} multiline maxLength={1000} onChangeText={note=>onDraft({...draft,note})} selectionColor={p.accent} style={[styles.input,{color:p.text,borderColor:p.inputBorder}]}/>
    {categoryCleanupStatus==='failed'?<Copy dark={dark} error>{translateUi("Category updated, but the transaction could not be refreshed. Refresh Activity and reopen before saving.")}</Copy>:null}<MutationStatus dark={dark} mutation={mutation}/><Copy dark={dark}>{translateUi("Changes affect only the category and note.")}</Copy>
    <Action dark={dark} label={translateUi("Save annotation")} onPress={onSave} disabled={blocked||mutation.status==='revision_conflict'||!draft.category.trim()}/>
    </>}

  </DetailModal>;
}
export function ActivityView({dark,state,actions,facetRows=state.data?.items??[],timeZone="UTC",filters,selected,draft={category:'',note:''},mutation={blocked:true,status:'checking'},onRetry,onFilter,onOpen,onLoadMore,onClose,onDraft,onSave,onCategoryCleanup,onEdit,onDelete}:ActivityProps) {
  const {t:translateUi}=useMobileLanguage();

  const rows=state.data?.items??[],visibleRows=filterActivity(rows,filters);
  const {remember:rememberOpener}=useAccessibilityReturnFocus(Boolean(selected));
  const status=<Status dark={dark} state={state} onRetry={onRetry} label={translateUi("Activity")}/>;
  const ready=state.phase==='ready'&&!state.message;
  return <View style={styles.activity}>
    <ActivityFilters dark={dark} facetRows={facetRows} filters={filters} onFilter={onFilter} actions={actions} status={ready?status:null}/>
    {!ready?status:null}
    <ActivityResults dark={dark} state={state} rows={visibleRows} timeZone={timeZone} onLoadMore={onLoadMore} onOpen={onOpen} onActivate={rememberOpener}/>
    {selected?<ActivityDetail dark={dark} selected={selected} draft={draft} mutation={mutation} onDraft={onDraft} onSave={onSave} onClose={onClose} onCategoryCleanup={onCategoryCleanup} onEdit={onEdit} onDelete={onDelete}/>:null}
  </View>;
}
export function MutationStatus({dark,mutation}:Theme&{mutation:MutationState}) {
  const {t:translateUi}=useMobileLanguage();
  const message=mutationMessage(mutation.status);
  return message?<View accessibilityLiveRegion="polite"><Copy dark={dark} error={mutationError(mutation.status)}>{systemMessage(translateUi,message)}</Copy></View>:null;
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
const recurringClassifications=['unclassified','subscription','bill','other','excluded'];

type RecurringProps=Theme&{state:LoadState<RecurringData>;filters:{currency?:string|null;classification?:string|null};currencies:string[];onRetry():void;onFilter(value:{currency?:string|null;classification?:string|null}):void;onOpen(id:string):void;onLoadMore():void;selected?:Stream|null;onClose?():void;onClassify?(classification:string):void;mutation?:MutationState};
type RecurringRowProps=Theme&{onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void};

function RecurringMoneySummary({dark,summary}:Theme&{summary:NonNullable<RecurringData['summary']>}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const groups=[{label:translateUi('Expected monthly'),values:summary.monthlyByCurrency},{label:translateUi('Expected yearly'),values:summary.yearlyByCurrency},{label:translateUi('Subscriptions'),values:summary.subscriptionByCurrency},{label:translateUi('Actual posted cost'),values:summary.actualCostByCurrency}].map(group=>({...group,values:group.values.filter(value=>BigInt(value.amountMinor)!==0n)}));
  const p=palette(dark);
  return <Card dark={dark}>{groups.map((group,index)=><View key={group.label} style={[styles.moneySummaryRow,index>0&&{borderTopWidth:1,borderColor:p.border}]}>
    <Text accessibilityRole="header" style={[styles.copy,{color:p.muted}]}>{group.label}</Text>
    {group.values.length?group.values.map(value=><Text key={value.currency} style={[styles.moneySummaryValue,{color:p.text}]}>{formatMoney(value.amountMinor,value.currency, undefined, locale)} {value.currency}</Text>):<Text style={[styles.ledgerMeta,{color:p.muted}]}>{translateUi("No non-zero totals.")}</Text>}
  </View>)}</Card>;
}

function RecurringRow({dark,stream,support,onOpen,onActivate}:RecurringRowProps&{stream:Stream;support?:string}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const merchant=stream.merchantName??'Merchant unavailable';
  const amount=stream.averageAmountMinor===null?'Unavailable':formatMoney(stream.averageAmountMinor,stream.currency, undefined, locale);
  const details=[
    `${stream.currency} · ${stream.classification} · ${stream.frequency} · Source ${stream.sourceStatus}`,
    [`Next expected: ${stream.predictedNextDate??'unavailable'}`,support].filter(Boolean).join(' · '),
  ];
  return <LedgerRow dark={dark} label={translateUi("Open recurring: {value1}", {value1: String(merchant)})} title={merchant} amount={amount} details={details} onActivate={onActivate} onPress={()=>onOpen(stream.id)}/>;
}

function RecurringHighlights({summary,...rowProps}:RecurringRowProps&{summary:NonNullable<RecurringData['summary']>}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <>
    <Copy dark={rowProps.dark} heading>{translateUi("Upcoming · next 30 days")}</Copy>
    {summary.upcoming.map(({stream,nextExpectedAmountMinor},index)=>{
      const amount=nextExpectedAmountMinor===null?'amount unavailable':formatMoney(nextExpectedAmountMinor,stream.currency, undefined, locale);
      return <RecurringRow key={`upcoming-${index}`} {...rowProps} stream={stream} support={`Expected ${amount}`}/>;
    })}
    {summary.latestPaymentChanges.length?<Copy dark={rowProps.dark} heading>{translateUi("Latest payment changes")}</Copy>:null}
    {summary.latestPaymentChanges.map(stream=><RecurringRow key={`change-${stream.id}`} {...rowProps} stream={stream} support="Amount changed"/>)}
  </>;
}

function RecurringFilters({dark,filters,currencies,onFilter}:Pick<RecurringProps,'dark'|'filters'|'currencies'|'onFilter'>) {
  const {t:translateUi}=useMobileLanguage();

  const {currency=null,classification=null}=filters;
  return <FilterDisclosure dark={dark} modal label={translateUi("Recurring filters")} summary={`${currency??translateUi("All currencies")} / ${classification??translateUi("All classifications")}`}>
    <Choices dark={dark} label={translateUi("Recurring currency")} values={currencies} value={currency} onChange={value=>onFilter({...filters,currency:value})}/>
    <Choices dark={dark} label={translateUi("Classification")} values={recurringClassifications} value={classification} onChange={value=>onFilter({...filters,classification:value})}/>
  </FilterDisclosure>;
}

function RecurringSelection({dark,selected,mutation,onClose,onClassify}:Pick<RecurringProps,'dark'|'mutation'|'onClose'|'onClassify'>&{selected:Stream}) {
  const {t:translateUi}=useMobileLanguage();

  const disabled=(mutation?.blocked??true)||mutation?.status==='revision_conflict';
  const close=()=>{if(mutation?.status!=='saving')onClose?.();};
  return <DetailModal dark={dark} title={selected.merchantName??translateUi("Merchant unavailable")} onClose={close} dismissOutside compactClose closeLabel="Close recurring selection">
    <Copy dark={dark}>{selected.currency} · {selected.classification} {translateUi("· Revision")} {selected.revision}</Copy>
    <Copy dark={dark}>{translateUi("Classification")}</Copy>
    <View style={styles.wrap}>
      {recurringClassifications.map(classification=><Action key={classification} dark={dark} label={translateUi("Classify as {value1}", {value1: String(classification)})} selected={selected.classification===classification} disabled={disabled} onPress={()=>onClassify?.(classification)}/>)}
    </View>
    {mutation?<MutationStatus dark={dark} mutation={mutation}/>:null}
  </DetailModal>;
}

function recurringStates({page,summary}:RecurringData) {
  const {state:pageState,items=[]}=page??{};
  const summaryState=summary?.state;
  const pageHasResults=pageState==='ready'&&items.length>0;
  const summaryNeedsNotice=summaryState!=='ready'&&summaryState!==pageState;
  return [pageHasResults?undefined:pageState,summaryNeedsNotice?summaryState:undefined].filter(state=>state!==undefined);
}

function RecurringNotices({dark,data}:Theme&{data:RecurringData}) {
  const {t:translateUi}=useMobileLanguage();

  const sources=[data.page,data.summary].filter(source=>source!=null);
  const warnings=[...new Set(sources.flatMap(source=>source.coverageWarnings??[]))];
  const errors=[...new Set(sources.map(source=>source.lastError).filter(Boolean))];
  return <>
    {recurringStates(data).map(state=><Copy key={state} dark={dark}>{systemMessage(translateUi,recurringMessage(state))}</Copy>)}
    {warnings.map(warning=><Copy key={warning} dark={dark}>{warning}</Copy>)}
    {errors.map(error=><Copy key={error} dark={dark} error>{translateUi("Source error:")} {error}</Copy>)}
  </>;
}

function RecurringPage({page,loading,onLoadMore,...rowProps}:RecurringRowProps&{page:RecurringData['page'];loading:boolean;onLoadMore():void}) {
  const {t:translateUi}=useMobileLanguage();

  const {dark}=rowProps;
  return <>
    {page.items.map(stream=><RecurringRow key={stream.id} {...rowProps} stream={stream}/>)}
    {page.checkedAt||page.sourceUpdatedAt?<Copy dark={dark}>{translateUi("Checked")} {page.checkedAt??'unavailable'} {translateUi("· Source updated")} {page.sourceUpdatedAt??'unavailable'}</Copy>:null}
    {page.nextCursor?<Action dark={dark} label={translateUi("Load more Recurring")} disabled={loading} onPress={onLoadMore}/>:null}
  </>;
}

export function RecurringView({dark,state,filters,currencies,onRetry,onFilter,onOpen,onLoadMore,selected,onClose,onClassify,mutation}:RecurringProps) {
  const {t:translateUi}=useMobileLanguage();

  const {data}=state;
  const page=data?.page,summary=data?.summary;
  const {remember:rememberRecurring}=useAccessibilityReturnFocus(Boolean(selected));
  const rowProps={dark,onOpen,onActivate:rememberRecurring};
  return <View style={styles.section}>
    <Copy dark={dark} heading>{translateUi("Detected payments")}</Copy>
    <Status dark={dark} state={state} onRetry={onRetry} label={translateUi("Recurring")}/>
    {data?<RecurringNotices dark={dark} data={data}/>:null}
    {summary?<RecurringMoneySummary dark={dark} summary={summary}/>:null}
    <RecurringFilters dark={dark} filters={filters} currencies={currencies} onFilter={onFilter}/>
    {summary?<RecurringHighlights {...rowProps} summary={summary}/>:null}
    {page?<RecurringPage {...rowProps} page={page} loading={state.phase==='loading'} onLoadMore={onLoadMore}/>:null}
    {selected?<RecurringSelection dark={dark} selected={selected} mutation={mutation} onClassify={onClassify} onClose={onClose}/>:null}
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
  disclosureLabel:{fontFamily:'DMSans',fontSize:15,lineHeight:22,fontWeight:'600'},
  filterTrigger:{minHeight:48,paddingVertical:6},
  overview:{gap:8},
  periodRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  reportNote:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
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
  amountRow:{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',columnGap:8},
  total:{fontFamily:'DMSans',fontSize:48,lineHeight:56,fontWeight:'500',fontVariant:['tabular-nums'],flexShrink:1},
  currency:{fontFamily:'DMSans',fontSize:16,lineHeight:22,fontWeight:'600'},
  section:{gap:12,marginTop:16},
  copy:copyStyle,
  card:{padding:16,borderWidth:StyleSheet.hairlineWidth,borderRadius:14,gap:8},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
  action:{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:14,paddingVertical:10,flexDirection:'row',alignItems:'center',justifyContent:'flex-start',flexShrink:1,gap:8},
  radioAction:{paddingHorizontal:10,gap:6},
  selectionIndicator:{width:16,height:16,borderWidth:2,borderRadius:8,alignItems:'center',justifyContent:'center'},
  selectionDot:{width:6,height:6,borderRadius:3},
  disclosureIndicator:{width:9,height:9,borderRightWidth:2,borderBottomWidth:2,marginLeft:4},
  expandedIndicator:{transform:[{rotate:'225deg'}],marginBottom:-3},
  collapsedIndicator:{transform:[{rotate:'45deg'}],marginBottom:3},
  input:{minHeight:48,borderWidth:1,borderRadius:10,paddingHorizontal:12,paddingVertical:8,fontFamily:'DMSans',fontSize:16},
  chart:{height:100,flexDirection:'row',flexGrow:1},
  chartBaseline:{position:'absolute',left:0,right:0,top:50,borderTopWidth:1},
  barColumn:{flex:1,minWidth:48,height:100,borderWidth:1,borderRadius:4},
  bar:{position:'absolute',left:'15%',width:'70%'},
});
