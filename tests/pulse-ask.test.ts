import {describe,expect,it,vi} from 'vitest';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import {chartSeries} from '../shared/spending-series';
import {budgetFacts} from '../shared/ask-budget';
import {localeTags} from '../shared/i18n/locales';
import {askCopy,understands} from '../shared/i18n/ask';
import {AskThread,type AskContext} from '../shared/ask-thread';
import {askConfig,askServer,spoken} from './helpers/ask-server';
import {askFacts,askAnswer,askSelection} from '../shared/pulse-ask';

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const selection={selection:march,periodKey:'month'} as const;
const current=chartSeries(report(march,today),march)!;
const previous=chartSeries(report(february,prior),february)!;
const selectedBudget={...march,filters:{category:'Travel',currency:null}};
const expense={category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:35000,varianceMinor:15000};
const budget={mode:'tracking',summary:{month:'2026-03',categories:[expense]},settings:{revision:5,currency:'CAD',preferredMode:'tracking'},
  activity:[{id:'rail',date:'2026-03-08',category:'Travel',activityMinor:-35000,kind:'expense'}]};
const evidence={selection:selectedBudget,periodKey:'month',budgetMode:'tracking',budgetRevision:5} as const;
const spent=[purchase('rail',35000)];
const read=async(scope:ChartSelection)=>scope.from===march.from?current:previous;

const open=(server=askServer(identity),context:Partial<AskContext>={})=>new AskThread({identity,evidence:selection,config:askConfig,...context},{read,send:server.send},()=>{});
const aiQuestion='Why the increase?';

