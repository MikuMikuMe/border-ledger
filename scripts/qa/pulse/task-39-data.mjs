const currency=revision=>revision%2?'CAD':'CNY';

function budget(revision,month){
  const settings={revision,currency:currency(revision),preferredMode:'envelope'};
  if(!month)return {settings,allocations:[],targets:[],cash:[],balances:[]};
  return {settings,currentMonth:month,startMonth:month,asOf:month+'-09T16:00:00Z',balances:[],activity:[],
    summary:{month,categories:[],cashMinor:20000,unassignedMinor:20000}};
}

function wealth(revision,base){
  const valueMinor=35000+revision;
  const account={id:'manual',name:'Local savings',kind:'manual_asset',mode:'aggregate',currency:'CAD',valueState:'fresh',valueMinor};
  return {...base,revision,accounts:[account],totalByCurrency:{CAD:valueMinor},totalStatusByCurrency:{CAD:'complete'},
    fx:{convertedCadMinor:valueMinor,complete:true,unavailable:[]}};
}

function transactions(revision,data){
  const [first,...other]=data.transactions;
  return {reviewCount:revision,transactions:[{...first,date:'2026-03-09',merchant:'Market '+revision},...other]};
}

function overview(revision,base){
  const amount={currency:'CAD',confirmedMinorUnits:90000+revision,provisionalMinorUnits:0};
  return {...base,currencyTotals:[{...amount,confirmedCount:1,provisionalCount:0}],dailyTotals:[{...amount,date:base.to}]};
}

export function changedData(url,revision,base,data){
  const routes={
    '/api/analysis':()=>({configurations:[{provider:'openai',revision:'c'+revision,model:'Sample '+revision,sharingConfirmed:true,
      endpoint:'https://api.openai.com/v1/chat/completions'}],detailedTransactions:false}),
    '/api/accounts':()=>({accounts:data.accounts.map((row,i)=>i?row:{...row,name:'Everyday CAD '+revision})}),
    '/api/budget':()=>budget(revision),
    '/api/budget/view':()=>budget(revision,url.searchParams.get('month')),
    '/api/wealth/snapshot':()=>wealth(revision,base),
    '/api/wealth/report':()=>wealth(revision,base),
    '/api/reports/summary':()=>overview(revision,base),
    '/api/transactions':()=>transactions(revision,data),
    '/api/review/alerts':()=>({items:[],page:{nextCursor:null,limit:50},reviewCount:revision+20}),
    '/api/recurring':()=>({streams:[{
      id:'demo:commute',merchantName:'Transit pass '+revision,currency:'CAD',lastAmountMinor:-1234,averageAmountMinor:-1234,
      frequency:'MONTHLY',sourceStatus:'MATURE',classification:'unclassified',predictedNextDate:'2026-03-15',
    }],nextCursor:null,state:'waiting',coverageWarnings:[]}),
  };
  return routes[url.pathname]?.()??base;
}

export function marker(page,view,revision){
  const matches={
    overview:()=>page.getByRole('region',{name:'Spending summary'}).getByText((900+revision/100).toFixed(2),{exact:true}),
    analysis:()=>page.getByText('openai · Sample '+revision,{exact:true}),
    budget:()=>page.locator('.budget-toolbar strong').filter({hasText:currency(revision)}),
    wealth:()=>page.locator('.wealth-net-worth-amounts dd').filter({hasText:(350+revision/100).toFixed(2)}),
    transactions:()=>page.locator('.transaction-open').filter({hasText:'Market '+revision}),
    recurring:()=>page.getByText('Transit pass '+revision,{exact:true}),
    imports:()=>page.locator('.ledger-review-count').filter({hasText:String(20+revision)+' transactions need review'}),
    accounts:()=>page.getByRole('heading',{name:'Everyday CAD '+revision,exact:true}),
  };
  return matches[view]().first();
}
