// "What did I spend yesterday?" without AI, in the app's six languages. A wrong amount is worse than no answer.
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {march,purchase,report,unconverted} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import type {EvidenceScope} from '../shared/pulse-navigation';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import {datesOf} from '../shared/ask-periods';
import {AskThread} from '../shared/ask-thread';
import {askCopy} from '../shared/i18n/ask';
import {askedTotal,type When} from '../shared/i18n/ask-when';
import {localeTags} from '../shared/i18n/locales';
import {chartSeries} from '../shared/spending-series';

const asked:Record<When,string[]>={
  today:['How much did I spend today?','spending today','today’s spending','今天花了多少','今日花了多少钱？','今天花了多少錢','今日いくら使った？','Combien ai-je dépensé aujourd’hui ?','dépenses d\'aujourd\'hui','¿Cuánto he gastado hoy?'],
  yesterday:['whats my spending yesterday','What’s my spending yesterday?','What did I spend yesterday?','yesterday\'s spending','Yesterdays spending','how much did we spend in total yesterday','tell me how much I spent yesterday','total for yesterday',
    '昨天花了多少','我昨天花了多少钱？','昨天我一共花了多少','昨天的支出是多少','昨天的花費','昨天消費多少錢？','昨日いくら使った','昨日はいくら使いましたか？','昨日の支出','昨日使ったお金は？',
    'combien ai-je dépensé hier','Combien j’ai dépensé hier ?','combien est-ce que j\'ai depense hier','mes dépenses d’hier','cuánto gasté ayer','¿Cuánto gaste ayer?','gastos de ayer'],
  week:['How much have I spent this week?','this week’s expenses','这周花了多少','本周支出','這週花了多少錢','這個星期花了多少','今週いくら使った？','Combien ai-je dépensé cette semaine ?','¿Cuánto gasté esta semana?'],
  lastWeek:['how much did I spend last week','last week\'s total spending','上周花了多少','上个星期我花了多少钱','上週花了多少？','先週の支出はいくら？','Combien ai-je dépensé la semaine dernière ?','dépenses de la semaine passée','¿Cuánto gasté la semana pasada?'],
  month:['total spending this month','How much did I spend this month so far?','本月花了多少？','这个月花了多少钱','這個月的支出','今月いくら使ってる？','Combien ai-je dépensé ce mois-ci ?','¿Cuánto llevo gastado este mes?'],
  lastMonth:['What was my spending last month?','上个月我花了多少？','上個月我花了多少？','先月いくら使った？','Dépenses du mois dernier','Combien ai-je dépensé le mois passé ?','gastos del mes pasado'],
};
// Each names something more than a total and a period, so the total would be a wrong answer.
const more=['How much did I spend at Metro yesterday?','How much did I spend on food last week?','groceries yesterday','What did I spend money on yesterday?','How much can I spend today?','How much did I not spend yesterday?',
  'spending yesterday and today','How much did I spend this month last year?','How much did I earn last month?','average spending last month','How much did I spend yesterday in USD?','spending limit this month','How much yesterday?','yesterday',
  '昨天在超市花了多少','昨天吃饭花了多少','今天还能花多少','本月可以花多少？','前天花了多少','上上个月花了多少','上周五花了多少','昨天晚上花了多少','昨天没花多少','昨天花了多少美元',
  '昨日スーパーでいくら使った？','一昨日いくら使った？','今日いくら使える？','先週末いくら使った？','昨日の食費はいくら？','昨日の収入はいくら？',
  'Combien ai-je dépensé chez Metro hier ?','Combien ai-je dépensé avant-hier ?','Combien puis-je dépenser aujourd’hui ?','Combien n’ai-je pas dépensé hier ?','mes dépenses de restaurant hier',
  '¿Cuánto gasté en Metro ayer?','¿Cuánto gasté anteayer?','¿Cuánto gasté antes de ayer?','¿Cuánto puedo gastar hoy?','gastos de comida ayer','¿Cuánto no gasté ayer?'];

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
type Page={evidence?:EvidenceScope;rows:ReportEvidenceRow[]};
function open({evidence={selection:march,periodKey:'month'},rows}:Page){
  const read=vi.fn(async(scope:ChartSelection)=>{
    const {from,to,filters}=scope,full={...march,...scope,revision:scope.revision??'r-'+from,coverage:scope.coverage??(scope.reportingCurrency?'complete':'original')};
    return chartSeries(report(full,rows.filter(row=>row.date>=from&&row.date<=to&&(!filters.currency||row.currency===filters.currency)&&(!filters.category||row.category===filters.category))),scope);
  });
  return Object.assign(new AskThread({identity,evidence},{read,send:vi.fn()},()=>{}),{reader:read});
}
async function answer(page:Page,question:string){
  const thread=open(page);
  await thread.send(question);
  const [turn]=thread.turns,copy=askCopy('en');
  return {status:thread.status,total:turn?.answer.total,label:turn&&copy.answered(turn.evidence!,turn.answer),line:turn&&copy.headline(turn.answer),others:turn&&copy.others(turn.answer),thread};
}
const paid=(date:string,amount:number,extra:object={})=>purchase('p'+date+amount,amount,{date,requestedDate:date,...extra});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date'],now:new Date('2026-03-11T16:00:00Z')});}); // A Wednesday.
afterEach(()=>{vi.useRealTimers();});

