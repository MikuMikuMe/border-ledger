import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {Canvas,Circle,Path} from '@shopify/react-native-skia';
import {DetailModal} from '../../components/ui/DetailModal';
import {Money} from '../../components/ui/PulseControls';
import {palette} from '../../components/ui/palette';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {pulseText} from '../../components/ui/typography';
import {CategoryTile} from '../finance/CategoryIcon';
import {useCategoryList} from '../finance/CategoryPicker';
import {plot,type chartPresentation,type Comparison,type HomeData,type MainChange} from '../../../../shared/pulse-home';
import type {IconCategory} from '../../../../shared/category-symbols';
import type {HomeCopy} from '../../../../shared/i18n/pulse-home';
import type {HomeNavigation} from '../../../../shared/pulse-navigation';
import {focusAccessibility,type FocusTarget} from '../finance/accessibilityFocus';
import {OneCategory} from './OneCategory';
import {Link,PaymentRows} from './PaymentEvidence';

type Theme={dark:boolean;copy:HomeCopy};
type Props=Theme&{home:HomeNavigation;data:HomeData;change:MainChange|null;remember(ref:FocusTarget):void};

const spark={width:92,height:52};
export function Sparkline({dark,series}:{dark:boolean;series:ReturnType<typeof chartPresentation>}){
  const p=palette(dark),{points}=series;
  const graph=useMemo(()=>plot(points,[],spark.width,spark.height),[points]);
  const last=points.filter(point=>point.throughMinor!==null).length-1;
  return <Canvas accessible={false} style={spark}>
    {graph.current&&<Path path={graph.current} color={p.accent} style="stroke" strokeCap="round" strokeWidth={2.5}/>}
    {last>=0&&<Circle cx={graph.x(last)} cy={graph.y(points[last].throughMinor!)} r={4} color={p.accent}/>}
  </Canvas>;
}

function Bar({dark,label,amount,share,color}:{dark:boolean;label:string;amount:string;share:number;color:string}){
  const p=palette(dark);
  return <View style={{gap:6}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:12}}>
      <Text style={[pulseText.support,{color:p.muted}]}>{label}</Text>
      <Text style={[pulseText.support,{color:p.ink,fontFamily:pulseText.amount.fontFamily}]}>{amount}</Text>
    </View>
    <View style={{height:8,borderRadius:4,backgroundColor:p.rule,overflow:'hidden'}}>
      <View style={{height:8,borderRadius:4,width:`${share*100}%`,backgroundColor:color}}/>
    </View>
  </View>;
}

function ChangeCard({dark,copy,change,comparison,home,onOpen}:Theme&{change:MainChange;comparison:Comparison;home:HomeNavigation;onOpen():void}){
  const p=palette(dark),{text,compactPeriod}=copy,{currency,currentScope,previousScope}=comparison;
  const {categories}=useCategoryList(home.visible);
  const category:IconCategory=categories.find(item=>item.name===change.category)??{name:change.category};
  const most=Math.max(change.currentMinor,change.previousMinor,1);
  const share=(value:number)=>Math.max(0,value)/most;
  const amount=(value:number)=>currency+' '+copy.amount(value,currency);
  const now=compactPeriod(currentScope.from,currentScope.to),before=compactPeriod(previousScope.from,previousScope.to);
  const headline=copy.headline(change,currency),others=copy.others(change.restMinor,currency);
  return <Pressable accessibilityRole="button" onPress={onOpen} android_ripple={{color:p.ripple}}
    accessibilityLabel={[headline,now+' '+amount(change.currentMinor),before+' '+amount(change.previousMinor),others,text('see')].join(' ')}
    style={{backgroundColor:p.selection,borderRadius:20,padding:20,gap:12,marginTop:12,overflow:'hidden'}}>
    <View style={{flexDirection:'row',alignItems:'center',marginLeft:-11,marginVertical:-8}}>
      <CategoryTile dark={dark} category={category} parent={categories.find(item=>item.name===category.parent)}/>
      <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{change.name}</Text>
    </View>
    <Text style={[pulseText.section,{color:p.ink}]}>{headline}</Text>
    <Bar dark={dark} label={now} amount={amount(change.currentMinor)} share={share(change.currentMinor)} color={p.accent}/>
    <Bar dark={dark} label={before} amount={amount(change.previousMinor)} share={share(change.previousMinor)} color={p.comparison}/>
    <Text style={[pulseText.support,{color:p.muted}]}>{others}</Text>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <Text style={[pulseText.amount,{color:p.accent}]}>{text('see')}</Text>
      <View style={{width:8,height:8,borderRightWidth:2,borderTopWidth:2,borderColor:p.accent,transform:[{rotate:'45deg'}]}}/>
    </View>
  </Pressable>;
}

/** The week in one look: the change that mattered, a question about it, and a way to finish. */
export function QuickLook(props:Props&{onOpen():void;children?:React.ReactNode}){
  const {dark,copy,data,change,home,remember,onOpen}=props;
  const {text}=copy,p=palette(dark),{preset}=home.state;
  return <>
    {change&&<ChangeCard dark={dark} copy={copy} change={change} comparison={data.comparison!} home={home} onOpen={onOpen}/>}
    {props.children}
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:4,rowGap:8,marginTop:12}}>
      <Link dark={dark} label={text('askAbout')}
        onPress={ref=>{remember(ref);home.ask(data.current.scope,{periodKey:preset});}}>
        <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{text('askAbout')}</Text>
        <PulseIcon name="ask" color={p.accent}/>
      </Link>
      <Pressable accessibilityRole="button" onPress={()=>home.update({done:true})} android_ripple={{color:p.ripple}}
        style={{backgroundColor:p.selection,borderRadius:24,minHeight:48,paddingHorizontal:16,justifyContent:'center',overflow:'hidden'}}>
        <Text style={[pulseText.amount,{color:p.ink}]}>{text('done')}</Text>
      </Pressable>
    </View>
  </>;
}

