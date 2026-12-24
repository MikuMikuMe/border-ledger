import {useEffect,useMemo,useReducer,useRef} from 'react';
import type {MovedPayment} from '../../shared/chart-comparison';
import {OneCategoryPrompt} from '../../shared/one-category';
import {oneCategoryView} from '../../shared/i18n/one-category';
import type {LedgerApi} from '../domain/api';
import {useWebLanguage} from '../i18n/web-language';

/** One payment filed under two categories: the owner picks one here, without leaving the comparison. */
export function OneCategory({api,moved,onChanged}:{api:LedgerApi;moved:readonly MovedPayment[];onChanged():Promise<void>}){
  const {language}=useWebLanguage();
  const [,render]=useReducer(n=>n+1,0);
  const card=useRef<HTMLElement>(null);
  const prompt=useMemo(()=>new OneCategoryPrompt((request,signal)=>api('/api/analysis/pulse',{
    method:'POST',body:JSON.stringify(request),signal,
  }),render),[api]);
  useEffect(()=>()=>prompt.dispose(),[prompt]);
  useEffect(()=>{void prompt.find(moved);},[prompt,moved]);
  const view=oneCategoryView(prompt,language,onChanged);
  // The pressed button is gone after an answer, so the card keeps the keyboard's place.
  const act=(run:()=>Promise<void>)=>()=>{card.current?.focus();void run();};
  if(!view)return null;
  return <section ref={card} tabIndex={-1} className="one-category" aria-label={view.title} aria-busy={view.busy}>
    {view.saved&&<div className="one-category-saved"><span role="status">{view.saved}</span>
      <button type="button" disabled={view.busy} onClick={act(view.undo.run)}>{view.undo.label}</button></div>}
    {view.question&&<>
      <strong>{view.title}</strong>
      <p>{view.question.text}</p>
      {view.question.all&&<small>{view.question.all}</small>}
      <div className="one-category-choices">{view.question.options.map(option=>
        <button type="button" key={option.label} disabled={view.busy} onClick={act(option.run)}>{option.label}</button>)}</div>
    </>}
    {view.failure&&<p role="alert">{view.failure}</p>}
  </section>;
}
