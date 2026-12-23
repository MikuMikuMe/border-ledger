// The look-up loop behind Ask: the real page logic and the real routes, with an imitation provider.
import {converse} from '../worker/ask-agent';
import {askReply} from '../worker/ask-reply';
import {fundingInputs,readCashAccounts} from '../worker/budget-funding';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {usePulseFixture} from './helpers/pulse-preferences';
import {VERIFIED_WEB_ENV} from './helpers/web-identity';
import {callRoute,routeRequest} from './helpers/tenant-routes';
import {OWNER_LEDGER} from './helpers/tenants';
import {getReportWindows} from '../src/domain/reporting';
import {AskThread,type AskContext} from '../shared/ask-thread';
import type {ChartSelection} from '../shared/chart-evidence';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {askRequests,type PulseRequest,type PulseText} from '../shared/pulse-operations';
import {chartSeries} from '../shared/spending-series';
import {configureBudget} from '../worker/budget-store';
import {readBudgetState,saveBudgetMode,saveTrackingPlan} from '../worker/budget-planning-store';
import {readTrackingView} from '../worker/budget-planning-view';
import {readLedgerReport} from '../worker/ledger-reports';
import {saveMerchantAlias} from '../worker/merchant-aliases';
import {createPlan} from '../worker/recurring-plans';

const fixture=usePulseFixture();
const question='Am I doing all right?';
const windows=getReportWindows(new Date()),today=windows[0].end,month=windows[2];
const monthsAgo=(count:number)=>new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-1-count,1)).toISOString().slice(0,10);
// Ten days ahead, so a monthly bill falls once in the 35 days that a question looks ahead.
const after=(days:number)=>new Date(Date.parse(today)+days*86400000).toISOString().slice(0,10);
const longAgo=monthsAgo(5);

type Reply=string|object|((prompt:string)=>unknown);
let asked:string[]=[],searches:{body:Record<string,unknown>&{input:string}}[]=[],replies:Reply[]=[];
let searchReply:()=>Response|Promise<Response>;
const look=(...items:object[])=>({look:items});
const says=(answer:string,extra:object={})=>({answer,next:[],remember:null,...extra});
const page=(text:string,...urls:string[])=>Response.json({output:[{type:'message',content:[{type:'output_text',text,
  annotations:urls.map(url=>({type:'url_citation',url,title:'Opening hours'}))}]}]});

