import React,{useEffect,useRef,useState} from 'react';
import {Alert,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {AnalysisInput,type AnalysisConfiguration} from './AnalysisSettingsView';
import {createAiConsentStore,aiConsentMessage} from '../../../../shared/ai-consent';
import {ensureAiConsent} from '../../../../shared/ai-consent-ui';
import {mobilePulsePreferences} from '../pulse/preferences';
import NativeAnalysis from '../../native/specs/NativeAnalysis';

type Pair={alias:string;canonical:string};
type Change=(Pair & {source:'ai'|'user'}) | (Pair & {remove:true});
type Props={
  dark:boolean;
  configuration:AnalysisConfiguration;
  call<T>(action:string,body:unknown):Promise<T>;
  onChanged():void;
};

export function MerchantAlignment(props:Props){
  const {t}=useMobileLanguage();
  const [open,setOpen]=useState(false);
  const {remember}=useAccessibilityReturnFocus(open);
  return <>
    <Action dark={props.dark} label={t('Group merchant names')} variant="disclosure" expanded={open}
      onActivate={remember} onPress={()=>setOpen(true)}/>
    {open?<GroupingSheet key={props.configuration.revision} {...props} close={()=>setOpen(false)}/>:null}
  </>;
}

function useGroupings({call,configuration,onChanged}:Props){
  const localeState=useMobileLanguage(),{t,language}=localeState;
  const [aliases,setAliases]=useState<Pair[]|null>(null);
  const [suggestions,setSuggestions]=useState<Pair[]|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const current=useRef(0),pending=useRef(false);
  async function request<T>(action:string,body:unknown,accept:(result:T)=>void){
    if(pending.current)return;
    const id=++current.current;
    pending.current=true;
    setBusy(true);
    setError('');
    try{
      const response=await call<T>(action,body);
      if(id===current.current)accept(response);
    }catch{
      if(id===current.current)setError(action==='merchant_update'?t('Check the names and try again.'):t('Merchant names unavailable. Try again.'));
    }finally{
      if(id===current.current){pending.current=false;setBusy(false);}
    }
  }
  const load=()=>request<{aliases:Pair[]}>('merchants',{},data=>setAliases(data.aliases));
  useEffect(()=>{
    void load();
    return ()=>{current.current++;pending.current=false;};
  },[call]);
  const suggest=async()=>{
    const allowed=await ensureAiConsent(createAiConsentStore(mobilePulsePreferences(NativeAnalysis)),{provider:configuration.provider,revision:configuration.revision},question=>new Promise<boolean>(resolve=>Alert.alert(question.title,question.message,[{text:question.cancel,style:'cancel',onPress:()=>resolve(false)},{text:question.allow,onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)})),{title:t('Allow AI?'),message:aiConsentMessage(configuration.provider,language),allow:t('Allow'),cancel:t('Cancel')}).catch(()=>false);
    if(!allowed)return;
    await request<{suggestions:Pair[]}>('merchant_suggest',{
      provider:configuration.provider,configurationRevision:configuration.revision,confirmed:true,consentMode:'provider',
    },data=>setSuggestions(data.suggestions));
  };
  const change=(update:Change)=>request<{aliases:Pair[]}>('merchant_update',update,data=>{
    setAliases(data.aliases);
    setSuggestions(rows=>rows?.filter(item=>item.alias!==update.alias)??null);
    onChanged();
  });
  return {aliases,suggestions,error,busy,load,suggest,change};
}
type Groups=ReturnType<typeof useGroupings>;

function ManualGroup({dark,busy,change}:{dark:boolean}&Pick<Groups,'busy'|'change'>){
  const {t}=useMobileLanguage();
  const [open,setOpen]=useState(false);
  const [alias,setAlias]=useState(''),[canonical,setCanonical]=useState('');
  const valid=alias.trim()&&canonical.trim()&&alias.trim().toLowerCase()!==canonical.trim().toLowerCase();
  return <>
    <Action dark={dark} label={t('Group manually')} variant="disclosure" expanded={open} onPress={()=>setOpen(!open)}/>
    {open?<View style={{gap:10}}>
      <AnalysisInput dark={dark} label={t('Original merchant name')} value={alias} onChange={setAlias}/>
      <AnalysisInput dark={dark} label={t('Name in analysis')} value={canonical} onChange={setCanonical}/>
      <Action dark={dark} label={t('Save grouping')} disabled={busy||!valid}
        onPress={()=>void change({alias:alias.trim(),canonical:canonical.trim(),source:'user'})}/>
    </View>:null}
  </>;
}

function GroupRows({dark,rows,approved,busy,change}:{dark:boolean;rows:Pair[];approved:boolean}&Pick<Groups,'busy'|'change'>){
  const {t}=useMobileLanguage();
  if(!rows.length)return approved?null:<Copy dark={dark}>{t('No matching names found.')}</Copy>;
  return <>
    <Copy dark={dark} muted>{approved?t('Saved groupings'):t('Suggested groupings')}</Copy>
    {rows.map(({alias,canonical})=><View key={alias} style={{gap:8}}>
      <Copy dark={dark}>{alias} → {canonical}</Copy>
      <Action dark={dark} disabled={busy} label={approved?t('Undo grouping for {name}',{name:alias}):t('Group as {name}',{name:canonical})}
        onPress={()=>void change(approved?{alias,canonical,remove:true}:{alias,canonical,source:'ai'})}/>
    </View>)}
  </>;
}

function GroupingSheet(props:Props&{close():void}){
  const {dark,configuration,close}=props;
  const {t}=useMobileLanguage();
  const {aliases,suggestions,busy,error,suggest,load,change}=useGroupings(props);
  const actions={dark,busy,change};
  return <DetailModal dark={dark} title={t('Group merchant names')} onClose={close} compactClose>
    <Copy dark={dark}>{t('Analysis combines payments under one name. Original transactions stay unchanged.')}</Copy>
    {error?<View accessibilityRole="alert"><Copy dark={dark} error>{error}</Copy></View>:null}
    {busy?<View accessibilityLiveRegion="polite"><Copy dark={dark} muted>{t('Loading')}</Copy></View>:null}
    {aliases?<>
      <Copy dark={dark} muted>{t('Send merchant names from this ledger to {provider} to find matches. You choose which to group.',{provider:configuration.provider})}</Copy>
      <Action dark={dark} label={t('Find matches with AI')} variant="primary" disabled={busy} onPress={()=>void suggest()}/>
      {suggestions?<GroupRows {...actions} rows={suggestions} approved={false}/>:null}
      <GroupRows {...actions} rows={aliases} approved/>
      <ManualGroup {...actions} key={JSON.stringify(aliases)}/>
    </>:error?<Action dark={dark} label={t('Retry')} onPress={()=>void load()}/>:null}
  </DetailModal>;
}
