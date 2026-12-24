import {modeChange,puzzlesOn} from '../../shared/ask-discovery-session';
import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {ChevronDown,ChevronRight,ShieldCheck} from 'lucide-react';
import {settingsCopy} from '../../shared/i18n/pulse-settings';
import {alternatives,consentChange,defaultScreens,providerNames,SettingsEditor,type SettingsIdentity} from '../../shared/pulse-settings-editor';
import type {PulseMemory,PulseSettings} from '../../shared/pulse-preferences';
import {aiAllowed} from '../../shared/ai-consent';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';
import {webPulsePreferences} from '../pulse-preferences';
import {PulseSheet} from './PulseControls';
import './pulse-controls.css';
import './pulse-preferences.css';

const useCopy=()=>settingsCopy(useWebLanguage().language);
type EditorProps={editor:SettingsEditor};

function MemoryRow({editor,item}:EditorProps&{item:PulseMemory}){
  const {text,valueLabel,details}=useCopy();
  const [why,setWhy]=useState(false);
  const [draft,setDraft]=useState<typeof item.value>();
  const close=()=>setDraft(undefined);
  return <li>
    <div className="preference-line">
      <strong>{valueLabel(item.value)}</strong>
      <div className="preference-actions">
        <button type="button" aria-expanded={why} onClick={()=>setWhy(!why)}>{text('why')}</button>
        <button type="button" disabled={editor.busy} onClick={()=>setDraft(item.value)}>{text('edit')}</button>
        <button type="button" aria-disabled={editor.busy} onClick={()=>void editor.change({itemId:item.itemId})}>{text('forget')}</button>
      </div>
    </div>
    {why&&<div className="memory-source">{details(item).map(line=><p key={line}>{line}</p>)}</div>}
    {draft&&<PulseSheet label={text('edit')} onClose={close}>
      <p>{text('scope')}</p>
      {alternatives(item.value).map(value=><label className="preference-option" key={valueLabel(value)}>
        <input type="radio" name="preference" checked={valueLabel(value)===valueLabel(draft)} onChange={()=>setDraft(value)}/>
        {valueLabel(value)}
      </label>)}
      <p>{details(item)[3]}</p>
      <button type="button" className="primary-button" disabled={valueLabel(draft)===valueLabel(item.value)}
        onClick={()=>{void editor.edit(item,draft);close();}}>{text('save')}</button>
      <button type="button" className="text-button" onClick={close}>{text('cancel')}</button>
    </PulseSheet>}
  </li>;
}

function Privacy({editor,profile,onAnalysis}:EditorProps&{profile:PulseSettings;onAnalysis():void}){
  const {text}=useCopy();
  const {t}=useWebLanguage();
  const {configurations}=editor.snapshot();
  return <div className="preference-privacy">
    <h3>{text('memory')}</h3>
    {profile.memory.length?<ul>{profile.memory.map(item=><MemoryRow key={item.itemId} item={item} editor={editor}/>)}</ul>:
      <p>{text('empty')}</p>}
    <p>{text('learning')}</p>
    <div className="preference-actions">
      <button type="button" aria-disabled={editor.busy} onClick={()=>void editor.change({learningPaused:!profile.learningPaused})}>
        {text(profile.learningPaused?'resume':'pause')}
      </button>
      <button type="button" aria-disabled={editor.busy} onClick={()=>void editor.change({clearAll:true})}>{text('clear')}</button>
    </div>
    <h3>{text('sharing')}</h3>
    {configurations?.map(config=><label key={config.provider} className="preference-switch">
      <span><strong>{providerNames[config.provider]}</strong><small>{config.model}</small></span>
      <input type="checkbox" role="switch" className="pulse-switch" aria-disabled={editor.busy} checked={aiAllowed(profile,config)}
        onChange={event=>void editor.change(consentChange(config,event.target.checked))}/>
    </label>)}
    <p>{text('setup')}</p>
    <div className="preference-actions">
      <button type="button" onClick={onAnalysis}>{t('AI analysis')}</button>
      {!configurations&&<button type="button" onClick={editor.reload}>{text('retry')}</button>}
    </div>
  </div>;
}

