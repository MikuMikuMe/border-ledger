import React from 'react';
import {StyleSheet,TextInput,View} from 'react-native';
import {Action,confirmDiscardChanges,Copy,DetailModal,LedgerRow,MutationStatus,Status} from '../finance/FinanceViews';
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

function reviewContext(alert:Alert) {
  const source=alert.sourceEvidence?.merchant?.trim()||'Bank alert';
  const amount=alert.affectedMoney??alert.countedMoney??alert.sourceEvidence?.eventMoney??null;
  const reasons=alert.reasonCodes.map(code=>reviewReasons.get(code.toLowerCase())??'Check the alert details');
  const reason=[...new Set(reasons)].join(' · ')||reviewStates.get(alert.state)||'Check the alert details';
  return {source,amount:money(amount),date:alert.reportingDate??'Date unavailable',reason};
}

function RecurringSummary({dark,stream}:{dark:boolean;stream:Detail['stream']}){
  return <>
    <Copy dark={dark} heading>{stream.merchantName??'Merchant unavailable'}</Copy><Copy dark={dark}>{stream.currency} · {stream.frequency} · Source {stream.sourceStatus} · Revision {stream.revision}</Copy>
    <Copy dark={dark}>Account: {stream.accountId} · {stream.isOutflow?'Outflow':'Inflow'}</Copy><Copy dark={dark}>Source frequency: {stream.sourceFrequency??'unavailable'} · Source updated {stream.sourceUpdatedAt??'unavailable'}</Copy>
    <Copy dark={dark}>First {stream.firstDate??'unavailable'} · Latest {stream.lastDate??'unavailable'}</Copy><Copy dark={dark}>Average: {stream.averageAmountMinor===null?'unavailable':money({currency:stream.currency,amountMinor:stream.averageAmountMinor})}</Copy>
    <Copy dark={dark}>Last: {stream.lastAmountMinor===null?'unavailable':money({currency:stream.currency,amountMinor:stream.lastAmountMinor})}</Copy><Copy dark={dark}>Next expected: {stream.predictedNextDate??'unavailable'} · {stream.predictedAmountMinor===null?'unavailable':money({currency:stream.currency,amountMinor:stream.predictedAmountMinor})}</Copy>
  </>;
}

function ClassificationActions({dark,stream,disabled,onClassify}:{dark:boolean;stream:Detail['stream'];disabled:boolean;onClassify(value:Classification):void}){
  return <><Copy dark={dark} heading>Classification</Copy><View style={styles.wrap}>{classes.map(value=><Action key={value} dark={dark} label={`Classify as ${value}`} radio selected={stream.classification===value} disabled={disabled} onPress={()=>onClassify(value)}/>)}</View></>;
}

function PaymentHistory({dark,detail,loading,onLoadMore}:{dark:boolean;detail:Detail;loading:boolean;onLoadMore():void}){
  return <><Copy dark={dark}>Expected commitments and posted history remain separate.</Copy><Copy dark={dark} heading>Payment history</Copy>{!detail.history.length?<Copy dark={dark}>No posted or pending members are available.</Copy>:null}{detail.history.map(history=><View key={history.providerTransactionId} style={styles.ruled}><Copy dark={dark}>{money(history)}</Copy><Copy dark={dark}>{history.date} · {history.status} · {history.kind}</Copy><Copy dark={dark}>Provider transaction: {history.providerTransactionId}{history.pendingProviderTransactionId?` · Pending: ${history.pendingProviderTransactionId}`:''}</Copy></View>)}{detail.nextCursor?<Action dark={dark} label="Load more history" disabled={loading} onPress={onLoadMore}/>:null}</>;
}

export function RecurringDetailView({dark,state,mutation,onRetry,onLoadMore,onClose,onClassify}:Base&{state:LoadState<Detail>;onClose():void;onClassify(value:Classification):void}) {
  const detail=state.data,disabled=isMutationDisabled(state,mutation);
  return <DetailModal dark={dark} title="Recurring detail" onClose={()=>{if(mutation.status!=='saving')onClose();}} dismissOutside compactClose closeLabel="Close recurring detail">
    <Status dark={dark} state={state} label="recurring detail" onRetry={onRetry}/>
    {detail?.stream?<><RecurringSummary dark={dark} stream={detail.stream}/><ClassificationActions dark={dark} stream={detail.stream} disabled={disabled} onClassify={onClassify}/><PaymentHistory dark={dark} detail={detail} loading={state.phase==='loading'} onLoadMore={onLoadMore}/></>:null}
    <MutationStatus dark={dark} mutation={mutation}/>
  </DetailModal>;
}

function ReviewList({dark,state,onOpen,onLoadMore,onActivate}:{dark:boolean;state:LoadState<ReviewPage>;onOpen(alert:Alert):void;onLoadMore():void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void}){
  return <>
    {state.data&&!state.data.items.length?<Copy dark={dark}>No alerts to review.</Copy>:null}
    {state.data?.items.map(alert=>{
      const context=reviewContext(alert);
      return <LedgerRow key={alert.eventId} dark={dark} label={`Review ${context.source}`} title={context.source} amount={context.amount} details={[context.date,context.reason]} onActivate={onActivate} onPress={()=>onOpen(alert)}/>;
    })}
    {state.data?.nextCursor?<Action dark={dark} label="Load more Review" onPress={onLoadMore} disabled={state.phase==='loading'}/>:null}
  </>;
}

