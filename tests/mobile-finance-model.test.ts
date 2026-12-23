import {describe, expect, it,vi} from 'vitest';
import {translatorFor} from '../shared/i18n';
import {frequencyLabel, formatMoney, previousReportQuery, comparableTotals, detailAmounts, reportChartLanes, reportQuery, reportView, filterActivity, mergeRows, recurringMessage, Resource, MutationGate} from '../mobile/src/features/finance/model';
import {report, transaction, stream, states} from './fixtures/mobile-finance';
import {spendingGrouping} from '../mobile/src/features/finance/spendingGroups';

describe('F02/F03 report lens', () => {
  it('uses the reporting timezone and configured Sunday week boundary', () => {
    expect(reportQuery({window:'Week',now:new Date('2026-10-18T01:00:00Z'),preferences:{reportingTimezone:'America/Toronto',weekStart:0,preferredCurrency:null,revision:2,updatedAt:null},includeProvisional:false,currency:null,reportingCurrency:null})).toEqual({startDate:'2026-10-11',endDate:'2026-10-17',timeZone:'America/Toronto',includeProvisional:false,currency:null,reportingCurrency:null});
  });
  it('compares an equal preceding range and refuses mismatched or partial reports',()=>{
    const query={startDate:'2026-10-01',endDate:'2026-10-17',timeZone:'America/Toronto',includeProvisional:false,currency:null,reportingCurrency:null};
    expect(previousReportQuery(query)).toMatchObject({startDate:'2026-09-14',endDate:'2026-09-30'});
    const previous={...report,from:'2026-09-14',to:'2026-09-30',currencyTotals:[{...report.currencyTotals[1],confirmedMinorUnits:'400'}]};
    expect(comparableTotals(report,previous,false,null)).toEqual([{currency:'CAD',previous:'400',difference:'600'},{currency:'CNY',previous:'0',difference:'2000'}]);
    expect(comparableTotals(previous,report,false,null)).toEqual([]);
    const previousOnly={...previous,currencyTotals:[...previous.currencyTotals,{...report.currencyTotals[0],currency:'USD',confirmedMinorUnits:'300'}]};
    expect(comparableTotals(report,previousOnly,false,null)).toContainEqual({currency:'USD',previous:'300',difference:'-300'});
    expect(comparableTotals(report,{...previous,sourceCoverage:[{source:'other',count:1}]},false,null)).toEqual([]);
    expect(comparableTotals({...report,currencyTotals:[],sourceCoverage:[]},previous,false,null)).toContainEqual({currency:'CAD',previous:'400',difference:'-400'});
    expect(comparableTotals(report,{...previous,timeZone:'UTC'},false,null)).toEqual([]);
    expect(comparableTotals(report,{...previous,from:'2026-09-13'},false,null)).toEqual([]);
    expect(comparableTotals({...report,reportingCurrency:'CAD'}, {...previous,reportingCurrency:'CAD'},false,null)).toEqual([]);
  });
  it('keeps source currencies separate and sorts chart dates with refund signs', () => {
    const view=reportView(report,false,null);
    expect(view.totals).toEqual([{currency:'CAD',amount:'1000'},{currency:'CNY',amount:'2000'}]);
    expect(view.lanes[0].points.map(p=>[p.date,p.amount])).toEqual([['2026-10-16','-200'],['2026-10-17','1200']]);
  });
  it('keeps legacy amounts and real zeroes while dropping lanes made only of excluded activity',()=>{
    const stats={
      ...report,
      currencyTotals:[
        {currency:'CAD',confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:2,provisionalCount:0},
        {currency:'CNY',confirmedMinorUnits:'0',provisionalMinorUnits:'2000',confirmedCount:0,provisionalCount:1},
        {currency:'USD',confirmedMinorUnits:'500',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0},
      ],
      dailyTotals:[
        ...report.dailyTotals.map(day=>({...day,confirmedMinorUnits:'0',provisionalMinorUnits:'0'})),
        {date:'2026-10-17',currency:'CNY',confirmedMinorUnits:'0',provisionalMinorUnits:'2000'},
      ],
    };
    expect(reportView(stats,false,null).totals).toEqual([{currency:'CAD',amount:'0'},{currency:'USD',amount:'500'}]);
    expect(reportView(stats,false,null).lanes.map(lane=>lane.currency)).toEqual(['CAD']);
    expect(reportView(stats,true,'CNY').lanes[0].points[0].amount).toBe('2000');
  });
  it('skips comparisons against excluded-only periods but keeps qualifying zero net spending',()=>{
    const priorTotal={...report.currencyTotals[1],confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0};
    const prior={...report,from:'2026-09-14',to:'2026-09-30',currencyTotals:[priorTotal]};
    expect(comparableTotals(report,prior,false,null)).toEqual([]);
    expect(comparableTotals(report,{...prior,currencyTotals:[{...priorTotal,confirmedCount:2}]},false,null)).toContainEqual({currency:'CAD',previous:'0',difference:'1000'});
  });
  it('does not compare a missing converted total as zero',()=>{
    const current={...report,reportingCurrency:'CAD',fx:{...report.fx,complete:true,unavailableSourceCurrencies:[]}};
    const covered={confirmedMinorUnits:'400',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0};
    const prior={...current,from:'2026-09-14',to:'2026-09-30',convertedTotals:covered};
    expect(comparableTotals(current,prior,false,null)).toEqual([]);
    expect(comparableTotals({...current,convertedTotals:{...covered,confirmedMinorUnits:'0'}},prior,false,null)).toEqual([{currency:'CAD',previous:'400',difference:'-400'}]);
  });
  it('places missing dates in the recorded daily timeline as zeroes',()=>{
    const lane=reportView(report,false,null).lanes[0];
    const {lanes:[filled],recordedOnly}=reportChartLanes({...report,from:'2026-10-15',to:'2026-10-18'},[lane]);
    expect(recordedOnly).toBe(false);
    expect(filled.points.map(point=>[point.date,point.amount])).toEqual([['2026-10-15','0'],['2026-10-16','-200'],['2026-10-17','1200'],['2026-10-18','0']]);
  });
  it('switches from daily to weeks and months at 32 and 63 days and keeps the leap-day clipping',()=>{
    expect(spendingGrouping('2024-01-29','2024-02-28')).toBeNull();
    const firstWeekly=spendingGrouping('2024-01-29','2024-02-29');
    expect(firstWeekly).toMatchObject({unit:'week',count:5});
    expect(firstWeekly?.bounds(4)).toEqual({date:'2024-02-26',end:'2024-02-29'});
    expect(spendingGrouping('2024-01-29','2024-03-30')?.unit).toBe('week');
    const firstMonthly=spendingGrouping('2024-01-29','2024-03-31');
    expect(firstMonthly).toMatchObject({unit:'month',count:3});
    expect(firstMonthly?.bounds(0)).toEqual({date:'2024-01-29',end:'2024-01-31'});
    expect(firstMonthly?.bounds(1)).toEqual({date:'2024-02-01',end:'2024-02-29'});
  });
  it('includes provisional only on request and never fabricates unavailable FX', () => {
    expect(reportView(report,true,null).totals[0].amount).toBe('1250');
    expect(reportView({...report,reportingCurrency:'USD'},true,null).totals).toEqual([]);
    expect(reportView({...report,reportingCurrency:'USD'},true,null).unavailable).toBe(true);
    expect(reportView({...report,reportingCurrency:'USD',convertedTotals:{confirmedMinorUnits:'999',provisionalMinorUnits:'1',confirmedCount:2,provisionalCount:1}},true,null).totals).toEqual([{currency:'USD',amount:'1000'}]);
  });
  it('formats decimal strings exactly above Number safe range and for zero/three decimals', () => {
    expect(formatMoney('9007199254740993','CAD')).toContain('90,071,992,547,409.93');
    expect(formatMoney('-2100','JPY')).toContain('2,100');
    expect(formatMoney('1234','KWD')).toContain('1.234');
    expect(formatMoney('1234','XDR')).not.toContain('.');
  });
  it('formats exact amounts when Hermes Intl rejects BigInt arguments',()=>{
    const original=Intl.NumberFormat.prototype.formatToParts;
    const spy=vi.spyOn(Intl.NumberFormat.prototype,'formatToParts').mockImplementation(function(this:Intl.NumberFormat,value?:number|bigint){if(typeof value==='bigint')throw new TypeError('Cannot convert BigInt to number');return original.call(this,value);});
    try{expect(formatMoney('9007199254740993','CAD')).toContain('90,071,992,547,409.93');expect(formatMoney('-1','CAD')).toContain('-');expect(formatMoney('-1','CAD')).toContain('0.01');}finally{spy.mockRestore();}
  });
});
describe('payment detail amounts', () => {
  const digest='a'.repeat(64);
  const cny={...transaction,currency:'CNY',signedMinorUnits:'6649',sourceAmountMinor:'-6649',kind:'expense' as const};
  const converted={source:'bank',convertedMinorUnits:1263,reason:'converted' as const,effectiveDate:'2026-10-17',requestedDate:'2026-10-17',snapshotDigest:digest,currency:'CNY'};
  it('shows the converted reporting amount alongside the original', () => {
    const amounts=detailAmounts(cny,converted,'CAD');
    expect(amounts.originalText).toBe('−CNY\u00a066.49');
    expect(amounts.reportingText).toBe('−CAD\u00a012.63');
    expect(amounts.reportingCurrency).toBe('CAD');
    expect(amounts.rateUnavailable).toBe(false);
  });
  it('never fabricates a reporting amount when the rate or snapshot is missing', () => {
    for(const evidence of [
      {...converted,convertedMinorUnits:null},
      {...converted,snapshotDigest:null},
      {...converted,reason:'rate_unavailable' as const,convertedMinorUnits:null},
      {...converted,reason:'snapshot_unavailable' as const,convertedMinorUnits:null},
    ]){
      const amounts=detailAmounts(cny,evidence,'CAD');
      expect(amounts.reportingText).toBeNull();
      expect(amounts.reportingAmount).toBeNull();
      expect(amounts.originalText).toBe('−CNY\u00a066.49');
    }
    expect(detailAmounts(cny,{...converted,reason:'rate_unavailable' as const,convertedMinorUnits:null},'CAD').rateUnavailable).toBe(true);
  });
  it('keeps an identity manual amount as one amount, not a doubled pair', () => {
    const manual={...transaction,currency:'CAD',signedMinorUnits:'1000',sourceAmountMinor:'-1000',kind:'expense' as const,sourceLabel:'manual'};
    const identity={source:'manual',convertedMinorUnits:-1000,reason:'identity' as const,effectiveDate:null,requestedDate:'2026-10-17',snapshotDigest:null,currency:'CAD'};
    const amounts=detailAmounts(manual,identity,'CAD');
    expect(amounts.originalText).toBe('−CAD\u00a010.00');
    expect(amounts.reportingText).toBe(amounts.originalText);
    expect(amounts.reportingAmount).toBe(amounts.originalAmount);
    expect(detailAmounts(manual,identity,'CNY').reportingText).toBeNull();
  });
  it('keeps a refund sign on both amounts', () => {
    const refund={...cny,kind:'refund' as const,sourceAmountMinor:'6649',signedMinorUnits:'6649'};
    const amounts=detailAmounts(refund,{...converted,convertedMinorUnits:-1263},'CAD');
    expect(amounts.originalText).toBe('+CNY\u00a066.49');
    expect(amounts.reportingText).toBe('+CAD\u00a012.63');
  });
  it('keeps a manual refund distinct from a converted expense', () => {
    const manualRefund={...transaction,currency:'CNY',signedMinorUnits:'6649',sourceAmountMinor:'6649',kind:'refund' as const,sourceLabel:'manual'};
    const amounts=detailAmounts(manualRefund,{...converted,convertedMinorUnits:-1263,source:'manual'},'CAD');
    expect(amounts.manual).toBe(true);
    expect(amounts.originalText).toBe('+CNY\u00a066.49');
    expect(amounts.reportingText).toBe('+CAD\u00a012.63');
    expect(detailAmounts(cny,converted,'CAD').manual).toBe(false);
  });
  it('shows only the original amount without evidence', () => {
    const amounts=detailAmounts(cny,undefined,'CAD');
    expect(amounts.originalText).toBe('−CNY\u00a066.49');
    expect(amounts.reportingText).toBeNull();
    expect(amounts.rateUnavailable).toBe(false);
  });
});
describe('F04/F11 ordering, filters and view states', () => {
  it('searches provenance and applies every filter without changing order', () => {
    const other={...transaction,id:'other',currency:'CNY'};
    expect(filterActivity([other,transaction],{query:'rbc',currency:'CAD',category:'Food',status:'confirmed',source:'plaid'})).toEqual([transaction]);
    expect(filterActivity([transaction],{query:'missing'})).toEqual([]);
  });
  it('deduplicates pages with newer revisions, retaining server ordering', () => {
    expect(mergeRows([transaction],[{...transaction,revision:1},{...transaction,id:'next'}])).toEqual([transaction,{...transaction,id:'next'}]);
    expect(mergeRows([stream],[{...stream,revision:8}])[0].revision).toBe(8);
  });
  it('has truthful deterministic recurring source states', () => {
    expect(states.map(s=>recurringMessage(s))).toEqual([
      'No recurring streams match these filters.','Recurring history is still being prepared.',
      'Recurring history is incomplete; estimates are limited to observed coverage.',
      'Showing the last good recurring result; the source is stale.',
      'The recurring product is unavailable for this connection.','The recurring source reported an error.',
    ]);
  });
  it('ignores obsolete requests and clears cached content on authorization failure', async () => {
    const r=new Resource<string>(); let finish!:(s:string)=>void;
    const old=r.load(()=>new Promise(resolve=>{finish=resolve;}));
    await r.load(async()=>'new'); finish('old'); await old;
    expect(r.current().data).toBe('new');
    await r.load(async()=>{throw {code:'offline'};});
    expect(r.current()).toMatchObject({data:'new',phase:'offline'});
    await r.load(async()=>{throw {code:'unauthorized'};});
    expect(r.current()).toMatchObject({data:null,phase:'locked'});
  });
  it('disposal suppresses a late read', async()=>{
    const r=new Resource<string>(); let finish!:(s:string)=>void;
    const pending=r.load(()=>new Promise(resolve=>{finish=resolve;})); r.dispose(); finish('secret'); await pending;
    expect(r.current().data).toBeNull();
  });
});
describe('F04/F13 native durable writes',()=>{
  const op=(status:string)=>({operationId:'fixture_op_1',kind:'annotate',status,updatedAt:'2026-10-17T00:00:00Z',resultId:null});
  it('does not replay a lost promise and queries the durable receipt',async()=>{
    const gate=new MutationGate(); let writes=0;
    await gate.recover(async()=>[]);
    await gate.submit('fixture_op_1',async()=>{writes++;throw {code:'interrupted'};},async()=>op('reconciliation_required'));
    await gate.submit('fixture_op_2',async()=>{writes++;return op('completed');},async()=>null);
    expect(writes).toBe(1); expect(gate.current().blocked).toBe(true);
  });
  it('recovers every operation page before allowing a write',async()=>{
    const gate=new MutationGate();
    await gate.recover(async offset=>offset===0?Array.from({length:100},(_,i)=>({...op('completed'),operationId:`fixture_${i}`})):[op('running')]);
    expect(gate.current().blocked).toBe(true);
  });
  it('distinguishes revision conflict from success and preserves the draft in the caller',async()=>{
    const gate=new MutationGate(); await gate.recover(async()=>[]);
    await gate.submit('fixture_op_1',async()=>op('revision_conflict'),async()=>null);
    expect(gate.current()).toMatchObject({blocked:false,status:'revision_conflict'});
  });
  it('treats a definitive server rejection as terminal rather than an unresolved write',async()=>{
    const gate=new MutationGate(); await gate.recover(async()=>[]);
    await gate.submit('fixture_op_1',async()=>op('rejected'),async()=>null);
    expect(gate.current()).toEqual({blocked:false,status:'rejected'});
  });
  it('does not let a recovery read unlock a write before its native journal claim',async()=>{
    const gate=new MutationGate();await gate.recover(async()=>[]);let finish!:(value:any)=>void;
    const write=gate.submit('fixture_op_1',()=>new Promise(resolve=>{finish=resolve;}),async()=>null);
    await gate.recover(async()=>[]);expect(gate.current()).toMatchObject({blocked:true,status:'saving'});
    finish(op('completed'));await write;
  });
  it('invalidates an older empty recovery after a newer recovery permits an unresolved submission',async()=>{
    const gate=new MutationGate();let finish!:(value:any)=>void;
    const oldRecovery=gate.recover(()=>new Promise(resolve=>{finish=resolve;}));
    await gate.recover(async()=>[]);
    await gate.submit('fixture_op_1',async()=>op('reconciliation_required'),async()=>null);
    finish([]);await oldRecovery;
    expect(gate.current()).toEqual({blocked:true,status:'reconciliation_required'});
    let writes=0;await gate.submit('fixture_op_2',async()=>{writes++;return op('completed');},async()=>null);
    expect(writes).toBe(0);
  });
  it.each(['pending','failure'])('ignores superseded recovery %s results',async outcome=>{
    const gate=new MutationGate();let finish!:(value:any)=>void;let reject!:(error:any)=>void;
    const oldRecovery=gate.recover(()=>new Promise((resolve,fail)=>{finish=resolve;reject=fail;}));
    await gate.recover(async()=>[]);
    if(outcome==='pending')finish([op('running')]);else reject({code:'offline'});
    await oldRecovery;expect(gate.current()).toEqual({blocked:false,status:'ready'});
  });
});

it.each([['en','MONTHLY','Monthly'],['en','SEMI_MONTHLY','Semi monthly'],['en','monthly','monthly'],['zh-Hans','MONTHLY','每月']])('reads a %s rhythm of %s as %s',(locale,value,label)=>{
  expect(frequencyLabel(value,translatorFor('mobile',locale as 'en'))).toBe(label);
});
