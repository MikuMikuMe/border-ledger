import React,{useEffect,useRef,useState} from 'react';
import {Animated,RefreshControl,ScrollView,Text,View} from 'react-native';
import {Canvas,Path} from '@shopify/react-native-skia';
import {useMobileLanguage} from '../i18n/mobile-language';
import type {FinanceController} from '../features/finance/FinanceController';
import type {Lens,Report} from '../features/finance/contracts';
import {focusAccessibility,useAccessibilityReturnFocus,type FocusTarget} from '../features/finance/accessibilityFocus';
import {ReportPeriodPicker,Status,type AnalysisPeriod} from '../features/finance/FinanceViews';
import {CategorySpending} from '../features/finance/CategorySpending';
import {ReportDetails} from '../features/finance/ReportDetails';
import {errorState,reportView} from '../features/finance/model';
import {readMobileChart} from '../features/finance/spendingGroups';
import {HomeChart} from '../features/pulse/HomeChart';
import {useChartExchange} from '../features/pulse/useChartExchange';
import {Link,PaymentEvidence} from '../features/pulse/PaymentEvidence';
import {mobilePulsePreferences} from '../features/pulse/preferences';
import {DateField} from '../components/ui/DatePicker';
import {RefreshMenu} from '../components/ui/RouteRefresh';
import {Money} from '../components/ui/PulseControls';
import {palette} from '../components/ui/palette';
import {pulseText} from '../components/ui/typography';
import NativeAnalysis from '../native/specs/NativeAnalysis';
import NativeLedger from '../native/specs/NativeLedger';
import type {HomeNavigation} from '../../../shared/pulse-navigation';
import type {ChartSelection} from '../../../shared/chart-evidence';
import {chartPresentation,comparisonFor,chartAsk,homeSelection,originalLane,readDefault,type HomeData} from '../../../shared/pulse-home';
import {homeCopy,type HomeCopy} from '../../../shared/i18n/pulse-home';

type Props={dark:boolean;controller:FinanceController;currencies:string[];home:HomeNavigation;
  onOpenReview?():void;onExplainPeriod?(scope:AnalysisPeriod):void};
type Context=Props&{copy:HomeCopy;exchange:ReturnType<typeof useChartExchange>;remember(ref:FocusTarget):void;reload():void};
const presets={Today:'today',Week:'week',Month:'month',Custom:'custom'} as const;

async function readOriginalLane(current:Awaited<ReturnType<typeof readMobileChart>>,selection:ChartSelection,read:(scope:ChartSelection)=>ReturnType<typeof readMobileChart>){
  if(!current)throw Error();
  const currency=originalLane(current);
  if(!currency||current.lanes.length<=1)return current;
  const next=await read({...selection,filters:{...selection.filters,currency}});
  if(!next)throw Error();
  return next;
}

async function readHome(controller:FinanceController,selection:ChartSelection,preset:HomeNavigation['state']['preset'],cached?:HomeData|null){
  const read=(scope:ChartSelection)=>readMobileChart(NativeLedger,scope).catch(error=>{
    if(errorState(error).phase==='locked')controller.lock();
    throw error;
  });
  const current=await readOriginalLane(await read(selection),selection,read);
  return comparisonFor(current,preset,read,cached);
}

function currentSelection(home:HomeNavigation,controller:FinanceController){
  const report=controller.report.current().data,snapshot=controller.snapshot.current().data;
  if(!report?.from||!report.to)return null;
  if(!report.timeZone||!snapshot)return null;
  return homeSelection(home,snapshot.accounts,report.from,report.to,report.timeZone,report.reportingCurrency);
}

function useSavedMode(home:HomeNavigation){
  const fresh=home.visible&&!home.state.defaultApplied;
  useEffect(()=>{
    if(fresh)return readDefault(home,mobilePulsePreferences(NativeAnalysis));
  },[fresh,home.identity?.userId,home.identity?.ledgerId]);
}

type ChartRead={controller:FinanceController;key:string;revision:number;data:HomeData|null;failed?:boolean};
function chartRead(result:ChartRead|undefined,controller:FinanceController,key:string){
  const current=result?.key===key&&result.controller===controller?result:undefined;
  const cached=current?.revision===controller.report.revision&&!current.failed?current.data:null;
  return {current,cached};
}

