import {expect,it,vi} from 'vitest';
import {formatMoney} from '../src/domain/format';
import {localeTags} from '../shared/i18n/locales';
import {homeCopy} from '../shared/i18n/pulse-home';
import {askCopy} from '../shared/i18n/ask';
import {activityRows} from '../shared/activity-evidence';
import {chartPresentation,comparisonFor,highestDay,homePoints,laneTotals,readAhead} from '../shared/pulse-home';
import {freshHome,type HomeState} from '../shared/pulse-navigation';
import {chartSeries} from '../shared/spending-series';
import {february,march,mixed,prior,purchase,report,today,unconverted} from './fixtures/pulse-chart';

const window={...march,to:'2026-05-02'};
const current=chartSeries(report(window,today),window)!;
const data={current,previous:null,comparison:null};

it('reuses both curves within a page and replaces them for a new grouping or revision',async()=>{
  const previous=chartSeries(report(february,prior),february)!;
  const compare=(rows:typeof today)=>comparisonFor(chartSeries(report(march,rows),march)!,'month',async()=>previous);
  const source=await compare(today);
  const state={...freshHome(),day:'2026-03-08'};
  const first=chartPresentation(source,state);
  const last=chartPresentation(source,{...state,day:march.to,mode:'quick_look'});
  expect(last.day.amountMinor).toBe(-1000);
  expect(last.points).toBe(first.points);
  expect(last.prior).toBe(first.prior);
  expect(last.pending).toBe(first.pending);
  expect(chartPresentation(source,{...state,grouping:'weekly'}).prior).toHaveLength(2);
  const refreshed=chartPresentation(await compare([...today,purchase('late',100)]),state);
  expect(refreshed.day.amountMinor).toBe(20600);
  expect(refreshed.rows.map(row=>row.id)).toContain('late');
});

it('reads the previous period beside the current one only when the currency is already chosen',async()=>{
  const read=vi.fn(async(scope:typeof march)=>scope.from===march.from?chartSeries(report(march,today),march):chartSeries(report(february,prior),february));
  const next=readAhead(march,'month',read as never);
  expect(read.mock.calls.map(([scope])=>[scope.from,scope.to])).toEqual([[february.from,february.to]]);
  const ahead=await comparisonFor((await read(march))!,'month',next);
  expect(read).toHaveBeenCalledTimes(2);
  expect(ahead.comparison).toEqual((await comparisonFor((await read(march))!,'month',read as never)).comparison);
  expect(ahead.comparison).not.toBeNull();
  read.mockClear();
  readAhead({...march,reportingCurrency:null},'month',read as never);
  expect(read).not.toHaveBeenCalled();
  const offline=readAhead(march,'month',async()=>{throw Error('offline');});
  expect((await comparisonFor((await read(march))!,'month',offline))).toMatchObject({comparison:null,missed:true});
  expect(ahead.missed).toBe(false);
  // A successful read with no rows is an empty earlier period, not a failed read.
  const empty=chartSeries(report(february,[]),february)!;
  expect(empty.lanes[0].rows).toHaveLength(0);
  const noEarlier=await comparisonFor((await read(march))!,'month',async()=>empty);
  expect(noEarlier).toMatchObject({comparison:null,missed:false});
  expect(noEarlier.previous).toBe(empty);
  // A successful comparison still clears missed, and canCompare false never misses.
  expect(noEarlier.previous?.lanes[0].rows).toHaveLength(0);
});

it('keeps the total of every currency when one is chosen, and asks for none when amounts are converted',async()=>{
  const all=chartSeries(report(unconverted,mixed),unconverted)!;
  const read=vi.fn(async()=>all);
  const chosen={...unconverted,filters:{category:null,currency:'CNY'}};
  expect(await laneTotals(unconverted,Promise.resolve(all),read)).toEqual({CAD:19500,CNY:8800});
  expect(read).not.toHaveBeenCalled();
  expect(await laneTotals(chosen,Promise.resolve(null),read)).toEqual({CAD:19500,CNY:8800});
  expect(read).toHaveBeenCalledWith({...chosen,filters:{category:null,currency:null}});
  expect(await laneTotals(march,Promise.resolve(all),read)).toBeNull();
  expect(await laneTotals(chosen,Promise.resolve(null),async()=>{throw Error('offline');})).toBeNull();
});

