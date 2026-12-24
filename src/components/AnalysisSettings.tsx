import {useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {useWebLanguage} from '../i18n/web-language';
import {PulseSheet} from './PulseControls';

export type Provider='openai'|'anthropic'|'deepseek';
export type Config={provider:Provider;endpoint:string;model:string;revision:string;sharingConfirmed:boolean;detailsAllowed?:boolean};
const endpoints:Record<Provider,string>={openai:'https://api.openai.com/v1/chat/completions',anthropic:'https://api.anthropic.com/v1/messages',deepseek:'https://api.deepseek.com/chat/completions'};
const providers=[['openai','OpenAI'],['anthropic','Anthropic'],['deepseek','DeepSeek']] as const;

type SettingsProps={
  provider:Provider;setProvider(provider:Provider):void;
  configurations:Config[];busy:boolean;
  onSave(input:{provider:Provider;endpoint:string;credential:string;model:string},clear:()=>void):void;
  onRemove(provider:Provider):void;
};

export function AnalysisSettings({provider,setProvider,configurations,busy,onSave,onRemove}:SettingsProps) {
  const {t}=useWebLanguage();
  const endpoint=endpoints[provider];
  const [open,setOpen]=useState(false);
  const [model,setModel]=useState(''),[credential,setCredential]=useState('');
  const save=()=>onSave({provider,endpoint,model,credential},()=>setCredential(current=>current===credential?'':current));
  return <>
    <button type="button" className="analysis-settings-trigger" aria-haspopup="dialog" aria-label={t("Show provider and privacy settings")} onClick={()=>setOpen(true)}>
      {t("Provider setup and privacy")}<ChevronRight size={20} aria-hidden="true"/>
    </button>
    {open&&<PulseSheet label={t("Provider and privacy settings")} onClose={()=>setOpen(false)}>
      <div className="budget-form">
        <label>{t("Provider")}<select value={provider} onChange={e=>{setProvider(e.target.value as Provider);setModel('');setCredential('');}}>{providers.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        <p style={{overflowWrap:'anywhere'}}>{t("Official endpoint:")} {endpoint}</p><label>{t("Model")}<input value={model} onChange={e=>setModel(e.target.value)}/></label><label>{t("API key")}<input type="password" value={credential} onChange={e=>setCredential(e.target.value)} autoComplete="off"/></label><button type="button" disabled={busy||!credential||!model} onClick={save}>{t("Save or replace key")}</button>
        {configurations.map(item=><div className="budget-balance" key={item.provider}><span>{item.provider} · {item.model}</span><button type="button" disabled={busy} onClick={()=>onRemove(item.provider)}>{t("Remove key")}</button></div>)}
      </div>
    </PulseSheet>}
  </>;
}
