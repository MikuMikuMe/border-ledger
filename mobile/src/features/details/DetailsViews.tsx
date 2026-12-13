import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {StyleSheet,Text,TextInput,View} from 'react-native';
import {Action,confirmDiscardChanges,Copy,DetailModal,LedgerRow,MutationStatus,Status} from '../finance/FinanceViews';
import {palette} from '../../components/ui/palette';
import type {LoadState} from '../finance/model';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import type {MutationState} from '../finance/contracts';
import type {Alert,Detail,ReviewPage} from './contracts';
import {reviewDisabledReason} from './DetailsController';
import type {Classification,ReviewDecision} from './DetailsController';
import {ReviewTechnicalDetails,money} from './ReviewTechnicalDetails';
export {AccountsView} from './AccountsView';
type Theme={dark:boolean};
type Base=Theme&{mutation:MutationState;onRetry():void;onLoadMore():void};
type Draft={category:string;note:string};
const classes:readonly Classification[]=['unclassified','subscription','bill','other','excluded'];
const decisions:readonly ReviewDecision[]=['keep_separate','ignore','link','classify'];
const decisionLabels={keep_separate:'Keep separate',ignore:'Ignore',link:'Link candidate',classify:'Classify event'} as const;
const isMutationDisabled=(state:LoadState<unknown>,mutation:MutationState)=>state.phase!=='ready'||mutation.blocked||mutation.status==='revision_conflict';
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

function reviewContext(alert:Alert, locale?: string) {
  const source=alert.sourceEvidence?.merchant?.trim()||'Bank alert';
  const amount=alert.affectedMoney??alert.countedMoney??alert.sourceEvidence?.eventMoney??null;
  const reasons=alert.reasonCodes.map(code=>reviewReasons.get(code.toLowerCase())??'Check the alert details');
  const reason=[...new Set(reasons)].join(' · ')||reviewStates.get(alert.state)||'Check the alert details';
  return {source,amount:money(amount, locale),date:alert.reportingDate??'Date unavailable',reason};
}

function RecurringSummary({dark,stream}:{dark:boolean;stream:Detail['stream']}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const meta=[styles.meta,{color:palette(dark).muted}];
  return <>
    <Text style={meta}>{translateUi("Next expected:")} {stream.predictedNextDate??'unavailable'}</Text>
    <Copy dark={dark} heading>{stream.merchantName??translateUi("Merchant unavailable")}</Copy>
    <Copy dark={dark}>{stream.predictedAmountMinor===null?translateUi("Expected amount unavailable"):money({currency:stream.currency,amountMinor:stream.predictedAmountMinor}, locale)} · {stream.frequency}</Copy>
    <Text style={meta}>{translateUi("Latest observed:")} {stream.lastDate??'unavailable'} · {stream.lastAmountMinor===null?'unavailable':money({currency:stream.currency,amountMinor:stream.lastAmountMinor}, locale)}</Text>
    <Text style={meta}>{translateUi("Average:")} {stream.averageAmountMinor===null?'unavailable':money({currency:stream.currency,amountMinor:stream.averageAmountMinor}, locale)} {translateUi("· First")} {stream.firstDate??'unavailable'}</Text>
    <Text style={meta}>{translateUi("Account:")} {stream.accountId} · {stream.isOutflow?translateUi("Outflow"):translateUi("Inflow")}</Text>
    <Text style={meta}>{translateUi("Source")} {stream.sourceStatus} · {stream.sourceFrequency??translateUi("Frequency unavailable")} {translateUi("· Updated")} {stream.sourceUpdatedAt??'unavailable'} {translateUi("· Revision")} {stream.revision}</Text>
  </>;
}

function ClassificationActions({dark,stream,disabled,onClassify}:{dark:boolean;stream:Detail['stream'];disabled:boolean;onClassify(value:Classification):void}){
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Classification")}</Copy><View style={styles.wrap}>{classes.map(value=><Action key={value} dark={dark} label={translateUi("Classify as {value1}", {value1: String(value)})} radio selected={stream.classification===value} disabled={disabled} onPress={()=>onClassify(value)}/>)}</View></>;
}