it('names the day with the highest net spending only when every payment has an amount',()=>{
  const lane=(rows:typeof today)=>chartSeries(report(march,rows),march)!.lanes[0];
  expect(highestDay(lane(today))).toEqual({date:'2026-03-08',amountMinor:20500});
  expect(highestDay(lane([purchase('one',100)]))).toBeNull();
  expect(highestDay({...lane(today),totalMinor:null})).toBeNull();
});

it('admits that a free question only got the total, but not for its own suggestion, a scenario or an AI reply',()=>{
  const evidence={selection:march},answer={scenario:null,budget:null} as never;
  for(const locale of localeTags){
    const {limit,starters,t}=askCopy(locale);
    expect(limit({question:'What is my largest category?',answer},evidence)).toBe(t('onlyTotals'));
    expect(limit({question:starters(evidence)[0],answer},evidence)).toBe('');
    expect(limit({question:'Without rail',answer:{scenario:'rail',budget:null} as never},evidence)).toBe('');
    expect(limit({question:'What is my largest category?',answer,explanation:'Travel'},evidence)).toBe('');
  }
});

it('reuses decimal formatters for chart labels without reusing custom options',()=>{
  const numbers=vi.spyOn(Intl,'NumberFormat');
  try{
    const copy=homeCopy('en',window);
    expect(copy.money(123456,'CAD')).toBe('1,234.56 CAD');
    expect(copy.money(-100,'CAD')).toBe('-1.00 CAD');
    expect(numbers).toHaveBeenCalledOnce();
    expect(formatMoney(123456,'CAD',{style:'decimal',useGrouping:false},'en')).toBe('1234.56');
    expect(copy.money(123456,'CAD')).toBe('1,234.56 CAD');
    expect(copy.money(1234,'JPY')).toBe('1,234 JPY');
    expect(homeCopy('fr',window).money(1234,'CAD')).toBe('12,34 CAD');
  }finally{numbers.mockRestore();}
});

it.each([['2026-03-31',31],['2026-04-01',32],['2026-05-01',62],['2026-05-02',63]] as const)(
  'keeps Daily at one point per day for %s', (to,count)=>{
    const scope={...march,to};
    const lane=chartSeries(report(scope,today),scope)!.lanes[0];
    const points=homePoints(lane,'daily');
    expect(points).toHaveLength(count);
    expect(points.every(point=>point.date===point.end)).toBe(true);
    expect(points[8]).toMatchObject({date:march.to,amountMinor:-1000,throughMinor:19500});
  });

it.each([
  ['monthly','2026-03-01','2026-03-31'],
  ['weekly','2026-03-08','2026-03-14'],
] as const)('keeps the full %s amount and IDs when its last day is empty',(grouping,date,day)=>{
  const view=chartPresentation(data,{...freshHome(),grouping,day});
  expect(view.day).toMatchObject({date,end:day,amountMinor:19500,throughMinor:19500});
  expect(view.rows.map(row=>row.id).sort()).toEqual(['bar','hotel','rail','return']);
  expect(view.activity).toEqual({selection:window,day:date,throughDay:day});
  expect([...activityRows(current,view.activity)!.keys()].sort()).toEqual(['bar','hotel','rail','return']);
});

it('keeps the date picker independent from the group, including the last day',()=>{
  const view=chartPresentation(data,{...freshHome(),grouping:'monthly',day:'2026-03-31',dayOnly:true});
  expect(view.day).toMatchObject({date:'2026-03-31',amountMinor:0,throughMinor:19500,rows:[]});
  expect(view.activity).toEqual({selection:window,day:'2026-03-31'});
});

