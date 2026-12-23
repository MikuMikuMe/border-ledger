import {formatSigned} from '../src/domain/format';
import {answerPayments,askAnswer,askFacts,puzzleAnswer} from '../shared/pulse-ask';
import {purchasePuzzle} from '../shared/ask-discovery';
// Less common questions for Ask's on-device answers. A wrong number is worse than no answer.
import {describe,expect,it,vi} from 'vitest';
import {february,march,prior,purchase,report,today,unconverted,mixed} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import type {EvidenceScope} from '../shared/pulse-navigation';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import {chartSeries} from '../shared/spending-series';
import {localeTags} from '../shared/i18n/locales';
import {askCopy,understands} from '../shared/i18n/ask';
import {AskThread,type AskServices} from '../shared/ask-thread';

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const month={selection:march,periodKey:'month'} as const;
const plan=(from='2026-03-01',to='2026-03-09')=>({selection:{...march,from,to,filters:{category:'Travel',currency:null}},periodKey:'month',budgetMode:'tracking',budgetRevision:5} as const);

function ledger(current:ReportEvidenceRow[],previous:ReportEvidenceRow[]=[]){
  return vi.fn(async(scope:ChartSelection)=>{
    const full={...march,...scope,revision:scope.revision??'r-'+scope.from,coverage:scope.coverage??(scope.reportingCurrency?'complete':'original')};
    const {currency}=scope.filters;
    return chartSeries(report(full,(scope.from<'2026-03'?previous:current).filter(row=>!currency||row.currency===currency)),scope);
  });
}
function open(rows:ReportEvidenceRow[],evidence:EvidenceScope=month,extra:Partial<AskServices>={},previous=prior){
  return new AskThread({identity,evidence,detailsAllowed:false},{read:ledger(rows,previous),send:vi.fn(),...extra},()=>{});
}
async function answer(rows:ReportEvidenceRow[],question:string,evidence:EvidenceScope=month){
  const thread=open(rows,evidence);
  thread.edit(question);
  await thread.ask();
  return {thread,status:thread.status,total:thread.turns.at(-1)?.answer.total,scenario:thread.turns.at(-1)?.answer.scenario};
}

describe('Ask answers only what was asked',()=>{
  it('says that an amount belongs to one payment',async()=>{
    const evidence={selection:march,paymentId:'bar'};
    const all=await answer(today,'How much did I spend?');
    const one=await answer(today,'How much did I spend?',evidence);
    expect(all.total).toBe(19500);
    expect(one).toMatchObject({status:'done',total:500});
    for(const locale of localeTags)expect(askCopy(locale).scope(evidence)).not.toBe(askCopy(locale).scope(month));
  });
  it('does not take a category name for a shop',async()=>{
    const food={category:'Groceries'};
    const rows=[purchase('a',1000,{...food,merchant:'Groceries Plus'}),purchase('b',8000,{...food,merchant:'Corner'}),purchase('c',5000,{merchant:'Rail'})];
    for(const question of ['How much did I spend without groceries?','Exclude groceries']){
      expect(await answer(rows,question)).toMatchObject({status:'merchant',total:undefined});
    }
  });
  it('leaves out a shop in every spelling of its name',async()=>{
    const rows=[purchase('a',1000,{merchant:'Starbucks'}),purchase('b',2000,{merchant:'STARBUCKS'}),purchase('c',5000,{merchant:'Rail'})];
    expect(await answer(rows,'exclude starbucks')).toMatchObject({status:'done',total:5000});
  });
  it('does not answer "this month" from the plan of a finished month',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));
    try{
      const evidence=plan('2026-02-01','2026-02-28');
      const rows=[purchase('bus',10000,{date:'2026-02-10'})];
      const view={mode:'tracking',settings:{revision:5,currency:'CAD',preferredMode:'tracking'},
        summary:{month:'2026-02',categories:[{category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:10000,varianceMinor:40000}]},
        activity:[{id:'bus',date:'2026-02-10',category:'Travel',activityMinor:-10000,kind:'expense'}]};
      const thread=open([],evidence,{budget:async()=>view},rows);
      thread.edit('How much can I spend on Travel this month?');
      await thread.ask();
      expect(thread).toMatchObject({status:'unanswered',turns:[]});
      thread.edit('How much is left?');
      await thread.ask();
      const {budget,total,currency}=thread.turns[0].answer;
      expect(askCopy('en').plan(budget!,total,currency).outcome).toBe('You have 400.00 CAD left in your plan.');
    }finally{vi.useRealTimers();}
  });
});