async function configure(path:string,method:string,body:unknown){
  const response=await callRoute({...fixture.env,...VERIFIED_WEB_ENV,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)} as never,
    routeRequest('/api/analysis'+path,{web:'fixture-verified-owner'},method,body));
  expect(response.status,path).toBe(200);
}
type Payment={id:string;merchant:string;amount:number;category:string;date:string;kind?:'expense'|'income'};
async function pay({id,merchant,amount,category,date,kind='expense'}:Payment){
  await fixture.db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    VALUES (?,'personal','owner-account',?,?,?,'CAD',?,?,'confirmed','manual',?)`).bind(id,date,merchant,kind==='income'?amount:-amount,category,kind,id).run();
}
beforeEach(async()=>{
  asked=[];searches=[];replies=[];
  searchReply=()=>page('It opens at nine.','https://shop.example.org/hours');
  await fixture.db.prepare("DELETE FROM transactions WHERE ledger_id='personal'").run();
  await pay({id:'rail',merchant:'Union Rail',amount:15000,category:'Travel',date:month.start});
  await pay({id:'now',merchant:'Corner Shop',amount:4500,category:'Food',date:month.start});
  await pay({id:'before',merchant:'Corner Shop',amount:3000,category:'Food',date:monthsAgo(1)});
  await pay({id:'old',merchant:'Corner Shop',amount:7777,category:'Food',date:longAgo});
  vi.stubGlobal('fetch',async(url:unknown,init?:RequestInit)=>{
    const body=JSON.parse(String(init?.body));
    if(String(url)==='https://api.openai.com/v1/responses'){searches.push({body});return searchReply();}
    expect(String(url)).toBe('https://api.openai.com/v1/chat/completions');
    const prompt=body.messages[0].content;
    asked.push(prompt);
    const next=replies.length>1?replies.shift()!:replies[0];
    const reply=typeof next==='function'?await next(prompt):next;
    return Response.json({choices:[{message:{content:typeof reply==='string'?reply:JSON.stringify(reply)}}]});
  });
  await configure('/configuration','PUT',{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'synthetic-key'});
});

async function send(request:PulseRequest){
  const response=await fixture.request('web',request),body=await response.json();
  if(!response.ok)throw Object.assign(Error(body.message),{code:body.code,status:response.status});
  return body;
}
const whole={ownerId:'owner',ledgerId:'personal',accountIds:['owner-account'],timeZone:'America/Toronto',from:month.start,to:month.end,lens:'confirmed',
  timeBasis:'accounting_date',transferPolicy:'exclude',reportingCurrency:'CAD',filters:{category:null,currency:null}} as const satisfies ChartSelection;
const inside=(category:string)=>({selection:{...whole,filters:{category,currency:null}},periodKey:'month'}) satisfies EvidenceScope;
const keyRevision=async(provider='openai')=>(await fixture.db.prepare("SELECT revision FROM ai_credentials WHERE ledger_id='personal' AND provider=?").bind(provider).first<string>('revision'))!;
async function consent(on=true,provider:'openai'|'deepseek'='openai'){
  const {web}=fixture.clients();
  await web.read();
  await (await web.review({sharing:{provider,configurationRevision:await keyRevision(provider),merchantSummary:on,transactionDetails:on}})).approve();
}
async function visit(evidence:Partial<EvidenceScope>={},allowed=true){
  if(allowed)await consent();
  const revision=await keyRevision();
  const sent:PulseRequest[]=[];
  const context:AskContext={identity:OWNER_LEDGER,evidence:{selection:whole,periodKey:'month',...evidence},config:{provider:'openai',revision,model:'fixture'}};
  const thread=new AskThread(context,{
    read:async scope=>chartSeries(await readLedgerReport(fixture.db,OWNER_LEDGER,{...scope,...scope.filters}),scope),
    budget:async when=>readTrackingView(fixture.db,OWNER_LEDGER,when),
    send:async request=>{sent.push(structuredClone(request));return send(request);},
  },()=>{});
  await thread.open();
  return Object.assign(thread,{sent});
}
type Visit=Awaited<ReturnType<typeof visit>>;
async function ask(thread:Visit,text=question){
  await thread.send(text);
  return thread.turns.at(-1)?.explanation?thread.turns.at(-1)!.reply:undefined;
}
// The Android version from before the one consent sends its two switches with each question, and shows the text first.
type Switches={merchantSummary:boolean;transactionDetails:boolean};
const off:Switches={merchantSummary:false,transactionDetails:false};
async function askOld(switches:Switches,{category=null as string|null,more={} as object}={}){
  const {scope}=await readLedgerReport(fixture.db,OWNER_LEDGER,{...whole,category});
  const change={kind:'text',provider:'openai',from:month.start,to:month.end,ask:{selection:{...whole,...scope},periodKey:'month',question,lookups:true,...switches,...more}} as PulseText;
  const {proof}=await send({version:1,operation:'preview',change}) as {proof:never};
  return await send({version:1,operation:'confirm',change,proof,consent:true}) as {analysis:string;reply:NonNullable<NonNullable<Visit['turns'][number]>['reply']>};
}
async function allowOld(switches:Switches){
  const {web}=fixture.clients();
  await web.read();
  await (await web.review({sharing:{provider:'openai',configurationRevision:await keyRevision(),...switches}})).approve();
}
const facts=(prompt:string)=>JSON.parse(prompt.split('\n').find(line=>line.startsWith('{')&&line.includes('"question"'))!);
type Found={asked:Record<string,string>;found:Record<string,any>};
const lookedUp=(prompt:string):Found[]=>JSON.parse(prompt.split('\n').filter(line=>line.startsWith('{"lookedUp"')).at(-1)!).lookedUp;
async function budget(plans:Record<string,number>){
  await configureBudget(fixture.db,OWNER_LEDGER,'CAD',month.start.slice(0,7));
  let {revision}=await readBudgetState(fixture.db,OWNER_LEDGER);
  ({revision}=await saveBudgetMode(fixture.db,OWNER_LEDGER,{mode:'tracking',expectedRevision:revision,operationId:'mode'}));
  for(const [category,plannedMinor] of Object.entries(plans)){
    ({revision}=await saveTrackingPlan(fixture.db,OWNER_LEDGER,{month:month.start.slice(0,7),direction:'expense',category,plannedMinor,expectedRevision:revision,operationId:'plan-'+category}));
  }
  return revision;
}

describe('Ask looks things up',()=>{
  it('puts what it found, in decimals, into the next request and says what it opened',async()=>{
    replies=[look({what:'spending',by:'month',category:'Food',from:longAgo,to:today}),says('Food was 77.77 CAD then.',{next:['Why?']})];
    const reply=await ask(await visit());
    expect(asked).toHaveLength(2);
    expect(asked[0]).not.toContain('77.77');
    expect(asked[1].startsWith(asked[0]+'\n')).toBe(true);
    const [{found}]=lookedUp(asked[1]);
    expect(found).toMatchObject({from:longAgo,to:today,total:'152.77',payments:3});
    expect(found.groups).toEqual([{label:longAgo.slice(0,7),total:'77.77',payments:1},{label:monthsAgo(1).slice(0,7),total:'30.00',payments:1},{label:today.slice(0,7),total:'45.00',payments:1}]);
    expect(asked[1]).not.toMatch(/Minor|7777|15277/);
    expect(reply).toMatchObject({answer:'Food was 77.77 CAD then.',next:['Why?'],unchecked:[],sources:[],steps:[{what:'spending',about:'Food',from:longAgo,to:today}]});
  });
  it('sends exactly the text that the server prepared and signed, straight after it',async()=>{
    replies=[says('Yes.')];
    const thread=await visit();
    let prepared='';
    const {services}=thread as unknown as {services:{send(request:PulseRequest):Promise<{disclosure?:{prompt:string}}>}},through=services.send;
    services.send=async request=>{const reply=await through(request);prepared=reply.disclosure?.prompt??prepared;return reply;};
    await ask(thread);
    expect(asked).toEqual([prepared]);
    expect(thread.sent.map(item=>item.operation)).toEqual(['read','preview','confirm']);
  });
  it('stops after three rounds and gives no answer rather than an invented one',async()=>{
    replies=[look({what:'spending'})];
    const thread=await visit();
    vi.spyOn(console,'error').mockImplementation(()=>{});
    expect(await ask(thread)).toBeUndefined();
    expect(asked).toHaveLength(askRequests);
    expect(asked.map(prompt=>prompt.includes('That was the last look-up. Answer now.'))).toEqual([false,false,false,true]);
    expect(thread).toMatchObject({turns:[],status:'unknown',draft:question});
  });
  it('sends one request for an app that does not ask for look-ups',async()=>{
    replies=[look({what:'spending'})];
    const {selection}=(await visit()).context.evidence;
    const report=await readLedgerReport(fixture.db,OWNER_LEDGER,{...whole});
    const change={kind:'text',provider:'openai',from:month.start,to:month.end,ask:{selection:{...selection,...report.scope},periodKey:'month',question,merchantSummary:false,transactionDetails:false}} as PulseText;
    const preview=await send({version:1,operation:'preview',change}) as {proof:never;disclosure:{prompt:string}};
    expect(preview.disclosure.prompt).not.toContain('To look something up');
    replies=[says('Yes.')];
    const reply=await send({version:1,operation:'confirm',change,proof:preview.proof,consent:true}) as {analysis:string};
    expect(reply.analysis).toBe('Yes.');
    const again=await send({version:1,operation:'preview',change}) as {proof:never};
    replies=[look({what:'spending'})];
    await send({version:1,operation:'confirm',change,proof:again.proof,consent:true}).catch(()=>null);
    expect(asked).toHaveLength(2);
    expect(asked.join('')).not.toContain('lookedUp');
  });
  it('says when no plan is set and brings the income and bills that matter then',async()=>{
    await pay({id:'wage',merchant:'Employer',amount:210000,category:'Salary',date:monthsAgo(1),kind:'income'});
    await createPlan(fixture.db,OWNER_LEDGER,'rent',{accountId:'owner-account',currency:'CAD',merchant:'Landlord',direction:'expense',amountMinor:90000,frequency:'monthly',startDate:after(10),endDate:null});
    replies=[says('Yes.')];
    await ask(await visit());
    expect(facts(asked[0])).toMatchObject({plan:'none set',bills:[{name:'Landlord',date:after(10),currency:'CAD',amount:'900.00'}],
      income:{received:[{month:monthsAgo(1).slice(0,7),total:'2100.00'}],lastPaid:monthsAgo(1)}});
  });
  it('tells the AI how many days are really left when it looks at this month’s plan',async()=>{
    await budget({Food:20000});
    replies=[look({what:'plan',month:today.slice(0,7)}),says('Yes.')];
    await ask(await visit());
    const {plan}=facts(asked[0]),[{found}]=lookedUp(asked[1]);
    expect(plan.categories).toEqual([{name:'Food',planned:'200.00',spent:'45.00',left:'155.00'}]);
    expect(found.categories).toEqual(plan.categories);
    expect(found.daysLeft).toBe(plan.daysLeft);
  });
});

describe('Ask knows the dates that a question means',()=>{
  const day=(back:number)=>new Date(Date.parse(today)-back*86400000).toISOString().slice(0,10);
  it('gives the AI today and its weekday, and answers a look-up for one single day',async()=>{
    await fixture.db.prepare("DELETE FROM transactions WHERE ledger_id='personal'").run();
    await pay({id:'y',merchant:'Corner Shop',amount:2000,category:'Food',date:day(1)});
    replies=[look({what:'spending',from:day(1),to:day(1),by:'category'}),says('You spent 20.00 CAD.')];
    await ask(await visit(),'And what was yesterday like?');
    expect(facts(asked[0])).toMatchObject({today,weekday:new Date(today+'T00:00:00Z').toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})});
    expect(asked[0]).toMatch(/also a single day/);
    expect(lookedUp(asked[1])[0].found).toMatchObject({from:day(1),to:day(1),total:'20.00',groups:[{label:'Food',total:'20.00',payments:1}]});
  });
  it('still answers when the payments of a long period do not fit in one request',async()=>{
    const long='A shop with a rather long name for the list ';
    await fixture.db.batch(Array.from({length:300},(_,i)=>fixture.db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
      VALUES(?1,'personal','owner-account',?2,?3,-100,'CAD','Food','expense','confirmed','manual',?1)`).bind('many-'+i,month.start,long+i%40)));
    replies=[says('Yes.')];
    expect((await ask(await visit()))?.answer).toBe('Yes.');
    expect(facts(asked[0])).toMatchObject({paymentsNotListed:302,total:'495.00'});
    expect(facts(asked[0]).payments).toBeUndefined();
  });
});

