import {useEffect,useRef,useState} from 'react';
import {guideCopy} from '../../shared/budget-guidance-copy';
import {readGuide,type Guide,type GuideSource} from '../../shared/budget-guidance';
import {canAsk,categoryProgress,type BudgetContext} from '../../shared/budget-pulse';
import {useWebLanguage} from '../i18n/web-language';

type Props={context:BudgetContext;row:Parameters<typeof categoryProgress>[0];source:GuideSource};

function Scenarios({guide,selected,choose}:{guide:Guide;selected?:string;choose(value?:string):void}){
  const copy=guideCopy(useWebLanguage().language);
  const trigger=useRef<HTMLButtonElement>(null);
  const {choices,currency,scenario}=guide;
  const pending=selected!==scenario?.chosen.key;
  function discard(){
    trigger.current?.focus();
    choose(undefined);
  }
  if(!choices.length)return null;
  return <div>
    <h3>{copy.text('what')}</h3>
    {choices.map(item=><button type="button" key={item.key} ref={selected===item.key?trigger:undefined} className="budget-ask" aria-pressed={item.key===selected}
      onClick={()=>choose(item.key)}>{copy.option(item,currency)}</button>)}
    {pending?<p role="status">{copy.text('checking')}</p>:scenario&&<div className="budget-scenario">
      <strong role="status">{copy.text('left')} · {copy.money(scenario.after,currency)}</strong>
      <p>{copy.text('unchanged')}</p>
      <button type="button" className="budget-ask" onClick={discard}>{copy.text('discard')}</button>
    </div>}
  </div>;
}

function Numbers({context,row,source}:Props){
  const copy=guideCopy(useWebLanguage().language);
  const [selected,choose]=useState<string>(),[guide,setGuide]=useState<Guide|null>();
  useEffect(()=>{
    let active=true;
    void readGuide(context,row,source,selected).catch(()=>null).then(value=>{if(active)setGuide(value);});
    return ()=>{active=false;};
  },[context.view,context.period,row,selected]);
  if(guide===null)return <p role="alert">{copy.text('changed')}</p>;
  if(!guide)return <p role="status">{copy.text('checking')}</p>;
  const [heading,...months]=copy.history(guide);
  return <div className="budget-guide">
    <div>{copy.facts(guide).map((line,i)=><p key={i}>{line}</p>)}</div>
    <Scenarios guide={guide} selected={selected} choose={choose}/>
    {months.length?<details className="budget-history">
      <summary>{heading}</summary>
      {months.map((line,i)=><p key={i}>{line}</p>)}
    </details>:<p>{heading}</p>}
  </div>;
}

function useDisclosure(){
  const [expanded,show]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!expanded)return;
    const details=trigger.current?.closest('details');
    const close=()=>{if(!details?.open)show(false);};
    details?.addEventListener('toggle',close);
    return ()=>details?.removeEventListener('toggle',close);
  },[expanded]);
  return {expanded,show,trigger};
}

export function BudgetGuide(props:Props){
  const {context,row}=props;
  const {text}=guideCopy(useWebLanguage().language);
  const {expanded,show,trigger}=useDisclosure();
  const progress=categoryProgress(row);
  if(context.view.summary.month!==context.view.currentMonth)return null;
  if(progress.remaining===null)return <p>{text('fx')}</p>;
  if(!progress.planned||progress.planned<0)return <p>{text('goal')}</p>;
  return <>
    <button type="button" ref={trigger} className="budget-ask" aria-expanded={expanded} disabled={!canAsk(context)} onClick={()=>show(!expanded)}>{text('check')}</button>
    {expanded&&canAsk(context)&&<Numbers {...props}/>}
  </>;
}
