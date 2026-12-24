import React,{useLayoutEffect,useReducer,useState} from 'react';
import {Alert,TextInput,View} from 'react-native';
import {describePurchase,type Purchase,type PurchaseOwner} from '../../../../shared/purchase-description';
import {PurchaseReview,proposalText} from '../../../../shared/purchase-review';
import {purchaseCopy} from '../../../../shared/i18n/purchase';
import type {PulseRequest} from '../../../../shared/pulse-operations';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy} from './FinanceViews';
import type {Category} from './categoryServices';
import {createAiConsentStore,aiConsentMessage} from '../../../../shared/ai-consent';
import {mobilePulsePreferences} from '../pulse/preferences';
import {openAiRevision} from '../../../../shared/ai-consent-ui';
import type {Snapshot,Transaction} from './contracts';

/** The current OpenAI configuration revision for the one-time consent. */
async function openAiConfigurationRevision(){
  const {default:analysis}=await import('../../native/specs/NativeAnalysis');
  const settings=JSON.parse(await analysis.execute('settings','{}')) as {configurations:{provider:string;revision:string}[]};
  return openAiRevision(settings.configurations);
}

type Props={dark:boolean;currentCategory:string;owner?:PurchaseOwner|null;timeZone?:string;account?:Snapshot['accounts'][number];
  categories:Category[];history?:Transaction[];onUse(value:Purchase):void};

async function send(body:PulseRequest,signal:AbortSignal){
  const {default:analysis}=await import('../../native/specs/NativeAnalysis');
  if(signal.aborted)throw Error();
  return JSON.parse(await analysis.executePulse(JSON.stringify(body)));
}

function MerchantReview({review,fragment,dark}:{review:PurchaseReview;fragment:string;dark:boolean}){
  const copy=purchaseCopy(useMobileLanguage().language);
  if(review.busy)return <Action dark={dark} label={copy('stop')} onPress={()=>review.stop()}/>;
  return <Action dark={dark} label={copy('send')} onPress={()=>void review.request(fragment)}/>;
}

function accountDetails(account:Props['account']){
  return {accountId:account?.id??'',label:[account?.institution,account?.displayName].filter(Boolean).join(' · ')};
}

export function PurchaseDescription({dark,currentCategory,owner,timeZone,account,categories,history=[],onUse}:Props){
  const {t,language}=useMobileLanguage(),copy=purchaseCopy(language),colors=palette(dark);
  const [,render]=useReducer(count=>count+1,0);
  const [review]=useState(()=>{const preferences=mobilePulsePreferences({executePulse:async(body:string)=>JSON.stringify(await send(JSON.parse(body) as never,new AbortController().signal))});return new PurchaseReview(send,render,owner,{
    store:createAiConsentStore(preferences),
    read:()=>preferences.read(),
    revision:openAiConfigurationRevision,
    prompt:question=>new Promise<boolean>(resolve=>Alert.alert(question.title,question.message,[{text:question.cancel,style:'cancel',onPress:()=>resolve(false)},{text:question.allow,onPress:()=>resolve(true)}],{cancelable:true,onDismiss:()=>resolve(false)})),
    labels:{title:t('Allow AI?'),message:aiConsentMessage('openai',language),allow:t('Allow'),cancel:t('Cancel')},
  });});
  useLayoutEffect(()=>()=>review.dispose(),[review]);
  const {accountId,label}=accountDetails(account);
  const scope={currentCategory,timeZone,accountId,categories,history};
  const proposal=review.text?describePurchase(review.text,scope,review.merchant):{};
  const {draft,fragment}=proposal;
  const text=proposalText(proposal,copy,label);
  return <>
    <Copy dark={dark}>{copy('label')}</Copy>
    <TextInput accessibilityLabel={copy('label')} autoFocus multiline maxLength={140} value={review.text}
      placeholder={copy('example')} placeholderTextColor={colors.muted} onChangeText={value=>review.edit(value)}
      style={{...pulseText.body,minHeight:72,color:colors.text,borderColor:colors.inputBorder,borderBottomWidth:1}}/>
    <View accessibilityLiveRegion="polite">
      {!!text&&<Copy dark={dark}>{draft?t('Expense')+' · '+text:text}</Copy>}
    </View>
    {review.issue&&<Copy error dark={dark}>{copy(review.issue)}</Copy>}
    {fragment&&(owner?<MerchantReview {...{review,fragment,dark}}/>:<Copy dark={dark}>{copy('unavailable')}</Copy>)}
    {draft&&<Action variant="primary" dark={dark} label={copy('use')} onPress={()=>onUse(draft)}/>}
  </>;
}