describe('Ask with the one consent',()=>{
  it('looks up shops, single payments and bills by name',async()=>{
    await createPlan(fixture.db,OWNER_LEDGER,'rent',{accountId:'owner-account',currency:'CAD',merchant:'Landlord',direction:'expense',amountMinor:90000,frequency:'monthly',startDate:after(10),endDate:null});
    replies=[look({what:'spending',by:'shop'},{what:'payments'},{what:'bills'}),says('Yes.')];
    await ask(await visit());
    const [shops,payments,bills]=lookedUp(asked[1]).map(item=>item.found);
    expect(shops.groups[0]).toEqual({label:'Union Rail',total:'150.00',payments:1});
    expect(payments.payments[0]).toEqual({date:month.start,category:'Travel',shop:'Union Rail',amount:'150.00'});
    expect(bills.bills[0].name).toBe('Landlord');
  });
  it('may look at the whole ledger from the page of one category',async()=>{
    await pay({id:'wage',merchant:'Employer',amount:210000,category:'Salary',date:monthsAgo(1),kind:'income'});
    replies=[look({what:'income'},{what:'spending'},{what:'spending',category:'Travel'},{what:'spending',by:'category'}),says('Yes.')];
    await ask(await visit(inside('Food')));
    const [income,page,travel,every]=lookedUp(asked[1]).map(item=>item.found);
    expect(income.received).toEqual([{month:monthsAgo(1).slice(0,7),total:'2100.00'}]);
    expect([page.category,page.total,travel.category,travel.total]).toEqual(['Food','75.00','Travel','150.00']);
    expect(every.groups.map((row:{label:string})=>row.label)).toEqual(['Travel','Food']);
  });
  it('sends nothing before it was given, also when a page claims that it was',async()=>{
    const thread=await visit({},false);
    await thread.send(question);
    expect(thread.card).not.toBeNull();
    await expect(askOld({merchantSummary:true,transactionDetails:true})).rejects.toThrow();
    expect(asked).toEqual([]);
    replies=[says('Yes.')];
    await thread.allow();
    expect(thread.turns[0].explanation).toBe('Yes.');
  });
  it('goes on without a card after a new key, also from a page that was opened before it',async()=>{
    await visit();
    await configure('/configuration','PUT',{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'another-key'});
    replies=[says('Yes.')];
    const thread=await visit({},false);
    await ask(thread);
    expect([thread.card,thread.turns[0].explanation]).toEqual([null,'Yes.']);
  });
});

