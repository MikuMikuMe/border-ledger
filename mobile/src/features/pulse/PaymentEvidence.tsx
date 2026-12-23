import {evidenceAmount} from '../../../../shared/spending-series';
import React,{useRef,useState} from 'react';
import {Pressable,Text,View,useWindowDimensions} from 'react-native';
import {palette} from '../../components/ui/palette';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {pulseText} from '../../components/ui/typography';
import {CategoryTile} from '../finance/CategoryIcon';
import {useCategoryList} from '../finance/CategoryPicker';
import {type FocusTarget} from '../finance/accessibilityFocus';
import {type HomeCopy} from '../../../../shared/i18n/pulse-home';
import type {IconCategory} from '../../../../shared/category-symbols';
import {amountForPayment,type HomeData,type chartPresentation} from '../../../../shared/pulse-home';
import type {ReportEvidenceRow} from '../../../../shared/report-evidence';
import type {HomeNavigation} from '../../../../shared/pulse-navigation';
import type {ChartSelection} from '../../../../shared/chart-evidence';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {ArrivalAnnouncement,ArrivalRow,useArrivalRows} from '../finance/Arrivals';

type Base={dark:boolean;home:HomeNavigation;copy:HomeCopy;remember(ref:FocusTarget):void};
type Rows=Base&{compare?:boolean;categories:IconCategory[];scope:ChartSelection;rows:readonly ReportEvidenceRow[]};
type Props=Base&{data:HomeData;explain():void;series:ReturnType<typeof chartPresentation>};

function linkLabelColor(muted:boolean,p:ReturnType<typeof palette>){
  return muted?p.muted:p.accent;
}
function LinkText({label,selected,muted,dark}:{label:string;selected?:boolean;muted:boolean;dark:boolean}){
  const p=palette(dark);
  const prefix=selected?'✓ ':'';
  return <Text style={[pulseText.amount,{flexShrink:1,color:linkLabelColor(muted,p)}]}>{prefix}{label}</Text>;
}
function LinkContent({children,label,selected,muted,dark}:{children?:React.ReactNode;label:string;selected?:boolean;muted:boolean;dark:boolean}){
  if(children)return <>{children}</>;
  return <LinkText label={label} selected={selected} muted={muted} dark={dark}/>;
}
export function Link({dark,label,onPress,selected,children,muted=false}:{
  dark:boolean;label:string;onPress(target:FocusTarget,timestamp?:number):void;selected?:boolean;children?:React.ReactNode;muted?:boolean;
}){
  const p=palette(dark),ref=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected}}
    onPress={event=>onPress(ref,event?.nativeEvent?.timestamp)} android_ripple={{color:p.ripple}} style={{minHeight:48,minWidth:48,
      flexDirection:'row',gap:8,alignItems:'center',justifyContent:'center',maxWidth:'100%'}}>
    <LinkContent children={children} label={label} selected={selected} muted={muted} dark={dark}/>
  </Pressable>;
}

function paymentPeriodLabel(series:ReturnType<typeof chartPresentation>,copy:HomeCopy){
  if(!series.activity.day)return copy.text('latest');
  return copy.period(series.day?.date??'',series.day?.end);
}
function paymentEverythingLabel(series:ReturnType<typeof chartPresentation>,copy:HomeCopy){
  if(!series.activity.day)return copy.text('latest');
  if(series.day?.end&&series.day.end!==series.day.date)return copy.text('everythingRange');
  return copy.text('everything');
}
function PaymentHeader({dark,series,copy,onAll}:{dark:boolean;series:ReturnType<typeof chartPresentation>;copy:HomeCopy;onAll(ref:FocusTarget):void}){
  const p=palette(dark);
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,marginTop:8}}>
    <Text accessibilityRole="header" style={[pulseText.section,{color:p.ink,flexShrink:1}]}>{paymentPeriodLabel(series,copy)}</Text>
    <Link dark={dark} label={copy.text('all')} onPress={ref=>onAll(ref)}/>
  </View>;
}
function PaymentFooter({dark,series,copy,onRange,onLatest}:{dark:boolean;series:ReturnType<typeof chartPresentation>;copy:HomeCopy;onRange(ref:FocusTarget):void;onLatest():void}){
  if(!series.activity.day||!series.day)return null;
  return <>
    <Link dark={dark} label={paymentEverythingLabel(series,copy)} onPress={ref=>onRange(ref)}/>
    <Link dark={dark} label={copy.text('latest')} onPress={onLatest}/>
  </>;
}
export function PaymentEvidence(props:Props){
  const {home,copy,dark,data,series,remember}=props;
  const {categories}=useCategoryList(home.visible);
  const scope=data.current.scope;
  const options={...props,categories,scope};
  return <>
    <WhyRow {...props}/>
    <PaymentHeader dark={dark} series={series} copy={copy} onAll={ref=>{remember(ref);home.openActivity(series.activity);}}/>
    <PaymentRows {...options} rows={series.rows}/>
    <PaymentFooter dark={dark} series={series} copy={copy} onRange={ref=>{remember(ref);home.openActivity({day:series.day!.date,throughDay:series.day!.end});}} onLatest={()=>home.update({day:undefined})}/>
  </>;
}

