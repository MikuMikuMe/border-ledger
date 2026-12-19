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

async function readHome(controller:FinanceController,selection:ChartSelection,preset:HomeNavigation['state']['preset'],cached?:HomeData|null){
  const read=(scope:ChartSelection)=>readMobileChart(NativeLedger,scope).catch(error=>{
    if(errorState(error).phase==='locked')controller.lock();
    throw error;
  });
  let current=await read(selection);
  if(!current)throw Error();
  const currency=originalLane(current);
  if(currency&&current.lanes.length>1){
    current=await read({...selection,filters:{...selection.filters,currency}});
    if(!current)throw Error();
  }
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

function Home(props:Props){
  const {dark,controller,home}=props;
  const {language,t}=useMobileLanguage();
  const {current,reload,refreshing}=useReport(props);
  const data=current?.data;
  const scope=data?.current.scope;
  const copy=React.useMemo(()=>homeCopy(language,scope),[language,scope]);
  const state=controller.report.current();
  const target=useRef<FocusTarget|null>(null);
  const visible=useRef(home.visible);
  useEffect(()=>{
    if(!visible.current&&home.visible)focusAccessibility(target.current);
    visible.current=home.visible;
  },[home.visible]);
  const exchange=useChartExchange(home,data);
  const context={...props,copy,reload,exchange,remember:(ref:FocusTarget)=>{target.current=ref;}};
  const report=state.data;
  return <ScrollView onScrollEndDrag={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    onMomentumScrollEnd={event=>home.update({scroll:event.nativeEvent.contentOffset.y})}
    contentContainerStyle={{width:'100%',maxWidth:760,alignSelf:'center',paddingHorizontal:20,paddingBottom:32}}
    refreshControl={<RefreshControl refreshing={!!report&&refreshing} onRefresh={reload}/>}>
    <Controls {...context} report={report} scope={data?.current.scope}/>
    {state.phase!=='ready'&&<Status dark={dark} state={state} label={t('report')} onRetry={reload}/>}
    <ReportContent {...context} current={current} ready={state.phase==='ready'}/>
    <Filters {...context} report={report}/>
    {data&&<CategorySpending dark={dark} onLocked={controller.lock} from={data.current.scope.from} to={data.current.scope.to}
      includeProvisional={controller.lens.include} timeZone={data.current.scope.timeZone} currency={data.current.scope.filters.currency}
      reportingCurrency={data.current.scope.reportingCurrency} refreshVersion={controller.report.revision}
      onOpen={item=>home.openActivity({selection:data.current.scope,paymentId:item.id})}/>}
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

function Controls(props:Context&{report:Report|null;scope?:ChartSelection}){
  const {controller,dark,home,copy,report,scope,remember}=props;
  const {text,compactPeriod}=copy,p=palette(dark),chart=home.state.mode==='chart';
  const mode=text(chart?'quick':'chart');
  const modeStyle={...pulseText.support,fontFamily:pulseText.section.fontFamily,color:p.accent,textAlign:'center' as const};
  const {day,label:ask}=chartAsk(home.state,scope,copy);
  const label=text('spending')+(report?.from&&report.to?' · '+compactPeriod(report.from,report.to):'');
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',columnGap:8,marginBottom:4}}>
    <ReportPeriodPicker dark={dark} report={report} compactLabel={label} lens={controller.lens} onLens={lens=>changeLens(props,lens)}/>
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:12,maxWidth:'100%'}}>
      <Link dark={dark} label={mode} onPress={props.exchange.toggle}>
        <View style={{backgroundColor:p.selection,paddingVertical:8,paddingHorizontal:12,borderRadius:32,maxWidth:'100%'}}>
          {[text('quick'),text('chart')].map(label=>
            <Text key={label} accessible={false} style={[modeStyle,label!==mode&&{height:0,opacity:0}]}>
              {label.replaceAll(' ','\u00a0')}
            </Text>)}
        </View>
      </Link>
      {scope&&<Link dark={dark} label={ask} onPress={ref=>{remember(ref);home.ask(scope,{day,periodKey:home.state.preset});}}>
        <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{ask}</Text>
        <Canvas style={{width:18,height:18}}><Path path="M3 12A7 7 0 1 1 6 15L2 16Z" color={p.accent} style="stroke" strokeWidth={1.6}/></Canvas>
      </Link>}
    </View>
  </View>;
}

function Overview(props:Context&{data:HomeData}){
  const {dark,home,data,copy}=props;
  const {t}=useMobileLanguage();
  const {text,summary}=copy,p=palette(dark);
  const series=React.useMemo(()=>data.current.lanes[0]?.rows.length?chartPresentation(data,home.state):null,
    [data,home.state.grouping,home.state.day,home.state.dayOnly]);
  if(!series)return <>
    <Text style={[pulseText.section,{color:p.ink}]}>{text('empty')}</Text>
    <Link dark={dark} label={t('Add transaction')} onPress={home.add}/>
  </>;
  const {lane,day,activity}=series;
  const select=(day:string)=>home.update({day,dayOnly:false});
  return <>
    <Total {...props} series={series}/>
    {!data.current.scope.reportingCurrency&&<View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
      {props.currencies.map(source=><Link key={source} dark={dark} label={source} selected={lane.currency===source}
        onPress={()=>changeLens(props,{...props.controller.lens,source})}/>)}
    </View>}
    <Animated.View style={{opacity:props.exchange.opacity}}>
      <HomeChart {...props} series={series} compact={home.state.mode==='quick_look'} select={select}/>
    </Animated.View>
    {(home.state.grouping!=='daily'||series.earlier||series.later)&&<ChartDates {...props} series={series}/>}
    {activity.day&&<View accessibilityLiveRegion="polite">
      {summary(day,lane.currency).map(line=><Text key={line} style={[pulseText.body,{color:p.ink}]}>{line}</Text>)}
      <Link dark={dark} label={text('activity')} onPress={ref=>{props.remember(ref);home.openActivity(activity);}}/>
    </View>}
    <PaymentEvidence {...props} series={series}/>
    <DataTable {...props} series={series}/>
  </>;
}

function ChartDates({dark,copy,home,series}:Context&{series:ReturnType<typeof chartPresentation>}){
  const {lane,earlier,later,first,last,activity}=series;
  const {from,to}=activity.selection;
  const date=activity.throughDay?'':activity.day??'';
  const [value,set]=useState(date);
  useEffect(()=>{set(date);},[date,home.state.day,from,to]);
  return <>
    {(earlier||later)&&<View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8}}>
      {earlier&&<Link dark={dark} label={copy.text('earlier')} onPress={()=>home.update({day:earlier,dayOnly:false})}/>}
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{copy.dated(first)} – {copy.dated(last)}</Text>
      {later&&<Link dark={dark} label={copy.text('later')} onPress={()=>home.update({day:later,dayOnly:false})}/>}
    </View>}
    <DateField dark={dark} label={copy.text('daily')} minimum={from}
      value={value} error={value&&!lane.select(value)?copy.period(from,to):undefined}
      onChange={day=>{set(day);if(lane.select(day))home.update({day,dayOnly:true});}}/>
  </>;
}