function useChartRefresh(controller:FinanceController,ready:boolean,current?:ChartRead){
  const pending=ready&&current?.revision!==controller.report.revision;
  const reading=useRef(pending);
  React.useLayoutEffect(()=>{reading.current=pending;},[pending]);
  const reload=React.useCallback(()=>{
    if(!reading.current)void controller.reload();
  },[controller]);
  return {current,reload,refreshing:pending||controller.refreshing};
}

function useReport({home,controller}:Props){
  const state=controller.report.current();
  const selection=currentSelection(home,controller);
  const preset=presets[controller.lens.window];
  const key=JSON.stringify([selection,preset]);
  const {revision}=controller.report;
  const [result,set]=useState<ChartRead>();
  const {current,cached}=chartRead(result,controller,key);
  const ready=state.phase==='ready'&&!!selection;
  useSavedMode(home);
  useEffect(()=>{
    if(!home.visible||!selection)return;
    if(!ready)return;
    let cancelled=false;
    void readHome(controller,selection,preset,cached).then(data=>{
      if(!cancelled&&data!==cached)set({controller,key,revision,data});
    },()=>{
      if(!cancelled)set({controller,key,revision,data:current?.data??null,failed:true});
    });
    return ()=>{cancelled=true;};
  },[home.visible,key,controller,revision,ready]);
  return useChartRefresh(controller,ready,current);
}

export function HomeOutlet(props:Omit<Props,'home'>&{home?:HomeNavigation}){
  if(!props.home?.identity)return null;
  return <Home {...props} home={props.home}/>;
}

function useReturnFocus(visible:boolean){
  const target=useRef<FocusTarget|null>(null);
  const wasVisible=useRef(visible);
  useEffect(()=>{
    if(!wasVisible.current&&visible)focusAccessibility(target.current);
    wasVisible.current=visible;
  },[visible]);
  return (ref:FocusTarget)=>{target.current=ref;};
}

