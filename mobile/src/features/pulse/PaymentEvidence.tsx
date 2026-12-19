import {evidenceAmount} from '../../../../shared/spending-series';
import React,{useRef,useState} from 'react';
import {Pressable,Text,View,useWindowDimensions} from 'react-native';
import {Canvas,Path} from '@shopify/react-native-skia';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {CategoryTile} from '../finance/CategoryIcon';
import {useCategoryList} from '../finance/CategoryPicker';
import {type FocusTarget} from '../finance/accessibilityFocus';
import {type HomeCopy} from '../../../../shared/i18n/pulse-home';
import type {IconCategory} from '../../../../shared/category-symbols';
import {amountForPayment,evidenceGroups,type HomeData,type chartPresentation} from '../../../../shared/pulse-home';
import type {ReportEvidenceRow} from '../../../../shared/report-evidence';
import type {HomeNavigation} from '../../../../shared/pulse-navigation';
import type {ChartSelection} from '../../../../shared/chart-evidence';

type Base={dark:boolean;home:HomeNavigation;copy:HomeCopy;remember(ref:FocusTarget):void};
type Rows=Base&{compare?:boolean;categories:IconCategory[];scope:ChartSelection;rows:readonly ReportEvidenceRow[]};
type Props=Base&{data:HomeData;series:ReturnType<typeof chartPresentation>};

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
    {data.comparison&&<Explanation {...options}/>}
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:8,marginTop:8}}>
      <Text accessibilityRole="header" style={[pulseText.section,{color:p.ink,flexShrink:1}]}>
        {series.activity.day?period(series.day.date,series.day.end):text('latest')}</Text>
      <Link dark={dark} label={text('all')} onPress={ref=>{remember(ref);home.openActivity(series.activity);}}/>
    </View>
    <PaymentRows {...options} rows={series.rows}/>
    {series.activity.day&&<Link dark={dark} label={text('latest')} onPress={()=>home.update({day:undefined})}/>}
  </>;
}

function Explanation(props:Props&{categories:IconCategory[]}){
  const {home,dark,copy,data,remember}=props;
  const {comparison}=data;
  const [open,toggle]=useState(false);
  const p=palette(dark),{text,amount,signed}=copy;
  if(!comparison)return null;
  const {deltaMinor:delta,currency,currentScope,previousScope}=comparison;
  const title=delta?text(delta>0?'increase':'decrease',currency+' '+amount(Math.abs(delta),currency)):text('compare');
  return <View style={{backgroundColor:p.selection,borderRadius:20,marginTop:12}}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded:open}}
      onPress={()=>toggle(!open)} android_ripple={{color:p.ripple}} style={{flexDirection:'row',padding:16,alignItems:'center',gap:12,minHeight:48}}>
      <Canvas style={{width:22,height:22}}><Path path="M2 19V15 M7 19V11 M12 19V14 M17 19V8 M2 10L7 5L12 9L20 2 M15 2H20V7"
        color={p.accent} style="stroke" strokeWidth={1.85} strokeCap="round" strokeJoin="round"/></Canvas>
      <View style={{flex:1,gap:4}}>
        <Text style={[pulseText.amount,{color:p.ink}]}>{title}</Text>
        {delta!==0&&<Text style={[pulseText.support,{color:p.muted}]}>{text('compare')}</Text>}
      </View>
      <View style={{width:8,height:8,borderRightWidth:2,borderTopWidth:2,borderColor:p.accent,transform:[{rotate:open?'135deg':'45deg'}]}}/>
    </Pressable>
    {open&&<View style={{paddingHorizontal:16}}>
      {evidenceGroups(data).map(group=><View key={group.name}>
        <Text accessibilityRole="header" style={[pulseText.amount,{color:p.ink}]}>
          {group.name||text('other')} · {signed(group.deltaMinor,currency)}</Text>
        <PaymentRows {...props} compare scope={currentScope} rows={group.current}/>
        <PaymentRows {...props} compare scope={previousScope} rows={group.previous}/>
      </View>)}
      <Link dark={dark} label={text('ask')} onPress={ref=>{remember(ref);home.ask(currentScope,{periodKey:home.state.preset});}}/>
    </View>}
  </View>;
}

function PaymentRows(props:Rows){
  const {rows,dark,copy}=props;
  const [limit,set]=useState(8);
  if(!rows.length){
    const period=props.compare?copy.period(props.scope.from,props.scope.to)+' · ':'';
    return <Text style={[pulseText.support,{color:palette(dark).muted,paddingVertical:8}]}>{period}{copy.text('noPayment')}</Text>;
  }
  return <>
    {rows.slice(0,limit).map(row=><Payment key={row.id} {...props} row={row}/>)}
    {rows.length>limit&&<Link dark={dark} label={copy.text('more')} onPress={()=>set(limit+20)}/>}
  </>;
}

function Payment({row,scope,categories,home,copy,dark,remember}:Rows&{row:ReportEvidenceRow}){
  const ref=useRef<React.ComponentRef<typeof View>>(null);
  const p=palette(dark),{text,money,date}=copy;
  const {fontScale}=useWindowDimensions();
  const category=categories.find(item=>item.name===row.category)??{name:row.category};
  const converted=row.reason==='converted'&&evidenceAmount(row)!==null;
  const amount=money(amountForPayment(row),converted?scope.reportingCurrency!:row.currency);
  const original=converted?money(Math.abs(row.sourceMinorUnits),row.currency):null;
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