describe('Ask answers about one part of the page',()=>{
  const food={category:'Groceries'};
  const rows=[purchase('m1',3000,{...food,merchant:'Metro'}),purchase('m2',5000,{...food,merchant:'METRO '}),purchase('c',1000,{...food,merchant:'Corner'}),purchase('r',7000,{merchant:'Rail'})];
  it.each([['How much at Metro?',8000],['How much did I spend at metro',8000],['How much on groceries?',9000],['我在Metro花了多少？',8000],['Metroでいくら使った？',8000],
    ['Combien chez Metro ?',8000],['¿Cuánto gasté en Metro?',8000],['Which category was highest?',9000],['最高的是哪个类别？',9000],['Quelle catégorie était la plus élevée ?',9000]])('answers "%s"',async(question,total)=>{
    const {status,total:found,thread}=await answer(rows,question);
    expect([status,found]).toEqual(['done',total]);
    expect(thread.turns[0].answer.focus?.name).toMatch(/^(Metro|Groceries)$/);
  });
  it('gives no amount for a tie, a name that is both a shop and a category, or a name with more behind it',async()=>{
    const tie=[purchase('a',1000,food),purchase('b',1000)],both=[purchase('a',1000,{category:'Rail',merchant:'Corner'}),purchase('b',500,{merchant:'Rail'})];
    for(const [items,question] of [[tie,'Which category was highest?'],[both,'How much at Rail?'],[rows,'How much at Metro last week?'],[rows,'How much at Costco?'],[[purchase('x',-500,food)],'Which category was highest?']] as const)
      expect(await answer([...items],question),question).toMatchObject({status:'unanswered',total:undefined});
  });
  it('answers every starter it offers, in every language',async()=>{
    for(const locale of localeTags)for(const evidence of [month,{...month,day:'2026-03-05'}])for(const question of askCopy(locale).starters(evidence)){
      expect((await answer(rows.map(row=>({...row,date:'2026-03-05'})),question,evidence)).status,question).toBe('done');
    }
  });
  it('sends what it cannot answer to a review, never straight to a provider',async()=>{
    const send=vi.fn(async()=>{throw Error('failed');});
    const thread=new AskThread({identity,evidence:month,detailsAllowed:false,config:{provider:'openai',revision:'r',model:'m'}},{read:ledger(rows,[]),send},()=>{});
    thread.edit('Is that a lot?');
    await thread.send();
    expect(send.mock.calls.map(call=>(call as unknown[])[0])).toMatchObject([{operation:'preview'}]);
    send.mockClear();
    thread.edit('How much at Metro?');
    await thread.send();
    expect(send).not.toHaveBeenCalled();
    expect(thread.turns.at(-1)?.answer.total).toBe(8000);
  });
});