function Home(props:Props){
  const {dark,controller,home}=props;
  const {language,t}=useMobileLanguage();
  const {current,reload,refreshing}=useReport(props);
  const data=current?.data;
  const scope=data?.current.scope;
  const copy=React.useMemo(()=>homeCopy(language,scope),[language,scope]);
  const state=controller.report.current();
  const remember=useReturnFocus(home.visible);
  const exchange=useChartExchange(home,data);
  const context={...props,copy,reload,exchange,remember};
  const report=state.data;
  return <ScrollView onScrollEndDrag={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    onMomentumScrollEnd={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    contentContainerStyle={{width:'100%',maxWidth:760,alignSelf:'center',paddingHorizontal:20,paddingBottom:32}}
    refreshControl={<RefreshControl refreshing={!!report&&refreshing} onRefresh={reload}/>}>
    <Controls {...context} report={report} scope={scope}/>
    {state.phase!=='ready'&&<Status dark={dark} state={state} label={t('report')} onRetry={reload}/>}
    <ReportContent {...context} current={current} ready={state.phase==='ready'}/>
    <Filters {...context} report={report}/>
    {scope&&<CategorySpending dark={dark} onLocked={controller.lock} from={scope.from} to={scope.to}
      includeProvisional={controller.lens.include} timeZone={scope.timeZone} currency={scope.filters.currency}
      reportingCurrency={scope.reportingCurrency} refreshVersion={controller.report.revision}
      onOpen={item=>home.openActivity({selection:scope,paymentId:item.id})}/>}
  </ScrollView>;
}

function ReportContent(props:Context&{current?:ChartRead;ready:boolean}){
  const {current,dark,copy,reload,ready,controller,home,currencies}=props;
  const data=current?.data;
  // Snapshot progress can change several times before the chart receives new evidence.
  const overview=React.useMemo(()=>data&&<Overview {...props} data={data}/>,
    [data,dark,copy,controller,home,home.state.day,home.state.dayOnly,home.state.mode,home.state.grouping,currencies.join()]);
  if(current)return <>
    {current.failed&&<Link dark={dark} label={copy.text('error')+' · '+copy.text('retry')} onPress={reload}/>}
    {overview}
  </>;
  return ready?<Text style={[pulseText.body,{color:palette(dark).muted}]}>{copy.text('loading')}</Text>:null;
}

function changeLens({controller,home,copy}:Context,lens:Lens){
  const custom=lens.window==='Custom'?{key:'custom' as const,start:lens.startDate,end:lens.endDate,label:copy.period(lens.startDate,lens.endDate)}:null;
  home.update({preset:presets[lens.window],custom,day:undefined,currency:lens.source??undefined,includeProvisional:lens.include});
  void controller.setLens(lens);
}

function ModeToggle({dark,copy,chart,onToggle}:{dark:boolean;copy:HomeCopy;chart:boolean;onToggle:Context['exchange']['toggle']}){
  const {text}=copy,p=palette(dark);
  const mode=text(chart?'quick':'chart');
  const modeStyle={...pulseText.support,fontFamily:pulseText.section.fontFamily,color:p.accent,textAlign:'center' as const};
  return <Link dark={dark} label={mode} onPress={onToggle}>
    <View style={{backgroundColor:p.selection,paddingVertical:8,paddingHorizontal:12,borderRadius:32,maxWidth:'100%'}}>
      {[text('quick'),text('chart')].map(label=>
        <Text key={label} accessible={false} style={[modeStyle,label!==mode&&{height:0,opacity:0}]}>
          {label.replaceAll(' ','\u00a0')}
        </Text>)}
    </View>
  </Link>;
}

function AskButton({dark,ask,onPress}:{dark:boolean;ask:string;onPress(ref:FocusTarget):void}){
  const p=palette(dark);
  return <Link dark={dark} label={ask} onPress={onPress}>
    <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{ask}</Text>
    <Canvas style={{width:18,height:18}}><Path path="M3 12A7 7 0 1 1 6 15L2 16Z" color={p.accent} style="stroke" strokeWidth={1.6}/></Canvas>
  </Link>;
}

function Controls(props:Context&{report:Report|null;scope?:ChartSelection}){
  const {controller,dark,home,copy,report,scope,remember}=props;
  const {text,compactPeriod}=copy;
  const {day,label:ask}=chartAsk(home.state,scope,copy);
  const label=text('spending')+(report?.from&&report.to?' · '+compactPeriod(report.from,report.to):'');
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:8,marginBottom:4}}>
    <ReportPeriodPicker dark={dark} report={report} compactLabel={label} lens={controller.lens} onLens={lens=>changeLens(props,lens)}/>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:12,maxWidth:'100%'}}>
      <ModeToggle dark={dark} copy={copy} chart={home.state.mode==='chart'} onToggle={props.exchange.toggle}/>
      {scope&&<AskButton dark={dark} ask={ask} onPress={ref=>{remember(ref);home.ask(scope,{day,periodKey:home.state.preset});}}/>}
    </View>
  </View>;
}

function EmptyOverview({dark,text,onAdd}:{dark:boolean;text:string;onAdd():void}){
  const {t}=useMobileLanguage();
  return <>
    <Text style={[pulseText.section,{color:palette(dark).ink}]}>{text}</Text>
    <Link dark={dark} label={t('Add transaction')} onPress={onAdd}/>
  </>;
}

function CurrencyTabs(props:Context&{currency:string}){
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {props.currencies.map(source=><Link key={source} dark={props.dark} label={source} selected={props.currency===source}
      onPress={()=>changeLens(props,{...props.controller.lens,source})}/>)}
  </View>;
}

function SelectedDaySummary({dark,copy,day,currency,onOpen}:{dark:boolean;copy:HomeCopy;day:ReturnType<typeof chartPresentation>['day'];currency:string;onOpen(ref:FocusTarget):void}){
  return <View accessibilityLiveRegion="polite">
    {copy.summary(day,currency).map(line=><Text key={line} style={[pulseText.body,{color:palette(dark).ink}]}>{line}</Text>)}
    <Link dark={dark} label={copy.text('activity')} onPress={onOpen}/>
  </View>;
}