function PuzzleSwitch({editor,profile}:EditorProps&{profile:PulseSettings}){
  const {text}=useCopy();
  return <div className="preference-puzzles">
    <h2>{text('ask')}</h2>
    <label><span><strong>{text('puzzles')}</strong><small>{text('puzzlesHelp')}</small></span>
      <input type="checkbox" role="switch" className="pulse-switch" checked={puzzlesOn(profile)} aria-disabled={editor.busy}
        onChange={event=>void editor.change(modeChange(profile,event.target.checked?'question':'off'))}/></label>
  </div>;
}

function PreferenceStatus({editor,phase}:EditorProps&{phase:ReturnType<SettingsEditor['snapshot']>['phase']}){
  const {text}=useCopy();
  return <div className="preference-status" role="status"><span>{text(phase)}</span>
    {(phase==='failed'||phase==='unavailable')&&<button type="button" className="text-button" onClick={editor.reload}>{text('retry')}</button>}
  </div>;
}

function ReviewSheet({editor,prompt}:EditorProps&{prompt:ReturnType<ReturnType<typeof useCopy>['review']>}){
  const {text}=useCopy();
  if(!prompt)return null;
  return <PulseSheet label={prompt.title} onClose={editor.cancel}>
    {prompt.lines.map(line=><p key={line}>{line}</p>)}
    <button type="button" className="primary-button" onClick={editor.confirm}>{prompt.confirm}</button>
    <button type="button" className="text-button" onClick={editor.cancel}>{text('cancel')}</button>
  </PulseSheet>;
}

function useReloadOnReturn(editor:SettingsEditor){
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==='visible')void editor.reload();};
    window.addEventListener('online',refresh);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      window.removeEventListener('online',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[editor]);
}

type Props={api:LedgerApi;identity:SettingsIdentity;onAnalysis():void};
export function PulsePreferences({api,identity,onAnalysis}:Props){
  const {text,review}=useCopy();
  const {t}=useWebLanguage();
  const [expanded,setExpanded]=useState(false),[choosing,choose]=useState(false);
  const editor=useMemo(()=>new SettingsEditor(identity,()=>webPulsePreferences(api),()=>api('/api/analysis')),
    [api,identity.userId,identity.ledgerId]);
  const state=useSyncExternalStore(editor.subscribe,editor.snapshot,editor.snapshot);
  const {phase,profile}=state;
  const prompt=review(state);
  useReloadOnReturn(editor);
  return <section className="pulse-preferences" aria-label={text('defaultScreen')}>
    <div className="preference-line">
      {profile?<h2><button type="button" className="preference-row" aria-expanded={choosing} onClick={()=>choose(!choosing)}>
        <span>{text('defaultScreen')}</span><span>{text(profile.defaultScreen)}</span><ChevronDown size={20} aria-hidden/>
      </button></h2>:<h2>{text('defaultScreen')}</h2>}
      {choosing&&<p>{text('scope')}</p>}
      {profile&&choosing&&<div className="preference-modes" role="radiogroup" aria-label={text('defaultScreen')}>
        {defaultScreens.map(defaultScreen=><label className="preference-option" key={defaultScreen}>
          <input type="radio" name="defaultScreen" checked={profile.defaultScreen===defaultScreen}
            aria-disabled={editor.busy} onChange={()=>void editor.change({defaultScreen})}/>
          {text(defaultScreen)}
        </label>)}
      </div>}
    </div>
    <PreferenceStatus editor={editor} phase={phase}/>
    {profile&&<button type="button" className="privacy-trigger" aria-haspopup="dialog" aria-label={t('Show provider and privacy settings')} onClick={()=>setExpanded(true)}>
      <ShieldCheck size={22} aria-hidden/>{text('privacy')}<ChevronRight size={20} aria-hidden/>
    </button>}
    {profile&&expanded&&<PulseSheet label={text('privacy')} onClose={()=>setExpanded(false)}>
      <Privacy editor={editor} profile={profile} onAnalysis={onAnalysis}/>
    </PulseSheet>}
    {profile&&<PuzzleSwitch editor={editor} profile={profile}/>}
    <ReviewSheet editor={editor} prompt={prompt}/>
  </section>;
}
