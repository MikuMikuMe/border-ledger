import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState,Pressable,Text,useWindowDimensions,View} from 'react-native';
import {settingsCopy} from '../../../../shared/i18n/pulse-settings';
import {alternatives,consentChange,defaultScreens,providerNames,type SettingsEditor,type SettingsIdentity} from '../../../../shared/pulse-settings-editor';
import type {PulseMemory,PulseSettings} from '../../../../shared/pulse-preferences';
import {palette} from '../../components/ui/palette';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {PulseSwitch} from '../../components/ui/PulseControls';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {choices} from './ToolControls';
import {aiAllowed} from '../../../../shared/ai-consent';
import {modeChange,puzzlesOn} from '../../../../shared/ask-discovery-session';
import {ReminderSettings} from './ReminderSettings';

type Props={dark:boolean;editor:SettingsEditor};
const useCopy=()=>settingsCopy(useMobileLanguage().language);

// A cell wider than the intrinsic text avoids Android rounding a final word onto a clipped line.
export function SettingsChoices({children}:{children:React.ReactNode}){
  const {fontScale}=useWindowDimensions();
  const flexBasis=Math.ceil(144*Math.max(1,fontScale));
  return <View style={choices}>{React.Children.map(children,child=>
    <View style={{flexGrow:1,flexBasis,maxWidth:'100%'}}>{child}</View>)}</View>;
}

function MemoryRow({dark,editor,item}:{item:PulseMemory}&Props){
  const {text,valueLabel,details}=useCopy();
  const [why,setWhy]=useState(false);
  const [draft,setDraft]=useState<typeof item.value>();
  const {remember}=useAccessibilityReturnFocus(!!draft);
  const close=()=>setDraft(undefined);
  return <View style={{gap:8,borderTopWidth:1,borderColor:palette(dark).rule,paddingTop:16}}>
    <Copy dark={dark}>{valueLabel(item.value)}</Copy>
    <Action dark={dark} label={text('why')} variant="disclosure" expanded={why} onPress={()=>setWhy(!why)}/>
    {why&&details(item).map(line=><Copy key={line} dark={dark} muted>{line}</Copy>)}
    <SettingsChoices>
      <Action dark={dark} label={text('edit')} onActivate={remember} disabled={editor.busy} onPress={()=>setDraft(item.value)}/>
      <Action dark={dark} label={text('forget')} disabled={editor.busy} onPress={()=>void editor.change({itemId:item.itemId})}/>
    </SettingsChoices>
    {draft&&<DetailModal dark={dark} title={text('edit')} sheet onClose={close}>
      <Copy dark={dark} muted>{text('scope')}</Copy>
      {alternatives(item.value).map(value=><Action key={valueLabel(value)} dark={dark} radio label={valueLabel(value)}
        selected={valueLabel(value)===valueLabel(draft)} onPress={()=>setDraft(value)}/>)}
      <Copy dark={dark} muted>{details(item)[3]}</Copy>
      <Action dark={dark} variant="primary" label={text('save')} disabled={valueLabel(draft)===valueLabel(item.value)}
        onPress={()=>{void editor.edit(item,draft);close();}}/>
      <Action dark={dark} label={text('cancel')} onPress={close}/>
    </DetailModal>}
  </View>;
}

function Privacy({dark,editor,profile}:Props&{profile:PulseSettings}){
  const {text}=useCopy();
  const {configurations}=editor.snapshot();
  return <>
    <Copy dark={dark} heading>{text('memory')}</Copy>
    {!profile.memory.length&&<Copy dark={dark} muted>{text('empty')}</Copy>}
    {profile.memory.map(item=><MemoryRow key={item.itemId} item={item} dark={dark} editor={editor}/>)}
    <Copy dark={dark} muted>{text('learning')}</Copy>
    <SettingsChoices>
      <Action dark={dark} label={text(profile.learningPaused?'resume':'pause')} disabled={editor.busy}
        onPress={()=>void editor.change({learningPaused:!profile.learningPaused})}/>
      <Action dark={dark} label={text('clear')} disabled={editor.busy} onPress={()=>void editor.change({clearAll:true})}/>
    </SettingsChoices>
    <Copy dark={dark} heading>{text('sharing')}</Copy>
    {configurations?.map(config=><SwitchRow key={config.provider} dark={dark} title={providerNames[config.provider]} note={config.model} value={aiAllowed(profile,config)}
      disabled={editor.busy} onChange={on=>void editor.change(consentChange(config,on))}/>)}
    <Copy dark={dark} muted>{text('setup')}</Copy>
    {!configurations&&<Action dark={dark} label={text('retry')} onPress={editor.reload}/>}
  </>;
}

function SwitchRow({dark,title,note,value,disabled,onChange}:{dark:boolean;title:string;note:string;value:boolean;disabled:boolean;onChange(on:boolean):void}){
  const colors=palette(dark);
  return <View style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:64}}>
    <View style={{flex:1}}>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{title}</Text>
      <Text style={[pulseText.support,{color:colors.muted}]}>{note}</Text>
    </View>
    <PulseSwitch dark={dark} accessibilityLabel={title} accessibilityHint={note} value={value} disabled={disabled} onValueChange={onChange}/>
  </View>;
}

