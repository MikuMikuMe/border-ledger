// @vitest-environment jsdom
// Edge probes for budget advice: the shared guide, the progress figures, and the worker's month view.
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it} from 'vitest';
import {march,purchase,report} from './fixtures/pulse-chart';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {guideCopy} from '../shared/budget-guidance-copy';
import {readGuide,type GuideSource} from '../shared/budget-guidance';
import {budgetPeriod,budgetQuestion,canAsk,categoryProgress,monthProgress,type BudgetContext} from '../shared/budget-pulse';
import {budgetCopy} from '../shared/budget-pulse-copy';
import {localeTags} from '../shared/i18n/locales';
import {chartSeries} from '../shared/spending-series';
import type {ReportEvidenceRow} from '../shared/report-evidence';
import {BudgetView} from '../src/components/BudgetView';
import type {LedgerApi} from '../src/domain/api';
import {summarizeTracking} from '../src/domain/budget-tracking';
import {configureBudget} from '../worker/budget-store';
import {readBudgetView} from '../worker/budget-view';
import {readTrackingView} from '../worker/budget-planning-view';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
type Setup={rows:ReportEvidenceRow[];planned:number;opening?:number;mode?:'tracking'|'envelope';currency?:string;bill?:number;today?:string};
const known=(spent:number)=>Number.isNaN(spent)?null:spent;
const activityOf=(row:ReportEvidenceRow)=>({id:row.id,date:row.date,category:'Travel',kind:row.kind,sourceCurrency:row.currency,sourceMinor:row.sourceMinorUnits,activityMinor:row.convertedMinorUnits===null?null:-row.convertedMinorUnits,rate:null,rateDate:null});
function trackingRow(planned:number,spent:number|null){
  return {category:'Travel',direction:'expense',plannedMinor:planned,actualMinor:spent,varianceMinor:spent===null?null:planned-spent,missingTransactionIds:[]};
}
function envelopeRow(planned:number,spent:number|null,opening:number){
  const moved=spent===null?{activityMinor:null,availableMinor:null}:{activityMinor:-spent,availableMinor:opening+planned-spent};
  return {category:'Travel',assignedMinor:planned,openingMinor:opening,...moved,targetMinor:null,suggestedMinor:null,missingTransactionIds:[]};
}
const calendarOf=(bill:number|undefined,currency:string)=>bill?{
  plans:[{id:'pass',merchant:'Cinema',direction:'expense',currency,amountMinor:bill,enabled:true}],
  occurrences:[{planId:'pass',date:'2026-03-20',status:'expected',candidateCount:0}]}:{plans:[],occurrences:[]};
function setup({rows,planned,opening=0,mode='envelope',currency='CAD',bill,today='2026-03-09'}:Setup){
  const confirmed=rows.filter(row=>row.status==='confirmed'&&row.date>='2026-03-01');
  const spent=confirmed.reduce((sum,row)=>sum+(row.convertedMinorUnits??NaN),0);
  const activity=confirmed.map(activityOf);
  const category=mode==='tracking'?trackingRow(planned,known(spent)):envelopeRow(planned,known(spent),opening);
  const view={mode,settings:{currency,preferredMode:mode,revision:7},summary:{month:'2026-03',cashMinor:0,unassignedMinor:0,categories:[category]},balances:[],activity,currentMonth:'2026-03',asOf:today+'T16:00:00Z',startMonth:'2026-01'};
  const context={home:{visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId}},accountIds:[...march.accountIds],timeZone:march.timeZone,period:budgetPeriod('2026-03',today),view,
    read:async(query:typeof march)=>{
      const shown=rows.filter(row=>row.date>=query.from&&(query.lens as string==='with_provisional'||row.status==='confirmed'));
      return chartSeries(report({...march,...query,revision:'r',coverage:shown.some(row=>row.convertedMinorUnits===null)?'partial':'complete'},shown),query);
    }} as unknown as BudgetContext;
  const source={plan:async()=>view,calendar:async()=>calendarOf(bill,currency)} as unknown as GuideSource;
  return {context,row:category as never,source,view,category};
}
async function advice(input:Setup,kind?:'reserve'|'omit'){
  const {context,row,source,category}=setup(input);
  let guide=await readGuide(context,row,source);
  if(kind)guide=await readGuide(context,row,source,guide.choices.find(item=>item.kind===kind)!.key);
  const spent=categoryProgress(category as never).spent;
  return {guide,text:guideCopy('en').narrative(guide,'Travel',spent)!.parts.map(part=>part.text).join(' ')};
}

