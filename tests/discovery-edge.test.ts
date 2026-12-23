// Edge probes for Ask's local discoveries, with a small in-memory stand-in for the settings service.
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {march,purchase,report} from './fixtures/pulse-chart';
import {AskThread,type AskServices} from '../shared/ask-thread';
import {discoveryScope} from '../shared/ask-discovery';
import {chartSeries} from '../shared/spending-series';
import {getReportWindows} from '../src/domain/reporting';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import type {PulseMemory,PulseSettings} from '../shared/pulse-preferences';

const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const groceries={category:'Groceries'};
const rows=[purchase('Rail',7000),purchase('Stay',3000),purchase('Corner',8000,groceries),
  purchase('Refund',-1000,groceries),purchase('Market',5000,{...groceries,date:march.to})];
const monthEnd=Date.parse('2026-04-01T04:00:00Z')/1000;
const now=()=>Math.floor(Date.now()/1000);
const setting=(mode:'question'|'fact'|'fewer'|'off'|'off'='question',expiresAt=now()+90*86400):PulseMemory=>({itemId:'choice',createdAt:1,expiresAt,lastUsedAt:null,revision:1,origin:'explicit',value:{type:'discoveries',mode}});

type Change=Extract<Parameters<AskServices['send']>[0],{change:unknown}>['change'];
const phase=({operation}:Parameters<AskServices['send']>[0])=>operation==='preview'?'preview':'write';
function editOrForget(body:Parameters<AskServices['send']>[0]){
  if('change' in body){
    const {change}=body;
    if(change.kind==='edit')return change;
    if(change.kind==='forget')return change;
  }
  throw Error('unexpected');
}
function applyChange(current:PulseSettings,change:Extract<Change,{kind:'edit'|'forget'}>){
  const next=structuredClone(current);
  next.revision++;
  if('itemId' in change){next.memory=next.memory.filter(item=>item.itemId!==change.itemId);next.forgetGeneration++;}
  if('useItem' in change)next.memory.find(item=>item.itemId===change.useItem)!.lastUsedAt=now();
  if('remember' in change){
    const {itemId,...input}=change.remember;
    next.memory=[...next.memory.filter(item=>item.itemId!==itemId),{...input,itemId:itemId??'n'+next.revision,createdAt:now(),lastUsedAt:null,revision:1}];
  }
  return next;
}
function service(memory:PulseMemory[]=[setting()]){
  const state={settings:{...identity,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],revision:2,forgetGeneration:0,memory} as PulseSettings,
    fail:'' as ''|'preview'|'write',writes:0,beforeWrite:null as null|(()=>Promise<void>),afterWrite:null as null|(()=>Promise<void>)};
  const send:AskServices['send']=async body=>{
    if(body.operation==='read')return {version:1,operation:'read',settings:structuredClone(state.settings)};
    const change=editOrForget(body);
    const current=()=>{if(change.expectedRevision!==state.settings.revision)throw Error('409');};
    current();
    if(state.fail===phase(body))throw Error('409');
    if(body.operation==='preview')return {version:1,operation:'preview',...identity,disclosure:change,proof:{previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:now()+300}} as never;
    await state.beforeWrite?.();
    current();
    const next=applyChange(state.settings,change);
    state.writes++;
    state.settings=next;
    await state.afterWrite?.();
    return {version:1,operation:body.operation,settings:structuredClone(next)} as never;
  };
  return {state,send};
}
function thread(store:ReturnType<typeof service>,items:ReportEvidenceRow[]|(()=>ReportEvidenceRow[])=rows,scope:Partial<typeof march>|Record<string,unknown>={},periodKey:'week'|'month'='month'){
  const selection={...march,revision:undefined,...scope} as typeof march;
  return new AskThread({identity,detailsAllowed:false,evidence:{selection,periodKey}},{send:store.send,read:async query=>{
    const list=typeof items==='function'?items():items;
    const full={...march,...query,revision:'rev'+JSON.stringify(list.map(row=>[row.id,row.convertedMinorUnits]))};
    return chartSeries(report(full,list),query);
  }},()=>{});
}
async function result(items:ReportEvidenceRow[],scope={}){
  const ask=thread(service(),items,scope);
  await ask.open();
  const found=ask.discoveries?.result;
  ask.close();
  return found;
}
async function saved(store:ReturnType<typeof service>){
  const ask=thread(store);
  await ask.open();
  ask.discoveries!.reveal();
  await ask.discoveries!.save();
  expect(ask.discoveries!.status).toBe('saved');
  ask.close();
}
const grown=[...rows,purchase('Train',4000,{date:march.to})];

beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));});
afterEach(()=>vi.useRealTimers());

describe('fun facts tell the truth',()=>{
  it('does not credit a purchase that was refunded',async()=>{
    // Groceries lead 120 to 100 without Market at all: it was paid and returned.
    const items=[purchase('Rail',7000),purchase('Stay',3000),purchase('Corner',12000,groceries),purchase('Market',5000,{...groceries,date:march.to}),
      purchase('back',-5000,{...groceries,merchant:'Market',date:march.to})];
    expect(await result(items)).toBeUndefined();
  });
  it.each([['薬局','ja'],['歯科クリニック','ja'],['Hôpital Saint-Luc','fr'],['Clinique du Parc','fr'],['Médico Ruiz','es'],['Planned Parenthood','en'],['Dentist','en']])('keeps "%s" (%s) out of a fun fact',async name=>{
    const found=await result([...rows,purchase('x',100,{merchant:name,date:march.from})]);
    expect(found).toBeUndefined();
  });
  it('keeps the one saved update when the window gets focus again',async()=>{
    const store=service();
    await saved(store);
    const ask=thread(store,grown);
    await ask.open();
    expect(ask.discoveries).toMatchObject({updated:true,revealed:true});
    await ask.recheck();
    expect(ask.discoveries).toMatchObject({updated:true,revealed:true});
    ask.close();
    const again=thread(store,grown);
    await again.open();
    expect(again.discoveries?.result).toBeUndefined();
    again.close();
  });
  it('says saved when the window regains focus during a save',async()=>{
    const store=service();
    const ask=thread(store);
    await ask.open();
    const model=ask.discoveries!;
    model.reveal();
    store.state.beforeWrite=async()=>{await ask.recheck();};
    await model.save();
    expect(store.state.writes).toBe(1);
    expect(store.state.settings.memory.some(item=>item.value.type==='question')).toBe(true);
    expect(model.status).toBe('saved');
    ask.close();
  });
});

