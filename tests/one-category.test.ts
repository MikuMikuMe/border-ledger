import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import {seedHousekeeping} from './fixtures/housekeeping';
import {february,march,purchase,report} from './fixtures/pulse-chart';
import worker from '../worker/index';
import {compareCharts} from '../shared/chart-comparison';
import {OneCategoryPrompt} from '../shared/one-category';
import {oneCategoryView} from '../shared/i18n/one-category';
import {localeTags} from '../shared/i18n/locales';
import {webChart} from '../src/workspace-report-chart';
import type {HousekeepingResponse} from '../shared/housekeeping';

const compare=(now:ReturnType<typeof purchase>[],before:ReturnType<typeof purchase>[])=>
  compareCharts(webChart(report(march,now),march),webChart(report(february,before),february),'month')!;
const phone=(id:string,category:string,change={})=>purchase(id,3500,{merchant:'Northwind Mobile',category,date:id==='old'?february.to:march.to,...change});
const rail=purchase('rail',1000),bus=purchase('bus',400,{date:february.from});

it('reads one payment filed under two categories as no change, and keeps the total exact',()=>{
  const {categories,moved,deltaMinor}=compare([phone('new','Subscription'),rail],[phone('old','Bill',{merchant:'NORTHWIND  mobile'}),bus]);
  expect(deltaMinor).toBe(600);
  expect(categories.changes.map(({name,deltaMinor:delta})=>[name,delta])).toEqual([['Travel',600]]);
  expect(categories.remainderMinor).toBe(0);
  expect(categories.remainderPreviousIds).toEqual(['old']);
  expect(moved).toEqual([{merchant:'Northwind Mobile',from:'Bill',to:'Subscription',ids:['old','new']}]);
});

it.each([
  ['another amount',[phone('new','Subscription',{sourceMinorUnits:-3600,spendingMinorUnits:3600,convertedMinorUnits:3600})]],
  ['another shop',[phone('new','Subscription',{merchant:'Southwind Mobile'})]],
  ['another currency',[phone('new','Subscription',{currency:'USD',reason:'converted',snapshotDigest:'a'.repeat(64),effectiveDate:march.to})]],
  ['a payment this period in each category',[phone('new','Subscription'),phone('second','Bill')]],
])('keeps the category change with %s',(_,now)=>{
  const {categories,moved}=compare(now,[phone('old','Bill')]);
  expect(moved).toEqual([]);
  expect(categories.changes.some(({name})=>name==='Subscription')).toBe(true);
});

const origin='https://pf.example.com';
let fixture:ReturnType<typeof createSqliteD1Fixture>;
beforeEach(async()=>{
  fixture=createSqliteD1Fixture();
  await provisionWebOwner(fixture.db);
  await seedHousekeeping(fixture.db);
  for(const name of ['Bill','Subscription'])await call({version:1,operation:'create',name},'/api/categories');
  for(const [id,date,category] of [['x','2026-08-14','Bill'],['old','2026-09-14','Bill'],['new','2026-10-14','Subscription']])
    await fixture.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
      VALUES(?,'a',?,'Northwind Mobile',-3500,'CAD',?,'expense','confirmed','statement',?,'personal')`).bind(id,date,category,id).run();
});
afterEach(()=>fixture.close());

async function call(input:unknown,path='/api/analysis/pulse'){
  const request=new ClientRequest(origin+path,{method:'POST',headers:{...VERIFIED_WEB_HEADERS,origin,'content-type':'application/json'},body:JSON.stringify(input)});
  const reply=await worker.fetch(request,{DB:fixture.db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,MOBILE_SESSION_ENCRYPTION_KEY:'synthetic-session'} as never);
  if(!reply.ok)throw Object.assign(Error(await reply.text()),{status:reply.status});
  return await reply.json() as HousekeepingResponse&{version:1};
}
const filed=async()=>Object.fromEntries((await fixture.db.prepare("SELECT id,category FROM effective_transactions WHERE merchant='Northwind Mobile' ORDER BY date").all<{id:string;category:string}>())
  .results.map(({id,category})=>[id,category]));
const moved=[{merchant:'Northwind Mobile',from:'Bill',to:'Subscription',ids:['old','new']}];
const asked=async()=>{
  const prompt=new OneCategoryPrompt(request=>call(request),()=>{}),refresh=vi.fn(async()=>{});
  await prompt.find(moved);
  const view=()=>oneCategoryView(prompt,'en',refresh);
  const press=async(label:string)=>view()!.question!.options.find(option=>option.label===label)!.run();
  return {prompt,refresh,view,press};
};

it('offers both categories, moves every equal payment and undoes it',async()=>{
  const {view,press,refresh}=await asked();
  expect(view()!.question).toMatchObject({text:'Northwind Mobile was in “Bill” before and is in “Subscription” now. Use one category?',all:'Applies to all 3 payments of this amount.'});
  expect(view()!.question!.options.map(option=>option.label)).toEqual(['Use “Subscription”','Use “Bill”','Keep both']);
  await press('Use “Subscription”');
  expect(await filed()).toEqual({x:'Subscription',old:'Subscription',new:'Subscription'});
  expect(refresh).toHaveBeenCalledOnce();
  expect(view()).toMatchObject({saved:'Northwind Mobile is now in “Subscription”.',question:null,failure:''});
  await view()!.undo.run();
  expect(await filed()).toEqual({x:'Bill',old:'Bill',new:'Subscription'});
  expect(view()!.question!.options).toHaveLength(3);
});

it('can choose the earlier category instead',async()=>{
  const {press}=await asked();
  await press('Use “Bill”');
  expect(await filed()).toEqual({x:'Bill',old:'Bill',new:'Bill'});
});

it('never asks again after Keep both, and changes nothing',async()=>{
  const {view,press}=await asked();
  await press('Keep both');
  expect(view()).toBeNull();
  expect(await filed()).toEqual({x:'Bill',old:'Bill',new:'Subscription'});
  expect((await asked()).view()).toBeNull();
});

it('says so when an answer is not saved, and leaves the question open',async()=>{
  const {prompt,view,press}=await asked();
  await fixture.db.prepare("UPDATE transactions SET amount_minor=-3600 WHERE id='new'").run();
  await press('Use “Subscription”');
  expect(prompt.saved).toBeUndefined();
  expect(view()!.failure).toContain('This record changed');
  expect(view()!.question).not.toBeNull();
});

it('keeps the new kind of suggestion away from apps that did not ask for it',async()=>{
  const reply=await call({version:1,operation:'housekeeping',action:'list'});
  expect(JSON.stringify(reply)).not.toContain('Northwind');
});

it('writes names with special marks as they are, in every language',async()=>{
  const {prompt,refresh}=await asked();
  prompt.question!.moved={...moved[0],merchant:'Shop @#1¤',from:'A#',to:'B@'};
  for(const locale of localeTags){
    const {text}=oneCategoryView(prompt,locale,refresh)!.question!;
    for(const name of ['Shop @#1¤','A#','B@'])expect(text).toContain(name);
  }
});
