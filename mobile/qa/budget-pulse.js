import {summarizeBudget} from '../../src/domain/budget-summary';
import {summarizeTracking} from '../../src/domain/budget-tracking';
import {homeReport} from './home-evidence.mjs';

function monthlyActivity(seed,month){
  const rows=homeReport(seed,{startDate:month+'-01',endDate:month+'-31',timeZone:'America/Toronto',reportingCurrency:'CAD',includeProvisional:false}).rows;
  return rows.map(row=>({id:row.id,category:row.category,date:row.date,kind:row.kind,sourceCurrency:row.currency,
    sourceMinor:row.sourceMinorUnits,activityMinor:row.convertedMinorUnits===null?null:-row.convertedMinorUnits,
    rate:row.reason==='converted'?'0.19':null,rateDate:row.effectiveDate}));
}

export function pilotSeed(day){
  const month=day.slice(0,7);
  const tx=(id,merchant,amount,dom,currency='CAD')=>({id,merchant,category:'Entertainment',currency,kind:'expense',status:'confirmed',
    occurredAt:`${month}-${dom}T16:00:00Z`,signedMinorUnits:String(amount),sourceAmountMinor:String(-amount),
    accountId:'everyday',accountLabel:'Everyday',sourceLabel:'manual',note:null,revision:1,editRevision:1});
  // Window: asOf is the 20th Toronto (= month-20 accounting day); recent = 13th..19th.
  const transactions=[
    tx('ent-recent','Cinema',5000,'13'),      // inside recent window (50.00 last week)
    tx('ent-earlier','StreamCo',30000,'06'),  // earlier in month (300.00)
  ];
  return {id:'pilot-budget-'+month,guide:true,transactions,categories:[{name:'Entertainment',parent:null,position:0,archived:false},{name:'Archived bills',parent:null,position:1,archived:true}],recurringDates:null};
}
export function pilotBudget(seed,complete){
  const month=seed.transactions[0].occurredAt.slice(0,7);
  const settings={currency:'CAD',revision:2,preferredMode:'envelope',startMonth:month};
  const activity=monthlyActivity(seed,month);
  const summary={month,cashMinor:100000,unassignedMinor:85000,categories:[{category:'Entertainment',assignedMinor:50000,activityMinor:-35000,openingMinor:0,availableMinor:15000,targetMinor:null,suggestedMinor:null,suggestionBasis:null,missingTransactionIds:[]}]};
  const base={settings,currentMonth:month,startMonth:month,mode:'envelope',balances:[],activity,summary};
  return {
    readSettings:async()=>JSON.stringify({settings}),
    // Pinned asOf keeps readGuide checkedDates in the fixture month (Toronto day = month-20).
    readModeView:async()=>JSON.stringify({...base,asOf:`${month}-20T16:00:00Z`}),
    startWrite:modeWrite(settings,complete),
    // Calendar legs for BudgetRoute GuideSource (NativeRecurring ports in services.js).
    guidePlans:async()=>[{id:'cinema-pass',accountId:'everyday',merchant:'Cinema pass',currency:'CAD',direction:'expense',amountMinor:'2000',frequency:'monthly',startDate:`${month}-01`,endDate:null,enabled:true,revision:1}],
    guideOccurrences:async({startDate,endDate})=>[{planId:'cinema-pass',date:`${month}-21`,status:'expected',candidateCount:0}].filter(row=>row.date>=startDate&&row.date<=endDate),
  };
}

function modeWrite(settings,complete){
  return async(id,action,raw)=>{
    const body=JSON.parse(raw);
    if(action!=='mode'||!['envelope','tracking'].includes(body.mode))return {...complete(id,action),status:'rejected'};
    if(body.expectedRevision!==settings.revision)return {...complete(id,action),status:'revision_conflict'};
    settings.preferredMode=body.mode;
    settings.revision++;
    return complete(id,action);
  };
}

export function rentBudget(seed,complete){
  const settings={currency:'CAD',revision:1,preferredMode:'envelope'};
  return {
    readSettings:async()=>JSON.stringify({settings}),
    readModeView:async({month,mode})=>{
      const requested=mode??settings.preferredMode;
      const rows=seed.transactions.filter(row=>row.category==='Rent'&&row.currency==='CAD'&&row.status==='confirmed'&&row.occurredAt.startsWith(month));
      const activity=rows.map(row=>({id:row.id,date:row.occurredAt.slice(0,10),category:row.category,kind:row.kind,sourceCurrency:'CAD',sourceMinor:-Number(row.signedMinorUnits),activityMinor:-Number(row.signedMinorUnits),rateDate:null,rate:null}));
      const base={settings:{...settings,startMonth:month},currentMonth:month,startMonth:month,asOf:new Date().toISOString(),activity};
      if(requested==='tracking')return JSON.stringify({...base,mode:'tracking',plans:[],summary:summarizeTracking(month,[],activity)});
      const assignedMinor=240000,activityMinor=activity.reduce((sum,row)=>sum+row.activityMinor,0);
      return JSON.stringify({...base,mode:'envelope',balances:[],summary:{month,cashMinor:350000,unassignedMinor:110000,
        categories:[{category:'Rent',assignedMinor,activityMinor,openingMinor:0,availableMinor:assignedMinor+activityMinor,targetMinor:null,suggestedMinor:null,suggestionBasis:null,missingTransactionIds:[]}]}});
    },
    startWrite:modeWrite(settings,complete),
  };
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
    startWrite:modeWrite(settings,complete),
  };
}
