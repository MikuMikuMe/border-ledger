import type {BudgetData} from '../features/budget/BudgetContent';
type FixtureInput={category?:string;assignedMinor?:number;targetMinor?:number;from?:string;to?:string;amountMinor?:number;name?:string;currency?:string;accountId?:string;id?:string};
type Sharing={current:boolean};
export async function fixtureAnalysis(sharing:Sharing,action:string,body:string):Promise<string> {
  const input=JSON.parse(body) as {enabled?:boolean;provider?:string;from?:string;to?:string;detail?:boolean;mode?:string;merchantPatterns?:string};
  if(action==='settings')return JSON.stringify({configurations:[{provider:'openai',model:'sample-model'}],detailedTransactions:sharing.current});
  if(action==='sharing'){sharing.current=input.enabled===true;return JSON.stringify({ok:true});}
  const comparison={from:'2026-09-01',to:'2026-09-30',currencies:[
    {currency:'CAD',currentMinor:67180,previousMinor:48120,changes:[
      {category:'Eating out',currentMinor:14320,previousMinor:7200,deltaMinor:7120},
      {category:'Shopping',currentMinor:4340,previousMinor:0,deltaMinor:4340},
      {category:'Groceries',currentMinor:26840,previousMinor:23480,deltaMinor:3360},
    ]},
  ]};
  const walmart={merchant:'Walmart',amountMinor:16420,payments:3};
  const cafe={merchant:'Harbour Cafe',amountMinor:9135,payments:5};
  const report={comparison,reportingCurrency:'CAD',fx:{current:[
    {currency:'USD',sourceMinor:3100,convertedMinor:4340,convertedCount:1,excludedCount:0},
  ],previous:[]},merchants:[{currency:'CAD',topSpending:[walmart,cafe],mostFrequent:cafe,frequentDining:cafe}]};
  if(action==='preview')return JSON.stringify({...input,...report,endpoint:'https://api.openai.com/v1/chat/completions',model:'sample-model',configurationRevision:'synthetic-revision'});
  if(action==='run'){
    const merchantNote=input.merchantPatterns==='share'?'\n- **Harbour Cafe** accounted for five dining payments, more than any other dining merchant.':'';
    return JSON.stringify({...report,analysis:'## What drove the increase?\n- **Eating out** rose the most, up CAD 71.20.'+merchantNote+'\n\n## What to look at next\n- Check whether the extra payments were concentrated in one week.'});
  }
  return JSON.stringify({ok:true});
}
function fixtureTransfer(current:BudgetData,input:FixtureInput):BudgetData {
  return {...current,summary:{...current.summary,categories:current.summary.categories.map(row=>{const change=row.category===input.from?-input.amountMinor!:row.category===input.to?input.amountMinor!:0;return {...row,assignedMinor:row.assignedMinor+change,availableMinor:(row.availableMinor??0)+change};})}};
}
function fixtureCash(current:BudgetData,input:FixtureInput):BudgetData {
  return {...current,balances:[...current.balances.filter(row=>input.accountId?row.accountId!==input.accountId:row.id!==input.id),{id:input.id!,...(input.accountId?{accountId:input.accountId}:{}),name:input.name!,source:'manual',sourceCurrency:input.currency!,sourceMinor:input.amountMinor!,amountMinor:input.amountMinor!,rateDate:null,observedAt:null}]};
}
export function fixtureWrite(current:BudgetData,action:string,input:FixtureInput):BudgetData {
  if(action==='allocations')return {...current,summary:{...current.summary,categories:current.summary.categories.map(row=>row.category===input.category?{...row,assignedMinor:input.assignedMinor!,availableMinor:(row.openingMinor??0)+input.assignedMinor!+(row.activityMinor??0)}:row)}};
  if(action==='targets')return {...current,summary:{...current.summary,categories:current.summary.categories.map(row=>row.category===input.category?{...row,targetMinor:input.targetMinor!}:row)}};
  if(action==='transfers')return fixtureTransfer(current,input);
  if(action==='cash')return fixtureCash(current,input);
  if(action==='cash-delete')return {...current,balances:current.balances.filter(row=>row.id!==input.id)};
  return current;
}
