import {useLayoutEffect,useReducer,useState} from 'react';
import {describePurchase,type Purchase,type PurchaseOwner} from '../../shared/purchase-description';
import {PurchaseReview,proposalText} from '../../shared/purchase-review';
import {purchaseCopy} from '../../shared/i18n/purchase';
import type {EntryHistory} from '../../shared/manual-draft';
import {useWebLanguage} from '../i18n/web-language';
import type {LedgerApi} from '../domain/api';
import type {Category} from '../domain/category-tree';

type Props={api:LedgerApi;categories:Category[];currentCategory:string;owner:PurchaseOwner|null;timeZone?:string;history:EntryHistory[];accountId:string;account:string;
  onUse(value:Purchase):void;onClose():void};

function MerchantReview({review,fragment}:{review:PurchaseReview;fragment:string}){
  const copy=purchaseCopy(useWebLanguage().language);
  const plan=review.preview?.plan;
  if(review.busy)return <button type="button" className="text-button" onClick={()=>review.stop()}>{copy('stop')}</button>;
  return <>
    {plan&&<div><strong>{plan.endpoint} · {plan.model}</strong><p>{plan.prompt}</p><p>{copy('cost')}</p></div>}
    <button type="button" className="quiet-button" onClick={()=>void review.request(fragment)}>{copy(plan?'send':'preview')}</button>
  </>;
}

export function PurchaseDescription({api,categories,currentCategory,owner,timeZone,accountId,account,history,onUse,onClose}:Props){
  const {t,language}=useWebLanguage(),copy=purchaseCopy(language);
  const [,render]=useReducer(count=>count+1,0);
  const [review]=useState(()=>new PurchaseReview((body,signal)=>api('/api/analysis/pulse',{signal,method:'POST',body:JSON.stringify(body)}),render,owner));
  useLayoutEffect(()=>()=>review.dispose(),[review]);
  const scope={accountId,currentCategory,timeZone,categories,history};
  const proposal=review.text?describePurchase(review.text,scope,review.merchant):{};
  const {draft,fragment}=proposal;
  const text=proposalText(proposal,copy,account);
  return <div className="purchase-description" onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}
  }}>
    <label>{copy('label')}<input autoFocus maxLength={140} value={review.text} placeholder={copy('example')}
      onChange={event=>review.edit(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}}/></label>
    <span role="status">{draft?t('Expense')+' · '+text:text}</span>
    {review.issue&&<span role="alert">{copy(review.issue)}</span>}
    {fragment&&(owner?<MerchantReview {...{review,fragment}}/>:<span>{copy('unavailable')}</span>)}
    <div className="manual-actions">
      {draft&&<button type="button" className="primary-button" onClick={()=>onUse(draft)}>{copy('use')}</button>}
      <button type="button" className="quiet-button" onClick={onClose}>{t('Cancel')}</button>
    </div>
  </div>;
}