describe('Ask never guesses',()=>{
  const refused=['How much did I not spend?','Don’t exclude rail','What changed last year?','How much did I spend yesterday?',
    'How much did I spend in USD?','Total and what changed?','Can I afford a trip?','本月花了多少？','上个月我花了多少？','我没花多少？','railを除外して','先月いくら使った？',
    'Combien ai-je dépensé hier ?','Combien n’ai-je pas dépensé ?','¿Cuánto gasté ayer?','¿Cuánto no gasté?','我花了多少美元？','上個月我花了多少？'];
  it.each(refused)('gives no amount for "%s"',async question=>{
    expect(await answer(today,question)).toMatchObject({status:'unanswered',total:undefined});
  });
  it.each(['exclude rail and hotel','without rail last month','without a','without','sans rail en février','sin rail ayer','排除 rail 和 hotel','不含税总共多少','How much did I spend without rail in USD?','exclude Uber'])('never guesses for "%s"',async question=>{
    const rows=[...today,purchase('u1',100,{merchant:'Uber Eats'}),purchase('u2',100,{merchant:'Uber Trip'})];
    const result=await answer(rows,question);
    expect(['merchant','unanswered']).toContain(result.status);
    expect(result.total).toBeUndefined();
  });
  it('excludes only Uber when Uber Eats is also there, in every language, with regex characters in the name',async()=>{
    const rows=[purchase('a',1000,{merchant:'Uber'}),purchase('b',2000,{merchant:'Uber Eats'}),purchase('c',4000,{merchant:'A+B (Café) $&?'})];
    for(const word of ['exclude','without','sans','sin','排除','不含'])expect(await answer(rows,word+' uber')).toMatchObject({total:6000,scenario:'Uber'});
    expect(await answer(rows,'exclude uber eats')).toMatchObject({total:5000});
    const thread=open(rows);
    await thread.ask('Exclude A+B (Café) $&?','A+B (Café) $&?');
    expect(thread.turns[0].answer.total).toBe(3000);
  });
  it('keeps refunds, zero spending and a wholly excluded period exact',async()=>{
    const copy=askCopy('en');
    const net=await answer([purchase('a',1000),purchase('r',-3000)],'What did I spend?');
    expect(net.total).toBe(-2000);
    expect(copy.amount(net.total!,'CAD')).toBe('-20.00 CAD');
    expect(await answer([],'total')).toMatchObject({status:'done',total:0});
    expect(await answer([purchase('a',1000,{merchant:'Only'})],'without only')).toMatchObject({status:'done',total:0,scenario:'Only'});
  });
  it('refuses missing rates, even for a day that is itself complete',async()=>{
    const gap=purchase('usd',500,{currency:'USD',convertedMinorUnits:null,reason:'rate_unavailable'});
    const partial={...march,coverage:'partial'} as const;
    for(const evidence of [{selection:partial},{selection:partial,day:'2026-03-08'}])
      expect((await answer([purchase('a',1000),{...gap,date:'2026-03-02',requestedDate:'2026-03-02'}],'total',evidence)).status).toBe('coverage');
  });
  it('answers in the currency that Overview shows when totals are not converted, and names it',async()=>{
    const result=await answer(mixed,'total',{selection:unconverted});
    const cad=mixed.filter(row=>row.currency==='CAD').reduce((sum,row)=>sum+row.spendingMinorUnits,0);
    expect(result).toMatchObject({status:'done',total:cad});
    const scope={...unconverted,filters:{...unconverted.filters,currency:'CAD'}};
    expect(askCopy('en').answered({selection:unconverted},{scope} as never)).toMatch(/ · CAD$/);
  });
  it('formats 0 and 3 decimal currencies and the largest safe amount exactly in every language',()=>{
    for(const locale of localeTags){
      const {amount,signed}=askCopy(locale);
      expect(amount(123456,'JPY').replace(/[^\d]/g,'')).toBe('123456');
      expect(amount(1234,'KWD')).toMatch(/^1[.,]234 KWD$/);
      expect(signed(-Number.MAX_SAFE_INTEGER,'CAD').replace(/[^\d]/g,'')).toBe(String(Number.MAX_SAFE_INTEGER));
    }
  });
  it('never says "left" for an overspent plan or envelope, or hides a zero balance',()=>{
    for(const locale of localeTags)for(const mode of ['tracking','envelope'] as const){
      const {plan,t}=askCopy(locale);
      const over=plan({mode,planned:0,remaining:-500},500,'JPY').outcome;
      expect(over).toBe(t(mode==='envelope'?'short':'over').replace('{remaining}','500 JPY'));
      expect(over).not.toContain('{');
    }
  });
  it('one tap, one answer; Stop then ask again ignores the first; edits during a read are kept',async()=>{
    const waits:Array<()=>void>=[];
    const base=ledger(today,prior);
    const read:AskServices['read']=async(scope,signal)=>{await new Promise<void>(done=>waits.push(done));return base(scope);};
    const thread=open(today,month,{read});
    const first=thread.ask('total'),second=thread.ask('What changed?');
    expect(waits).toHaveLength(1);
    thread.stop();
    const third=thread.ask('How much did I spend?');
    thread.edit('my next question');
    while(waits.length){waits.shift()!();await new Promise(done=>setTimeout(done));}
    await Promise.all([first,second,third]);
    expect(thread.turns.map(turn=>turn.question)).toEqual(['How much did I spend?']);
    expect(thread.draft).toBe('my next question');
    expect(thread.busy).toBe(false);
  });
  it('shows nothing when the owner, the ledger or the records change mid-question',async()=>{
    for(const change of [{ownerId:'other'},{ledgerId:'other'}]){
      const thread=open(today,month,{read:async scope=>{const next={...march,...change};return chartSeries(report(next,today),next);}});
      await thread.ask('total');
      expect(thread).toMatchObject({status:'scope',turns:[]});
    }
    let revision='one';
    const thread=open(today,{selection:{...march,revision:undefined}},{read:async scope=>chartSeries(report({...march,...scope,revision:scope.from===march.from?revision:'old',coverage:'complete'},scope.from===march.from?today:[]),scope)});
    await thread.ask('total');
    expect(thread.turns).toHaveLength(1);
    revision='two';
    await thread.ask('What changed?');
    expect(thread).toMatchObject({status:'scope',turns:[]});
  });
  it('keeps a plan question to the category on screen',()=>{
    for(const question of ['How much is left for Dining?','How much can I spend on Dining this month?','How much can I spend on Travel next month?','How much can I spend on Travel this week?','What changed?'])expect(understands(question,plan())).toBe(false);
    expect(understands('how much is left for TRAVEL',plan())).toBe(true);
    expect(understands('How much is left for {}?',plan())).toBe(false);
  });
});
void february;

