import {describe,expect,it,vi} from 'vitest';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import {chartSeries} from '../shared/spending-series';
import {budgetFacts} from '../shared/ask-budget';
import {localeTags} from '../shared/i18n/locales';
import {askCopy,understands} from '../shared/i18n/ask';
import {AskThread,type AskServices} from '../shared/ask-thread';
import type {PulseRequest} from '../shared/pulse-operations';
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

const config={provider:'openai',revision:'c1',model:'fixture'} as const;
const reviewQuestion:AskServices['send']=async body=>{
  if(body.operation!=='preview'||body.change.kind!=='text')throw Error('Unexpected preview');
  return {version:1,operation:'preview',...identity,
    proof:{previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300},
    disclosure:{...body.change,endpoint:'https://example.org',model:config.model,configurationRevision:config.revision,prompt:'Review'}};
};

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
      const thread=new AskThread({identity,evidence:context,detailsAllowed:false},{read,send:vi.fn()},()=>{});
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
    for(const question of ['total','What is the total?','一共花了多少？','合計は？','Quel est le total ?','¿Cuál es el total?'])expect([understands(question,selection),understands(question+' last year',selection)],question).toEqual([true,false]);
    expect(['What if I leave out rail?','and without rail','How much did I spend without rail?'].every(question=>understands(question,selection))).toBe(true);
  });
  it('follows sharing stopped in another window, never turns a field back on, and leaves an open review alone',async()=>{
    let settings={...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,memory:[],
      sharing:[{provider:'openai',configurationRevision:'c1',merchantSummary:true,transactionDetails:true}]};
    const send=vi.fn(async(body:PulseRequest,signal:AbortSignal)=>body.operation==='read'?{version:1,operation:'read',settings} as never:reviewQuestion(body,signal));
    const shown:boolean[]=[];
    const thread:AskThread=new AskThread({identity,evidence:selection,config,detailsAllowed:true},{read,send},()=>shown.push(thread.fields.merchantSummary));
    await thread.open();
    expect(thread.fields).toEqual({merchantSummary:true,transactionDetails:true});
    thread.toggle('merchantSummary');
    shown.length=0;
    settings={...settings,revision:2,sharing:[{...settings.sharing[0],transactionDetails:false}]};
    await thread.recheck();
    expect(thread.saved).toEqual({merchantSummary:true,transactionDetails:false});
    expect(thread.fields).toEqual({merchantSummary:false,transactionDetails:false});
    expect(shown).not.toContain(true);
    thread.edit('What changed?');
    await thread.preview();
    const {review}=thread,calls=send.mock.calls.length;
    settings={...settings,revision:3,sharing:[]};
    await thread.recheck();
    expect(thread.review).toBe(review);
    expect(send).toHaveBeenCalledTimes(calls);
  });
  it('answers a budget locally even when a provider is configured',async()=>{
    const send=vi.fn();
    const thread=new AskThread({identity,evidence,config,detailsAllowed:true},{
      read:async()=>chartSeries(report(selectedBudget,spent),selectedBudget),budget:async()=>budget,send,
    },()=>{});
    thread.edit('How much is left?');
    await thread.preview();
    expect(thread.review).toBeNull();
    await thread.confirm();
    await thread.ask();
    expect(thread.turns[0].answer.budget).toEqual({mode:'tracking',planned:50000,remaining:15000});
    expect(send).not.toHaveBeenCalled();
    thread.edit('What is left?');
    thread.toggleBudget();
    thread.edit('Changed question');
    await thread.preview();
    expect(send).not.toHaveBeenCalled();
    thread.toggleBudget();
    send.mockImplementation(reviewQuestion);
    await thread.preview();
    expect(thread.review?.change.ask).toMatchObject({budgetMode:'tracking',budgetRevision:5,budgetAmounts:{planned:50000,remaining:15000}});
    thread.toggleBudget();
    await thread.confirm();
    expect(send).toHaveBeenCalledOnce();
    expect(thread.review).toBeNull();
  });
  it('withdraws the reviewed send when the question changes',async()=>{
    const send=vi.fn(reviewQuestion);
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{read,send},()=>{});
    thread.edit('What changed?');
    await thread.preview();
    expect(thread.review).not.toBeNull();
    thread.edit('What changed most?');
    expect(thread.review).toBeNull();
    await thread.confirm();
    expect(send).toHaveBeenCalledOnce();
  });
  it('carries the conversation into the next reviewed question, but never what sharing no longer allows',async()=>{
    const sharing={provider:'openai',configurationRevision:'c1',merchantSummary:true,transactionDetails:false} as const;
    const send:AskServices['send']=async(body,signal)=>{
      if(body.operation==='read')return {version:1,operation:'read',settings:{...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[sharing],memory:[]}};
      if(body.operation==='confirm')return {version:1,operation:'confirm',analysis:'Rail rose. '+'x'.repeat(2000)};
      return reviewQuestion(body,signal);
    };
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{read,send},()=>{});
    await thread.open();
    const history=async(question:string)=>{thread.edit(question);await thread.preview();return thread.review?.change.ask?.history;};
    await thread.ask('What changed?');
    expect(await history('Why the increase?')).toBeUndefined();
    await thread.confirm();
    const next=await history('And next month?');
    expect(next).toEqual([{question:'Why the increase?',answer:expect.stringMatching(/^Rail rose\. x+…$/)}]);
    expect(next![0].answer.length).toBeLessThanOrEqual(1500);
    thread.toggle('merchantSummary');
    expect(await history('And next month?')).toBeUndefined();
    thread.toggle('merchantSummary');
    for(const question of ['Two','Three','Four','Five']){await history(question);await thread.confirm();}
    expect((await history('Six'))!.map(turn=>turn.question)).toEqual(['Three','Four','Five']);
    expect(thread.review).not.toBeNull();
  });
  it('distinguishes a rejected attempt from uncertain completion in every locale',async()=>{
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{
      read,
      send:async(body,signal)=>{
        if(body.operation==='confirm')throw Object.assign(Error('Private response'),{code:'ask_not_sent'});
        return reviewQuestion(body,signal);
      },
    },()=>{});
    thread.edit('What changed?');
    await thread.preview();
    await thread.confirm();
    expect(thread.status).toBe('notSent');
    expect(thread.review).toBeNull();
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
  ] as const)('maps %s %s to a local notice on confirm',async(code,status,notice)=>{
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{
      read,
      send:async(body,signal)=>{
        if(body.operation==='confirm')throw Object.assign(Error('Private provider response'),{code,status});
        return reviewQuestion(body,signal);
      },
    },()=>{});
    thread.edit('What changed?');
    await thread.preview();
    expect(thread.review).toBeTruthy();
    await thread.confirm();
    expect(thread.status).toBe(notice?'provider':'unknown');
    expect(thread.notice).toBe(notice);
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
  const send:AskServices['send']=async(body,signal)=>body.operation==='confirm'?{version:1,operation:'confirm',analysis:'About 20 CAD.'}:reviewQuestion(body,signal);
  const context={identity,evidence:{...selection},config,detailsAllowed:false};
  const question='How much did I spend on coffee?';
  const thread=new AskThread(context,{read,send},()=>{});
  await thread.ask('What changed?');
  thread.edit(question);
  await thread.preview();
  await thread.confirm();
  thread.remember(thread.turns[1],'rail');
  const back=new AskThread(context,{read,send},()=>{});
  await back.open();
  expect(back.status).toBeNull();
  expect(back.turns.map(turn=>turn.question)).toEqual(['What changed?',question]);
  expect(back.returned).toEqual({index:1,paymentId:'rail'});
});
describe('Pulse Ask field',()=>{
  // The reply to an approved question, held until the test lets it go.
  async function approved(){
    let answer!:(error?:unknown)=>void;
    const held=new Promise<void>((resolve,reject)=>{answer=error=>error?reject(error):resolve();});
    const send:AskServices['send']=async(body,signal)=>{
      if(body.operation!=='confirm')return reviewQuestion(body,signal);
      await held;
      return {version:1,operation:'confirm',analysis:'Rail rose.'};
    };
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{read,send},()=>{});
    thread.edit('Why the increase?');
    await thread.preview();
    expect([thread.draft,thread.outgoing]).toEqual(['Why the increase?','']);
    const done=thread.confirm();
    expect([thread.draft,thread.outgoing]).toEqual(['','Why the increase?']);
    return {thread,done,answer};
  }
  it('is empty once an approved question is sent, and stays empty with the answer',async()=>{
    const {thread,done,answer}=await approved();
    answer();
    await done;
    expect([thread.draft,thread.outgoing,thread.turns[0].question]).toEqual(['','','Why the increase?']);
  });
  it.each(['a failure','Stop','leaving'])('gets the question back after %s',async how=>{
    const {thread,done,answer}=await approved();
    if(how==='Stop')thread.stop();
    if(how==='leaving')thread.close();
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing,thread.turns]).toEqual(['Why the increase?','',[]]);
  });
  it('keeps the next question, and leaves the failed one in view',async()=>{
    const {thread,done,answer}=await approved();
    thread.edit('And next month?');
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing]).toEqual(['And next month?','Why the increase?']);
  });
  it('shows a failed question once, in the field, when nothing new was typed',async()=>{
    const {thread,done,answer}=await approved();
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing]).toEqual(['Why the increase?','']);
  });
  it('does not show a stopped question twice either',async()=>{
    const {thread,done,answer}=await approved();
    thread.stop();
    answer(Error('offline'));
    await done;
    expect([thread.draft,thread.outgoing]).toEqual(['Why the increase?','']);
  });
});
describe('Pulse Ask declined notes',()=>{
  async function answered(notes:string[]){
    const send:AskServices['send']=async(body,signal)=>{
      if(body.operation!=='confirm')return reviewQuestion(body,signal);
      const remember=notes.shift()??null;
      return {version:1,operation:'confirm',analysis:'Fine.',reply:{answer:'Fine.',next:[],remember,unchecked:[],steps:[],search:null,sources:[]}};
    };
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{read,send},()=>{});
    thread.edit('Am I doing all right?');
    await thread.preview();
    await thread.confirm();
    return thread;
  }
  it('does not offer a declined note again, although case, spaces and the last full stop differ',async()=>{
    const thread=await answered(['You like tea on Fridays.','  you   like tea on fridays  ']);
    expect(thread.turns[0].reply?.remember).toBe('You like tea on Fridays.');
    await thread.keep(thread.turns[0],false);
    expect(thread.turns[0].memory).toBe('declined');
    thread.edit('And now?');
    await thread.preview();
    await thread.confirm();
    expect(thread.turns[1].reply?.remember).toBeNull();
  });
  it('still offers a different note after a decline',async()=>{
    const thread=await answered(['You like tea on Fridays.','You prefer short answers.']);
    await thread.keep(thread.turns[0],false);
    thread.edit('And now?');
    await thread.preview();
    await thread.confirm();
    expect(thread.turns[1].reply?.remember).toBe('You prefer short answers.');
  });
});
describe('Pulse Ask web search',()=>{
  const words='Union Station opening hours';
  const spoken=(analysis:string,search:string|null):Awaited<ReturnType<AskServices['send']>>=>({version:1,operation:'confirm',analysis,reply:{answer:analysis,next:[],remember:null,unchecked:[],steps:[],search,sources:[]}});
  // The first question brings the offer. What happens to the search itself differs for each test.
  async function offered(searching:(operation:string)=>unknown){
    const send:AskServices['send']=async(body,signal)=>{
      const web='change' in body&&body.change.kind==='text'&&body.change.ask?.web;
      if(web)await searching(body.operation);
      if(body.operation!=='confirm')return reviewQuestion(body,signal);
      return web?spoken('It opens at nine.',null):spoken('I can check.',words);
    };
    const thread=new AskThread({identity,evidence:selection,config,detailsAllowed:false},{read,send},()=>{});
    thread.edit('Am I doing all right?');
    await thread.preview();
    await thread.confirm();
    return {thread,turn:thread.turns[0]};
  }
  it('keeps the next question that was typed before or during the search',async()=>{
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    const {thread,turn}=await offered(operation=>operation==='confirm'?held:undefined);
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
    const {thread,turn}=await offered(operation=>{if(operation==='confirm')throw Object.assign(Error(),errors.shift());});
    await thread.search(turn);
    expect([thread.status,turn.searched]).toEqual(['notSent',false]);
    await thread.search(turn);
    expect([thread.status,turn.searched]).toEqual(['unknown',true]);
  });
  it('does not speak of a charge when the connection fails before the search is sent',async()=>{
    const {thread,turn}=await offered(operation=>{if(operation==='preview')throw Error('offline');});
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