function Overview(props:Context&{data:HomeData}){
  const {dark,home,data,copy}=props;
  const series=React.useMemo(()=>data.current.lanes[0]?.rows.length?chartPresentation(data,home.state):null,
    [data,home.state.grouping,home.state.day,home.state.dayOnly]);
  if(!series)return <EmptyOverview dark={dark} text={copy.text('empty')} onAdd={home.add}/>;
  const {lane,day,activity}=series;
  const select=(day:string)=>home.update({day,dayOnly:false});
  return <>
    <Total {...props} series={series}/>
    {!data.current.scope.reportingCurrency&&<CurrencyTabs {...props} currency={lane.currency}/>}
    <Animated.View style={{opacity:props.exchange.opacity}}>
      <HomeChart {...props} series={series} compact={home.state.mode==='quick_look'} select={select}/>
    </Animated.View>
    {(home.state.grouping!=='daily'||series.earlier||series.later)&&<ChartDates {...props} series={series}/>}
    {activity.day&&<SelectedDaySummary dark={dark} copy={copy} day={day} currency={lane.currency} onOpen={ref=>{props.remember(ref);home.openActivity(activity);}}/>}
    <PaymentEvidence {...props} series={series}/>
    <DataTable {...props} series={series}/>
  </>;
}

function DatePager({dark,copy,earlier,later,first,last,onPick}:{dark:boolean;copy:HomeCopy;earlier?:string|null;later?:string|null;first:string;last:string;onPick(day:string):void}){
  return <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8}}>
    {earlier&&<Link dark={dark} label={copy.text('earlier')} onPress={()=>onPick(earlier)}/>}
    <Text style={[pulseText.support,{color:palette(dark).muted}]}>{copy.dated(first)} – {copy.dated(last)}</Text>
    {later&&<Link dark={dark} label={copy.text('later')} onPress={()=>onPick(later)}/>}
  </View>;
}

function ChartDates({dark,copy,home,series}:Context&{series:ReturnType<typeof chartPresentation>}){
  const {lane,earlier,later,first,last,activity}=series;
  const {from,to}=activity.selection;
  const date=activity.throughDay?'':activity.day??'';
  const [value,set]=useState(date);
  useEffect(()=>{set(date);},[date,home.state.day,from,to]);
  return <>
    {(earlier||later)&&<DatePager dark={dark} copy={copy} earlier={earlier} later={later} first={first} last={last} onPick={day=>home.update({day,dayOnly:false})}/>}
    <DateField dark={dark} label={copy.text('daily')} minimum={from}
      value={value} error={value&&!lane.select(value)?copy.period(from,to):undefined}
      onChange={day=>{set(day);if(lane.select(day))home.update({day,dayOnly:true});}}/>
  </>;
}

function GapNotice({dark,data,copy,series,home,reload}:Pick<Context,'dark'|'copy'|'home'|'reload'>&{data:HomeData;series:ReturnType<typeof chartPresentation>}){
  const {lane,pending}=series;
  const {text,money}=copy,p=palette(dark);
  return <View accessibilityRole="alert">
    <Text style={[pulseText.amount,{color:p.attention}]}>{text(lane.coveredMinor===null?'unavailable':'partial')}</Text>
    {pending.slice(0,5).map(row=><Link key={row.id} dark={dark}
      label={row.merchant+' · '+money(row.spendingMinorUnits,row.currency)+' · '+text('gap')}
      onPress={()=>home.openActivity({selection:data.current.scope,paymentId:row.id})}/>)}
    <Link dark={dark} label={text('original')} onPress={()=>home.update({original:true,day:undefined})}/>
    <Link dark={dark} label={text('retry')} onPress={reload}/>
  </View>;
}

function ComparisonRow({dark,copy,comparison,currency}:{dark:boolean;copy:HomeCopy;comparison:HomeData['comparison'];currency:string}){
  const {text,compactPeriod,signed}=copy,p=palette(dark);
  return <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:4,marginBottom:8}}>
    {comparison?<><Text style={[pulseText.amount,{color:p.accent}]}>{signed(comparison.deltaMinor,currency)}</Text>
      <View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'100%'}}>
        <View style={{flexDirection:'row',gap:3}}>{[1,2,3].map(i=><View key={i} style={{width:5,height:2,backgroundColor:p.comparison}}/>)}</View>
        <Text style={[pulseText.support,{color:p.muted,flexShrink:1}]}>{text('previous',compactPeriod(comparison.previousScope.from,comparison.previousScope.to))}</Text>
      </View></>:
      <Text style={[pulseText.support,{color:p.muted}]}>{text('noComparison')}</Text>}
  </View>;
}

