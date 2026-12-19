import {assessOccurrences} from '../../src/domain/recurring-plan-matching';
import {stream as base} from '../src/dev/financeFixtures';

function planPorts(stream,today,history,complete){
  const plans=[{id:'cinema',accountId:stream.accountId,merchant:stream.merchantName,currency:'CAD',direction:'expense',
    amountMinor:'1500',frequency:'monthly',startDate:stream.lastDate,endDate:null,enabled:true,revision:1}];
  return {
    readPlans:async()=>[...plans],
    readPlanOccurrences:async({startDate:from,endDate:to})=>assessOccurrences({
      plans:plans.map(plan=>({...plan,amountMinor:Number(plan.amountMinor)})),today,from,to,freshness:{},
      transactions:[{...history[0],id:'cinema-2',merchant:stream.merchantName,accountId:stream.accountId,amountMinor:-1500,status:'confirmed'}],
    }).map(item=>({...item,candidateDetails:item.candidateDetails.map(row=>({...row,amountMinor:String(row.amountMinor)}))})),
    startSavePlan:async({id,plan,expectedRevision,operationId})=>{
      const index=plans.findIndex(entry=>entry.id===id);
      if(id&&plans[index]?.revision!==expectedRevision)throw Error('revision_conflict');
      const next={...plan,id:id??operationId,revision:expectedRevision+1};
      if(index<0)plans.push(next);else plans[index]=next;
      return complete(operationId,'recurring_plan');
    },
  };
}

function matches(stream,{classification,currency}){
  return (!currency||currency===stream.currency)&&(!classification||classification===stream.classification);
}

function summaryAmounts(amountMinor,excluded,missing){
  const extra=missing?[{currency:'CNY',amountMinor:'0'}]:[];
  return [{currency:'CAD',amountMinor:excluded?'0':amountMinor},...extra];
}

function summary(stream,meta,missing){
  const excluded=stream.classification==='excluded';
  const amounts=amountMinor=>summaryAmounts(amountMinor,excluded,missing);
  const subscription=stream.classification==='subscription'?'-1350':'0';
  const active=excluded
    ?{observedMonthlyEstimateCurrencies:[],upcoming:[],latestPaymentChanges:[]}
    :{observedMonthlyEstimateCurrencies:['CAD'],upcoming:[{stream,nextExpectedAmountMinor:stream.predictedAmountMinor}],
      latestPaymentChanges:missing?[]:[stream]};
  return {...meta,streamCount:1,monthlyByCurrency:amounts('-1350'),yearlyByCurrency:amounts('-16200'),
    subscriptionByCurrency:amounts(subscription),actualCostByCurrency:amounts('1500'),
    missingMonthlyEstimateCurrencies:missing?['CAD','CNY']:[],...active};
}

export function recurringProbe({missing,recurringDates},complete){
  const today=recurringDates.sourceUpdatedAt.slice(0,10);
  let stream={...base,...recurringDates,merchantName:'Cinema pass',accountId:'everyday',lastAmountMinor:'-1500',
    predictedAmountMinor:'-1500',averageAmountMinor:'-1350',frequency:'MONTHLY',sourceStatus:'MATURE'};
  const history=[{providerTransactionId:'cinema-2',date:stream.lastDate,amountMinor:'-1500',currency:'CAD'},
    {providerTransactionId:'cinema-1',date:stream.firstDate,amountMinor:'-1200',currency:missing?'CNY':'CAD'}]
    .map(row=>({...row,pendingProviderTransactionId:null,status:'posted',kind:'expense'}));
  const meta={checkedAt:stream.sourceUpdatedAt,state:missing?'incomplete':'ready',coverageWarnings:[],lastError:null};
  return {
    readPage:async query=>({...meta,items:matches(stream,query)?[stream]:[],nextCursor:null,limit:50}),
    readDetail:async()=>({stream,history,nextCursor:null,limit:50,classification:stream.classification}),
    readSummary:async()=>summary(stream,meta,missing),
    ...planPorts(stream,today,history,complete),
    startClassify:async({classification,operationId,expectedRevision})=>{
      if(expectedRevision!==stream.revision)throw Error('revision_conflict');
      stream={...stream,classification,revision:expectedRevision+1};
      return complete(operationId,'recurring_classification');
    },
  };
}
