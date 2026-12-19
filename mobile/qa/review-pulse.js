import {alert} from '../src/dev/detailsFixtures';

function reviewFixture(missing){
  const source=missing?'Metro Transit':'Sephora';
  const merchant=missing?'Metro Market':'Sephora Canada';
  const candidate=alert.candidates[0];
  const target={...candidate.targetTransaction,merchant,amountMinor:'-3000',date:'2026-12-13'};
  const money={currency:'CAD',amountMinor:'3000'};
  return {...alert,transactionId:'candidate_tx',reportingDate:'2026-12-12',affectedMoney:money,countedMoney:null,
    sourceEvidence:{...alert.sourceEvidence,merchant:source,capturedAt:'2026-12-12T19:42:11Z',notificationPostedAt:'2026-12-12T19:42:09Z',eventMoney:money},
    annotation:{...alert.annotation,transactionId:'candidate_tx',category:missing?'Transport':'Skin Care'},
    candidates:[{...candidate,targetTransaction:target,relation:missing?null:'confirms'}],
    linkAction:missing?null:alert.linkAction};
}

function approvedLink(value,current){
  const target=current.linkAction;
  return value.decision==='link'&&!!target&&value.targetId===target.targetId&&value.candidateTransactionId===target.candidateTransactionId;
}

function resolvedAlert(current,linked){
  const state=linked?'superseded':'provisional';
  const reasonCodes=[linked?'confirmed_elsewhere':'kept_separate'];
  return {...current,revision:current.revision+1,state,reasonCodes,candidates:[],linkAction:null};
}

export function reviewProbe({missing},complete,items){
  const record=reviewFixture(missing);
  items.splice(0,items.length,record);
  return {
    readAlerts:async()=>({items:items.slice(),nextCursor:null,limit:50}),
    startReview:async({operationId,value})=>{
      const current=items[0];
      const receipt=complete(operationId,'review');
      if(value.eventId!==current.eventId||current.state!=='needs_review')return {...receipt,status:'rejected'};
      if(missing&&current.revision===7){
        items[0]={...current,revision:8,reasonCodes:['unresolved_time']};
        return {...receipt,status:'revision_conflict'};
      }
      if(current.revision!==value.expectedRevision)return {...receipt,status:'revision_conflict'};
      const link=approvedLink(value,current);
      if(missing?value.decision!=='keep_separate':!link)return {...receipt,status:'rejected'};
      items[0]=resolvedAlert(current,link);
      return receipt;
    },
  };
}