function Puzzles({dark,editor,profile}:Props&{profile:PulseSettings}){
  const {text}=useCopy();
  return <View style={{gap:4,marginTop:16}}>
    <Copy dark={dark} heading>{text('ask')}</Copy>
    <SwitchRow dark={dark} title={text('puzzles')} note={text('puzzlesHelp')} value={puzzlesOn(profile)} disabled={editor.busy}
      onChange={on=>void editor.change(modeChange(profile,on?'question':'off'))}/>
  </View>;
}

function DefaultScreenRow({dark,profile,open,onToggle}:{dark:boolean;profile:PulseSettings;open:boolean;onToggle():void}){
  const {text}=useCopy(),colors=palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={text('defaultScreen')} accessibilityValue={{text:text(profile.defaultScreen)}} accessibilityState={{expanded:open}}
    onPress={onToggle} android_ripple={{color:colors.ripple}}
    style={{minHeight:56,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:12,borderBottomWidth:open?0:1,borderColor:colors.rule}}>
    <Text style={[pulseText.amount,{color:colors.ink,flexShrink:1}]}>{text('defaultScreen')}</Text>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
      <Text style={[pulseText.body,{color:colors.muted}]}>{text(profile.defaultScreen)}</Text>
      <PulseIcon name={open?'down':'next'} size={18} color={colors.ink}/>
    </View>
  </Pressable>;
}

function DefaultScreenChoices({dark,editor,profile}:Props&{profile:PulseSettings}){
  const {text}=useCopy();
  return <SettingsChoices>
    {defaultScreens.map(defaultScreen=><Action dark={dark} key={defaultScreen} label={text(defaultScreen)} text={text(defaultScreen).replaceAll(' ','\u00a0')} radio
      selected={profile.defaultScreen===defaultScreen} disabled={editor.busy}
      onPress={()=>{if(defaultScreen!==profile.defaultScreen)void editor.change({defaultScreen});}}/>)}
  </SettingsChoices>;
}

function ReviewSheet({dark,editor,prompt}:Props&{prompt:ReturnType<ReturnType<typeof useCopy>['review']>}){
  const {text}=useCopy();
  if(!prompt)return null;
  return <DetailModal dark={dark} title={prompt.title} sheet onClose={editor.cancel}>
    {prompt.lines.map(line=><Copy key={line} dark={dark}>{line}</Copy>)}
    <Action dark={dark} label={prompt.confirm} variant="primary" onPress={editor.confirm}/>
    <Action dark={dark} label={text('cancel')} onPress={editor.cancel}/>
  </DetailModal>;
}

function useReloadOnResume(editor:SettingsEditor,requesting:React.RefObject<boolean>){
  useEffect(()=>{
    const resume=AppState.addEventListener('change',status=>{if(status==='active'&&!requesting.current)void editor.reload();});
    return ()=>resume.remove();
  },[editor]);
}

function Feedback({dark,editor}:Props){
  const {text}=useCopy();
  const {phase}=editor.snapshot();
  const failed=phase==='failed'||phase==='unavailable';
  const colors=palette(dark);
  return <>
    {phase!=='ready'&&<Text accessibilityLiveRegion="polite" style={{...pulseText.support,color:failed?colors.error:colors.muted}}>{text(phase)}</Text>}
    {failed&&<Action dark={dark} label={text('retry')} onPress={editor.reload}/>}
  </>;
}

export function PulseSettingsView({dark,editor,identity}:Props&{identity:SettingsIdentity}){
  const requesting=useRef(false);
  const {text,review}=useCopy();
  const state=useSyncExternalStore(editor.subscribe,editor.snapshot);
  const {profile}=state;
  const [expanded,setExpanded]=useState(false),[choosing,choose]=useState(false);
  useReloadOnResume(editor,requesting);
  const prompt=review(state);
  return <View style={{gap:8}}>
    {profile?<DefaultScreenRow dark={dark} profile={profile} open={choosing} onToggle={()=>choose(!choosing)}/>:<Copy dark={dark} heading>{text('defaultScreen')}</Copy>}
    {choosing&&<Copy dark={dark} muted>{text('scope')}</Copy>}
    {profile&&choosing&&<DefaultScreenChoices dark={dark} editor={editor} profile={profile}/>}
    <Feedback editor={editor} dark={dark}/>
    {profile&&<Action dark={dark} variant="disclosure" label={text('privacy')} expanded={expanded} onPress={()=>setExpanded(!expanded)}/>}
    {profile&&expanded&&<Privacy dark={dark} editor={editor} profile={profile}/>}
    <ReminderSettings dark={dark} editor={editor} identity={identity} requesting={requesting}/>
    {profile&&<Puzzles dark={dark} editor={editor} profile={profile}/>}
    <ReviewSheet dark={dark} editor={editor} prompt={prompt}/>
  </View>;
}
