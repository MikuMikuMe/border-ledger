import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AskThread,type AskServices} from '../shared/ask-thread';
import type {PulseSettings} from '../shared/pulse-preferences';
import {chartSeries} from '../shared/spending-series';
import {march,purchase,report} from './fixtures/pulse-chart';

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const groceries={category:'Groceries'};
const rows=[purchase('Rail',7000),purchase('Stay',3000),purchase('Corner',8000,groceries),
  purchase('Refund',-1000,groceries),purchase('Market',5000,{...groceries,date:march.to})];
const expiresAt=Date.parse('2026-04-01T04:00:00Z')/1000;
const preference={itemId:'choice',createdAt:1,expiresAt,lastUsedAt:null,revision:1,origin:'explicit' as const,
  value:{type:'discoveries' as const,mode:'question' as const}};
const profile={...identity,defaultScreen:'chart' as const,learningPaused:true,remindersDisabled:true,sharing:[],
  revision:2,forgetGeneration:0,memory:[preference]};

function thread(items=rows,scope={},evidence={},settings:PulseSettings=profile,reader?:AskServices['read']){
  const selection={...march,...scope};
  const read=vi.fn(async()=>chartSeries(report(selection,items),selection));
  const send:AskServices['send']=async body=>{
    if(body.operation!=='read')throw Error('Unexpected mutation');
    return {version:1,operation:'read',settings};
  };
  const viewer={userId:selection.ownerId,ledgerId:selection.ledgerId};
  return new AskThread({identity:viewer,detailsAllowed:false,evidence:{selection,periodKey:'month',...evidence}},{read:reader??read,send},()=>{});
}
async function visit(userId:string,currency='CAD',dismiss=false,to:string=march.to){
  const scope={ownerId:userId,reportingCurrency:currency,to};
  const ask=thread(rows.map(row=>({...row,currency})),scope,{},{...profile,userId});
  await ask.open();
  const visible=Boolean(ask.discoveries?.result);
  if(dismiss)ask.discoveries!.dismiss();
  ask.close();
  return visible;
}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));});
afterEach(()=>vi.useRealTimers());

describe('Pulse discovery happy',()=>{
  it('uses one crossing payment after netting the refund, and the local month boundary',async()=>{
    const ask=thread();
    await ask.open();
    expect(ask.discoveries?.result).toMatchObject({
      first:{name:'Groceries',amount:12000},second:{name:'Travel',amount:10000},purchase:{id:'Market'},without:7000,
    });
    expect(ask.discoveries?.expiresAt).toBe(expiresAt);
    ask.close();
  });
});
describe('Pulse discovery failure',()=>{
  it('keeps dismissals separate across owners and reporting currencies',async()=>{
    expect(await visit('first','CAD',true)).toBe(true);
    expect(await visit('first')).toBe(false);
    expect(await visit('second','CAD',true)).toBe(true);
    expect(await visit('first')).toBe(false);
    expect(await visit('first','JPY',true)).toBe(true);
    expect(await visit('first')).toBe(false);
    expect(await visit('second')).toBe(false);
    expect(await visit('first','JPY')).toBe(false);
  });
  it('expires each local dismissal after its own day across the reporting date change',async()=>{
    expect(await visit('earlier','CAD',true)).toBe(true);
    vi.setSystemTime(new Date('2026-03-09T17:00:00Z'));
    expect(await visit('later','CAD',true)).toBe(true);
    vi.setSystemTime(new Date('2026-03-10T16:00:00Z'));
    expect(await visit('earlier','CAD',false,'2026-03-10')).toBe(true);
    expect(await visit('later','CAD',false,'2026-03-10')).toBe(false);
    vi.setSystemTime(new Date('2026-03-10T17:00:00Z'));
    expect(await visit('later','CAD',false,'2026-03-10')).toBe(true);
  });
  it('does not replace a saved comparison with a different currency or account set',async()=>{
    const ask=thread();
    await ask.open();
    const watch=ask.discoveries!.result!.watch;
    ask.close();
    const memory=[preference,{...preference,itemId:'pending',value:{type:'question',question:'leader',period:'month',watch} as const}];
    const yen=rows.map(row=>({...row,currency:'JPY'}));
    for(const next of [thread(yen,{reportingCurrency:'JPY'}, {},{...profile,memory}),
      thread(rows,{accountIds:[...march.accountIds,'another']},{},{...profile,memory})]){
      await next.open();
      expect(next.discoveries?.result).toBeUndefined();
      expect(next.discoveries?.saved).toBeUndefined();
      next.close();
    }
  });
  it('ignores a late result after leaving Ask and retires a comparison at midnight',async()=>{
    let release!:(value:ReturnType<typeof chartSeries>)=>void;
    const gate=new Promise<ReturnType<typeof chartSeries>>(resolve=>{release=resolve;});
    const ask=thread(rows,{}, {},profile,()=>gate);
    const pending=ask.open();
    await vi.waitFor(()=>expect(ask.discoveries).toBeDefined());
    ask.close();
    release(chartSeries(report(march,rows),march));
    await pending;
    expect(ask.discoveries?.result).toBeUndefined();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-31T03:59:58Z'));
    const late=thread(rows,{to:'2026-03-30'});
    await late.open();
    expect(late.discoveries?.result?.first.name).toBe('Groceries');
    vi.advanceTimersByTime(86403000);
    expect(late.discoveries?.result).toBeUndefined();
    late.close();
  });
  it('keeps selected days, payments, partial evidence, filtered reports and other owners out',async()=>{
    const cases=[thread(rows,{}, {day:march.to}),thread(rows,{}, {paymentId:'Rail'}),thread(rows,{coverage:'partial'}),
      thread(rows,{lens:'with_provisional'}),thread(rows,{filters:{category:'Travel',currency:null}}),
      thread(rows,{}, {},{...profile,userId:'other'}),thread(rows,{}, {},{...profile,ledgerId:'other'}),
      thread(rows,{}, {},{...profile,memory:[]})];
    for(const ask of cases){
      await ask.open();
      expect(ask.discoveries?.result).toBeUndefined();
      ask.close();
    }
  });
  it('rejects thin, tied, sensitive, untrusted and unrelated history',async()=>{
    for(const items of [rows.slice(-2),[...rows,purchase('Tie',2000)],rows.slice(0,4),
      [...rows,purchase('Clinic',10000,{category:'Health'})],[...rows,purchase('Injected',10000,{category:'<script>'})],
      [...rows,purchase('Pharmacy',5000,groceries)]]){
      const ask=thread(items);
      await ask.open();
      expect(ask.discoveries?.result).toBeUndefined();
      ask.close();
    }
  });
});
