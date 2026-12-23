import React from 'react';
import {compareCharges} from '../../../../src/domain/recurring-evidence';
import {systemMessage} from '../../i18n/system-message';
import {StyleSheet,Text,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {Action,Copy,DetailModal,MutationStatus,Status} from '../finance/FinanceViews';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {dayLabel,frequencyLabel,type LoadState} from '../finance/model';
import type {MutationState} from '../finance/contracts';
import type {Detail} from './contracts';
import type {Classification} from './DetailsController';
import {money} from './ReviewTechnicalDetails';

type Base={dark:boolean;mutation:MutationState;onRetry():void;onLoadMore():void};
const classes:readonly Classification[]=['unclassified','subscription','bill','other','excluded'];
function ChargeComparison({dark,detail}:{dark:boolean;detail:Detail}){
  const {t,language}=useMobileLanguage();
  const p=palette(dark);
  const comparison=compareCharges(detail.history);
  if(!comparison||!detail.stream.isOutflow)return null;
  const {current,previous,difference}=comparison;
  const amount=difference===null?null:(difference>0n?'+':'')+money({amountMinor:String(difference),currency:current.currency},language);
  return <View style={{gap:8,borderRadius:20,padding:16,backgroundColor:p.selection}}>
    <Text accessibilityRole="header" style={[pulseText.amount,{color:p.ink}]}>{t('Last two charges')}</Text>
    {amount?<Text style={[pulseText.page,{color:p.accent}]}>{amount}</Text>:null}
    {[previous,current].map(row=><View key={row.providerTransactionId} style={{flexDirection:'row',justifyContent:'space-between',flexWrap:'wrap',gap:8}}>
      <Text style={[pulseText.support,{color:p.muted}]}>{dayLabel(row.date,language)}</Text>
      <Text style={[pulseText.amount,{color:p.ink}]}>{money(row,language)}</Text>
    </View>)}
    <Text style={[pulseText.support,{color:p.muted}]}>{difference===null?t('Different currencies. No exchange rate or tax breakdown is available.'):t('Tax details are unavailable. Amounts are in the original currency.')}</Text>
  </View>;
}

function RecurringSummary({dark,detail}:{dark:boolean;detail:Detail}){
  const {stream}=detail;
  const {t:translateUi,language:locale}=useMobileLanguage();

  const expected=stream.lastAmountMinor??stream.predictedAmountMinor??stream.averageAmountMinor;
  const meta=[styles.meta,{color:palette(dark).muted}];
  return <>
    <Text style={meta}>{translateUi("Next expected:")} {stream.predictedNextDate?dayLabel(stream.predictedNextDate,locale):translateUi('Unavailable')}</Text>
    <Copy dark={dark} heading>{stream.merchantName??translateUi("Merchant unavailable")}</Copy>
    <Text style={[pulseText.page,{color:palette(dark).ink}]}>{expected===null?translateUi("Expected amount unavailable"):money({currency:stream.currency,amountMinor:expected}, locale)}</Text>
    <ChargeComparison dark={dark} detail={detail}/>
    <Text style={meta}>{translateUi("Latest observed:")} {stream.lastDate?dayLabel(stream.lastDate,locale):translateUi('Unavailable')} · {stream.lastAmountMinor===null?translateUi('Unavailable'):money({currency:stream.currency,amountMinor:stream.lastAmountMinor}, locale)}</Text>
    <Text style={meta}>{translateUi("Average:")} {stream.averageAmountMinor===null?translateUi('Unavailable'):money({currency:stream.currency,amountMinor:stream.averageAmountMinor}, locale)} {translateUi("· First")} {stream.firstDate?dayLabel(stream.firstDate,locale):translateUi('Unavailable')}</Text>
    <Text style={meta}>{translateUi("Account:")} {stream.accountId} · {stream.isOutflow?translateUi("Outflow"):translateUi("Inflow")}</Text>
    <Text style={meta}>{translateUi("Source")} {systemMessage(translateUi,stream.sourceStatus.replace('_',' '))} · {frequencyLabel(stream.sourceFrequency??stream.frequency,translateUi)} {translateUi("· Updated")} {stream.sourceUpdatedAt?dayLabel(stream.sourceUpdatedAt,locale):translateUi('Unavailable')} {translateUi("· Revision")} {stream.revision}</Text>
  </>;
}

function ClassificationActions({dark,stream,disabled,onClassify}:{dark:boolean;stream:Detail['stream'];disabled:boolean;onClassify(value:Classification):void}){
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Classification")}</Copy><View style={styles.wrap}>{classes.map(value=><Action key={value} dark={dark} label={translateUi("Classify as {value1}", {value1: String(value)})} text={systemMessage(translateUi,value)} radio selected={stream.classification===value} disabled={disabled} onPress={()=>onClassify(value)}/>)}</View></>;
}

function PaymentHistory({dark,detail,loading,onLoadMore}:{dark:boolean;detail:Detail;loading:boolean;onLoadMore():void}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Expected commitments and posted history remain separate.")}</Copy><Copy dark={dark} heading>{translateUi("Payment history")}</Copy>{!detail.history.length?<Copy dark={dark}>{translateUi("No posted or pending members are available.")}</Copy>:null}{detail.history.map(history=><View key={history.providerTransactionId} style={[styles.ruled,{borderColor:palette(dark).border}]}><Copy dark={dark}>{money(history, locale)}</Copy><Copy dark={dark}>{dayLabel(history.date,locale)} · {systemMessage(translateUi,history.status)} · {systemMessage(translateUi,history.kind)}</Copy><Copy dark={dark}>{translateUi("Provider transaction:")} {history.providerTransactionId}{history.pendingProviderTransactionId?translateUi(" · Pending: {value1}", {value1: String(history.pendingProviderTransactionId)}):''}</Copy></View>)}{detail.nextCursor?<Action dark={dark} label={translateUi("Load more history")} disabled={loading} onPress={onLoadMore}/>:null}</>;
}

export function RecurringDetailView({dark,state,mutation,onRetry,onLoadMore,onClose,onClassify}:Base&{state:LoadState<Detail>;onClose():void;onClassify(value:Classification):void}) {
  const {t:translateUi}=useMobileLanguage();

  const detail=state.data,disabled=state.phase!=='ready'||mutation.blocked||mutation.status==='revision_conflict';
  return <DetailModal dark={dark} title={translateUi("Recurring detail")} onClose={()=>{if(mutation.status!=='saving')onClose();}} dismissOutside compactClose closeLabel={translateUi("Close recurring detail")}>
    <Status dark={dark} state={state} label={translateUi("recurring detail")} onRetry={onRetry}/>
    {detail?.stream?<><RecurringSummary dark={dark} detail={detail}/><PaymentHistory dark={dark} detail={detail} loading={state.phase==='loading'} onLoadMore={onLoadMore}/><ClassificationActions dark={dark} stream={detail.stream} disabled={disabled} onClassify={onClassify}/></>:null}
    <MutationStatus dark={dark} mutation={mutation}/>
  </DetailModal>;
}

const styles=StyleSheet.create({
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
  ruled:{borderTopWidth:1,paddingTop:12,gap:4},
  meta:pulseText.support,
});