describe('The payments behind an answer',()=>{
  const facts=async(rows:ReportEvidenceRow[],evidence:EvidenceScope=month,previous=prior)=>askFacts(identity,evidence,ledger(rows,previous));
  it('lists the newest first, one period after the other, with a heading only when there are two',async()=>{
    const listed=answerPayments(askAnswer(await facts(today),'What changed?'));
    const at=listed.findIndex(item=>item.scope.from===february.from);
    expect(at).toBeGreaterThan(0);
    expect(listed.flatMap((item,index)=>item.heading?[index]:[])).toEqual([0,at]);
    for(const part of [listed.slice(0,at),listed.slice(at)])expect(part.map(item=>item.row.date)).toEqual(part.map(item=>item.row.date).sort().reverse());
    expect(answerPayments(askAnswer(await facts(today,month,[]),'What did I spend?')).some(item=>item.heading)).toBe(false);
  });
  it('finds and answers a puzzle when totals are not converted, in one currency',async()=>{
    const rows=[['a','Cafe',300],['b','Deli',500],['c','Grocer',800],['d','Tea House',800]].map(([id,merchant,minor],index)=>
      ({...purchase(String(id),Number(minor),{merchant:String(merchant),category:'Dining',currency:index===3?'CNY':'CAD'}),convertedMinorUnits:null,reason:'original' as const}));
    const cad=rows.filter(row=>row.currency==='CAD'),puzzle=purchasePuzzle(cad)!;
    expect(puzzle.kind).toBe('sum');
    const answer=puzzleAnswer(await facts(rows,{selection:unconverted,periodKey:'month'}),puzzle);
    expect(answer).toMatchObject({total:800,currency:'CAD'});
    expect(answerPayments(answer).map(item=>item.row.merchant)).toEqual(['Cafe','Deli','Grocer']);
  });
});

it('writes a signed amount with one sign, then the currency',()=>{
  expect([-3000,12000,0].map(value=>formatSigned(value,'CAD','en'))).toEqual(['−CAD\u00a030.00','+CAD\u00a0120.00','CAD\u00a00.00']);
  expect(formatSigned(-123456,'CAD','fr')).toMatch(/^−CAD\u00a01\s234,56$/);
});