function Total({dark,data,copy,series,home,reload}:Context&{data:HomeData;series:ReturnType<typeof chartPresentation>}){
  const {lane,pending}=series;
  const {text,compactPeriod,amount,money,signed}=copy,p=palette(dark);
  const {comparison}=data;
  return <>
    {lane.coveredMinor!==null&&<Money dark={dark} hero amount={amount(lane.coveredMinor,lane.currency)} currency={lane.currency}/>}
    {lane.totalMinor===null&&<View accessibilityRole="alert">
      <Text style={[pulseText.amount,{color:p.attention}]}>{text(lane.coveredMinor===null?'unavailable':'partial')}</Text>
      {pending.slice(0,5).map(row=><Link key={row.id} dark={dark}
        label={row.merchant+' · '+money(row.spendingMinorUnits,row.currency)+' · '+text('gap')}
        onPress={()=>home.openActivity({selection:data.current.scope,paymentId:row.id})}/>)}
      <Link dark={dark} label={text('original')} onPress={()=>home.update({original:true,day:undefined})}/>
      <Link dark={dark} label={text('retry')} onPress={reload}/>
    </View>}
    <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:4,marginBottom:8}}>
      {comparison?<><Text style={[pulseText.amount,{color:p.accent}]}>{signed(comparison.deltaMinor,lane.currency)}</Text>
        <View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'100%'}}>
          <View style={{flexDirection:'row',gap:3}}>{[1,2,3].map(i=><View key={i} style={{width:5,height:2,backgroundColor:p.comparison}}/>)}</View>
          <Text style={[pulseText.support,{color:p.muted,flexShrink:1}]}>{text('previous',compactPeriod(comparison.previousScope.from,comparison.previousScope.to))}</Text>
        </View></>:
        <Text style={[pulseText.support,{color:p.muted}]}>{text('noComparison')}</Text>}
    </View>
  </>;
}

