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

export function Link({dark,label,onPress,selected,children,muted=false}:{
  dark:boolean;label:string;onPress(target:FocusTarget,timestamp?:number):void;selected?:boolean;children?:React.ReactNode;muted?:boolean;
}){
  const p=palette(dark),ref=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected}}
    onPress={event=>onPress(ref,event?.nativeEvent?.timestamp)} android_ripple={{color:p.ripple}} style={{minHeight:48,minWidth:48,
      flexDirection:'row',gap:8,alignItems:'center',justifyContent:'center',maxWidth:'100%'}}>
    {children??<Text style={[pulseText.amount,{flexShrink:1,color:muted?p.muted:p.accent}]}>{selected?'✓ ':''}{label}</Text>}
  </Pressable>;
}

export function PaymentEvidence(props:Props){
  const {home,copy,dark,data,series,remember}=props;
  const {categories}=useCategoryList(home.visible);
  const {text,period}=copy,p=palette(dark);
  const scope=data.current.scope;
  const options={...props,categories,scope};
  return <>
    <WhyRow {...props}/>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,marginTop:8}}>
      <Text accessibilityRole="header" style={[pulseText.section,{color:p.ink,flexShrink:1}]}>
        {series.activity.day?period(series.day.date,series.day.end):text('latest')}</Text>
      <Link dark={dark} label={text('all')} onPress={ref=>{remember(ref);home.openActivity(series.activity);}}/>
    </View>
    <PaymentRows {...options} rows={series.rows}/>
    {series.activity.day&&<Link dark={dark} label={text(series.day.end&&series.day.end!==series.day.date?'everythingRange':'everything')} onPress={ref=>{remember(ref);home.openActivity({day:series.day.date,throughDay:series.day.end});}}/>}
    {series.activity.day&&<Link dark={dark} label={text('latest')} onPress={()=>home.update({day:undefined})}/>}
  </>;
}

function WhyRow({home,dark,copy,data,explain}:Props){
  const {comparison}=data,p=palette(dark),{text,headlineAmount}=copy;
  if(!comparison)return null;
  const {deltaMinor:delta,currency}=comparison;
  const title=delta?text(delta>0?'increase':'decrease',currency+' '+headlineAmount(Math.abs(delta),currency)):text('compare');
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={explain} android_ripple={{color:p.ripple}}
    style={{backgroundColor:p.selection,borderRadius:20,marginTop:12,flexDirection:'row',padding:16,alignItems:'center',gap:12,minHeight:48,overflow:'hidden'}}>
    <PulseIcon name="compare" color={p.accent}/>
    <View style={{flex:1,gap:4}}>
      <Text style={[pulseText.amount,{color:p.ink}]}>{title}</Text>
      {delta!==0&&<Text style={[pulseText.support,{color:p.muted}]}>{text(home.state.preset==='week'?'compareWeek':'compare')}</Text>}
    </View>
    <View style={{width:8,height:8,borderRightWidth:2,borderTopWidth:2,borderColor:p.accent,transform:[{rotate:'45deg'}]}}/>
  </Pressable>;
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
    same:(a,b)=>a.spendingMinorUnits===b.spendingMinorUnits&&a.sourceMinorUnits===b.sourceMinorUnits&&a.category===b.category&&a.status===b.status&&a.date===b.date,
  });
  if(!rows.length){
    const period=props.compare?copy.period(props.scope.from,props.scope.to)+' · ':'';
    return <Text style={[pulseText.support,{color:palette(dark).muted,paddingVertical:8}]}>{period}{copy.text('noPayment')}</Text>;
  }
  // A leaving row stays only to close its space; it is no longer a payment to open.
  const current=new Set(shown.map(row=>row.id));
  const visible=props.compare?shown:arrivals.rows.filter(row=>current.has(row.id));
  return <>
    {!props.compare&&<ArrivalAnnouncement announcement={arrivals.announcement}/>}
    {/* Without arrivals the row's stable key was its place in the list, so pressing a row opened that place's payment after a refresh. */}
    {visible.map((row,index)=><ArrivalRow key={props.compare?index:row.id} motion={props.compare?null:arrivals.motion(row.id)} layout={props.compare?false:arrivals.animateLayout} reduced={reduced} dark={dark}>
      {/* Keyed by place, so another day changes the words in these rows instead of building new ones. */}
      <Payment key={props.compare?index:row.id} {...props} row={row}/>
    </ArrivalRow>)}
    {rows.length>limit&&<Link dark={dark} label={copy.text('more')} onPress={()=>set(limit+20)}/>}
  </>;
}

function Payment({row,scope,categories,home,copy,dark,remember}:Rows&{row:ReportEvidenceRow}){
  const ref=useRef<React.ComponentRef<typeof View>>(null);
  const p=palette(dark),{text,signed,amount:plain,date}=copy;
  const {fontScale}=useWindowDimensions();
  const category=categories.find(item=>item.name===row.category)??{name:row.category};
  const converted=row.reason==='converted'&&evidenceAmount(row)!==null;
  const amount=signed(amountForPayment(row),converted?scope.reportingCurrency!:row.currency);
  const original=converted?row.currency+'\u00a0'+plain(Math.abs(row.sourceMinorUnits),row.currency):null;
  const status=row.status==='provisional'?text('pending'):row.kind==='refund'?text('refund'):null;
  const description=[row.category,date(row.date),status].filter(Boolean).join(' · ');
  const label=[row.merchant,description,amount,original].filter(Boolean).join(' · ');
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label}
    onPress={()=>{remember(ref);home.openActivity({selection:scope,paymentId:row.id,periodKey:home.state.preset});}}
    android_ripple={{color:p.ripple}} style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',
      paddingVertical:16,gap:12,borderBottomWidth:1,borderColor:p.rule}}>
    <CategoryTile dark={dark} category={category} parent={categories.find(item=>item.name===category.parent)}/>
    <View style={{flexGrow:1,flexShrink:1,flexBasis:96}}>
      <Text style={[pulseText.amount,{color:p.ink}]}>{row.merchant}</Text>
      <Text style={[pulseText.support,{color:p.muted}]}>{description}</Text>
    </View>
    <View style={{maxWidth:'100%',width:fontScale>=1.3?'100%':undefined,marginLeft:'auto',alignItems:'flex-end'}}>
      <Text style={[pulseText.amount,{color:p.ink}]}>{amount}</Text>
      {original&&<Text style={[pulseText.support,{color:p.muted}]}>{original}</Text>}
    </View>
  </Pressable>;
}