describe('an older Android app that still sends its two switches',()=>{
  const private_=/Union Rail|Corner Shop|Landlord/;
  const rent=()=>createPlan(fixture.db,OWNER_LEDGER,'rent',{accountId:'owner-account',currency:'CAD',merchant:'Landlord',direction:'expense',amountMinor:90000,frequency:'monthly',startDate:after(10),endDate:null});
  it('gets totals of any period, but no shop names and no single payments while they are off',async()=>{
    replies=[look({what:'spending',by:'shop'},{what:'spending',by:'day',from:month.start,to:month.start},{what:'payments'},{what:'bills'}),says('Yes.')];
    await rent();
    expect((await askOld(off)).analysis).toBe('Yes.');
    const [shops,oneDay,payments,bills]=lookedUp(asked[1]).map(item=>item.found);
    expect([shops,oneDay,payments]).toEqual([{unavailable:expect.stringContaining('shop names')},{unavailable:expect.stringContaining('single payments')},{unavailable:expect.stringContaining('single payments')}]);
    expect(bills.bills).toEqual([{date:after(10),currency:'CAD',amount:'900.00'}]);
    expect(asked.join('')).not.toMatch(private_);
    for(const item of facts(asked[0]).categories){expect(item).not.toHaveProperty('largest');expect(item).not.toHaveProperty('usualPayment');}
  });
  it('is not told which payments were at a shop when only single payments are on',async()=>{
    const switches={merchantSummary:false,transactionDetails:true};
    await allowOld(switches);
    replies=[look({what:'payments'},{what:'payments',shop:'Union Rail'}),says('Yes.')];
    await askOld(switches);
    const [all,one]=lookedUp(asked[1]).map(item=>item.found);
    expect(all.payments).toHaveLength(3);
    expect(JSON.stringify(all)).not.toMatch(private_);
    expect(one).toEqual({unavailable:expect.stringContaining('shop names')});
  });
  it('keeps a question about one category away from other categories, income, cash and bills',async()=>{
    await pay({id:'wage',merchant:'Employer',amount:210000,category:'Salary',date:monthsAgo(1),kind:'income'});
    await budget({Food:20000,Travel:60000});
    await fixture.db.prepare("INSERT INTO budget_manual_cash(ledger_id,id,name,currency,amount_minor) VALUES('personal','c','Wallet','CAD',123400)").run();
    replies=[look({what:'income'},{what:'cash'},{what:'bills'},{what:'plan'}),look({what:'spending',by:'category'},{what:'spending',category:'Travel'}),says('Yes.')];
    await askOld(off,{category:'Food'});
    const first=lookedUp(asked[1]).map(item=>item.found),second=lookedUp(asked[2]).map(item=>item.found);
    expect(first.slice(0,3)).toEqual(Array(3).fill({unavailable:'This question is only about Food.'}));
    expect(first[3].categories.map((item:{name:string})=>item.name)).toEqual(['Food']);
    expect(second[0].groups).toEqual([{label:'Food',total:'75.00',payments:2}]);
    expect(second[1]).toEqual({unavailable:'This question is only about Food.'});
    expect(asked[0]+JSON.stringify([first,second])).not.toMatch(/150\.00|600\.00|2100\.00|1234\.00|Salary|Wallet/);
  });
  it('reads no cash, income or bills for one payment',async()=>{
    replies=[look({what:'cash'},{what:'income'},{what:'bills'}),says('Yes.')];
    await askOld(off,{more:{paymentId:'now'}});
    expect(lookedUp(asked.at(-1)!).map(item=>Object.keys(item.found))).toEqual(Array(3).fill(['unavailable']));
  });
});