function compareTitle(data:HomeData,copy:HomeCopy){
  const comparison=data.comparison;
  if(!comparison)return copy.text('compare');
  const {deltaMinor:delta,currency}=comparison;
  if(!delta)return copy.text('compare');
  const kind=delta>0?'increase':'decrease';
  return copy.text(kind,currency+' '+copy.headlineAmount(Math.abs(delta),currency));
}
function compareNote(home:HomeNavigation,copy:HomeCopy,delta:number){
  if(!delta)return null;
  const key=home.state.preset==='week'?'compareWeek':'compare';
  return copy.text(key);
}
function WhyRow({home,dark,copy,data,explain}:Props){
  const p=palette(dark);
  const comparison=data.comparison;
  if(!comparison)return null;
  const delta=comparison.deltaMinor;
  const title=compareTitle(data,copy);
  const note=compareNote(home,copy,delta);
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={explain} android_ripple={{color:p.ripple}}
    style={{backgroundColor:p.selection,borderRadius:20,marginTop:12,flexDirection:'row',padding:16,alignItems:'center',gap:12,minHeight:48,overflow:'hidden'}}>
    <PulseIcon name="compare" color={p.accent}/>
    <View style={{flex:1,gap:4}}>
      <Text style={[pulseText.amount,{color:p.ink}]}>{title}</Text>
      {note&&<Text style={[pulseText.support,{color:p.muted}]}>{note}</Text>}
    </View>
    <View style={{width:8,height:8,borderRightWidth:2,borderTopWidth:2,borderColor:p.accent,transform:[{rotate:'45deg'}]}}/>
  </Pressable>;
}

function samePayment(a:ReportEvidenceRow,b:ReportEvidenceRow){
  return a.spendingMinorUnits===b.spendingMinorUnits&&a.sourceMinorUnits===b.sourceMinorUnits&&a.category===b.category&&a.status===b.status&&a.date===b.date;
}
function PaymentEmpty({dark,compare,copy,scope}:{dark:boolean;compare?:boolean;copy:HomeCopy;scope:ChartSelection}){
  const period=compare?copy.period(scope.from,scope.to)+' · ':'';
  return <Text style={[pulseText.support,{color:palette(dark).muted,paddingVertical:8}]}>{period}{copy.text('noPayment')}</Text>;
}
function PaymentRow({props,row,index,reduced,motion,layout}:{props:Rows;row:ReportEvidenceRow;index:number;reduced:boolean;motion:ReturnType<typeof useArrivalRows<ReportEvidenceRow>>['motion'] extends (id:string)=>infer R?R:null;layout:boolean}){
  const key=props.compare?index:row.id;
  return <ArrivalRow key={key} motion={motion} layout={layout} reduced={reduced} dark={props.dark}>
    {/* Keyed by place, so another day changes the words in these rows instead of building new ones. */}
    <Payment key={key} {...props} row={row}/>
  </ArrivalRow>;
}
function PaymentAnnouncement({compare,announcement}:{compare?:boolean;announcement:ReturnType<typeof useArrivalRows<ReportEvidenceRow>>['announcement']}){
  if(compare)return null;
  return <ArrivalAnnouncement announcement={announcement}/>;
}
function PaymentMore({dark,copy,hasMore,onMore}:{dark:boolean;copy:HomeCopy;hasMore:boolean;onMore():void}){
  if(!hasMore)return null;
  return <Link dark={dark} label={copy.text('more')} onPress={onMore}/>;
}
function PaymentRowsList({props,visible,reduced,arrivals,limit,setLimit}:{props:Rows;visible:ReportEvidenceRow[];reduced:boolean;arrivals:ReturnType<typeof useArrivalRows<ReportEvidenceRow>>;limit:number;setLimit:React.Dispatch<React.SetStateAction<number>>}){
  const {rows:allRows,dark,copy}=props;
  return <>
    <PaymentAnnouncement compare={props.compare} announcement={arrivals.announcement}/>
    {/* Without arrivals the row's stable key was its place in the list, so pressing a row opened that place's payment after a refresh. */}
    {visible.map((row,index)=><PaymentRow key={props.compare?index:row.id} props={props} row={row} index={index} reduced={reduced} motion={props.compare?null:arrivals.motion(row.id)} layout={props.compare?false:arrivals.animateLayout}/>)}
    <PaymentMore dark={dark} copy={copy} hasMore={allRows.length>limit} onMore={()=>setLimit(limit+20)}/>
  </>;
}
export function PaymentRows(props:Rows){
  const {rows,dark,copy}=props;
  const [limit,set]=useState(props.compare?3:8);
  const reduced=React.useContext(ReducedMotionContext);
  const shown=React.useMemo(()=>rows.slice(0,limit).map(row=>({...row,id:row.id})),[rows,limit]);
  // The latest payments on Pulse open new rows; a comparison keeps its two fixed lists.
  const arrivals=useArrivalRows({
    rows:props.compare?[]:shown,
    viewKey:props.compare?'comparison':JSON.stringify([props.scope.from,props.scope.to,limit]),
    reason:props.compare?'initial':'refresh',
    same:samePayment,
  });
  if(!rows.length)return <PaymentEmpty dark={dark} compare={props.compare} copy={copy} scope={props.scope}/>;
  // A leaving row stays only to close its space; it is no longer a payment to open.
  const current=new Set(shown.map(row=>row.id));
  const visible=props.compare?shown:arrivals.rows.filter(row=>current.has(row.id));
  return <PaymentRowsList props={props} visible={visible} reduced={reduced} arrivals={arrivals} limit={limit} setLimit={set}/>;
}

