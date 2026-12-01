import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import {formatMoney} from '../finance/model';
import type {Alert} from './contracts';

export const money=(value:Alert['affectedMoney'])=>value?`${value.currency} · ${formatMoney(value.amountMinor,value.currency)}`:'unavailable';

function SourceEvidence({dark,evidence}:{dark:boolean;evidence:Alert['sourceEvidence']}){
  if(!evidence)return null;
  return <>
    <Copy dark={dark} heading>Source evidence</Copy>
    <Copy dark={dark}>{evidence.sourceProfileId} · Parser {evidence.parserVersion} · {evidence.eventTimeBasis}</Copy>
    <Copy dark={dark}>Captured {evidence.capturedAt} · Posted {evidence.notificationPostedAt??'unavailable'}</Copy>
    <Copy dark={dark}>Source merchant: {evidence.merchant??'unavailable'}</Copy>
    <Copy dark={dark}>Bank reference: {evidence.bankReference??'unavailable'}</Copy>
    <Copy dark={dark}>Source amount: {money(evidence.eventMoney)}</Copy>
  </>;
}

export function ReviewTechnicalDetails({dark,selected}:{dark:boolean;selected:Alert}){
  const [expanded,setExpanded]=useState(false);
  return <>
    <Action dark={dark} label="Technical details" variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={{gap:6}}>
      <Copy dark={dark}>{selected.eventType} · {selected.state} · r{selected.revision}</Copy>
      <Copy dark={dark}>Event: {selected.eventId}</Copy>
      <Copy dark={dark}>Counted: {money(selected.countedMoney)} · Affected: {money(selected.affectedMoney)}</Copy>
      <Copy dark={dark}>Reason codes: {selected.reasonCodes.join(', ')||'none supplied'}</Copy>
      <SourceEvidence dark={dark} evidence={selected.sourceEvidence}/>
      <Copy dark={dark} heading>Provenance</Copy>
      {selected.provenance.map((item,index)=><Copy key={`${item.sourceId}-${index}`} dark={dark}>{item.sourceKind}/{item.sourceId} · {item.basis} · r{item.revision}</Copy>)}
      {selected.candidates.map(candidate=><View key={candidate.id} style={{gap:4}}>
        <Copy dark={dark}>{candidate.targetTransaction.kind} · {candidate.targetTransaction.status} · {candidate.targetTransaction.source}</Copy>
        <Copy dark={dark}>Target {candidate.targetTransaction.id} · Candidate {candidate.candidateTransactionId} · {candidate.score}%</Copy>
        <Copy dark={dark}>{candidate.status} · {candidate.evidenceBasis} · {candidate.relation??'unsupported'} · {candidate.reasonCodes.join(', ')}</Copy>
      </View>)}
      {selected.links.length?<Copy dark={dark} heading>Existing links</Copy>:null}
      {selected.links.map(link=><Copy dark={dark} key={link.id}>{link.relation} → {link.targetTransactionId??link.targetEventId} · {money(link.allocatedMoney)} · {link.evidenceBasis} · r{link.revision}</Copy>)}
      {selected.annotation?<Copy dark={dark}>Transaction {selected.annotation.transactionId} · Revision {selected.annotation.expectedRevision}</Copy>:null}
    </View>:null}
  </>;
}