it('clips both ends, preserves gaps and keeps later covered amounts separate from cumulative gaps',()=>{
  const scope={...window,from:'2026-03-08',coverage:'partial'} as const;
  const missing=purchase('gap',8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable'});
  const covered=purchase('books',550,{date:'2026-05-02'});
  const current=chartSeries(report(scope,[...today,missing,covered]),scope)!;
  const series=chartPresentation({...data,current},{...freshHome(),grouping:'monthly',day:'2026-03-31'});
  expect(series.day).toMatchObject({date:scope.from,end:'2026-03-31',amountMinor:null,throughMinor:null});
  expect(series.rows).toHaveLength(5);
  expect(series.points[2]).toMatchObject({date:'2026-05-01',end:scope.to,amountMinor:550,throughMinor:null});
  expect([...activityRows(current,series.activity)!.keys()]).not.toContain('books');
  expect(activityRows(current,{day:scope.to,throughDay:scope.from})).toBeNull();
  expect(activityRows(current,{day:'2026-02-30',throughDay:scope.to})).toBeNull();
  expect(activityRows(current,{throughDay:scope.to})).toBeNull();
});

it.each(['daily','weekly','monthly'] as const)('pages a century in exact %s intervals and reaches a leap day',grouping=>{
  const scope={...march,from:'1960-02-15',to:'2060-03-01'};
  const leap=purchase('leap',84,{date:'2024-02-29'});
  const current=chartSeries(report(scope,[leap]),scope)!;
  const source={...data,current};
  const select=(day?:HomeState['day'])=>chartPresentation(source,{...freshHome(),grouping,day});
  const view=select(leap.date);
  expect(view.points.length).toBeLessThanOrEqual(366);
  expect(view.day.amountMinor).toBe(84);
  const max={daily:1,weekly:7,monthly:31}[grouping];
  for(const point of view.points)expect(Date.parse(point.end)-Date.parse(point.date)).toBeLessThan(max*86400000);
  expect(view.earlier).toBeTruthy();
  expect(view.later).toBeTruthy();
  expect(select(view.earlier).later).toBe(view.points[0].date);
  expect(select(view.later).earlier).toBe(view.points.at(-1)!.end);
  expect(select().points.at(-1)?.end).toBe(scope.to);
  expect(select(scope.from).points[0].date).toBe(scope.from);
});

it('identifies both years for identical calendar months in the same report',()=>{
  const scope={...window,from:'2025-01-01'};
  const copy=homeCopy('en',scope);
  const lane=chartSeries(report(scope,today),scope)!.lanes[0];
  const months=homePoints(lane,'monthly');
  const labels=months.map(point=>copy.period(point.date,point.end));
  expect(new Set(labels).size).toBe(months.length);
  expect(copy.summary(months[0],'CAD')).toEqual(['Through Jan 31, 2025 · 0.00 CAD','Jan 1, 2025 – Jan 31, 2025 · 0.00 CAD']);
  expect(copy.summary(months[12],'CAD')).toEqual(['Through Jan 31, 2026 · 0.00 CAD','Jan 1, 2026 – Jan 31, 2026 · 0.00 CAD']);
});

it.each(localeTags)('distinguishes axis labels across years in %s',locale=>{
  const scope={...window,from:'2025-11-12',to:'2026-11-13'};
  const copy=homeCopy(locale,scope);
  const current=chartSeries(report(scope,today),scope)!;
  const captions=(grouping:HomeState['grouping'])=>{
    const {axis,points}=chartPresentation({...data,current},{...freshHome(),grouping});
    return points.map(point=>copy[axis](point.end));
  };
  const months=captions('monthly'),weeks=captions('weekly');
  expect(months[0]).toContain('2025');
  expect(months[12]).toContain('2026');
  if(locale==='en')expect([months[0],months[12]]).toEqual(['Nov 2025','Nov 2026']);
  expect(new Set(months).size).toBe(months.length);
  expect(new Set(weeks).size).toBe(weeks.length);
  expect(weeks[0]).toContain('2025');
  expect(weeks.at(-1)).toContain('2026');
});
