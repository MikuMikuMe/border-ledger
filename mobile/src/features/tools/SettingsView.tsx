import React,{useEffect,useMemo,useState} from 'react';
import {SettingsEditor,type SettingsIdentity} from '../../../../shared/pulse-settings-editor';
import {PulseSettingsView,SettingsChoices} from './PulseSettingsView';
import {mobilePulsePreferences} from '../pulse/preferences';
import type {Spec} from '../../native/specs/NativeAnalysis';
import {pulseText} from '../../components/ui/typography';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {blocked,ready,stack,Check,ToolSection,ToolLabel,useToolsRefresh,type Props} from './ToolControls';
import {TextInput,View} from 'react-native';
import {LanguagePicker} from '../../i18n/LanguagePicker';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {Action,Copy,DetailModal,LedgerRow,Status} from '../finance/FinanceViews';
import {reportingCurrencies} from '../finance/model';
import type {ToolsController} from './ToolsController';
import type {ReportingUpdate} from './contracts';

function Field({dark,label,value,onChange}:{dark:boolean;label:string;value:string;onChange(v:string):void}){
 const colors=palette(dark);
 return <View style={{gap:6}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} autoCapitalize="none" style={{minHeight:48,padding:12,borderWidth:1,borderRadius:12,borderColor:colors.inputBorder,color:colors.text,...pulseText.body}}/></View>;
}

function WeekStartChoices({dark,weekStart,onChange}:{dark:boolean;weekStart:number;onChange(day:number):void}){
  const {t:translateUi}=useMobileLanguage();

 return <SettingsChoices>{[{day:0,label:translateUi('Sunday')},{day:1,label:translateUi('Monday')}].map(choice=><Action dark={dark} key={choice.day} label={translateUi("Week starts: {value1}", {value1: String(choice.label)})} text={choice.label} radio selected={weekStart===choice.day} onPress={()=>onChange(choice.day)}/>)}</SettingsChoices>;
}

function CurrencyChooser({dark,draft,setDraft,search,setSearch,onClose}:{dark:boolean;draft:ReportingUpdate;setDraft(value:ReportingUpdate):void;search:string;setSearch(value:string):void;onClose():void}){
  const {t:translateUi}=useMobileLanguage();

 const query=search.trim().toUpperCase(),currencies=[null,...reportingCurrencies.filter(currency=>currency.includes(query))];
 return <DetailModal dark={dark} title={translateUi("Currency for totals")} onClose={onClose} dismissOutside compactClose><Field dark={dark} label={translateUi("Search by currency code")} value={search} onChange={setSearch}/>{currencies.map(currency=><Action dark={dark} key={currency??'source'} label={translateUi("Currency: {value1}", {value1: currency??translateUi('No conversion')})} text={currency??translateUi("No conversion")} radio selected={draft.preferredCurrency===currency} onPress={()=>{setDraft({...draft,preferredCurrency:currency});onClose();}}/>)}</DetailModal>;
}

type DevicePreferenceProps={dark:boolean;controller:ToolsController;display:ReturnType<ToolsController['display']['current']>};

function AppearanceChoices({dark,controller,display}:DevicePreferenceProps){
  const {t:translateUi}=useMobileLanguage();

 const value=display.data;if(!value)return null;
 return <SettingsChoices>{(['System','Light','Dark'] as const).map(appearanceMode=><Action dark={dark} key={appearanceMode} label={translateUi("Appearance: {value1}", {value1: translateUi(appearanceMode)})} text={translateUi(appearanceMode)} radio selected={value.appearanceMode===appearanceMode} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,appearanceMode});}}/>)}</SettingsChoices>;
}

function DevicePreferenceChoices({dark,controller,display}:DevicePreferenceProps){
  const {t:translateUi}=useMobileLanguage();

 const value=display.data;if(!value)return null;
 return <ToolSection dark={dark} title={translateUi("Other device preferences")}>
  <ToolLabel dark={dark}>{translateUi("Default filter")}</ToolLabel>
  <Copy dark={dark}>{translateUi("Activity opens showing only these payments. You can clear the filter there.")}</Copy>
  <SettingsChoices>{(['All','NeedsReview','Provisional'] as const).map(filter=><Action dark={dark} key={filter} label={translateUi("Device filter: {value1}", {value1: translateUi(filter==='NeedsReview'?'Needs review':filter)})} text={filter==='NeedsReview'?translateUi("Needs review"):translateUi(filter)} radio selected={value.filter===filter} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,filter});}}/>)}</SettingsChoices>
  <Check dark={dark} label={translateUi("Reduce motion")} checked={value.reducedMotion} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,reducedMotion:!value.reducedMotion});}}/>
 </ToolSection>;
}

function AppearanceSetting({dark,controller,display,expanded,toggle,showReadyRefresh}:DevicePreferenceProps & {expanded:boolean;showReadyRefresh:boolean;toggle():void}) {
  const {t:translateUi}=useMobileLanguage();
  return <>
  <LedgerRow dark={dark} label={translateUi("Appearance")} title={translateUi("Appearance")} amount={display.data?systemMessage(translateUi,display.data.appearanceMode):undefined} details={[translateUi("Applies only to this device.")]}
   onPress={toggle}/>
  {expanded && <AppearanceChoices dark={dark} controller={controller} display={display}/>}
  <Status dark={dark} state={display} label={translateUi("device preferences")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadDisplay();}}/>
  </>;
}

