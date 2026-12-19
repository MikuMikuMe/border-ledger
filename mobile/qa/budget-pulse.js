import {summarizeBudget} from '../../src/domain/budget-summary';
import {summarizeTracking} from '../../src/domain/budget-tracking';
import {homeReport} from './home-evidence.mjs';

function monthlyActivity(seed,month){
  const rows=homeReport(seed,{startDate:month+'-01',endDate:month+'-31',timeZone:'America/Toronto',reportingCurrency:'CAD',includeProvisional:false}).rows;
  return rows.map(row=>({id:row.id,category:row.category,date:row.date,kind:row.kind,sourceCurrency:row.currency,
    sourceMinor:row.sourceMinorUnits,activityMinor:row.convertedMinorUnits===null?null:-row.convertedMinorUnits,
    rate:row.reason==='converted'?'0.19':null,rateDate:row.effectiveDate}));
}

export function comparisonBudget(seed,complete){
  const currentMonth=seed.transactions[0].occurredAt.slice(0,7);
  const settings={currency:'CAD',revision:1,preferredMode:'envelope',startMonth:currentMonth};
  const balances=[{id:'everyday',accountId:'everyday',name:'Everyday',source:'manual',sourceCurrency:'CAD',sourceMinor:350000,amountMinor:350000,observedAt:null,rateDate:null}];
  const allocations=[['Travel',40000],['Books',10000],['Groceries',15000],['Dining',25000],['Food',4500],['Transport',20000],['Skin Care',5000]]
    .map(([category,assignedMinor])=>({month:currentMonth,category,assignedMinor}));
  const plans=allocations.map(({month,category,assignedMinor})=>({month,direction:'expense',category,plannedMinor:assignedMinor}));
  plans.push({month:currentMonth,direction:'income',category:'Salary',plannedMinor:300000});
  return {
    readSettings:async()=>JSON.stringify({settings}),
    readModeView:async({month,mode})=>{
      const activity=monthlyActivity(seed,month);
      const base={settings,currentMonth,mode,activity,asOf:new Date().toISOString()};
      if(mode==='tracking')return JSON.stringify({...base,plans:plans.filter(p=>p.month===month),summary:summarizeTracking(month,plans,activity)});
      const summary=summarizeBudget({month,activity,balances,targets:[],allocations});
      summary.categories=summary.categories.map(row=>({...row,suggestionBasis:null}));
      return JSON.stringify({...base,summary,balances,startMonth:currentMonth});
    },
    startWrite:async(id,action,raw)=>{
      const body=JSON.parse(raw);
      if(action!=='mode'||!['envelope','tracking'].includes(body.mode))return {...complete(id,action),status:'rejected'};
      if(body.expectedRevision!==settings.revision)return {...complete(id,action),status:'revision_conflict'};
      settings.preferredMode=body.mode;
      settings.revision++;
      return complete(id,action);
    },
  };
}
