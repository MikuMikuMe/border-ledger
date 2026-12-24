import {pulseText} from '../../components/ui/typography';
import {alertImpact,reviewCopy} from '../../../../shared/i18n/pulse-review';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {systemMessage} from '../../i18n/system-message';
import {CandidateEvidence,DecisionActions} from './ReviewDecision';
import {StyleSheet,Text,TextInput,View} from 'react-native';
import {Action,confirmDiscardChanges,Copy,DetailModal,LedgerRow,MutationStatus,Status} from '../finance/FinanceViews';
import {palette} from '../../components/ui/palette';
import {dayLabel,usable,type LoadState} from '../finance/model';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import type {MutationState} from '../finance/contracts';
import type {Alert,ReviewPage} from './contracts';
import type {ReviewDecision} from './DetailsController';
import {ReviewTechnicalDetails,money} from './ReviewTechnicalDetails';
import {ReducedMotionContext} from '../auth/presentationPolicy';
import {ArrivalAnnouncement,ArrivalRow,useArrivalRows} from '../finance/Arrivals';
import {newAlertsAnnouncement} from '../../../../shared/arrivals';
export {AccountsView} from './AccountsView';
type Theme={dark:boolean};
type Base=Theme&{mutation:MutationState;onRetry():void;onLoadMore():void};
type Draft={category:string;note:string};
const isMutationDisabled=(state:LoadState<unknown>,mutation:MutationState)=>!usable(state)||mutation.blocked||mutation.status==='revision_conflict';
const reviewReasons=new Map([
  ['possible_duplicate','Possible duplicate purchase'],
  ['unresolved_instrument','Account could not be identified'],
  ['unresolved_time','Transaction date could not be verified'],
  ['unresolved_money','Transaction amount could not be verified'],
  ['awaiting_bank_credit','Waiting for the bank credit'],
  ['confirmed_elsewhere','Already confirmed in the ledger'],
  ['cancelled','Transaction canceled'],
]);
const reviewStates=new Map([['provisional','Pending confirmation'],['non_spending','Not counted as spending'],['voided','Voided'],['superseded','Replaced by newer activity']]);

function formatReviewReason(alert:Alert,t:ReturnType<typeof useMobileLanguage>['t']){
  const reasons=alert.reasonCodes.map(code=>systemMessage(t,reviewReasons.get(code.toLowerCase())??'Check the alert details'));
  return [...new Set(reasons)].join(' · ')||systemMessage(t,reviewStates.get(alert.state)??'Check the alert details');
}

function reviewContext(alert:Alert,t:ReturnType<typeof useMobileLanguage>['t'],locale:string) {
  const source=alert.sourceEvidence?.merchant?.trim()||t('Bank alert');
  const amount=alert.affectedMoney??alert.countedMoney??alert.sourceEvidence?.eventMoney??null;
  return {source,amount:amount?money(amount,locale):t('unavailable'),date:alert.reportingDate?dayLabel(alert.reportingDate,locale):t('Date unavailable'),reason:formatReviewReason(alert,t)};
}

export {RecurringDetailView} from './RecurringDetailView';

function reviewOrder(all:Alert[],origin:{id:string;index:number}){
  const pending=all.filter(item=>item.state==='needs_review');
  const items=[...pending,...all.filter(item=>item.state!=='needs_review')];
  const existing=items.findIndex(item=>item.eventId===origin.id);
  const returnIndex=existing<0?Math.min(origin.index,items.length-1):existing;
  return {items,pending,returnIndex};
}

function ReviewCount({dark,page,count}:Theme&{page:ReviewPage|null;count:number}){
  const {language}=useMobileLanguage();
  if(!page)return null;
  return <Copy dark={dark} heading>{reviewCopy(language,'urgent')} · {count}{page.nextCursor?'+':''}</Copy>;
}

function ReviewItem({dark,alert,showHistory,focusRef,onPress}:{dark:boolean;alert:Alert;showHistory:boolean;focusRef?:React.RefObject<React.ComponentRef<typeof View>|null>;onPress():void}){
  const {t:translateUi,language:locale}=useMobileLanguage();
  const context=reviewContext(alert,translateUi,locale);
  return <>
    {showHistory?<Copy dark={dark} heading>{reviewCopy(locale,'history')}</Copy>:null}
    <LedgerRow dark={dark} label={translateUi("Review {value1}", {value1: String(context.source)})} title={context.source} amount={context.amount} details={[context.date,context.reason]} focusRef={focusRef} onPress={onPress}/>
  </>;
}

function sameAlert(a:Alert,b:Alert){
  return a.revision===b.revision&&a.state===b.state&&a.reportingDate===b.reportingDate;
}