function Total({dark,data,copy,series,home,reload}:Context&{data:HomeData;series:ReturnType<typeof chartPresentation>}){
  const {lane}=series;
  return <>
    {lane.coveredMinor!==null&&<Money dark={dark} hero amount={copy.amount(lane.coveredMinor,lane.currency)} currency={lane.currency}/>}
    {lane.totalMinor===null&&<GapNotice dark={dark} data={data} copy={copy} series={series} home={home} reload={reload}/>}
    <ComparisonRow dark={dark} copy={copy} comparison={data.comparison} currency={lane.currency}/>
  </>;
}

type TableProps=Context&{series:ReturnType<typeof chartPresentation>};
function TableRow({dark,copy,series,index,onSelect}:TableProps&{index:number;onSelect(day:string):void}){
  const {text,summary,money}=copy;
  const point=series.points[index],prior=series.prior[index];
  const label=summary(point,series.lane.currency).join(' · ');
  return <Link dark={dark} label={prior?label+' · '+text('previous',money(prior.throughMinor,series.lane.currency)):label}
    selected={series.activity.day===point.date&&series.day.end===point.end} onPress={()=>onSelect(point.end)}/>;
}

function DataTable(props:TableProps){
  const {dark,home,copy,series}=props;
  const [open,setOpen]=useState(false);
  const select=(day:string)=>{home.update({day,dayOnly:false});setOpen(false);};
  return <>
    <Link dark={dark} label={copy.text('table')} onPress={()=>setOpen(!open)}/>
    {open&&series.points.map((point,index)=><TableRow {...props} key={point.date} index={index} onSelect={select}/>)}
  </>;
}

function filterLabel({copy,lens,grouping}:{copy:HomeCopy;lens:Lens;grouping:HomeNavigation['state']['grouping']}){
  const {text}=copy;
  return [text('filters'),lens.source,lens.include&&text('pending'),grouping!=='daily'&&text(grouping)].filter(Boolean).join(' · ');
}

function Filters(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,report,reload}=props;
  const {t}=useMobileLanguage();
  const [open,toggle]=useState(false),[details,show]=useState(false);
  const {remember}=useAccessibilityReturnFocus(details);
  const lens=controller.lens;
  return <>
    <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8}}>
      <Link dark={dark} label={filterLabel({copy,lens,grouping:home.state.grouping})} onPress={()=>toggle(!open)}/>
      <RefreshMenu dark={dark} refresh={reload}/>
      {report&&<ReportDetails dark={dark} report={report} lens={lens} view={reportView(report,lens.include,lens.source)}
        open={details} onOpen={ref=>{remember(ref);show(true);}} onClose={()=>show(false)} snapshot={controller.snapshot.current().data}/>}
    </View>
    {open&&<FilterOptions {...props}/>}
    {!!report?.reviewCount&&<Link dark={dark} label={t('Review')+' · '+report.reviewCount} onPress={home.review}/>}
  </>;
}

function SourceFilter(props:Context){
  const {dark,copy:{text},controller,currencies}=props;
  const lens=controller.lens;
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {[null,...currencies].map(source=><Link key={source??'any'} dark={dark} label={source??text('any')}
      selected={source===lens.source} onPress={()=>changeLens(props,{...lens,source})}/>)}
  </View>;
}

function GroupingFilter({dark,copy:{text},home}:{dark:boolean;copy:HomeCopy;home:HomeNavigation}){
  return <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
    {(['daily','weekly','monthly'] as const).map(grouping=><Link key={grouping} dark={dark} label={text(grouping)}
      selected={grouping===home.state.grouping} onPress={()=>home.update({grouping,day:undefined})}/>)}
  </View>;
}

function FilterOptions(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,report}=props;
  const {text}=copy,lens=controller.lens;
  return <>
      <Link dark={dark} label={text('provisional')} selected={lens.include} onPress={()=>changeLens(props,{...lens,include:!lens.include})}/>
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{text('source')}</Text>
      <SourceFilter {...props}/>
      {report?.reportingCurrency&&<Link dark={dark} label={home.state.original?text('convert',report.reportingCurrency):text('original')}
        onPress={()=>home.update({original:!home.state.original,day:undefined})}/>}
      <GroupingFilter dark={dark} copy={copy} home={home}/>
  </>;
}
