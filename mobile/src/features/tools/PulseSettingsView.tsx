import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState,Text,useWindowDimensions,View} from 'react-native';
import {settingsCopy} from '../../../../shared/i18n/pulse-settings';
import {alternatives,defaultScreens,flags,providerChoice,providerNames,type SettingsEditor,type SettingsIdentity} from '../../../../shared/pulse-settings-editor';
import type {PulseMemory,PulseSettings} from '../../../../shared/pulse-preferences';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {Check,choices} from './ToolControls';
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
    <Copy dark={dark} muted>{text('help')}</Copy>
    {configurations?.map(config=>{
      const sharing=providerChoice(profile,config);
      return <View key={config.provider} style={{gap:4}}>
        <Copy dark={dark}>{providerNames[config.provider]} · {config.model}</Copy>
        {flags.map(key=><Check dark={dark} key={key} label={text(key)} disabled={editor.busy} checked={sharing[key]}
          onPress={()=>void editor.change({sharing:{...sharing,[key]:!sharing[key]}})}/>)}
      </View>;
    })}
    <Copy dark={dark} muted>{text('setup')}</Copy>
    {!configurations&&<Action dark={dark} label={text('retry')} onPress={editor.reload}/>}
  </>;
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
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{
    const resume=AppState.addEventListener('change',status=>{if(status==='active'&&!requesting.current)void editor.reload();});
    return ()=>resume.remove();
  },[editor]);
  const prompt=review(state);
  return <View style={{gap:8}}>
    <Copy dark={dark} heading>{text('defaultScreen')}</Copy>
    <Copy dark={dark} muted>{text('scope')}</Copy>
    {profile&&<SettingsChoices>
      {defaultScreens.map(defaultScreen=><Action dark={dark} key={defaultScreen} label={text(defaultScreen)} text={text(defaultScreen).replaceAll(' ','\u00a0')} radio
        selected={profile.defaultScreen===defaultScreen} disabled={editor.busy}
        onPress={()=>{if(defaultScreen!==profile.defaultScreen)void editor.change({defaultScreen});}}/>)}
    </SettingsChoices>}
    <Feedback editor={editor} dark={dark}/>
    {profile&&<Action dark={dark} variant="disclosure" label={text('privacy')} expanded={expanded} onPress={()=>setExpanded(!expanded)}/>}
    {profile&&expanded&&<Privacy dark={dark} editor={editor} profile={profile}/>}
    <ReminderSettings dark={dark} editor={editor} identity={identity} requesting={requesting}/>
    {prompt&&<DetailModal dark={dark} title={prompt.title} sheet onClose={editor.cancel}>
      {prompt.lines.map(line=><Copy key={line} dark={dark}>{line}</Copy>)}
      <Action dark={dark} label={prompt.confirm} variant="primary" onPress={editor.confirm}/>
      <Action dark={dark} label={text('cancel')} onPress={editor.cancel}/>
    </DetailModal>}
  </View>;
}