export function DoneForNow({dark,copy,home}:Theme&{home:HomeNavigation}){
  const p=palette(dark),{text}=copy,heading=useRef<React.ComponentRef<typeof Text>>(null);
  useEffect(()=>focusAccessibility(heading),[]);
  return <View style={{alignItems:'center',gap:8,paddingVertical:64}}>
    <Text ref={heading} accessibilityRole="header" style={[pulseText.section,{color:p.ink,textAlign:'center'}]}>{text('hidden')}</Text>
    <Text style={[pulseText.body,{color:p.muted,textAlign:'center'}]}>{text('unchanged')}</Text>
    <Link dark={dark} label={text('show')} onPress={()=>home.update({done:false})}/>
  </View>;
}

function SumRow({dark,label,amount,strong=false,open,onPress}:{dark:boolean;label:string;amount:string;strong?:boolean;open?:boolean;onPress?():void}){
  const p=palette(dark),style=[strong?pulseText.amount:pulseText.body,{color:p.ink}];
  // Plain rows keep the chevron's width so every amount ends on one line.
  return <Pressable disabled={!onPress} accessible accessibilityRole={onPress?'button':undefined} accessibilityLabel={label+' · '+amount}
    accessibilityState={onPress?{expanded:open}:undefined} onPress={onPress} android_ripple={{color:p.ripple}}
    style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',alignItems:'center',columnGap:12,minHeight:52,paddingVertical:12,borderBottomWidth:1,borderColor:p.rule}}>
    <Text style={[style,{flexShrink:1},!!onPress&&{color:p.accent}]}>{label}</Text>
    <View style={{flexDirection:'row',alignItems:'center',gap:8,marginLeft:'auto'}}>
      <Text style={style}>{amount}</Text>
      <View style={{width:18}}>{onPress&&<PulseIcon name={open?'down':'next'} size={18} color={p.accent}/>}</View>
    </View>
  </Pressable>;
}

function OtherChange({group,...props}:Props&{group:MainChange['rest'][number]}){
  const [open,toggle]=useState(false);
  const {dark,copy,data}=props,{currency,currentScope,previousScope}=data.comparison!;
  return <>
    <SumRow dark={dark} label={group.name?copy.text('difference',group.name):copy.text('other')}
      amount={copy.signed(group.deltaMinor,currency)} open={open} onPress={()=>toggle(!open)}/>
    {open&&<><Evidence {...props} scope={currentScope} rows={group.current}/><Evidence {...props} scope={previousScope} rows={group.previous}/></>}
  </>;
}

function Evidence(props:Props&Pick<React.ComponentProps<typeof PaymentRows>,'scope'|'rows'>){
  const {categories}=useCategoryList(props.home.visible);
  const rows=[...props.rows].sort((a,b)=>b.date.localeCompare(a.date));
  return <PaymentRows {...props} rows={rows} compare categories={categories}/>;
}

/** One change explained by its own payments, then the sum that leads from the earlier total to this one. */
export function WhatChanged(props:Props&{onClose():void;reload():void}){
  const {dark,copy,data,change,home,onClose,reload}=props;
  const p=palette(dark),{text,compactPeriod,signed}=copy;
  const {currency,currentMinor,previousMinor,deltaMinor,currentScope,previousScope}=data.comparison!;
  const now=compactPeriod(currentScope.from,currentScope.to),before=compactPeriod(previousScope.from,previousScope.to);
  const amount=(value:number)=>currency+' '+copy.amount(value,currency);
  return <DetailModal dark={dark} fullScreen compactClose title={text('whatChanged')} closeLabel={text('back')} onClose={onClose}>
    <Text style={[pulseText.support,{color:p.muted}]}>{text('included')+' · '+now}</Text>
    <Money dark={dark} hero amount={copy.amount(currentMinor,currency)} currency={currency}/>
    <Text style={[pulseText.support,{color:p.muted}]}><Text style={[pulseText.amount,{color:p.accent}]}>{signed(deltaMinor,currency)}</Text>{'  '+text('previous',before)}</Text>
    {change&&<View style={{backgroundColor:p.selection,borderRadius:20,padding:16,marginVertical:12}}>
      <Text accessibilityRole="header" style={[pulseText.section,{color:p.ink}]}>{copy.headline(change,currency)}</Text>
      <Text style={[pulseText.support,{color:p.muted,marginTop:4}]}>{text('compareBelow')}</Text>
      <Evidence {...props} scope={currentScope} rows={change.current}/>
      <Evidence {...props} scope={previousScope} rows={change.previous}/>
    </View>}
    <View>
      <SumRow dark={dark} label={before} amount={amount(previousMinor)}/>
      {change&&<SumRow dark={dark} label={text('difference',change.name)} amount={signed(change.deltaMinor,currency)}/>}
      {change?.rest.map(group=><OtherChange key={group.name} {...props} group={group}/>)}
      <SumRow dark={dark} strong label={now} amount={amount(currentMinor)}/>
    </View>
    <OneCategory dark={dark} moved={data.comparison!.moved} reload={reload}/>
    <View style={{alignItems:'flex-start'}}>
      <Link dark={dark} label={text('followUp')} onPress={()=>home.ask(currentScope,{periodKey:home.state.preset})}>
        <Text style={[pulseText.amount,{color:p.accent,flexShrink:1}]}>{text('followUp')}</Text>
        <PulseIcon name="ask" color={p.accent}/>
      </Link>
    </View>
  </DetailModal>;
}