describe('a question about spending in a period',()=>{
  it.each(Object.entries(asked))('reads %s in every language',(when,questions)=>{
    expect(questions.filter(question=>askedTotal(question)?.when!==when)).toEqual([]);
  });
  it('leaves anything with one more word to the AI',async()=>{
    expect(more.filter(question=>askedTotal(question)?.when)).toEqual([]);
    const rows=[paid('2026-03-10',1000,{merchant:'Metro',category:'Food'})];
    for(const question of more)expect(await answer({rows},question),question).toMatchObject({status:'unanswered',total:undefined});
  });
  it('offers questions that it can answer, in every language',()=>{
    for(const locale of localeTags){
      const {t,starters}=askCopy(locale);
      expect([askedTotal(t('spentYesterday')),askedTotal(t('spentLastWeek'))]).toEqual([{when:'yesterday'},{when:'lastWeek'}]);
      expect(starters({selection:march})).toContain(t('spentYesterday'));
    }
  });
});

describe('the dates it answers for',()=>{
  const dates=(when:When,zone='America/Toronto')=>{const {from,to}=datesOf(when,zone);return from+' '+to;};
  it('are whole weeks and months that are over, and the running ones until today',()=>{
    expect((['today','yesterday','week','lastWeek','month','lastMonth'] as const).map(when=>dates(when))).toEqual(
      ['2026-03-11 2026-03-11','2026-03-10 2026-03-10','2026-03-09 2026-03-11','2026-03-02 2026-03-08','2026-03-01 2026-03-11','2026-02-01 2026-02-28']);
  });
  it('change at midnight in the time zone of the page',()=>{
    vi.setSystemTime(new Date('2026-03-12T03:59:59Z'));
    expect([dates('yesterday'),dates('yesterday','Asia/Shanghai')]).toEqual(['2026-03-10 2026-03-10','2026-03-11 2026-03-11']);
    vi.setSystemTime(new Date('2026-03-12T04:00:00Z'));
    expect(dates('yesterday')).toBe('2026-03-11 2026-03-11');
  });
  it('cross the new year',()=>{
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    expect([dates('yesterday'),dates('lastWeek'),dates('lastMonth'),dates('month')]).toEqual(['2026-12-31 2026-12-31','2026-12-21 2026-12-27','2026-12-01 2026-12-31','2027-01-01 2027-01-01']);
  });
});

describe('the answer',()=>{
  const rows=[paid('2026-03-10',1200),paid('2026-03-10',300,{category:'Food'}),paid('2026-03-09',9900),paid('2026-02-10',7700)];
  it('covers only that period, names it, and leaves the period of the page alone',async()=>{
    const {thread,...found}=await answer({rows},'whats my spending yesterday');
    expect(found).toMatchObject({status:'done',total:1500,label:'Mar 10, 2026'});
    expect(thread.turns[0].answer.comparison?.previousScope).toMatchObject({from:'2026-03-09',to:'2026-03-09'});
    expect(thread.context.evidence.selection).toMatchObject({from:march.from,to:march.to});
    await thread.send('What did I spend?');
    await thread.send('How much did I spend last month?');
    await thread.send('What did I spend?');
    expect(thread.turns.map(turn=>turn.answer.total)).toEqual([1500,9900,7700,9900]);
    expect(thread.status).toBe('done');
  });
  it('works on the page of one day, one payment or a plan, and keeps the category of the page',async()=>{
    const food={...march,filters:{category:'Food',currency:null}};
    const pages:EvidenceScope[]=[{selection:march,day:'2026-03-09'},{selection:march,paymentId:'x'}];
    for(const evidence of pages)expect(await answer({rows,evidence},'What did I spend yesterday?')).toMatchObject({total:1500,label:'Mar 10, 2026'});
    for(const evidence of [{selection:food},{selection:food,periodKey:'month',budgetMode:'tracking',budgetRevision:5}] as const)
      expect(await answer({rows,evidence},'What did I spend yesterday?')).toMatchObject({total:300,label:'Food · Mar 10, 2026'});
  });
  it('says that there were no payments, also when totals are not converted',async()=>{
    for(const selection of [march,unconverted])expect(await answer({rows,evidence:{selection}},'spending today')).toMatchObject({status:'done',total:0,line:'No payments in this period.',others:''});
    const yuan=[paid('2026-03-10',500,{currency:'CNY',convertedMinorUnits:null,reason:'original'})];
    expect((await answer({rows:yuan,evidence:{selection:unconverted}},'spending today')).label).toBe('Mar 11, 2026 · CNY');
  });
  it('names every currency of that day when they are not added up',async()=>{
    const own={convertedMinorUnits:null,reason:'original' as const};
    const mixed=[paid('2026-03-10',1200,own),paid('2026-03-10',8800,{...own,currency:'CNY'}),paid('2026-03-09',4000,{...own,currency:'JPY'})];
    expect(await answer({rows:mixed,evidence:{selection:unconverted}},'whats my spending yesterday')).toMatchObject({total:1200,label:'Mar 10, 2026 · CAD',others:'Also 88.00 CNY'});
  });
  it('gives no total when a rate is missing',async()=>{
    const gap=(date:string)=>paid(date,500,{currency:'USD',convertedMinorUnits:null,reason:'rate_unavailable'});
    const thread=open({rows:[]});
    thread.reader.mockImplementation(async scope=>chartSeries(report({...march,...scope,revision:'r-'+scope.from,coverage:'partial'},[gap(scope.from),paid(scope.from,1200)]),scope));
    await thread.send('whats my spending yesterday');
    expect(thread).toMatchObject({status:'coverage',turns:[]});
  });
  it('comes back after a payment was opened, with its own dates',async()=>{
    const evidence={selection:march,periodKey:'month'} as const,thread=open({rows,evidence});
    await thread.send('What did I spend?');
    await thread.send('What did I spend yesterday?');
    thread.remember(thread.turns[1],'any');
    const back=open({rows,evidence});
    await back.open();
    expect(back.turns.map(turn=>turn.answer.total)).toEqual([9900,1500]);
    expect(back.returned).toEqual({index:1,paymentId:'any'});
  });
});