function ReviewHead({dark,page,count,announcement,empty,focus}:{dark:boolean;page:ReviewPage|null|undefined;count:number;announcement:{text:string;sequence:number}|null;empty:boolean;focus:React.RefObject<React.ComponentRef<typeof View>|null>}){
  const {t:translateUi}=useMobileLanguage();
  return <>
    <ReviewCount dark={dark} page={page??null} count={count}/>
    <ArrivalAnnouncement announcement={announcement}/>
    {page&&!page.items.length&&empty?<View ref={focus} accessible accessibilityLabel={translateUi("No alerts to review.")}><Copy dark={dark}>{translateUi("No alerts to review.")}</Copy></View>:null}
  </>;
}

function ReviewList({dark,state,onOpen,onLoadMore,onActivate}:{dark:boolean;state:LoadState<ReviewPage>;onOpen(alert:Alert):void;onLoadMore():void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const {t:translateUi}=useMobileLanguage();
  const reduced=React.useContext(ReducedMotionContext);

  const [origin,setOrigin]=React.useState({id:'',index:0});
  const focus=React.useRef<React.ComponentRef<typeof View>|null>(null);
  const {items,pending,returnIndex}=reviewOrder(state.data?.items??[],origin);
  // Lets Arrivals match alerts by id while keeping the original alert on each row.
  const rows=React.useMemo(()=>items.map(item=>({id:item.eventId,item})),[items]);
  // New alerts after a refresh open their space like payments; the first load and alert history never animate.
  const arrivals=useArrivalRows({rows,viewKey:'review',reason:'refresh',same:(a,b)=>sameAlert(a.item,b.item),announce:newAlertsAnnouncement});
  const shown=arrivals.rows;
  // Review is a list inside the page ScrollView, not its own scrolling list: a nested FlatList would warn
  // and window nothing. Each alert row is wrapped for entering, exiting and gliding; the page scroll owns scrolling.
  return <View {...arrivals.handlers}>
    <ReviewHead dark={dark} page={state.data} count={pending.length} announcement={arrivals.announcement} empty={!state.data?.items.length} focus={focus}/>
    {shown.map((item,index)=><ArrivalRow key={item.id} motion={arrivals.motion(item.id)} layout={arrivals.animateLayout} reduced={reduced} dark={dark}>
      <ReviewItem dark={dark} alert={item.item} showHistory={index===pending.length} focusRef={index===returnIndex?focus:undefined} onPress={()=>{setOrigin({id:item.id,index});onActivate(focus);onOpen(item.item);}}/>
    </ArrivalRow>)}
    {state.data?.nextCursor?<Action dark={dark} label={translateUi("Load more Review")} onPress={onLoadMore} disabled={!usable(state)}/>:null}
  </View>;
}

function AnnotationEditor({dark,selected,draft,input,mutation,disabled,onSave,onDraft}:{dark:boolean;selected:Alert;draft:Draft;input:object;mutation:MutationState;disabled:boolean;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  const {t:translateUi}=useMobileLanguage();

  if(!selected.annotation||selected.annotationDisabledReason)return <Copy dark={dark}>{selected.annotationDisabledReason??translateUi("Category/note annotation is unavailable for this alert.")}</Copy>;
  return <><Copy dark={dark} heading>{translateUi("Category and note")}</Copy><Copy dark={dark} muted>{translateUi('Category')}</Copy><TextInput accessibilityLabel={translateUi("Review category")} value={draft.category} maxLength={120} editable={!mutation.blocked} style={input} onChangeText={category=>onDraft({...draft,category})}/><Copy dark={dark} muted>{translateUi('Note')}</Copy><TextInput accessibilityLabel={translateUi("Review note")} value={draft.note} maxLength={1000} multiline editable={!mutation.blocked} style={input} onChangeText={note=>onDraft({...draft,note})}/><Action dark={dark} label={translateUi("Save category and note")} disabled={disabled||!draft.category.trim()} onPress={()=>onSave(selected)}/></>;
}

function closeReviewEvidence(translateUi:ReturnType<typeof useMobileLanguage>['t'],selected:Alert,draft:Draft,mutation:MutationState,onClose:()=>void){
  if(mutation.status==='saving')return;
  const annotation=selected.annotation;
  if(annotation){
    if(draft.category!==annotation.category){confirmDiscardChanges(translateUi,onClose);return;}
    if(draft.note!==(annotation.note??'')){confirmDiscardChanges(translateUi,onClose);return;}
  }
  onClose();
}
function ReviewMutationFeedback({dark,mutation,onRetry}:{dark:boolean;mutation:MutationState;onRetry():void}){
  const {language:locale}=useMobileLanguage();
  if(mutation.status!=='revision_conflict')return <MutationStatus dark={dark} mutation={mutation}/>;
  return <>
    <View accessibilityLiveRegion="polite"><Copy dark={dark} error>{reviewCopy(locale,'conflict')}</Copy></View>
    <Action dark={dark} label={reviewCopy(locale,'reload')} onPress={onRetry} disabled={mutation.blocked}/>
  </>;
}
function ReviewEvidence({dark,selected,original,draft,mutation,disabled,onRetry,onClose,onResolve,onSave,onDraft}:{dark:boolean;selected:Alert;original?:Alert;draft:Draft;mutation:MutationState;disabled:boolean;onRetry():void;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors=palette(dark);
  const input={...styles.input,color:colors.text,borderColor:colors.inputBorder};
  const context=reviewContext(selected,translateUi,locale);
  const sourceAmount=selected.sourceEvidence?.eventMoney;
  return <DetailModal dark={dark} title={translateUi("Review evidence")} onClose={()=>closeReviewEvidence(translateUi,selected,draft,mutation,onClose)} dismissOutside compactClose closeLabel={translateUi('Close Review evidence')}>
    <Copy dark={dark} heading>{context.source}</Copy>
    <Text style={[styles.amount,{color:colors.text}]}>{context.amount}</Text>
    <Text style={[styles.meta,{color:colors.muted}]}>{context.date}</Text>
    <View style={[styles.reason,{backgroundColor:colors.secondary}]}>
      <Text style={[styles.reasonText,{color:colors.text}]}>{reviewCopy(locale,alertImpact(selected))}</Text>
      <Text style={[styles.meta,{color:colors.review}]}>{context.reason}</Text>
    </View>
    {sourceAmount&&money(sourceAmount, locale)!==context.amount?<Copy dark={dark}>{translateUi("Source amount:")} {money(sourceAmount, locale)}</Copy>:null}
    <CandidateEvidence dark={dark} selected={selected}/>
    <DecisionActions original={original} dark={dark} selected={selected} disabled={disabled} onResolve={onResolve}/>
    <ReviewMutationFeedback dark={dark} mutation={mutation} onRetry={onRetry}/>
    <ReviewTechnicalDetails dark={dark} selected={selected}/>
    <AnnotationEditor dark={dark} selected={selected} draft={draft} input={input} mutation={mutation} disabled={disabled} onSave={onSave} onDraft={onDraft}/>
  </DetailModal>;
}

function OptionalHousekeeping({dark,show,housekeeping}:{dark:boolean;show:boolean;housekeeping?:React.ReactNode}){
  const {language}=useMobileLanguage();
  if(!show)return null;
  return <View style={styles.optional}>
    <Copy dark={dark} heading>{reviewCopy(language,'optional')}</Copy>
    {housekeeping??<Copy dark={dark} muted>{reviewCopy(language,'empty')}</Copy>}
  </View>;
}

export function ReviewView({dark,state,mutation,selected,housekeeping,draft={category:'',note:''},onRetry,onLoadMore,onOpen,onClose,onResolve,onSave,onDraft}:Base&{state:LoadState<ReviewPage>;housekeeping?:React.ReactNode;selected:Alert|null;draft?:Draft;onOpen(alert:Alert):void;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}) {
  const {t:translateUi}=useMobileLanguage();

  const unlocked=state.phase!=='locked';
  const showEvidence=Boolean(selected&&unlocked);
  const original=state.data?.items.find(row=>row.eventId===selected?.linkAction?.targetId);
  const {remember}=useAccessibilityReturnFocus(showEvidence);
  return <View style={styles.section}>
    <Status dark={dark} state={state} label={translateUi("Review")} onRetry={onRetry} showReadyRefresh={false}/>
    <ReviewList dark={dark} state={state} onOpen={onOpen} onLoadMore={onLoadMore} onActivate={remember}/>
    {selected?null:<MutationStatus dark={dark} mutation={mutation}/>}
    <OptionalHousekeeping dark={dark} show={Boolean(state.data&&unlocked)} housekeeping={housekeeping}/>
    {showEvidence&&selected?<ReviewEvidence original={original} key={selected.eventId} onRetry={onRetry} dark={dark} selected={selected} draft={draft} mutation={mutation} disabled={isMutationDisabled(state,mutation)} onClose={onClose} onResolve={onResolve} onSave={onSave} onDraft={onDraft}/>:null}
  </View>;
}

const styles=StyleSheet.create({
  section:{marginTop:16,gap:12},
  amount:pulseText.page,
  reason:{padding:16,borderRadius:16,gap:4},
  reasonText:pulseText.body,
  meta:pulseText.support,
  optional:{gap:8,marginTop:16},
  input:{...pulseText.body,minHeight:48,borderWidth:1,borderRadius:12,padding:12},
});