describe('budget advice tells the truth',()=>{
  it('says over when setting a bill aside goes past the plan',async()=>{
    const {text}=await advice({rows:[purchase('rail',45000)],planned:50000,bill:20000},'reserve');
    expect(text).toContain('If you set aside 200.00 CAD for Cinema due Mar 20, you will be 150.00 CAD over in Travel this month.');
  });
  it('does not blame an overspend on money that was carried in',async()=>{
    const {text}=await advice({rows:[purchase('rail',25000)],planned:10000,opening:5000});
    expect(text).toContain('You are 100.00 CAD over in Travel this month.');
    expect(text).not.toMatch(/carried over|-\d/);
    const covered=await advice({rows:[purchase('rail',15000)],planned:10000,opening:20000});
    expect(covered.text).toContain('You have 150.00 CAD left in Travel this month. That includes 200.00 CAD carried over from earlier months. This month’s plan alone is 50.00 CAD over.');
  });
  it('does not offer to leave out a purchase that was refunded',async()=>{
    const rows=[purchase('rail',10000,{date:'2026-03-05'}),purchase('back',-10000,{merchant:'rail'})];
    for(const mode of ['envelope','tracking'] as const){
      const {guide}=await advice({rows,planned:50000,mode});
      expect(guide.remaining).toBe(50000);
      expect(guide.choices).toEqual([]);
    }
  });
  it('says when the budget starts instead of showing nothing spent',async()=>{
    const fixture=createSqliteD1Fixture(),owner={userId:'owner',ledgerId:'personal'};
    try{
      await fixture.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Bank','Bank','CAD','chequing','connected','personal')").run();
      await fixture.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('tx','acct','2026-03-05','Rail',-35000,'CAD','Travel','expense','confirmed','manual','fp','personal')").run();
      await configureBudget(fixture.db,owner,'CAD','2026-04');
      const now=()=>new Date('2026-03-09T16:00:00Z');
      const envelope=await readBudgetView(fixture.db,owner,'2026-03',{now}),tracking=await readTrackingView(fixture.db,owner,'2026-03',{now});
      expect(monthProgress(tracking as never).spent).toBe(35000);
      expect(monthProgress(envelope as never)).toMatchObject({spent:0,remaining:0});
      const api=(async(path:string)=>{
        if(path==='/api/budget')return {settings:envelope.settings,cash:[]};
        if(path.startsWith('/api/budget/view'))return envelope;
        if(path==='/api/categories')return {categories:[]};
        if(path==='/api/recurring-plans')return {plans:[]};
        return {occurrences:[]};
      }) as LedgerApi;
      const host=document.createElement('div'),root=createRoot(host);
      const home={visible:true,identity:owner,ask(){}} as never;
      await act(async()=>root.render(createElement(BudgetView,{api,initialMonth:'2026-03',accounts:[],home,accountIds:['acct'],reportingTimezone:'America/Toronto',through:'2026-03-09'})));
      expect(host.querySelector('.budget-lead')?.textContent).toBe('Your budget starts in April 2026. Earlier spending is not counted here.');
      expect(host.textContent).toContain('No confirmed budget activity in this period.');
      act(()=>root.unmount());
    }finally{fixture.close();}
  });
});