function CandidateEvidence({dark,selected}:{dark:boolean;selected:Alert}){
  if(!selected.candidates.length)return null;
  return <><Copy dark={dark} heading>Candidate transaction comparison</Copy>
    {selected.candidates.map(({id,targetTransaction})=><Copy dark={dark} key={id}>{targetTransaction.merchant} · {targetTransaction.date} · {money(targetTransaction)}</Copy>)}
  </>;
}

function DecisionActions({dark,selected,disabled,onResolve}:{dark:boolean;selected:Alert;disabled:boolean;onResolve(alert:Alert,decision:ReviewDecision):void}){
  return <>{decisions.map(decision=>{const reason=reviewDisabledReason(selected,decision);return <View key={decision}><Action dark={dark} label={decisionLabels[decision]} disabled={disabled||!!reason} onPress={()=>onResolve(selected,decision)}/>{reason?<Copy dark={dark}>{reason}</Copy>:null}</View>;})}</>;
}

function AnnotationEditor({dark,selected,draft,input,mutation,disabled,onSave,onDraft}:{dark:boolean;selected:Alert;draft:Draft;input:object;mutation:MutationState;disabled:boolean;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  if(!selected.annotation||selected.annotationDisabledReason)return <Copy dark={dark}>{selected.annotationDisabledReason??'Category/note annotation is unavailable for this alert.'}</Copy>;
  return <><Copy dark={dark} heading>Category and note</Copy><TextInput accessibilityLabel="Review category" value={draft.category} maxLength={120} editable={!mutation.blocked} style={input} onChangeText={category=>onDraft({...draft,category})}/><TextInput accessibilityLabel="Review note" value={draft.note} maxLength={1000} multiline editable={!mutation.blocked} style={input} onChangeText={note=>onDraft({...draft,note})}/><Action dark={dark} label="Save category and note" disabled={disabled||!draft.category.trim()} onPress={()=>onSave(selected)}/></>;
}

function closeReviewEvidence(selected:Alert,draft:Draft,mutation:MutationState,onClose:()=>void){
  if(mutation.status==='saving')return;
  const annotation=selected.annotation;
  if(annotation){
    if(draft.category!==annotation.category){confirmDiscardChanges(onClose);return;}
    if(draft.note!==(annotation.note??'')){confirmDiscardChanges(onClose);return;}
  }
  onClose();
}
function ReviewEvidence({dark,selected,draft,mutation,disabled,onClose,onResolve,onSave,onDraft}:{dark:boolean;selected:Alert;draft:Draft;mutation:MutationState;disabled:boolean;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}){
  const input={...styles.input,color:dark?'#EEF1E8':'#18201F',borderColor:dark?'#43534B':'#D2CCC0'};
  const context=reviewContext(selected);
  const sourceAmount=selected.sourceEvidence?.eventMoney;
  return <DetailModal dark={dark} title="Review evidence" onClose={()=>closeReviewEvidence(selected,draft,mutation,onClose)} dismissOutside compactClose closeLabel="Close Review evidence">
    <Copy dark={dark} heading>{context.amount}</Copy>
    <Copy dark={dark}>{context.source} · {context.date}</Copy>
    <Copy dark={dark}>{context.reason}</Copy>
    {sourceAmount&&money(sourceAmount)!==context.amount?<Copy dark={dark}>Source amount: {money(sourceAmount)}</Copy>:null}
    <CandidateEvidence dark={dark} selected={selected}/>
    <DecisionActions dark={dark} selected={selected} disabled={disabled} onResolve={onResolve}/>
    <MutationStatus dark={dark} mutation={mutation}/>
    <ReviewTechnicalDetails dark={dark} selected={selected}/>
    <AnnotationEditor dark={dark} selected={selected} draft={draft} input={input} mutation={mutation} disabled={disabled} onSave={onSave} onDraft={onDraft}/>
  </DetailModal>;
}

export function ReviewView({dark,state,mutation,selected,draft={category:'',note:''},onRetry,onLoadMore,onOpen,onClose,onResolve,onSave,onDraft}:Base&{state:LoadState<ReviewPage>;selected:Alert|null;draft?:Draft;onOpen(alert:Alert):void;onClose():void;onResolve(alert:Alert,decision:ReviewDecision):void;onSave(alert:Alert):void;onDraft(value:Draft):void}) {
  const disabled=isMutationDisabled(state,mutation);
  const {remember}=useAccessibilityReturnFocus(!!selected&&state.phase!=='locked');
  return <View style={styles.section}>
    <Status dark={dark} state={state} label="Review" onRetry={onRetry}/>
    <ReviewList dark={dark} state={state} onOpen={onOpen} onLoadMore={onLoadMore} onActivate={remember}/>
    <MutationStatus dark={dark} mutation={mutation}/>
    {selected&&state.phase!=='locked'?<ReviewEvidence key={selected.eventId} dark={dark} selected={selected} draft={draft} mutation={mutation} disabled={disabled} onClose={onClose} onResolve={onResolve} onSave={onSave} onDraft={onDraft}/>:null}
  </View>;
}

const styles=StyleSheet.create({section:{marginTop:16,gap:12},wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},ruled:{borderTopWidth:1,borderColor:'#68706D',paddingTop:12,gap:4},input:{minHeight:48,borderWidth:1,borderRadius:12,padding:12,fontFamily:'DMSans',fontSize:16}});