describe('Pulse Ask happy',()=>{
  it('labels the entire selected interval and counts just its payments',async()=>{
    const interval={...selection,day:'2026-03-07',throughDay:'2026-03-08'};
    expect(askCopy('en').scope(interval)).toBe('Mar 7–8, 2026');
    const facts=await askFacts(identity,interval,read);
    expect(askAnswer(facts,'Total')).toMatchObject({total:20500,delta:null});
  });
  it('distinguishes a spending total from evidence of unusual expenses',async()=>{
    const facts=await askFacts(identity,{...selection,day:'2026-03-07',throughDay:'2026-03-08'},read);
    const answer=askAnswer(facts,'Which expenses were unusual?');
    const copy=askCopy('en');
    expect(copy.comparison(answer)).toContain("A total alone can't show which expenses were unusual.");
    expect(copy.t('done')).toBe('Results ready');
  });
  it.each(['What is the weather?','What is my largest category?'])('shows no amount for "%s", keeps the text and offers what it can answer',async question=>{
    for(const context of [selection,evidence]){
      const read=vi.fn(async(scope:ChartSelection)=>scope.from===march.from?current:previous);
      const thread=new AskThread({identity,evidence:context},{read,send:vi.fn()},()=>{});
      thread.edit(question);
      await thread.ask();
      expect(thread).toMatchObject({status:'unanswered',turns:[],draft:question});
      expect(read).not.toHaveBeenCalled();
      expect(understands(question,context)).toBe(false);
    }
  });
  it('knows its own questions in every language, a plan question only on a plan, and a plain exclusion',()=>{
    for(const locale of localeTags){
      const {t,starters}=askCopy(locale);
      for(const question of [t('changed'),t('spent'),...starters(selection),t('exclude')+' rail'])expect(understands(question,selection),question).toBe(true);
      for(const question of [...starters(evidence),t('leftHere')])expect([understands(question,evidence),understands(question,selection)],question).toEqual([true,false]);
      expect(understands(t('changed'),evidence)).toBe(false);
    }
    for(const question of ['total','spending','What is the total?','一共花了多少？','合計は？','Quel est le total ?','¿Cuál es el total?'])expect([understands(question,selection),understands(question+' last year',selection)],question).toEqual([true,false]);
    expect(['What if I leave out rail?','and without rail','How much did I spend without rail?'].every(question=>understands(question,selection))).toBe(true);
  });
  it('answers a budget on this device, and sends its amounts along with a question for the AI',async()=>{
    const server=askServer(identity);
    const thread=new AskThread({identity,evidence,config:askConfig},{
      read:async()=>chartSeries(report(selectedBudget,spent),selectedBudget),budget:async()=>budget,send:server.send,
    },()=>{});
    await thread.send('How much is left?');
    expect(thread.turns[0].answer.budget).toEqual({mode:'tracking',planned:50000,remaining:15000});
    expect(server.send).not.toHaveBeenCalled();
    await thread.send('Can I afford a trip?');
    expect(server.asked[0].ask).toMatchObject({budgetMode:'tracking',budgetRevision:5,budgetAmounts:{planned:50000,remaining:15000}});
    expect(thread.turns).toHaveLength(2);
  });
  it('carries the conversation into the next question, but only what this company already received',async()=>{
    const server=askServer(identity,{answer:()=>spoken('Rail rose. '+'x'.repeat(2000))}),thread=open(server);
    const history=async(question:string)=>{await thread.send(question);return server.asked.at(-1)!.ask!.history;};
    await thread.send('What changed?');
    expect(await history(aiQuestion)).toBeUndefined();
    const next=await history('And next month?');
    expect(next).toEqual([{question:aiQuestion,answer:expect.stringMatching(/^Rail rose\. x+…$/)}]);
    expect(next![0].answer.length).toBeLessThanOrEqual(1500);
    for(const question of ['Three','Four','Five'])await history(question);
    expect((await history('Six'))!.map(turn=>turn.question)).toEqual(['Three','Four','Five']);
    for(const turn of thread.turns)if(turn.shared)turn.shared.revision='an earlier key';
    expect(await history('Seven')).toBeUndefined();
  });
  it('distinguishes a rejected attempt from uncertain completion in every locale',async()=>{
    const server=askServer(identity),thread=open(server);
    server.fail('confirm',Object.assign(Error('Private response'),{code:'ask_not_sent'}));
    await thread.send(aiQuestion);
    expect(thread).toMatchObject({status:'notSent',draft:aiQuestion,turns:[]});
    const messages=localeTags.map(locale=>askCopy(locale).t('notSent'));
    expect(new Set(messages).size).toBe(localeTags.length);
    expect(messages.join(' ')).not.toMatch(/Private response|charged|收费|收費|料金|factur|cobrado/i);
  });
  it.each([
    ['provider_authentication',undefined,'providerAuth'],
    ['provider_rate_limit',undefined,'providerLimit'],
    ['provider_error',422,'providerAuth'],
    ['provider_error',429,'providerLimit'],
    ['provider_error',503,'provider'],
    ['preview_changed',409,null],
    ['request_failed',503,null],
  ] as const)('maps %s %s to a local notice, and never sends again by itself',async(code,status,notice)=>{
    const server=askServer(identity),thread=open(server);
    server.fail('confirm',Object.assign(Error('Private provider response'),{code,status}));
    await thread.send(aiQuestion);
    expect(thread.status).toBe(notice?'provider':'unknown');
    expect(thread.notice).toBe(notice);
    expect(server.steps().filter(step=>step==='confirm')).toHaveLength(1);
    if(notice)expect(askCopy('fr').t(notice)).not.toBe(askCopy('en').t(notice));
  });
  it('reconciles CAD 120 and excludes rail and its refund from a separate scenario',async()=>{
    const before=JSON.stringify([today,prior]);
    const facts=await askFacts(identity,selection,read);
    const actual=askAnswer(facts,'Why the CAD 120 increase?');
    expect(actual).toMatchObject({total:19500,delta:12000,scenario:null,currency:'CAD'});
    expect(actual.rows.map(row=>row.id)).toEqual(['rail','hotel','bar','return']);
    const changed=askAnswer(facts,'What if I leave out rail?');
    expect(changed).toMatchObject({total:2500,delta:-5000,scenario:'rail'});
    expect(changed.rows.map(row=>row.id)).toEqual(['hotel','bar']);
    expect(changed.previousRows.map(row=>row.id)).toEqual(['bus','cab','room']);
    expect(askAnswer(facts,'What changed?').delta).toBe(12000);
    expect(JSON.stringify([today,prior])).toBe(before);
  });
  it('checks both budget modes against actual linked rows and retains the active plan',async()=>{
    const copy=askCopy('en');
    expect(copy.starters(evidence)[0]).toBe('How much is left for Travel?');
    const series=chartSeries(report(selectedBudget,spent),selectedBudget)!;
    const read=vi.fn(async()=>series);
    const facts=await askFacts(identity,evidence,read,{budget:async()=>budget});
    expect(read).toHaveBeenCalledOnce();
    const answer=askAnswer(facts,copy.starters(evidence)[0]);
    expect(answer).toMatchObject({comparison:null,previousRows:[],delta:null});
    expect(copy.plan(answer.budget!,answer.total,answer.currency)).toEqual({
      basis:'You’ve spent 350.00 CAD of your 500.00 CAD plan.',outcome:'You have 150.00 CAD left in your plan.',
    });
    expect(budgetFacts(evidence,budget,spent)).toEqual({mode:'tracking',planned:50000,remaining:15000});
    const envelope={...budget,mode:'envelope',settings:{...budget.settings,preferredMode:'envelope'},summary:{
      month:'2026-03',categories:[{category:'Travel',assignedMinor:50000,activityMinor:-35000,availableMinor:17000,openingMinor:2000}]}};
    const funded=budgetFacts({...evidence,budgetMode:'envelope'},envelope,spent);
    expect(funded).toEqual({mode:'envelope',planned:50000,remaining:17000});
    expect(copy.plan(funded,35000,'CAD').basis).toContain('20.00 CAD');
    expect(copy.plan(funded,35000,'CAD').outcome).toBe('You have 170.00 CAD left in this envelope.');
    expect(copy.plan({...funded,remaining:-500},50500,'CAD').outcome).toBe('This envelope is short by 5.00 CAD.');
    expect(copy.plan({...funded,remaining:50500},-500,'CAD').basis).toContain('Net refunds');
  });
  it('keeps one payment and one day separate from full-period totals',async()=>{
    const scope={...selection,paymentId:'return',day:march.to};
    const facts=await askFacts(identity,scope,read);
    expect(askAnswer(facts,'How much?')).toMatchObject({total:-1000,delta:null,rows:[{id:'return'}]});
    expect(askSelection(identity,scope)).toEqual(march);
  });
});
it('brings back a question for the AI after a payment, although the ledger alone cannot place its words',async()=>{
  const server=askServer(identity),context={evidence:{...selection}};
  const question='How much did I spend on coffee?';
  const thread=open(server,context);
  await thread.send('What changed?');
  await thread.send(question);
  thread.remember(thread.turns[1],'rail');
  const back=open(server,context);
  await back.open();
  expect(back.status).toBeNull();
  expect(back.turns.map(turn=>turn.question)).toEqual(['What changed?',question]);
  expect(back.returned).toEqual({index:1,paymentId:'rail'});
  expect(server.asked).toHaveLength(1);
});
describe('Pulse Ask field',()=>{
  // The reply to a question for the AI, held until the test lets it go.
  async function sent(){
    let answer!:(error?:unknown)=>void;
    const held=new Promise<void>((resolve,reject)=>{answer=error=>error?reject(error):resolve();});
    const thread=open(askServer(identity,{answer:async()=>{await held;return spoken('Rail rose.');}}));
    thread.edit(aiQuestion);
    const done=thread.send();
    expect([thread.draft,thread.outgoing]).toEqual(['',aiQuestion]);
    await vi.waitFor(()=>expect(thread.status).toBe('waiting'));
    return {thread,done,answer};
  }
  it('is empty the moment a question is sent, and stays empty with the answer',async()=>{
    const {thread,done,answer}=await sent();
    answer();
    await done;
    expect([thread.draft,thread.outgoing,thread.turns[0].question]).toEqual(['','',aiQuestion]);
  });
  it.each(['a failure','Stop','leaving'])('gets the question back once, after %s',async how=>{
    const {thread,done,answer}=await sent();
    if(how==='Stop')thread.stop();
    if(how==='leaving')thread.close();
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing,thread.turns]).toEqual([aiQuestion,'',[]]);
  });
  it('keeps the next question, and leaves the failed one in view',async()=>{
    const {thread,done,answer}=await sent();
    thread.edit('And next month?');
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing]).toEqual(['And next month?',aiQuestion]);
  });
});
describe('Pulse Ask declined notes',()=>{
  async function answered(notes:string[]){
    const thread=open(askServer(identity,{answer:()=>spoken('Fine.',{remember:notes.shift()??null})}));
    await thread.send('Am I doing all right?');
    return thread;
  }
  it('does not offer a declined note again, although case, spaces and the last full stop differ',async()=>{
    const thread=await answered(['You like tea on Fridays.','  you   like tea on fridays  ']);
    expect(thread.turns[0].reply?.remember).toBe('You like tea on Fridays.');
    await thread.keep(thread.turns[0],false);
    expect(thread.turns[0].memory).toBe('declined');
    await thread.send('And now?');
    expect(thread.turns[1].reply?.remember).toBeNull();
  });
  it('still offers a different note after a decline',async()=>{
    const thread=await answered(['You like tea on Fridays.','You prefer short answers.']);
    await thread.keep(thread.turns[0],false);
    await thread.send('And now?');
    expect(thread.turns[1].reply?.remember).toBe('You prefer short answers.');
  });
});
describe('Pulse Ask web search',()=>{
  const words='Union Station opening hours';
  // The first question brings the offer. What happens to the search itself differs for each test.
  async function offered(searching?:()=>unknown){
    const server=askServer(identity,{answer:async change=>{
      if(!change.ask?.web)return spoken('I can check.',{search:words});
      await searching?.();
      return spoken('It opens at nine.');
    }});
    const thread=open(server);
    await thread.send('Am I doing all right?');
    return {server,thread,turn:thread.turns[0]};
  }
  it('keeps the next question that was typed before or during the search',async()=>{
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    const {thread,turn}=await offered(()=>held);
    thread.edit('My next question');
    const search=thread.search(turn);
    await vi.waitFor(()=>expect(thread.status).toBe('waiting'));
    release();
    await search;
    expect(thread.turns.at(-1)?.explanation).toBe('It opens at nine.');
    expect(thread.draft).toBe('My next question');
  });
  it('offers a search again only when it was certainly not sent',async()=>{
    const errors=[{code:'ask_not_sent',status:409},{code:'request_failed',status:503}];
    const {thread,turn}=await offered(()=>{throw Object.assign(Error(),errors.shift());});
    await thread.search(turn);
    expect([thread.status,turn.searched]).toEqual(['notSent',false]);
    await thread.search(turn);
    expect([thread.status,turn.searched]).toEqual(['unknown',true]);
  });
  it('does not speak of a charge when the connection fails before the search is sent',async()=>{
    const {server,thread,turn}=await offered();
    server.fail('preview text');
    await thread.search(turn);
    expect(thread.status).toBe('failed');
    expect(turn.searched).toBeFalsy();
  });
});
describe('Pulse Ask failure',()=>{
  it('retains provisional, category, source currency and 3,001 rows across years',async()=>{
    const selected={...march,from:'2022-01-01',lens:'with_provisional' as const,filters:{category:'Travel',currency:'CAD'}};
    const rows=Array.from({length:3001},(_,i)=>purchase('p'+i,100,{status:i?'confirmed':'provisional'}));
    const current=chartSeries(report(selected,rows),selected)!;
    const read=vi.fn(async scope=>scope.from===selected.from?current:null);
    const facts=await askFacts(identity,{selection:selected,periodKey:'custom'},read);
    expect(askAnswer(facts,'Total')).toMatchObject({total:300100,delta:null});
    expect(read.mock.calls[0][0]).toEqual(selected);
    expect(facts.current.scope.lens).toBe('with_provisional');
  });
  it('refuses stale revisions, wrong owners, extra data and missing payments',async()=>{
    const reader=vi.fn(read);
    await expect(askFacts({...identity,userId:'B'},selection,reader)).rejects.toThrow();
    expect(reader).not.toHaveBeenCalled();
    await expect(askFacts(identity,{selection:{...march,revision:'old'}},read)).rejects.toThrow();
    await expect(askFacts(identity,{...selection,paymentId:'missing'},read)).rejects.toThrow();
    for(const key of ['wealth','receipt','note']){
      const rows=today.map(row=>({...row,[key]:'secret'}));
      expect(chartSeries(report(march,rows),march)).toBeNull();
    }
  });
  it('rejects a changed plan or unverified payments',()=>{
    expect(()=>budgetFacts({...evidence,budgetRevision:6},budget,spent)).toThrow();
    expect(()=>budgetFacts({...evidence,budgetMode:'envelope'},budget,spent)).toThrow();
    expect(()=>budgetFacts(evidence,budget,[purchase('other',35000)])).toThrow();
    expect(()=>budgetFacts(evidence,budget,[purchase('rail',35001)])).toThrow();
  });
  it('never guesses an exclusion or substitutes a spending report for budget facts',async()=>{
    const facts=await askFacts(identity,selection,read);
    expect(()=>askAnswer(facts,'Exclude a missing merchant')).toThrow();
    await expect(askFacts(identity,{...selection,budgetMode:'tracking'},read)).rejects.toThrow();
  });
});