describe('Ask stops when it is no longer allowed',()=>{
  it('reads cash and income for a question about everything',async()=>{
    await pay({id:'wage',merchant:'Employer',amount:210000,category:'Salary',date:monthsAgo(1),kind:'income'});
    await budget({Food:20000});
    await fixture.db.prepare("INSERT INTO budget_manual_cash(ledger_id,id,name,currency,amount_minor) VALUES('personal','c','Wallet','CAD',123400)").run();
    replies=[look({what:'cash'},{what:'income'}),says('Yes.')];
    await ask(await visit());
    const [cash,income]=lookedUp(asked[1]).map(item=>item.found);
    expect(cash.balances).toEqual([{currency:'CAD',amount:'1234.00',source:expect.any(String)}]);
    expect(income.received).toEqual([{month:monthsAgo(1).slice(0,7),total:'2100.00'}]);
  });

  const revoke:Record<string,()=>Promise<unknown>>={
    'the key is removed':()=>configure('/configuration/openai','DELETE',undefined),
    'the consent is withdrawn in Settings':()=>consent(false),
  };
  it.each(Object.keys(revoke))('stops between two rounds and shows nothing when %s',async name=>{
    const thread=await visit();
    replies=[async()=>{await revoke[name]();return look({what:'payments'});},says('Private answer')];
    expect(await ask(thread)).toBeUndefined();
    expect(thread.turns).toEqual([]);
    expect(thread.status).toBe('unknown');
    expect(asked).toHaveLength(1);
  });
  it('sends nothing more when permission is withdrawn during a look-up',async()=>{
    const read=vi.spyOn(fixture.db,'prepare');
    const text={kind:'text',provider:'openai',from:month.start,to:month.end,endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',configurationRevision:'r1',prompt:'Pulse prompt',
      ask:{selection:whole,periodKey:'month',question,lookups:true,merchantSummary:false,transactionDetails:false}};
    replies=[look({what:'income'}),says('Private answer')];
    const reply=await converse({db:fixture.db,context:OWNER_LEDGER,env:{origin:'https://app.example'}} as never,text as never,'synthetic-key',async()=>!read.mock.calls.length);
    expect(read).toHaveBeenCalled();
    read.mockRestore();
    expect(asked).toEqual(['Pulse prompt']);
    expect(reply).toBeNull();
  });
  it('withholds the answer when the ledger changed meanwhile',async()=>{
    const change=()=>fixture.db.prepare("UPDATE transactions SET amount_minor=-4600 WHERE id='now'").run();
    for(const round of [[async()=>{await change();return says('Obsolete');}],[look({what:'spending'}),async()=>{await pay({id:'extra',merchant:'Corner Shop',amount:100,category:'Food',date:month.start});return says('Obsolete');}]] as Reply[][]){
      replies=round;
      const thread=await visit();
      expect(await ask(thread)).toBeUndefined();
      expect(thread).toMatchObject({turns:[],status:'unknown'});
    }
  });
  it('withholds the answer when only a looked-up payment changed meanwhile',async()=>{
    replies=[look({what:'spending',category:'Food',from:longAgo}),async()=>{
      await fixture.db.prepare("UPDATE transactions SET amount_minor=-9999 WHERE id='old'").run();
      return says('Food was 77.77 CAD then.');
    }];
    const thread=await visit();
    expect(await ask(thread)).toBeUndefined();
    expect(thread.turns).toEqual([]);
  });
});

