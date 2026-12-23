import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import {formatMoney,transactionStatusLabel,signedAmount} from '../finance/model';
import type {Alert} from './contracts';

export const money=(value:Alert['affectedMoney'], locale?: string)=>{
  if(!value)return 'unavailable';
  // A positive review amount can be the size of a payment, so it gets no plus.
  return BigInt(value.amountMinor)<0n?signedAmount(String(value.amountMinor),value.currency,locale):formatMoney(value.amountMinor,value.currency,'code', locale);
};

function SourceEvidence({dark,evidence}:{dark:boolean;evidence:Alert['sourceEvidence']}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!evidence)return null;
  return <>
    <Copy dark={dark} heading>{translateUi("Source evidence")}</Copy>
    <Copy dark={dark}>{evidence.sourceProfileId} {translateUi("· Parser")} {evidence.parserVersion} · {evidence.eventTimeBasis}</Copy>
    <Copy dark={dark}>{translateUi("Captured")} {evidence.capturedAt} {translateUi("· Posted")} {evidence.notificationPostedAt??'unavailable'}</Copy>
    <Copy dark={dark}>{translateUi("Source merchant:")} {evidence.merchant??'unavailable'}</Copy>
    <Copy dark={dark}>{translateUi("Bank reference:")} {evidence.bankReference??'unavailable'}</Copy>
    <Copy dark={dark}>{translateUi("Source amount:")} {money(evidence.eventMoney, locale)}</Copy>
  </>;
}

export function ReviewTechnicalDetails({dark,selected}:{dark:boolean;selected:Alert}){
  const {t:translateUi,language:locale}=useMobileLanguage();

  const [expanded,setExpanded]=useState(false);
  return <>
    <Action dark={dark} label={translateUi("Technical details")} variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={{gap:6}}>
      <Copy dark={dark}>{selected.eventType} · {selected.state} {translateUi("· r")}{selected.revision}</Copy>
      <Copy dark={dark}>{translateUi("Event:")} {selected.eventId}</Copy>
      <Copy dark={dark}>{translateUi("Counted:")} {money(selected.countedMoney, locale)} {translateUi("· Affected:")} {money(selected.affectedMoney, locale)}</Copy>
      <Copy dark={dark}>{translateUi("Reason codes:")} {selected.reasonCodes.join(', ')||translateUi("none supplied")}</Copy>
      <SourceEvidence dark={dark} evidence={selected.sourceEvidence}/>
      <Copy dark={dark} heading>{translateUi("Provenance")}</Copy>
      {selected.provenance.map((item,index)=><Copy key={`${item.sourceId}-${index}`} dark={dark}>{item.sourceKind}/{item.sourceId} · {item.basis} {translateUi("· r")}{item.revision}</Copy>)}
      {selected.candidates.map(candidate=><View key={candidate.id} style={{gap:4}}>
        <Copy dark={dark}>{[candidate.targetTransaction.kind,transactionStatusLabel(candidate.targetTransaction.status,translateUi),candidate.targetTransaction.source].filter(Boolean).join(' · ')}</Copy>
        <Copy dark={dark}>{translateUi("Target")} {candidate.targetTransaction.id} {translateUi("· Candidate")} {candidate.candidateTransactionId} · {candidate.score}%</Copy>
        <Copy dark={dark}>{candidate.status} · {candidate.evidenceBasis} · {candidate.relation??'unsupported'} · {candidate.reasonCodes.join(', ')}</Copy>
      </View>)}
      {selected.links.length?<Copy dark={dark} heading>{translateUi("Existing links")}</Copy>:null}
      {selected.links.map(link=><Copy dark={dark} key={link.id}>{link.relation} → {link.targetTransactionId??link.targetEventId} · {money(link.allocatedMoney, locale)} · {link.evidenceBasis} {translateUi("· r")}{link.revision}</Copy>)}
      {selected.annotation?<Copy dark={dark}>{translateUi("Transaction")} {selected.annotation.transactionId} {translateUi("· Revision")} {selected.annotation.expectedRevision}</Copy>:null}
    </View>:null}
  </>;
}