function paymentCategory(categories:IconCategory[],row:ReportEvidenceRow){
  return categories.find(item=>item.name===row.category)??{name:row.category};
}
function paymentParent(categories:IconCategory[],category:{name:string;parent?:string|null}){
  return categories.find(item=>item.name===category.parent);
}
function isConvertedPayment(row:ReportEvidenceRow){
  return row.reason==='converted'&&evidenceAmount(row)!==null;
}
function paymentAmount(row:ReportEvidenceRow,converted:boolean,reportingCurrency:string|undefined|null,signed:HomeCopy['signed']){
  return signed(amountForPayment(row),converted?reportingCurrency!:row.currency);
}
function paymentOriginal(row:ReportEvidenceRow,converted:boolean,plain:HomeCopy['amount']){
  if(!converted)return null;
  return row.currency+'\u00a0'+plain(Math.abs(row.sourceMinorUnits),row.currency);
}
function paymentStatus(row:ReportEvidenceRow,text:HomeCopy['text']){
  if(row.status==='provisional')return text('pending');
  if(row.kind==='refund')return text('refund');
  return null;
}
function paymentDescription(row:ReportEvidenceRow,copy:HomeCopy){
  return [row.category,copy.date(row.date),paymentStatus(row,copy.text)].filter(Boolean).join(' · ');
}
function paymentLabel(row:ReportEvidenceRow,description:string,amount:string,original:string|null){
  return [row.merchant,description,amount,original].filter(Boolean).join(' · ');
}
function PaymentIdentity({dark,row,category,parent,description}:{dark:boolean;row:ReportEvidenceRow;category:{name:string};parent:IconCategory|undefined;description:string}){
  const p=palette(dark);
  return <>
    <CategoryTile dark={dark} category={category} parent={parent}/>
    <View style={{flexGrow:1,flexShrink:1,flexBasis:96}}>
      <Text style={[pulseText.amount,{color:p.ink}]}>{row.merchant}</Text>
      <Text style={[pulseText.support,{color:p.muted}]}>{description}</Text>
    </View>
  </>;
}
function PaymentAmount({dark,amount,original}:{dark:boolean;amount:string;original:string|null}){
  const p=palette(dark);
  const {fontScale}=useWindowDimensions();
  return <View style={{maxWidth:'100%',width:fontScale>=1.3?'100%':undefined,marginLeft:'auto',alignItems:'flex-end'}}>
    <Text style={[pulseText.amount,{color:p.ink}]}>{amount}</Text>
    <PaymentOriginal dark={dark} original={original}/>
  </View>;
}
function PaymentOriginal({dark,original}:{dark:boolean;original:string|null}){
  if(!original)return null;
  return <Text style={[pulseText.support,{color:palette(dark).muted}]}>{original}</Text>;
}
function Payment({row,scope,categories,home,copy,dark,remember}:Rows&{row:ReportEvidenceRow}){
  const ref=useRef<React.ComponentRef<typeof View>>(null);
  const p=palette(dark);
  const category=paymentCategory(categories,row);
  const parent=paymentParent(categories,category);
  const converted=isConvertedPayment(row);
  const amount=paymentAmount(row,converted,scope.reportingCurrency,copy.signed);
  const original=paymentOriginal(row,converted,copy.amount);
  const description=paymentDescription(row,copy);
  const label=paymentLabel(row,description,amount,original);
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label}
    onPress={()=>{remember(ref);home.openActivity({selection:scope,paymentId:row.id,periodKey:home.state.preset});}}
    android_ripple={{color:p.ripple}} style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',
      paddingVertical:16,gap:12,borderBottomWidth:1,borderColor:p.rule}}>
    <PaymentIdentity dark={dark} row={row} category={category} parent={parent} description={description}/>
    <PaymentAmount dark={dark} amount={amount} original={original}/>
  </Pressable>;
}