describe('Ask searches the web only with approved words',()=>{
  const words='Union Station opening hours';
  async function offer(thread:Visit,search=words){
    replies=[says('I can check.',{search})];
    await ask(thread);
    return thread.turns.at(-1)!;
  }
  it('sends only those words to the search, and links without their query string',async()=>{
    searchReply=()=>page('It opens at nine. ([hours](https://shop.example.org/x))','https://shop.example.org/hours?utm_source=openai&id=42#top','https://shop.example.org/hours?again=1','http://plain.example.org/','https://user:pw@example.org/');
    const thread=await visit();
    const turn=await offer(thread);
    expect(turn.reply?.search).toBe(words);
    expect(searches).toEqual([]);
    replies=[says('It opens at nine.')];
    await thread.search(turn);
    expect(searches).toHaveLength(1);
    const {body}=searches[0];
    expect(body.input.endsWith('Query: '+JSON.stringify(words))).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/all right|Food|Travel|45\.00|150\.00|Corner|personal|owner|CAD/);
    expect(asked.at(-1)).toContain('"webResult":{"query":"'+words+'","text":"It opens at nine.');
    expect(asked.at(-1)).not.toMatch(/utm_source|id=42|plain\.example|user:pw/);
    expect(thread.turns.at(-1)?.reply).toMatchObject({answer:'It opens at nine.',steps:[{what:'web',about:words}],sources:[{url:'https://shop.example.org/hours',title:'Opening hours'}]});
    await thread.search(turn);
    expect(searches).toHaveLength(1);
  });
  it.each([['no source',()=>page('Trust me, nine.')],['no safe source',()=>page('Nine.','http://plain.example.org/')],['an error',()=>new Response('no',{status:500})],['no JSON',()=>new Response('oops')]] as const)(
    'reports a search with %s as unavailable',async(_name,reply)=>{
      searchReply=reply;
      const thread=await visit();
      const turn=await offer(thread);
      replies=[says('I could not check.')];
      await thread.search(turn);
      expect(asked.at(-1)).toContain('"unavailable":"The search gave no usable result."');
      expect(asked.at(-1)).not.toMatch(/Trust me|Nine\./);
      expect(thread.turns.at(-1)?.reply).toMatchObject({answer:'I could not check.',sources:[]});
    });
  const refused=['card 12345678','4111 1111 1111 1111','ab','x'.repeat(121),'https://example.org','me@example.org','a\u202eb hours',''];
  it('takes the words from the app and from the AI only when they hold no card, account or web address',async()=>{
    const thread=await visit();
    replies=[says('Yes.')];
    await ask(thread);
    const {change}=thread.sent.find(item=>item.operation==='preview') as {change:PulseText};
    const preview=(web:unknown)=>fixture.request('web',{version:1,operation:'preview',change:{...change,ask:{...change.ask!,web}}});
    expect((await preview(words)).status).toBe(200);
    for(const web of [...refused,7,null,[words]])expect((await preview(web)).status,String(web)).toBe(400);
    for(const search of refused)expect((await offer(await visit(),search)).reply?.search,search).toBeNull();
    expect(searches).toEqual([]);
  });
  it.each(['normal rent 1,200 a month','M5V 3L9 coffee','$40 lunch near Union Station'])('offers "%s", with a price or a place in it',async search=>{
    expect((await offer(await visit(),search)).reply?.search).toBe(search);
  });
  it('sends no ledger facts when permission is withdrawn during the search',async()=>{
    const thread=await visit();
    const turn=await offer(thread);
    asked=[];
    searchReply=async()=>{await configure('/configuration/openai','DELETE',undefined);return page('Nine.','https://shop.example.org/');};
    replies=[says('Private answer')];
    await thread.search(turn);
    expect(thread.turns).toHaveLength(1);
    expect(asked).toEqual([]);
  });
});