describe('fun facts in less common ledgers',()=>{
  it('needs four purchases, a strict lead and a real crossing',async()=>{
    expect((await result(rows))?.purchase?.id).toBe('Market');
    expect(await result(rows.filter(row=>row.id!=='Stay'))).toBeUndefined();
    expect(await result([...rows,purchase('Tie',2000,{date:march.from})])).toBeUndefined();
    expect(await result([...rows,purchase('Tie3',10000,{category:'Books',date:march.from})])).toBeUndefined();
    const exact=[purchase('Rail',7000),purchase('Stay',3000),purchase('Corner',10000,groceries),purchase('Market',5000,{...groceries,date:march.to})];
    expect((await result(exact))).toBeUndefined();
    expect(await result([...rows,purchase('big',-20000,{date:march.from})])).toBeUndefined();
    expect(await result([])).toBeUndefined();
  });
  it('stays silent on missing rates and on any payment outside everyday categories',async()=>{
    const gap=purchase('usd',500,{currency:'USD',convertedMinorUnits:null,reason:'rate_unavailable',date:march.from});
    expect(await result([...rows,gap],{coverage:'partial'})).toBeUndefined();
    for(const category of ['Health','Gifts','Donations','Uncategorized',''])expect(await result([...rows,purchase('x',1,{category,date:march.from})])).toBeUndefined();
  });
  it('ends each week and month at local midnight, across both clock changes and year end',()=>{
    const cases=[['2026-03-08T17:00:00Z','America/Toronto','month','2026-04-01T04:00:00Z'],['2026-03-08T17:00:00Z','America/Toronto','week','2026-03-09T04:00:00Z'],
      ['2026-03-04T17:00:00Z','America/Toronto','week','2026-03-09T04:00:00Z'],['2026-10-28T17:00:00Z','America/Toronto','week','2026-11-02T05:00:00Z'],
      ['2026-10-28T17:00:00Z','America/Toronto','month','2026-11-01T04:00:00Z'],['2026-12-31T17:00:00Z','America/Toronto','month','2027-01-01T05:00:00Z'],
      ['2026-12-31T15:00:00Z','Asia/Shanghai','month','2026-12-31T16:00:00Z'],['2026-12-31T17:00:00Z','Asia/Shanghai','month','2027-01-31T16:00:00Z'],
      ['2028-02-29T17:00:00Z','America/Toronto','month','2028-03-01T05:00:00Z']] as const;
    for(const [at,timeZone,period,end] of cases){
      vi.setSystemTime(new Date(at));
      const {start,end:to}=getReportWindows(new Date(),timeZone).find(item=>item.key===period)!;
      const scope=discoveryScope({identity,detailsAllowed:false,evidence:{selection:{...march,timeZone,from:start,to} as never,periodKey:period}});
      expect(new Date(scope!.expiresAt*1000).toISOString(),at+timeZone+period).toBe(end.replace('Z','.000Z'));
    }
    vi.setSystemTime(new Date('2026-11-01T06:30:00Z'));
    const week=getReportWindows(new Date(),'America/Toronto','sunday')[1];
    const scope=discoveryScope({identity,detailsAllowed:false,evidence:{selection:{...march,from:week.start,to:week.end} as never,periodKey:'week'}});
    expect(new Date(scope!.expiresAt*1000).toISOString()).toBe('2026-11-08T05:00:00.000Z');
    expect(discoveryScope({identity,detailsAllowed:false,evidence:{selection:{...march,from:'2026-02-01',to:'2026-02-28'} as never,periodKey:'month'}})).toBeUndefined();
  });
  it('honours off, fewer and an expired choice',async()=>{
    for(const memory of [[setting('off')],[setting('fewer')]]){
      const ask=thread(service(memory));
      await ask.open();
      expect(ask.discoveries?.result).toBeUndefined();
      ask.close();
    }
    for(const memory of [[],[setting('question',now()-1)]]){
      const fresh=thread(service(memory));
      await fresh.open();
      expect(fresh.discoveries,'on unless switched off').toMatchObject({mode:'question',revealed:false});
      fresh.close();
    }
    const store=service(),ask=thread(store);
    await ask.open();
    expect(ask.discoveries?.result).toBeDefined();
    await ask.discoveries!.choose('off');
    expect(ask.discoveries).toMatchObject({mode:'off',status:'off',result:undefined});
    expect(store.state.settings.memory.map(item=>item.value)).toEqual([{type:'discoveries',mode:'off'}]);
    ask.close();
  });
  it('shows a saved change once, even with two windows open, and not at all when nothing changed',async()=>{
    const store=service();
    await saved(store);
    const same=thread(store);
    await same.open();
    expect(same.discoveries?.result).toBeUndefined();
    same.close();
    const [a,b]=[thread(store,grown),thread(store,grown)];
    await Promise.all([a.open(),b.open()]);
    expect([a,b].filter(ask=>ask.discoveries?.updated)).toHaveLength(1);
    expect(store.state.writes).toBe(2);
    a.close();b.close();
  });
  it('drops a saved comparison when it expires and at the end of the month',async()=>{
    const store=service();
    await saved(store);
    expect(store.state.settings.memory.find(item=>item.value.type==='question')?.expiresAt).toBe(monthEnd);
    vi.setSystemTime(new Date(monthEnd*1000));
    const ask=thread(store,grown,{from:'2026-04-01',to:'2026-04-01'});
    await ask.open();
    expect(ask.discoveries?.saved).toBeUndefined();
    ask.close();
  });
  it('admits a failed save, a failed choice and a failed forget, and ignores double taps',async()=>{
    for(const fail of ['preview','write'] as const){
      const store=service(),ask=thread(store);
      await ask.open();
      const model=ask.discoveries!;
      model.reveal();
      store.state.fail=fail;
      await Promise.all([model.save(),model.save()]);
      expect(model).toMatchObject({status:'failed',saved:undefined});
      expect(store.state.writes).toBe(0);
      ask.close();
    }
    const store=service();
    await saved(store);
    const ask=thread(store);
    await ask.open();
    store.state.fail='write';
    await ask.discoveries!.forget();
    expect(ask.discoveries!.status).toBe('failed');
    expect(ask.discoveries!.saved).toBeDefined();
    ask.close();
  });
});
