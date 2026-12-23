import {useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight} from 'lucide-react';
import type {AskDiscoveries} from '../../shared/ask-discovery-session';
import type {DiscoveryResult} from '../../shared/ask-discovery';
import {discoveryCopy,discoveryModes} from '../../shared/i18n/discovery';
import {useWebLanguage} from '../i18n/web-language';
import {askCopy} from '../../shared/i18n/ask';
import {CategoryTile} from './CategoryIcon';

type Props={model:AskDiscoveries};
const useCopy=()=>discoveryCopy(useWebLanguage().language);

function Evidence({result}:{result:DiscoveryResult}){
  const {label,more}=useCopy();
  const {signed}=askCopy(useWebLanguage().language);
  const [count,setCount]=useState(6);
  return <details className="discovery-rows">
    <summary>{label('evidence')} · {result.rows.length}</summary>
    {result.rows.slice(0,count).map(item=><div className="ask-payment" key={item.id}>
      <CategoryTile category={{name:item.category}}/>
      <span>{item.merchant}<small>{item.date} · {item.category}</small></span>
      <strong data-amount={item.id}>
        {signed(-item.spendingMinorUnits,item.currency)}
        {item.currency!==result.currency&&<small>{signed(-item.convertedMinorUnits!,result.currency)}</small>}
      </strong>
    </div>)}
    {result.rows.length>count&&<button type="button" onClick={()=>setCount(count+20)}>{more}</button>}
  </details>;
}

function Answer({model,result,onSave}:Props&{result:DiscoveryResult;onSave():void}){
  const {details,label,until}=useCopy();
  const {headline,totals,baseline}=details(result);
  return <>
    {model.updated&&<small>{label('updated')}</small>}
    <h3>{headline}</h3>
    <div className="discovery-totals">{totals.map(value=><strong key={value}>{value}</strong>)}</div>
    {baseline&&<p>{baseline}</p>}
    <Evidence result={result}/>
    {!model.saved&&<><small>{until(model.expiresAt)}</small>
      <button type="button" disabled={model.busy} onClick={onSave}>{label('save')}</button></>}
  </>;
}

// The small bars stand for two amounts beside one.
export function InviteCard({title,note,disabled,onClick}:{title:string;note:string;disabled?:boolean;onClick():void}){
  return <button type="button" className="ask-invite" disabled={disabled} onClick={onClick}>
    <span className="ask-invite-art" aria-hidden="true"><i/><i/><i/></span><span>{title}<small>{note}</small></span><ArrowUpRight aria-hidden="true" size={18}/>
  </button>;
}

export function DiscoveryChoices({model}:Props){
  const {label,text}=useCopy();
  const menu=useRef<HTMLDetailsElement>(null);
  return <details className="discovery-choices" ref={menu}>
    <summary>{text('discoveries')} · {text(model.mode)}</summary>
    <p>{label('help')}</p>
    <div>{discoveryModes.map(mode=><button type="button" key={mode} aria-pressed={mode===model.mode} disabled={model.busy}
      onClick={()=>{
        menu.current!.open=false;
        menu.current!.querySelector('summary')!.focus();
        void model.choose(mode);
      }}>{text(mode)}</button>)}</div>
  </details>;
}

function Saved({model,onForget,focus}:Props&{onForget():void;focus:boolean}){
  const {label,text,expires}=useCopy();
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if(focus)ref.current?.focus();},[focus]);
  return <div ref={ref} tabIndex={-1} className="discovery-controls discovery-saved">
    <span>{label('savedQuestion')}<small>{expires(model.saved!.expiresAt)}</small></span>
    <button type="button" disabled={model.busy} onClick={onForget}>{text('forget')}</button>
  </div>;
}

function DiscoveryResultCard({model,result,focus,onSave}:{model:AskDiscoveries;result:DiscoveryResult;focus():void;onSave():void}){
  const {label}=useCopy();
  const {t}=askCopy(useWebLanguage().language);
  const showInvite=!model.updated&&model.mode==='question';
  return <div className="discovery-result">
    {showInvite&&!model.revealed&&<InviteCard title={label('invite')} note={t('puzzleNote')} onClick={()=>model.reveal()}/>}
    {model.revealed&&<Answer model={model} result={result} onSave={onSave}/>}
    <div className="discovery-controls">
      <button type="button" disabled={model.busy} onClick={()=>{model.dismiss();focus();}}>{label('dismiss')}</button>
      {!model.saved&&<button type="button" disabled={model.busy} onClick={()=>{void model.choose('fewer');focus();}}>{label('less')}</button>}
    </div>
  </div>;
}

export function AskDiscovery({model}:{model?:AskDiscoveries}){
  const {status}=useCopy();
  const menu=useRef<HTMLDivElement>(null);
  const [saving,setSaving]=useState(false);
  if(!model||![model.result,model.saved,model.status].some(Boolean))return null;
  const {result,saved}=model;
  const focus=()=>menu.current?.focus();
  return <div className="ask-discovery" ref={menu} tabIndex={-1}>
    {result&&<DiscoveryResultCard model={model} result={result} focus={focus} onSave={()=>{setSaving(true);void model.save();}}/>}
    {saved&&<Saved model={model} focus={saving} onForget={()=>{void model.forget();focus();}}/>}
    <small role="status" className={model.status==='saved'?'shell-sr':undefined}>{status(model)}</small>
  </div>;
}
