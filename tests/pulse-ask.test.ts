import {describe,expect,it,vi} from 'vitest';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';
import type {ChartSelection} from '../shared/chart-evidence';
import {chartSeries} from '../shared/spending-series';
import {budgetFacts} from '../shared/ask-budget';
import {askCopy} from '../shared/i18n/ask';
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

describe('Pulse Ask happy',()=>{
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
    expect(copy.suggestion(evidence)).toBe('How much is left for Travel?');
    const series=chartSeries(report(selectedBudget,spent),selectedBudget)!;
    const read=vi.fn(async()=>series);
    const facts=await askFacts(identity,evidence,read,{budget:async()=>budget});
    expect(read).toHaveBeenCalledOnce();
    const answer=askAnswer(facts,copy.suggestion(evidence));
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