describe('budget advice in less common months and plans',()=>{
  it('never says "left" for a month or a category that is over, in any language',()=>{
    for(const locale of localeTags){
      const {heading,text}=budgetCopy(locale);
      expect(heading(-1)).toBe(text('over'));
      expect(heading(-1,'Travel')).toBe(text('categoryOver').replace('{category}','Travel'));
      expect(heading(0)).toBe(text('left'));
    }
  });
  it('offers no scenario for a zero plan, and says over when it is over',async()=>{
    for(const mode of ['envelope','tracking'] as const){
      const {guide,text}=await advice({rows:[purchase('rail',500)],planned:0,mode,bill:100});
      expect(guide.choices).toEqual([]);
      expect(text).toContain('You are 5.00 CAD over in Travel this month.');
    }
    expect(categoryProgress({plannedMinor:0,actualMinor:0} as never)).toEqual({planned:0,spent:0,remaining:0,percent:null});
  });
  it('is right on the first and last day of the month and in a leap February',async()=>{
    const first=await advice({rows:[purchase('rail',500,{date:'2026-03-01'}),purchase('old',900,{date:'2026-02-27'})],planned:1000,today:'2026-03-01'});
    expect(first.guide.recent).toBeNull();
    expect(first.guide.remaining).toBe(500);
    const last=await advice({rows:[purchase('rail',500,{date:'2026-03-31'})],planned:1000,today:'2026-03-31'});
    expect(last.guide).toMatchObject({recent:null,remaining:500,to:'2026-03-31'});
    expect(budgetCopy('en').time(budgetPeriod('2026-03','2026-03-31'))).toBe('Last day');
    expect(budgetPeriod('2028-02','2028-02-28')).toMatchObject({last:'2028-02-29',days:1});
    expect(budgetPeriod('2026-12','2026-12-31')).toMatchObject({last:'2026-12-31',days:0});
  });
  it('does not advise on future months, a hidden page, another mode or another day',async()=>{
    const {context,row,source,view}=setup({rows:[purchase('rail',500)],planned:1000});
    expect(canAsk({...context,period:budgetPeriod('2026-04','2026-03-09')})).toBe(false);
    expect(budgetCopy('en').time(budgetPeriod('2026-04','2026-03-09'))).toBe('Upcoming month');
    expect(canAsk({...context,view:{...view,mode:'tracking'} as never})).toBe(false);
    await expect(readGuide({...context,view:{...view,summary:{...view.summary,month:'2026-02'}} as never},row,source)).rejects.toThrow();
    await expect(readGuide(context,row,{...source,plan:async()=>({...view,asOf:'2026-03-10T05:00:00Z'}) as never})).rejects.toThrow('Changed day');
    await expect(readGuide(context,row,{...source,plan:async()=>({...view,settings:{...view.settings,revision:8}}) as never})).rejects.toThrow();
  });
  it('withholds advice and totals when a rate is missing',async()=>{
    const gap=purchase('usd',500,{currency:'USD',convertedMinorUnits:null,reason:'rate_unavailable'});
    for(const mode of ['envelope','tracking'] as const){
      const {context,row,source,category}=setup({rows:[gap,purchase('rail',500)],planned:1000,mode});
      expect(categoryProgress(category as never)).toMatchObject({spent:null,remaining:null,percent:null});
      await expect(readGuide(context,row,source)).rejects.toThrow();
      await expect(budgetQuestion(context,'Travel')).rejects.toThrow();
    }
  });
  it('keeps income out of spending even under the same category name',()=>{
    const summary=summarizeTracking('2026-03',[{month:'2026-03',direction:'income',category:'Travel',plannedMinor:90000},{month:'2026-03',direction:'expense',category:'Travel',plannedMinor:5000}],
      [{id:'pay',category:'Travel',kind:'income',activityMinor:80000},{id:'rail',category:'Travel',kind:'expense',activityMinor:-6000}]);
    expect(monthProgress({mode:'tracking',summary} as never)).toMatchObject({planned:5000,spent:6000,remaining:-1000,percent:100});
  });
  it('formats 0 and 3 decimal currencies and very large plans exactly',async()=>{
    expect((await advice({rows:[purchase('rail',3500,{currency:'JPY'})],planned:5000,currency:'JPY'})).text).toContain('You have 1,500 JPY left');
    expect((await advice({rows:[purchase('rail',3500,{currency:'KWD'})],planned:5000,currency:'KWD'})).text).toContain('You have 1.500 KWD left');
    expect((await advice({rows:[purchase('rail',1)],planned:Number.MAX_SAFE_INTEGER})).text).toContain('You have 90,071,992,547,409.90 CAD left');
    expect(monthProgress({summary:{categories:[1,2].map(()=>({assignedMinor:Number.MAX_SAFE_INTEGER,activityMinor:0}))}} as never)).toMatchObject({planned:null,remaining:null});
  });
  it('counts refunds above spending, pending payments apart, and a negative carry as negative',async()=>{
    const {guide,text}=await advice({rows:[purchase('back',-2000),purchase('hold',9000,{status:'provisional'})],planned:1000});
    expect(guide).toMatchObject({remaining:3000,pending:1,refunds:2000,choices:[]});
    expect(text).toContain('You have 30.00 CAD left');
    expect((await advice({rows:[purchase('rail',1000)],planned:10000,opening:-4000})).text).toContain('You have 50.00 CAD left in Travel this month. That includes -40.00 CAD carried over');
  });
});