function PaymentHistory({dark,detail,loading,onLoadMore}:{dark:boolean;detail:Detail;loading:boolean;onLoadMore():void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Expected commitments and posted history remain separate.")}</Copy><Copy dark={dark} heading>{translateUi("Payment history")}</Copy>{!detail.history.length?<Copy dark={dark}>{translateUi("No posted or pending members are available.")}</Copy>:null}{detail.history.map(history=><View key={history.providerTransactionId} style={[styles.ruled,{borderColor:palette(dark).border}]}><Copy dark={dark}>{money(history, locale)}</Copy><Copy dark={dark}>{history.date} · {history.status} · {history.kind}</Copy><Copy dark={dark}>{translateUi("Provider transaction:")} {history.providerTransactionId}{history.pendingProviderTransactionId?translateUi(" · Pending: {value1}", {value1: String(history.pendingProviderTransactionId)}):''}</Copy></View>)}{detail.nextCursor?<Action dark={dark} label={translateUi("Load more history")} disabled={loading} onPress={onLoadMore}/>:null}</>;
}

export function RecurringDetailView({dark,state,mutation,onRetry,onLoadMore,onClose,onClassify}:Base&{state:LoadState<Detail>;onClose():void;onClassify(value:Classification):void}) {
  const {t:translateUi}=useMobileLanguage();

  const detail=state.data,disabled=isMutationDisabled(state,mutation);
  return <DetailModal dark={dark} title={translateUi("Recurring detail")} onClose={()=>{if(mutation.status!=='saving')onClose();}} dismissOutside compactClose closeLabel="Close recurring detail">
    <Status dark={dark} state={state} label={translateUi("recurring detail")} onRetry={onRetry}/>
    {detail?.stream?<><RecurringSummary dark={dark} stream={detail.stream}/><ClassificationActions dark={dark} stream={detail.stream} disabled={disabled} onClassify={onClassify}/><PaymentHistory dark={dark} detail={detail} loading={state.phase==='loading'} onLoadMore={onLoadMore}/></>:null}
    <MutationStatus dark={dark} mutation={mutation}/>
  </DetailModal>;
}

function ReviewList({dark,state,onOpen,onLoadMore,onActivate}:{dark:boolean;state:LoadState<ReviewPage>;onOpen(alert:Alert):void;onLoadMore():void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <>
    {state.data&&!state.data.items.length?<Copy dark={dark}>{translateUi("No alerts to review.")}</Copy>:null}
    {state.data?.items.map(alert=>{
      const context=reviewContext(alert, locale);
      return <LedgerRow key={alert.eventId} dark={dark} label={translateUi("Review {value1}", {value1: String(context.source)})} title={context.source} amount={context.amount} details={[context.date,context.reason]} onActivate={onActivate} onPress={()=>onOpen(alert)}/>;
    })}
    {state.data?.nextCursor?<Action dark={dark} label={translateUi("Load more Review")} onPress={onLoadMore} disabled={state.phase==='loading'}/>:null}
  </>;
}

function CandidateEvidence({dark,selected}:{dark:boolean;selected:Alert}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!selected.candidates.length)return null;
  return <><Copy dark={dark} heading>{translateUi("Candidate transaction comparison")}</Copy>
    {selected.candidates.map(({id,targetTransaction})=><Copy dark={dark} key={id}>{targetTransaction.merchant} · {targetTransaction.date} · {money(targetTransaction, locale)}</Copy>)}
  </>;
}

function DecisionActions({dark,selected,disabled,onResolve}:{dark:boolean;selected:Alert;disabled:boolean;onResolve(alert:Alert,decision:ReviewDecision):void}){
  return <>{decisions.map(decision=>{const reason=reviewDisabledReason(selected,decision);return <View key={decision}><Action dark={dark} label={decisionLabels[decision]} disabled={disabled||!!reason} onPress={()=>onResolve(selected,decision)}/>{reason?<Copy dark={dark}>{reason}</Copy>:null}</View>;})}</>;
}

function AnnotationEditor({dark,selected,draft,input,mutation,disabled,onSave,onDraft}:{dark:boolean;selected:Alert;draft:Draft;input:object;mutation:MutationState;disabled:boolean;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  const {t:translateUi}=useMobileLanguage();

  if(!selected.annotation||selected.annotationDisabledReason)return <Copy dark={dark}>{selected.annotationDisabledReason??translateUi("Category/note annotation is unavailable for this alert.")}</Copy>;
  return <><Copy dark={dark} heading>{translateUi("Category and note")}</Copy><TextInput accessibilityLabel={translateUi("Review category")} value={draft.category} maxLength={120} editable={!mutation.blocked} style={input} onChangeText={category=>onDraft({...draft,category})}/><TextInput accessibilityLabel={translateUi("Review note")} value={draft.note} maxLength={1000} multiline editable={!mutation.blocked} style={input} onChangeText={note=>onDraft({...draft,note})}/><Action dark={dark} label={translateUi("Save category and note")} disabled={disabled||!draft.category.trim()} onPress={()=>onSave(selected)}/></>;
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
function ReviewEvidence({dark,selected,draft,mutation,disabled,onClose,onResolve,onSave,onDraft}:{dark:boolean;selected:Alert;draft:Draft;mutation:MutationState;disabled:boolean;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors=palette(dark);
  const input={...styles.input,color:colors.text,borderColor:colors.inputBorder};
  const context=reviewContext(selected, locale);
  const sourceAmount=selected.sourceEvidence?.eventMoney;
  return <DetailModal dark={dark} title={translateUi("Review evidence")} onClose={()=>closeReviewEvidence(translateUi,selected,draft,mutation,onClose)} dismissOutside compactClose closeLabel="Close Review evidence">
    <Copy dark={dark} heading>{context.source}</Copy>
    <Text style={[styles.amount,{color:colors.text}]}>{context.amount}</Text>
    <Text style={[styles.meta,{color:colors.muted}]}>{context.date}</Text>
    <View style={[styles.reason,{backgroundColor:colors.secondary}]}>
      <Text style={[styles.reasonText,{color:colors.review}]}>{context.reason}</Text>
    </View>
    {sourceAmount&&money(sourceAmount, locale)!==context.amount?<Copy dark={dark}>{translateUi("Source amount:")} {money(sourceAmount, locale)}</Copy>:null}
    <CandidateEvidence dark={dark} selected={selected}/>
    <DecisionActions dark={dark} selected={selected} disabled={disabled} onResolve={onResolve}/>
    <MutationStatus dark={dark} mutation={mutation}/>
    <ReviewTechnicalDetails dark={dark} selected={selected}/>
    <AnnotationEditor dark={dark} selected={selected} draft={draft} input={input} mutation={mutation} disabled={disabled} onSave={onSave} onDraft={onDraft}/>
  </DetailModal>;
}

export function ReviewView({dark,state,mutation,selected,draft={category:'',note:''},onRetry,onLoadMore,onOpen,onClose,onResolve,onSave,onDraft}:Base&{state:LoadState<ReviewPage>;selected:Alert|null;draft?:Draft;onOpen(alert:Alert):void;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}) {
  const {t:translateUi}=useMobileLanguage();

  const disabled=isMutationDisabled(state,mutation);
  const {remember}=useAccessibilityReturnFocus(!!selected&&state.phase!=='locked');
  return <View style={styles.section}>
    <Status dark={dark} state={state} label={translateUi("Review")} onRetry={onRetry}/>
    <ReviewList dark={dark} state={state} onOpen={onOpen} onLoadMore={onLoadMore} onActivate={remember}/>
    <MutationStatus dark={dark} mutation={mutation}/>
    {selected&&state.phase!=='locked'?<ReviewEvidence key={selected.eventId} dark={dark} selected={selected} draft={draft} mutation={mutation} disabled={disabled} onClose={onClose} onResolve={onResolve} onSave={onSave} onDraft={onDraft}/>:null}
  </View>;
}

const styles=StyleSheet.create({section:{marginTop:16,gap:12},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},ruled:{borderTopWidth:StyleSheet.hairlineWidth,paddingTop:12,gap:4},amount:{fontFamily:'DMSans',fontSize:36,fontVariant:['tabular-nums']},reason:{padding:12,borderRadius:8},reasonText:{fontFamily:'DMSans',fontSize:16,fontWeight:'600'},meta:{fontFamily:'DMSans',fontSize:14,lineHeight:20},input:{minHeight:48,borderWidth:1,borderRadius:12,padding:12,fontFamily:'DMSans',fontSize:16}});
