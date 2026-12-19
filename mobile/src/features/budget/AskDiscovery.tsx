import React,{useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import type {AskDiscoveries} from '../../../../shared/ask-discovery-session';
import type {DiscoveryResult} from '../../../../shared/ask-discovery';
import {discoveryCopy,discoveryModes} from '../../../../shared/i18n/discovery';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action} from '../finance/FinanceViews';

type Props={dark:boolean;model:AskDiscoveries};
const useCopy=()=>discoveryCopy(useMobileLanguage().language);

function Link({dark,label,onPress,disabled}:{dark:boolean;label:string;onPress():void;disabled?:boolean}){
  const colors=palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{disabled}}
    android_ripple={{color:colors.ripple}} style={{minHeight:48,minWidth:48,justifyContent:'center'}} onPress={onPress}>
    <Text style={[pulseText.amount,{color:disabled?colors.muted:colors.accent}]}>{label}</Text>
  </Pressable>;
}

function Evidence({result,dark}:{result:DiscoveryResult;dark:boolean}){
  const {label,row,more}=useCopy();
  const [count,setCount]=useState(0);
  return <View style={{gap:8}}>
    <Action dark={dark} variant="disclosure" label={label('evidence')} value={String(result.rows.length)}
      expanded={count>0} onPress={()=>setCount(count?0:6)}/>
    {result.rows.slice(0,count).map(item=><Text key={item.id} style={[pulseText.body,{color:palette(dark).ink}]}>{row(item,result.currency)}</Text>)}
    {count>0&&count<result.rows.length&&<Link dark={dark} label={more} onPress={()=>setCount(count+20)}/>}
  </View>;
}

function Answer({dark,model,result}:Props&{result:DiscoveryResult}){
  const {details,label,until}=useCopy();
  const colors=palette(dark);
  const {headline,totals,baseline}=details(result);
  const support=[pulseText.support,{color:colors.muted}];
  return <>
    {model.updated&&<Text style={support}>{label('updated')}</Text>}
    <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[pulseText.section,{color:colors.ink}]}>{headline}</Text>
    {totals.map(value=><Text key={value} style={[pulseText.amount,{color:colors.ink}]}>{value}</Text>)}
    {baseline&&<Text style={[pulseText.body,{color:colors.ink}]}>{baseline}</Text>}
    <Evidence dark={dark} result={result}/>
    {!model.saved&&<><Text style={support}>{until(model.expiresAt)}</Text>
      <Link dark={dark} label={label('save')} disabled={model.busy} onPress={()=>void model.save()}/></>}
  </>;
}

function Choices({dark,model}:Props){
  const {label,text}=useCopy();
  const [expanded,setExpanded]=useState(false);
  return <View style={{gap:8}}>
    <Action dark={dark} variant="disclosure" label={text('discoveries')} value={text(model.mode)}
      expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded&&<>
      <Text style={[pulseText.body,{color:palette(dark).ink}]}>{label('help')}</Text>
      {discoveryModes.map(mode=><Action key={mode} radio dark={dark} label={text(mode)} selected={model.mode===mode}
        disabled={model.busy} onPress={()=>{setExpanded(false);void model.choose(mode);}}/>)}
    </>}
  </View>;
}

export function AskDiscovery({dark,model}:{dark:boolean;model?:AskDiscoveries}){
  const {label,text,status,expires}=useCopy();
  if(!model)return null;
  const {result,saved,busy}=model;
  const colors=palette(dark);
  return <View style={{gap:8,borderTopWidth:1,borderColor:colors.rule,paddingTop:12}}>
    {result&&<View style={{gap:8}}>
      {!model.updated&&model.mode==='question'&&<Action dark={dark} variant="disclosure" label={label('invite')}
        expanded={model.revealed} onPress={()=>model.reveal()}/>}
      {model.revealed&&<Answer dark={dark} model={model} result={result}/>}
      <View style={{flexDirection:'row',flexWrap:'wrap',columnGap:20}}>
        <Link dark={dark} label={label('dismiss')} disabled={busy} onPress={()=>model.dismiss()}/>
        {!saved&&<Link dark={dark} label={label('less')} disabled={busy} onPress={()=>void model.choose('fewer')}/>}
      </View>
    </View>}
    {saved&&<>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{label('savedQuestion')}</Text>
      <Text style={[pulseText.support,{color:colors.muted}]}>{expires(saved.expiresAt)}</Text>
      <Link dark={dark} label={text('forget')} disabled={busy} onPress={()=>void model.forget()}/>
    </>}
    <Choices dark={dark} model={model}/>
    {model.status&&<Text accessibilityLiveRegion="polite" style={[pulseText.support,{color:colors.muted}]}>{status(model)}</Text>}
  </View>;
}