function DataTable({dark,home,copy,series}:Context&{series:ReturnType<typeof chartPresentation>}){
  const [open,setOpen]=useState(false);
  const {text,summary,money}=copy;
  return <>
    <Link dark={dark} label={text('table')} onPress={()=>setOpen(!open)}/>
    {open&&series.points.map((point,i)=><Link dark={dark} key={point.date}
      label={summary(point,series.lane.currency).join(' · ')+(series.prior[i]?' · '+text('previous',money(series.prior[i].throughMinor,series.lane.currency)):'')}
      selected={series.activity.day===point.date&&series.day.end===point.end} onPress={()=>{home.update({day:point.end,dayOnly:false});setOpen(false);}}/>)}
  </>;
}

function Filters(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,report,reload}=props;
  const {t}=useMobileLanguage(),{text}=copy;
  const [open,toggle]=useState(false),[details,show]=useState(false);
  const {remember}=useAccessibilityReturnFocus(details);
  const lens=controller.lens;
  return <>
    <View style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8}}>
      <Link dark={dark} label={[text('filters'),lens.source,lens.include&&text('pending'),home.state.grouping!=='daily'&&text(home.state.grouping)].filter(Boolean).join(' · ')} onPress={()=>toggle(!open)}/>
      <RefreshMenu dark={dark} refresh={reload}/>
      {report&&<ReportDetails dark={dark} report={report} lens={lens} view={reportView(report,lens.include,lens.source)}
        open={details} onOpen={ref=>{remember(ref);show(true);}} onClose={()=>show(false)} snapshot={controller.snapshot.current().data}/>}
    </View>
    {open&&<FilterOptions {...props}/>}
    {!!report?.reviewCount&&<Link dark={dark} label={t('Review')+' · '+report.reviewCount} onPress={home.review}/>}
  </>;
}

function FilterOptions(props:Context&{report:Report|null}){
  const {dark,copy,home,controller,currencies,report}=props;
  const {text}=copy,lens=controller.lens;
  return <>
      <Link dark={dark} label={text('provisional')} selected={lens.include} onPress={()=>changeLens(props,{...lens,include:!lens.include})}/>
      <Text style={[pulseText.support,{color:palette(dark).muted}]}>{text('source')}</Text>
      <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
        {[null,...currencies].map(source=><Link key={source??'any'} dark={dark} label={source??text('any')}
          selected={source===lens.source} onPress={()=>changeLens(props,{...lens,source})}/>)}
      </View>
      {report?.reportingCurrency&&<Link dark={dark} label={home.state.original?text('convert',report.reportingCurrency):text('original')}
        onPress={()=>home.update({original:!home.state.original,day:undefined})}/>}
      <View style={{flexDirection:'row',gap:12,flexWrap:'wrap'}}>
        {(['daily','weekly','monthly'] as const).map(grouping=><Link key={grouping} dark={dark} label={text(grouping)}
          selected={grouping===home.state.grouping} onPress={()=>home.update({grouping,day:undefined})}/>)}
      </View>
  </>;
}