function ReportingSetting({dark,reporting,toggle}:{dark:boolean;reporting:ReportingUpdate|null;toggle():void}) {
  const {t:translateUi}=useMobileLanguage();
  return <LedgerRow dark={dark} label={translateUi("Currency and dates")} title={translateUi("Currency and dates")}
   amount={reporting?.preferredCurrency??translateUi("No conversion")} details={reporting?[reporting.reportingTimezone]:[]}
   onPress={toggle}/>;
}

type SettingsProps=Props&{
  identity?:SettingsIdentity|null;
  analysis?:Pick<Spec,'execute'|'executePulse'>;
  onOnline?:(listener:(online:boolean)=>void)=>{remove():void};
};

function useSettingsEditor({identity,analysis,onOnline}:SettingsProps){
  const editor=useMemo(()=>identity&&analysis?new SettingsEditor(identity,()=>mobilePulsePreferences(analysis),
    async()=>JSON.parse(await analysis.execute('settings','{}'))):null,[identity?.userId,identity?.ledgerId,analysis]);
  useEffect(()=>{
    if(!editor||!onOnline)return;
    const listener=onOnline(online=>{if(online)void editor.reload();});
    return ()=>listener.remove();
  },[editor,onOnline]);
  return editor;
}

function ReportingForm({dark,controller,operationId,expanded}:Props&{expanded:boolean}){
  const {t:translateUi}=useMobileLanguage();
  const state=controller.reporting.current(),reporting=state.data;
 const [draft,setDraft]=useState<ReportingUpdate>({reportingTimezone:'',weekStart:1,preferredCurrency:null}),[chooseCurrency,setChooseCurrency]=useState(false),[search,setSearch]=useState('');
 useEffect(()=>{if(reporting)setDraft({reportingTimezone:reporting.reportingTimezone,weekStart:reporting.weekStart,preferredCurrency:reporting.preferredCurrency});},[reporting?.revision]);
 const {remember:rememberCurrency}=useAccessibilityReturnFocus(chooseCurrency);
 const openCurrency=()=>{setSearch('');setChooseCurrency(true);};
  if(!reporting||!expanded)return null;
  return <>
    <ToolLabel dark={dark}>{translateUi("These settings apply on all your devices. Transaction times stay the same.")}</ToolLabel>
    <Field dark={dark} label={translateUi("Time zone")} value={draft.reportingTimezone} onChange={reportingTimezone=>setDraft({...draft,reportingTimezone})}/>
    <ToolLabel dark={dark}>{translateUi("Week starts on")}</ToolLabel>
    <WeekStartChoices dark={dark} weekStart={draft.weekStart} onChange={weekStart=>setDraft({...draft,weekStart})}/>
    <ToolLabel dark={dark}>{translateUi("Currency for totals")}</ToolLabel>
    <Action dark={dark} variant="selector" label={translateUi("Choose currency")} text={draft.preferredCurrency??translateUi("No conversion")} onActivate={rememberCurrency} onPress={openCurrency}/>
    <Action dark={dark} variant="primary" label={translateUi("Save changes")} disabled={blocked(controller)||!ready(state.phase)||!draft.reportingTimezone.trim()} onPress={()=>{void controller.saveReporting(operationId(),draft);}}/>
  {chooseCurrency?<CurrencyChooser dark={dark} draft={draft} setDraft={setDraft} search={search} setSearch={setSearch} onClose={()=>setChooseCurrency(false)}/>:null}
  </>;
}

export function SettingsView(props:SettingsProps){
 const {dark,controller,identity}=props;
 const editor=useSettingsEditor(props);
 const {t:translateUi}=useMobileLanguage();
 const state=controller.reporting.current(),display=controller.display.current();
 const [editing,setEditing]=useState<'appearance'|'reporting'|null>(null);
 const toggle=(setting:'appearance'|'reporting')=>setEditing(current=>current===setting?null:setting);
 const showReadyRefresh=!useToolsRefresh(controller,Boolean(editing),()=>Promise.all([controller.loadDisplay(),controller.loadReporting(true),editor?.reload()]));
 return <View style={stack}>
  {editor&&identity&&<PulseSettingsView key={JSON.stringify(identity)} identity={identity} dark={dark} editor={editor}/>}
  <AppearanceSetting showReadyRefresh={showReadyRefresh} dark={dark} controller={controller} display={display} expanded={editing==='appearance'} toggle={()=>toggle('appearance')}/>
  <LanguagePicker dark={dark}/>
  <ReportingSetting dark={dark} reporting={state.data} toggle={()=>toggle('reporting')}/>
  <ReportingForm {...props} expanded={editing==='reporting'}/>
  <Status dark={dark} state={state} label={translateUi("currency and dates")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadReporting(true);}}/>
  <DevicePreferenceChoices dark={dark} controller={controller} display={display}/>
 </View>;
}