describe('Ask checks what the AI said',()=>{
  const one=async(reply:Reply)=>{replies=[reply];return (await ask(await visit()))!;};
  it.each([
    ['its first characters missing','You are doing fine.", "next": ["Why?"], "remember": null}'],
    ['a code fence','```json\n{"answer":"You are doing fine.","next":[]}\n```'],
    ['no JSON at all','You are doing fine.'],
  ])('shows the answer of a reply with %s',async(_name,raw)=>{
    expect((await one(raw)).answer).toBe('You are doing fine.');
  });
  it.each([['its end missing','{"answer":"You are doing fine.","next":["Wh'],['an unknown look-up','{"look":[{"what":"savings"}]}']])('never shows raw JSON as the answer of a reply with %s',async(_name,raw)=>{
    replies=[raw];
    const thread=await visit();
    vi.spyOn(console,'error').mockImplementation(()=>{});
    await ask(thread);
    expect(thread.turns.map(turn=>turn.explanation).join('')).not.toMatch(/[{}"[\]]/);
  });
  it('lists an amount it cannot trace, and not one that was sent or is a sum or difference',async()=>{
    expect((await one(says('Food is 45.00 CAD, both are 195.00 CAD, 105.00 CAD apart. In 2026 you have 1,999.00 CAD and 12.34 CAD.'))).unchecked).toEqual(['1999','12.34']);
    replies=[look({what:'spending',category:'Food',from:longAgo}),says('It was 77.77 CAD.')];
    expect((await ask(await visit()))?.unchecked).toEqual([]);
  });
  it('knows an amount that the person typed, but not one that the AI made up earlier',async()=>{
    const thread=await visit();
    replies=[says('Yes, 200 CAD still fits, 155.00 CAD more than Food. Not 321 CAD.')];
    expect((await ask(thread,'Can I spend 200 CAD on shoes in 3 days?'))?.unchecked).toEqual(['321']);
    replies=[says('200 CAD is fine, 321 CAD is not, and 48.00 CAD is new.')];
    expect((await ask(thread,'And 250 next week?'))?.unchecked).toEqual(['321','48']);
    replies=[says('250 CAD fits.')];
    expect((await ask(thread,'Is 250 too much?'))?.unchecked).toEqual([]);
  });
  it('does not claim to have looked at something that was refused',async()=>{
    replies=[look({what:'payments'},{what:'spending'}),says('Yes.')];
    expect((await askOld(off)).reply.steps.map(step=>step.what)).toEqual(['spending']);
  });
  it('uses the shop names a person grouped, in the facts and in a look-up',async()=>{
    await pay({id:'grouped',merchant:'CORNER SHOP #12',amount:500,category:'Food',date:month.start});
    await saveMerchantAlias(fixture.db,OWNER_LEDGER,{alias:'CORNER SHOP #12',canonical:'Corner Shop'});
    const thread=await visit();
    replies=[look({what:'spending',shop:'Corner Shop',from:month.start}),says('Yes.')];
    await ask(thread);
    expect(lookedUp(asked[1])[0].found.total).toBe('50.00');
    expect(facts(asked[0]).shops.map((shop:{name:string})=>shop.name)).toEqual(['Union Rail','Corner Shop']);
  });
});

describe('Ask remembers only what a person agreed to',()=>{
  const note='You want short answers.';
  const notes=async()=>(await fixture.clients().web.read()).memory.filter(item=>item.value.type==='note').map(item=>item.value);
  it('waits with saving a note while an answer is on its way, so that answer is not lost',async()=>{
    replies=[says('Yes.',{remember:note})];
    const thread=await visit();
    await ask(thread);
    let release!:(value:unknown)=>void;
    replies=[()=>new Promise(resolve=>{release=resolve;})];
    const second=ask(thread,'And now?');
    await vi.waitFor(()=>expect(asked).toHaveLength(2));
    await thread.keep(thread.turns[0],true);
    expect(await notes()).toEqual([]);
    release(says('Fine.'));
    expect((await second)?.answer).toBe('Fine.');
    await thread.keep(thread.turns[0],true);
    expect(await notes()).toHaveLength(1);
  });
  it('saves a note only after yes, sends it with the next question and does not offer it again',async()=>{
    replies=[says('Yes.',{remember:note})];
    const thread=await visit();
    await ask(thread);
    expect(thread.turns[0].reply?.remember).toBe(note);
    expect(await notes()).toEqual([]);
    expect(facts(asked[0]).aboutThem).toBeUndefined();
    await thread.keep(thread.turns[0],false);
    expect(thread.turns[0].memory).toBe('declined');
    expect(await notes()).toEqual([]);

    expect((await ask(thread,'And now?'))?.remember).toBeNull();
    const next=await visit();
    await ask(next);
    await next.keep(next.turns[0],true);
    expect(next.turns[0].memory).toBe('saved');
    expect(await notes()).toEqual([{type:'note',text:note}]);
    const again=await ask(next,'And next month?');
    expect(facts(asked.at(-1)!).aboutThem).toEqual([note]);
    expect(again?.remember).toBeNull();
    const other=await visit();
    await ask(other,'A new visit?');
    expect(facts(asked.at(-1)!).aboutThem).toEqual([note]);
  });
  it.each(['See https://example.org for more.','Your card is 12345678.','<b>You like tea</b>','x'.repeat(161),'ab'])('never offers to remember "%s"',async remember=>{
    replies=[says('Yes.',{remember})];
    expect((await ask(await visit()))?.remember).toBeNull();
  });
});

describe('the page accepts the server’s own preview of what it asked for',()=>{
  // The server repeats the request field by field and the page compares it in the same order.
  const accepted=async(thread:Visit)=>{
    replies=[says('Fine.',{search:'Union Station opening hours'})];
    await thread.send(question);
    expect(thread.status).toBe('done');
    const [preview,confirm]=thread.sent.slice(-2) as {change:PulseText}[];
    expect(confirm.change).toEqual(preview.change);
    expect(thread.turns.at(-1)?.explanation).toBe('Fine.');
    return thread.sent.at(-1)! as Extract<PulseRequest,{operation:'confirm'}>;
  };
  const cases:Record<string,Partial<EvidenceScope>>={
    'a month':{},'a day':{day:month.start},'several days':{day:month.start,throughDay:month.start},'one payment':{day:month.start,paymentId:'rail'},'a category':inside('Food'),
  };
  it.each(Object.keys(cases))('for %s, then with the conversation, then with approved search words',async name=>{
    const thread=await visit(cases[name]);
    await accepted(thread);
    const second=await accepted(thread);
    expect((second.change as PulseText).ask).toMatchObject({lookups:true,history:[{question,answer:'Fine.'}]});
    const turn=thread.turns.at(-1)!;
    replies=[says('It opens at nine.')];
    await thread.search(turn);
    expect(thread.status).toBe('done');
    expect(thread.turns.at(-1)?.explanation).toBe('It opens at nine.');
    const third=thread.sent.at(-1) as Extract<PulseRequest,{operation:'confirm'}>;
    expect((third.change as PulseText).ask).toMatchObject({...cases[name].day?{day:month.start}:{},web:'Union Station opening hours'});
  });
  it('for a budget question, with its amounts',async()=>{
    const budgetRevision=await budget({Food:20000});
    const thread=await visit({...inside('Food'),budgetMode:'tracking',budgetRevision});
    const request=await accepted(thread);
    expect((request.change as PulseText).ask).toMatchObject({budgetMode:'tracking',budgetRevision,budgetAmounts:{planned:20000,remaining:15500}});
    replies=[says('It opens at nine.')];
    await thread.search(thread.turns.at(-1)!);
    expect(thread.turns.at(-1)?.explanation).toBe('It opens at nine.');
  });
  it('for shop names and single payments',async()=>{
    const request=await accepted(await visit());
    expect((request.change as PulseText).ask).toMatchObject({merchantSummary:true,transactionDetails:true});
    expect(asked.at(-1)).toContain('Union Rail');
  });
});

describe('Ask after the last review',()=>{
  // What the AI receives first for one question.
  const sentFor=async(thread:Visit)=>{replies=[says('Yes.')];await ask(thread);return facts(asked.at(-1)!);};
  it('never sends another company’s key to the search',async()=>{
    await configure('/configuration','PUT',{provider:'deepseek',endpoint:'https://api.deepseek.com/chat/completions',model:'fixture',credential:'other-key'});
    const revision=await keyRevision('deepseek');
    await consent(true,'deepseek');
    const sentTo:string[]=[];
    vi.stubGlobal('fetch',async(url:unknown)=>{
      sentTo.push(new URL(String(url)).hostname);
      return Response.json({choices:[{message:{content:JSON.stringify(says('I can check.',{search:'Union Station opening hours'}))}}]});
    });
    const thread=await visit();
    Object.assign((thread as unknown as {context:AskContext}).context.config!,{provider:'deepseek',revision});
    expect((await ask(thread))?.search).toBeNull();
    const change=structuredClone(thread.sent.find(item=>item.operation==='preview')!.change) as PulseText;
    change.ask={...change.ask!,web:'Union Station opening hours'};
    await expect(send({version:1,operation:'preview',change})).rejects.toThrow();
    expect(sentTo).toEqual(['api.deepseek.com']);
  });
  it('counts one account once, and a credit card not at all',async()=>{
    const account=(id:string)=>({id,name:id,currency:'CAD'}),observedAt=new Date().toISOString();
    const synced=['owner-account','card'].map(accountId=>({accountId,currency:'CAD',amountMinor:100000,observedAt,stale:0}));
    const typed=[{id:'c',name:'Chequing',currency:'CAD',amountMinor:100000,accountId:'owner-account'}];
    expect(fundingInputs([account('owner-account')],typed,synced,new Date()).map(row=>[row.source,row.sourceMinor])).toEqual([['manual',100000]]);
    await fixture.db.prepare("UPDATE accounts SET kind='credit' WHERE id='owner-account'").run().catch(()=>{});
    expect((await readCashAccounts(fixture.db,OWNER_LEDGER)).every(row=>row.id!=='card')).toBe(true);
  });
  it('knows the last 7 days also when the question is about one day or an earlier month',async()=>{
    const day=(back:number)=>new Date(Date.parse(today)-back*86400000).toISOString().slice(0,10);
    await pay({id:'y',merchant:'Corner Shop',amount:2000,category:'Food',date:day(1)});
    await pay({id:'t',merchant:'Corner Shop',amount:100,category:'Food',date:today});
    const thread=await visit({selection:{...whole,from:today,to:today},periodKey:'today'});
    const food=(await sentFor(thread)).categories.find((item:{name:string})=>item.name==='Food');
    expect(Number(food.last7Days)).toBeGreaterThanOrEqual(21);
    expect(food.total).toBe('1.00');
  });
  it('counts provisional payments when the page does',async()=>{
    await fixture.db.prepare("UPDATE transactions SET status='provisional' WHERE id='rail'").run();
    const thread=await visit({selection:{...whole,lens:'with_provisional'}});
    const {services}=thread as unknown as {services:{read(scope:ChartSelection):Promise<unknown>}};
    services.read=async scope=>chartSeries(await readLedgerReport(fixture.db,OWNER_LEDGER,{...scope,...scope.filters,includeProvisional:true}),scope);
    replies=[look({what:'spending',from:month.start}),says('Yes.')];
    await ask(thread);
    const sent=facts(asked[0]);
    expect([sent.total,sent.months.at(-1).total,lookedUp(asked[1])[0].found.total]).toEqual(['195.00','195.00','195.00']);
  });
  it('says that bills could not be read instead of sending none',async()=>{
    await fixture.db.prepare('DROP TABLE recurring_plans').run();
    const thread=await visit();
    expect((await sentFor(thread)).bills).toMatch(/could not be read/);
  });
  it.each([['You have CAD 450 left.',['450']],['Il reste 1\u202f234,56 $.',['1234.56']],['Il reste 45,00 $.',[]],['Quedan 1.234,56 CAD.',['1234.56']],['Quedan 1.234 CAD.',['1234']],['You have 45,000 CAD.',[]],['In 2026 you paid 2 bills.',[]]])('reads the amounts in “%s”',(answer,unchecked)=>{
    expect(askReply(JSON.stringify({answer}),'{"total":"45.00"}').unchecked).toEqual(unchecked);
  });
});

it('gives an older Android app settings that it can read, and the new one everything',async()=>{
  const {web}=fixture.clients();
  await web.read();
  const expiresAt=Math.floor(Date.now()/1000)+86400;
  for(const value of [{type:'note',text:'You want short answers.'},{type:'discoveries',mode:'off'},{type:'summary',frequency:'weekly'}] as const)
    await (await web.review({remember:{value,origin:'explicit',expiresAt}})).approve();
  const saved=async(memory:string)=>(await (await fixture.request('owner',{version:1,operation:'read'},memory)).json()).settings.memory.map((item:{value:{type:string}})=>item.value.type).sort();
  expect(await saved('')).toEqual(['summary']);
  expect(await saved('2')).toEqual(['discoveries','note','summary']);
  expect((await web.read()).memory).toHaveLength(3);
});
