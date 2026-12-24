// What Ask reads from the ledger for one question, without the conversation around it.
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {usePulseFixture} from './helpers/pulse-preferences';
import {OWNER_LEDGER} from './helpers/tenants';
import {parseLooks,readIncome,runLooks} from '../worker/ask-tools';
import {askContext,readBills} from '../worker/ask-context';
import {createPlan} from '../worker/recurring-plans';

const fixture=usePulseFixture(),today='2026-12-23';
const day=(offset:number)=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10);
const route=()=>({db:fixture.db,context:OWNER_LEDGER}) as never;
const selection={timeZone:'America/Toronto',from:'2026-12-01',to:today,lens:'confirmed',reportingCurrency:'CAD',filters:{category:null,currency:null}};
async function spending(item:object,transactionDetails:boolean){
  const scope={ask:{selection,merchantSummary:true,transactionDetails},today,timeZone:'America/Toronto',currency:'CAD'} as never;
  const [{found}]=await runLooks(route(),parseLooks([{what:'spending',...item}]),scope);
  return found as {unavailable?:string;totalMinor:number;payments:number;from:string;to:string;groups:{label:string}[];olderGroupsNotShown?:number;smallerGroupsNotShown?:number};
}
type Payment={date:string;amount:number;currency?:string;kind?:string;merchant?:string;category?:string};
let payCount=0;
async function pay(...payments:Payment[]){
  await fixture.db.batch(payments.map(({date,amount,currency='CAD',kind='expense',merchant='Shop',category='Food'})=>fixture.db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    VALUES (?1,'personal','owner-account',?2,?3,?4,?5,?6,?7,'confirmed','manual',?1)`).bind('look-'+(payCount++),date,merchant,amount,currency,category,kind)));
}
async function detected(merchant:string,next:string,payments:[date:string,amount:number,kind:string][]){
  const last=payments.at(-1)![1];
  await fixture.db.batch([
    fixture.db.prepare("INSERT INTO plaid_items(item_id,access_token_ciphertext,access_token_iv,institution_name) VALUES('bank','c','iv','Bank')"),
    fixture.db.prepare(`INSERT INTO recurring_streams(id,ledger_id,item_id,stream_id,account_id,merchant_name,currency,source_status,source_frequency,frequency,is_outflow,predicted_next_date,last_amount_minor)
      VALUES('stream','personal','bank','stream','owner-account',?,'CAD','MATURE','MONTHLY','MONTHLY',1,?,?)`).bind(merchant,next,-Math.abs(last)),
    ...payments.map(([date,amount,kind])=>fixture.db.prepare(`INSERT INTO recurring_stream_transactions(ledger_id,recurring_stream_id,item_id,provider_transaction_id,account_id,date,amount_minor,currency,kind,is_outflow)
      VALUES('personal','stream','bank',?1,'owner-account',?1,?2,'CAD',?3,1)`).bind(date,amount,kind)),
  ]);
}
const rent=(amountMinor:number)=>createPlan(fixture.db,OWNER_LEDGER,'rent',{accountId:'owner-account',currency:'CAD',merchant:'Landlord',direction:'expense',amountMinor,frequency:'monthly',startDate:day(8),endDate:null});
beforeEach(async()=>{
  await fixture.db.prepare("DELETE FROM transactions WHERE ledger_id='personal'").run();
  await fixture.db.prepare("INSERT OR IGNORE INTO account_currencies(ledger_id,account_id,currency) VALUES('personal','owner-account','USD')").run();
});
afterEach(()=>vi.useRealTimers());

it('tells no single day by weekday while single payments are off',async()=>{
  await pay({date:day(-3),amount:-12345},{date:day(-10),amount:-500});
  expect((await spending({from:day(-6),by:'weekday'},false)).unavailable).toContain('single payments');
  expect((await spending({from:day(-13),by:'weekday'},false)).groups).toHaveLength(1);
  expect((await spending({from:day(-6),by:'weekday'},true)).totalMinor).toBe(12345);
});

it('reads whole months and weeks while single payments are off, never after today',async()=>{
  await pay({date:'2026-11-30',amount:-12345},{date:'2026-12-02',amount:-500});
  expect(await spending({from:'2026-11-30',to:'2026-12-06',by:'month'},false)).toMatchObject({from:'2026-11-01',to:today,totalMinor:12845,payments:2});
  expect(await spending({from:'2026-12-02',to:'2026-12-06',by:'week'},false)).toMatchObject({from:'2026-11-30',to:'2026-12-06',totalMinor:12845});
  expect(await spending({from:'2026-12-15',to:'2026-12-20',by:'month'},false)).toMatchObject({from:'2026-12-01',to:today});
  expect(await spending({from:'2026-12-15',by:'week'},false)).toMatchObject({from:'2026-12-14',to:today});
  expect(await spending({from:'2026-12-02',to:'2026-12-06',by:'month'},true)).toMatchObject({from:'2026-12-02',to:'2026-12-06'});
  expect((await spending({from:day(-1),to:day(-1),by:'day'},false)).unavailable).toContain('single payments');
});

it('still allows any period by day when both switches are on (current one-consent)',async()=>{
  await pay({date:day(-1),amount:-12345},{date:day(-1),amount:-500});
  expect(await spending({from:day(-1),to:day(-1),by:'day'},true)).toMatchObject({from:day(-1),to:day(-1),totalMinor:12845,payments:2});
});

type Allowed={merchantSummary:boolean;transactionDetails:boolean};
const all={merchantSummary:true,transactionDetails:true};
async function onFoodPage(item:object,allowed:Allowed=all){
  const food={...selection,filters:{category:'Food',currency:null}};
  const scope={ask:{selection:food,...allowed},today,timeZone:'America/Toronto',currency:'CAD'} as never;
  return (await runLooks(route(),parseLooks([item]),scope))[0].found as Awaited<ReturnType<typeof spending>>&{category?:string};
}
it('keeps the category of the page until the AI names another one or asks for all of them',async()=>{
  await pay({date:day(-1),amount:-11111,category:'Food'},{date:day(-1),amount:-22222,category:'Travel'});
  const when={what:'spending',from:day(-7),to:today};
  expect(await onFoodPage(when)).toMatchObject({category:'Food',totalMinor:11111});
  expect(await onFoodPage({...when,category:'Travel'})).toMatchObject({category:'Travel',totalMinor:22222});
  const every=await onFoodPage({...when,by:'category'});
  expect([every.category,every.groups.map(row=>row.label)]).toEqual([undefined,['Travel','Food']]);
  expect((await onFoodPage({what:'cash'})).unavailable).not.toContain('only about');
});
it('keeps the page’s limits for an older app that sends its switches',async()=>{
  await pay({date:day(-1),amount:-11111,category:'Food'},{date:day(-1),amount:-22222,category:'Travel'});
  for(const allowed of [{merchantSummary:false,transactionDetails:false},{merchantSummary:true,transactionDetails:false}]){
    expect(await onFoodPage({what:'spending',category:'Travel'},allowed)).toEqual({unavailable:'This question is only about Food.'});
    expect(await onFoodPage({what:'cash'},allowed)).toEqual({unavailable:'This question is only about Food.'});
    expect(await onFoodPage({what:'spending',by:'category'},allowed)).toMatchObject({totalMinor:11111});
    expect((await onFoodPage({what:'payments'},allowed)).unavailable).toContain('single payments');
  }
});

it('tells the AI today and its weekday in the person’s time zone',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:new Date('2027-01-01T04:30:00Z')});
  const facts=async(timeZone:string)=>askContext(route(),{selection:{...selection,timeZone},periodKey:'month',question:'q',...all} as never,{from:'2026-12-01',to:'2026-12-31',timeZone,currency:'CAD'},{memory:[]} as never);
  expect(await facts('America/Toronto')).toMatchObject({today:'2026-12-31',weekday:'Thursday'});
  expect(await facts('Asia/Shanghai')).toMatchObject({today:'2027-01-01',weekday:'Friday'});
});

it('keeps the newest days of a long list and says how many older ones are missing',async()=>{
  await pay(...Array.from({length:60},(_,i)=>({date:day(-i),amount:-1000,merchant:'Shop '+i})));
  const days=await spending({by:'day'},true),shops=await spending({by:'shop'},true);
  expect(days.groups.at(-1)?.label).toBe(today);
  expect(days).toMatchObject({totalMinor:60000,olderGroupsNotShown:20});
  expect(shops).toMatchObject({totalMinor:60000,smallerGroupsNotShown:20});
});

it('gives the bank balance day in the person’s time zone',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:new Date('2026-12-24T01:00:00Z')});
  await fixture.db.prepare("UPDATE accounts SET kind='chequing' WHERE id='owner-account'").run();
  await fixture.db.batch([
    fixture.db.prepare(`INSERT INTO lunchflow_accounts(provider_account_id,connection_id,account_id,ledger_id,name,institution,currency,kind,enabled,revision)
      VALUES('cp','lunchflow-personal-owner','owner-account','personal','Cash','Bank','CAD','chequing',1,1)`),
    fixture.db.prepare(`INSERT INTO lunchflow_account_balances(ledger_id,account_id,connection_id,connection_generation,provider_account_id,account_revision,currency,amount_minor,observed_at)
      VALUES('personal','owner-account','lunchflow-personal-owner',1,'cp',1,'CAD',12345,'2026-12-24T00:30:00Z')`),
  ]);
  const [{found}]=await runLooks(route(),parseLooks([{what:'cash'}]),{ask:{selection,merchantSummary:false,transactionDetails:false},today,timeZone:'America/Toronto',currency:'CAD'} as never);
  expect(found).toEqual({balances:[{currency:'CAD',amountMinor:12345,source:'their bank, seen 2026-12-23'}]});
});

it('gives the usual month of a category the same count inside and outside that category',async()=>{
  vi.useFakeTimers({toFake:['Date'],now:new Date('2026-12-23T17:00:00Z')});
  await pay(
    {date:'2026-09-10',amount:-10000},{date:'2026-10-10',amount:-10000},{date:'2026-11-10',amount:-10000},
    {date:'2026-10-12',amount:-30000,category:'Travel'},{date:'2026-11-12',amount:-30000,category:'Travel'},{date:'2026-12-12',amount:-5000,category:'Travel'},
  );
  const scope={from:'2026-12-01',to:today,timeZone:'America/Toronto',currency:'CAD'},profile={memory:[]} as never;
  const ask=(category:string|null)=>({selection:{...selection,filters:{category,currency:null}},periodKey:'month',question:'q',merchantSummary:false,transactionDetails:false}) as never;
  const usual=async(category:string|null)=>(await askContext(route(),ask(category),scope,profile) as {categories:{name:string;usualMonthMinor:number}[]})
    .categories.find(row=>row.name==='Travel')!.usualMonthMinor;
  expect(await usual(null)).toBe(20000);
  expect(await usual('Travel')).toBe(20000);
});

it('adds up every income month even past 400 rows, and keeps the pay days',async()=>{
  await pay(...Array.from({length:420},(_,i)=>({date:i<210?'2026-10-15':'2026-11-15',amount:100,kind:'income',category:'Salary'})));
  expect(await readIncome(route(),today,'CAD')).toMatchObject({received:[{month:'2026-10',totalMinor:21000},{month:'2026-11',totalMinor:21000}],lastPaid:'2026-11-15'});
});

it('says that pay arrived in another currency',async()=>{
  await pay({date:'2026-12-15',amount:210000,currency:'USD',kind:'income'});
  expect(await readIncome(route(),today,'CAD')).toEqual({received:[],alsoReceivedButNotCountedIn:['USD']});
  expect(await readIncome(route(),today,'USD')).toMatchObject({received:[{month:'2026-12',totalMinor:210000}]});
});

it('tells a bill once when it is planned and also seen by the bank',async()=>{
  await rent(90000);
  await detected('LANDLORD',day(9),[['2026-10-31',-90000,'expense'],['2026-11-30',-90000,'expense']]);
  expect(await readBills(route(),today,true)).toMatchObject({bills:[{name:'Landlord',date:day(8),amountMinor:90000}]});
  expect(await readBills(route(),today,false)).toMatchObject({bills:[{name:undefined,amountMinor:90000}]});
});

it('keeps two bills from one shop with different amounts, and reads no price from a refund',async()=>{
  await rent(20000);
  await detected('Landlord',day(8),[['2026-10-01',-1200,'expense'],['2026-11-01',-1500,'expense'],['2026-11-05',500,'refund']]);
  const {bills,changes}=await readBills(route(),today,true) as {bills:unknown[];changes:unknown[]};
  expect(bills).toHaveLength(2);
  expect(changes).toEqual([{name:'Landlord',currency:'CAD',beforeMinor:1200,nowMinor:1500}]);
});
