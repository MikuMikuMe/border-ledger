import {mainChange} from '../shared/pulse-home';
// @vitest-environment jsdom
import {type HomeData} from '../shared/pulse-home';
import {act,createElement,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {HomeOutlet} from '../src/HomeOutlet';
import {ChartSelection} from '../src/components/PulseControls';
import {freshHome,type HomeNavigation} from '../shared/pulse-navigation';
import {march,february,report,purchase,today,prior,mixed,unconverted} from './fixtures/pulse-chart';
import {chartAsk,isPartial,plot,pointIndex} from '../shared/pulse-home';
import {homeCopy} from '../shared/i18n/pulse-home';
import {webChart} from '../src/workspace-report-chart';
import type {LedgerApi} from '../src/domain/api';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const div=document.createElement('div');
const month={key:'month',label:'Month',start:march.from,end:march.to} as const;
const openActivity=vi.fn(),ask=vi.fn(),refreshWorkspace=vi.fn(),onNavigate=vi.fn();
const current=report(march,today);
const previous=report(february,prior);
let categories=[{name:'Travel',archived:false}];
let root:ReturnType<typeof createRoot>;
const find=(text:string)=>[...div.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;
const click=async(text:string)=>act(async()=>find(text).click());
const slider=()=>div.querySelector<HTMLElement>('[role=slider]')!;
const answer=(url:URL)=>url.searchParams.get('from')===march.from?current:previous;

async function render(read:(url:URL)=>unknown=answer,screen='chart',options:{pulse?:()=>Promise<unknown>;host?:object}={}){
  document.body.append(div);
  root=createRoot(div);
  const api=vi.fn(async(path:string)=>{
    if(path==='/api/analysis/pulse'){
      if(options.pulse)return options.pulse();
      return {version:1,operation:'read',settings:{
        userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:screen,
        learningPaused:false,remindersDisabled:false,sharing:[],memory:[],
      }};
    }
    if(path.startsWith('/api/reports/summary'))return read(new URL(path,'https://example.test'));
    return {categories:path.startsWith('/api/categories')?categories:[],treeVersion:'1'};
  });
  function Host(){
    const [state,set]=useState(freshHome);
    const home:HomeNavigation={
      identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state,openActivity,ask,
      update:change=>set(old=>({...old,...change})),review:vi.fn(),add:vi.fn(),
    };
    return createElement(HomeOutlet,{home,ledgerApi:api as LedgerApi,reportingWindows:[month],monthWindow:month,
      preferredCurrency:'CAD',reportingTimezone:'America/Toronto',accounts:[{id:march.accountIds[0]}] as never,
      transactions:[],workspaceStatus:'ready',workspaceError:null,refreshWorkspace,onNavigate,...options.host});
  }
  await act(async()=>root.render(createElement(Host)));
  return api;
}
afterEach(()=>{categories=[{name:'Travel',archived:false}];if(root)act(()=>root.unmount());div.remove();vi.clearAllMocks();});

it('does not paint the chart before a fresh quick_look default settles',async()=>{
  let release!:(value:unknown)=>void;
  const pending=new Promise<unknown>(resolve=>{release=resolve;});
  await render(answer,'quick_look',{pulse:()=>pending});
  expect(div.querySelector('[role=slider]')).toBeNull();
  const wait=div.querySelector('.home-wait')!;
  expect(wait).toBeTruthy();
  expect(wait.getAttribute('role')).toBe('status');
  expect(wait.getAttribute('aria-busy')).toBe('true');
  expect(wait.hasAttribute('aria-label')).toBe(false); // the sr-only span is the one announcement; an aria-label would speak it twice
  expect(wait.querySelector('.shell-sr')?.textContent).toBe('Loading spending…');
  expect(wait.querySelector('.home-skeleton')).toBeTruthy();
  await act(async()=>{release({version:1,operation:'read',settings:{
    userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:'quick_look',
    learningPaused:false,remindersDisabled:false,sharing:[],memory:[],
  }});});
  expect(div.querySelector('[role=slider]')).toBeNull();
  expect(find('Chart')).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
});

it('names the mode toggle by its target first, then the view it leaves',async()=>{
  await render();
  const toggle=div.querySelector<HTMLButtonElement>('[data-focus="home-mode"]')!;
  expect(toggle.getAttribute('aria-label')).toBe('Quick look · Chart');
  expect(toggle.textContent).toBe('Quick look');
  expect(toggle.getAttribute('aria-label')?.startsWith(toggle.textContent!)).toBe(true);
  await click('Quick look');
  expect(toggle.getAttribute('aria-label')).toBe('Chart · Quick look');
  expect(toggle.textContent).toBe('Chart');
});

it('settles the fresh mode gate when the preference read fails',async()=>{
  await render(answer,'chart',{pulse:async()=>{throw Error('offline');}});
  expect(div.querySelector('.home-wait')).toBeNull();
  expect(slider()).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
});

it('returns to the selected point when a shorter chart replaces a live preview',async()=>{
  root=createRoot(div);
  const onSelect=vi.fn();
  const show=(points:string[])=>act(async()=>root.render(createElement(ChartSelection,{index:0,points,label:'Spending',onSelect})));
  await show(['Monday','Tuesday']);
  const node=slider();
  node.setPointerCapture=vi.fn();
  node.getBoundingClientRect=()=>new DOMRect(0,0,100,40);
  const press=new MouseEvent('pointerdown',{bubbles:true,clientX:100});
  await act(async()=>{node.dispatchEvent(Object.assign(press,{isPrimary:true,pointerId:1}));});
  expect(node.getAttribute('aria-valuetext')).toBe('Tuesday');
  await show(['Today']);
  expect(node.getAttribute('aria-valuenow')).toBe('0');
  expect(node.getAttribute('aria-valuetext')).toBe('Today');
  expect(onSelect).not.toHaveBeenCalled();
});

it('formats only the active chart label and keeps the visible and spoken amounts together',async()=>{
  root=createRoot(div);
  const points=[vi.fn(()=>'Mar 1 · 0.00 CAD'),vi.fn(()=>'Mar 2 · 12.00 CAD')];
  const show=(index:number)=>act(async()=>root.render(createElement(ChartSelection,{index,points,label:'Spending',onSelect:vi.fn()})));
  await show(1);
  expect(points[0]).not.toHaveBeenCalled();
  expect(points[1]).toHaveBeenCalledTimes(1);
  expect(slider().getAttribute('aria-valuetext')).toBe('Mar 2 · 12.00 CAD');
  await show(0);
  expect(points[1]).toHaveBeenCalledTimes(1);
  expect(slider().textContent).toBe('Mar 1 · 0.00 CAD');
  expect(slider().getAttribute('aria-valuetext')).toBe(slider().textContent);
});

it('uses authoritative evidence without a transaction page and carries the selected point to Activity and Ask',async()=>{
  const api=await render();
  expect(slider()).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
  expect(div.querySelectorAll('svg [data-trace]')).toHaveLength(2);
  await act(async()=>{slider().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));});
  expect(div.textContent).toContain('Through Mar 8');
  expect(slider().getAttribute('aria-valuetext')).toContain('Mar 8 only');
  expect(div.textContent).toContain('Mar 8 only');
  for(const label of ['View payments','See all']){
    await click(label);
    expect(openActivity).toHaveBeenLastCalledWith({selection:march,day:'2026-03-08'});
  }
  expect(div.querySelector('[data-focus="payment-rail"] time')?.getAttribute('datetime')).toBe('2026-03-08');
  await click('rail');
  expect(openActivity).toHaveBeenCalledWith(expect.objectContaining({selection:march,paymentId:'rail'}));
  await click('Ask');
  expect(ask).toHaveBeenCalledWith(march,expect.objectContaining({day:'2026-03-08',periodKey:'month'}));
  await click('Quick look');
  expect(slider()).toBeNull();
  await click('Chart');
  expect(slider().getAttribute('aria-valuenow')).toBe('7');
  expect(div.textContent).toContain('Compare payments');
  await click('Why the CAD 120 increase?');
  for(const item of ['Travel','160.00','Taxi','50.00','Other changes','5.00'])expect(div.textContent).toContain(item);
  const sums=[...div.querySelectorAll('.change-sum bdi')].map(node=>Math.round(Number(node.textContent!.replace('−','-').replace(/[^\d.-]/g,''))*100));
  expect(sums.slice(0,-1).reduce((total,part)=>total+part,0)).toBe(sums.at(-1));
  await act(async()=>div.querySelector('.home-changed')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  await click('Quick look');
  expect(div.querySelector('.change-card')!.textContent).toMatch(/spending rose by CAD\u00a0160\..*Other spending fell by CAD\u00a040\./);
  await click('Done for now');
  expect(div.textContent).not.toMatch(/\d/);
  await click('Show amounts');
  expect(div.querySelector('.change-card')).toBeTruthy();
  await click('Chart');
  expect(api.mock.calls.filter(([path])=>path==='/api/analysis/pulse')).toHaveLength(1);
});

it('returns to the same chart dates after Earlier then Later',async()=>{
  const long={...march,from:'2024-01-01'};
  await render(url=>url.searchParams.get('from')===long.from?report(long,today):previous,'chart',
    {host:{reportingWindows:[{...month,start:long.from}],monthWindow:{...month,start:long.from}}});
  const dates=()=>div.querySelector('.home-point span')!.textContent;
  const latest=dates();
  await click('Earlier');
  expect(dates()).not.toBe(latest);
  await click('Later');
  expect(dates()).toBe(latest);
});

it('loads an authorized default, never invents a zero or delta and keeps source evidence accessible',async()=>{
  const missing=purchase('Page One',8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable'});
  await render(url=>url.searchParams.get('from')===march.from
    ?report({...march,coverage:'unavailable'},[missing]):previous,'quick_look');
  expect(find('Chart')).toBeTruthy();
  expect(div.textContent).toContain('Can’t convert these amounts yet');
  expect(div.querySelector('.home-missing')?.textContent).toContain('−CNY\u00a088.00');
  expect(div.querySelector('.pulse-hero')).toBeNull();
  expect(div.querySelector('.home-quick')!.textContent).not.toContain('0.00 CAD');
  await click('Chart');
  expect(div.querySelector('.home-primary')!.textContent).not.toContain('0.00 CAD');
  expect(div.querySelectorAll('.home-table tbody tr')[7].textContent).toContain('——');
  expect(div.querySelector('[data-trace="prior"]')).toBeNull();
  expect(find('See original amounts')).toBeTruthy();
});

it('folds a long list of payments without a rate into one line, so the chart stays near the top',async()=>{
  const missing=['One','Two','Three','Four','Five','Six'].map(name=>purchase('Shop '+name,8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable'}));
  const all=(url:URL)=>url.searchParams.get('from')===march.from?report({...march,coverage:'unavailable'},missing):previous;
  await render(all);
  const notice=()=>div.querySelector('.home-missing')!;
  expect(find('No exchange rate · 6').getAttribute('aria-expanded')).toBe('false');
  expect(notice().textContent).not.toContain('Shop');
  await click('No exchange rate · 6');
  expect([...notice().querySelectorAll('button')].filter(b=>b.textContent!.includes('Shop'))).toHaveLength(5);
  await act(async()=>[...notice().querySelectorAll('button')].find(b=>b.textContent==='See all')!.click());
  expect(openActivity).toHaveBeenLastCalledWith({selection:expect.objectContaining({from:march.from})});
});

it('does not draw a continuous curve that silently ends under partial conversion',async()=>{
  const points=(through:(number|null)[])=>through.map((throughMinor,i)=>({date:`2026-03-0${i+1}`,end:`2026-03-0${i+1}`,throughMinor})) as never;
  expect(isPartial(points([100,200,null,null]))).toBe(true);
  expect(plot(points([100,200,null,null]),[],360,150).current).toBe('');
  expect(plot(points([100,200,300]),[],360,150).current).not.toBe('');
  const covered=purchase('covered',10000,{date:march.from});
  const missing=purchase('Page One',8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable',date:'2026-03-05'});
  const later=purchase('later',5000,{date:march.to});
  await render(url=>url.searchParams.get('from')===march.from?report({...march,coverage:'partial'},[covered,missing,later]):previous);
  expect(div.querySelector('.home-missing')?.textContent).toContain('Total is not complete');
  expect(div.querySelector('[data-trace="current"]')).toBeNull();
  expect(div.querySelector('[data-trace="prior"]')).toBeNull();
  expect(div.querySelector('.home-axis')).toBeTruthy();
  expect(div.querySelector('.home-table tbody tr')).toBeTruthy();
});

it('ignores a stale lens response and rejects a foreign ledger before displaying evidence',async()=>{
  let resolve!:(value:unknown)=>void;
  const slow=new Promise(r=>{resolve=r;});
  await render(url=>url.searchParams.get('includeProvisional')==='true'?{...current,ledgerId:'other'}:slow);
  const input=div.querySelector<HTMLInputElement>('input[type=checkbox]');
  expect(input).toBeTruthy();
  await act(async()=>input!.click());
  await act(async()=>resolve(current));
  expect(div.textContent).not.toContain('195.00');
  expect(div.textContent).not.toContain('rail');
  expect(div.querySelector('[role=alert]')).toBeTruthy();
});

it('bounds inclusive grouping to the authorized chart period',()=>{
  const lane=webChart(current,march)!.lanes[0];
  expect(lane).toHaveProperty('range');
  expect(lane.range(march.from,march.to)?.amountMinor).toBe(19500);
  expect(lane.range('2026-03-08',march.to)?.rows.length).toBe(4);
  expect(lane.range('2026-02-28',march.to)).toBeNull();
  expect(lane.range(march.to,march.from)).toBeNull();
  expect(lane.range(march.to,'2026-03-10')).toBeNull();
});

it('keeps the last authorized graph and time when a refresh drops, then clears the warning on retry',async()=>{
  let offline=false;
  await render(url=>{if(offline)throw new TypeError('offline');return answer(url);});
  const previous=div.querySelector('.home-refresh small')?.textContent;
  offline=true;
  // DESIGN.md:41 — pull-to-refresh (App.tsx) AND an accessible command.
  // The under-chart Refresh button is kept as that accessible command
  // (keyboard/SR users cannot pull); pull is additive, not a replacement.
  await click('Refresh');
  expect(slider()).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
  expect(div.querySelector('.home-refresh small')?.textContent).toBe(previous);
  expect(div.querySelector('[role=alert]')?.textContent).toContain('Retry');
  offline=false;
  await click('Retry');
  expect(div.querySelector('[role=alert]')).toBeNull();
});

it('reads the account list again when Retry follows a report with an account this page does not know',async()=>{
  const added=(chart:ReturnType<typeof report>)=>({...chart,scope:{...chart.scope,accountIds:[...march.accountIds,'new-account']}});
  await render(url=>added(url.searchParams.get('from')===march.from?current:previous));
  expect(div.querySelector('[role=alert]')?.textContent).toContain('Could not load spending');
  expect(refreshWorkspace).not.toHaveBeenCalled();
  await click('Retry');
  expect(refreshWorkspace).toHaveBeenCalledOnce();
});

it('reads the chosen category again when Home refreshes, so both totals agree',async()=>{
  let rows=today;
  await render(url=>{
    if(url.searchParams.get('category'))return {...report(march,rows.filter(row=>row.category==='Travel')),fx:{unavailableSourceCurrencies:[]},dailyTotals:[]};
    return url.searchParams.get('from')===march.from?report(march,rows):previous;
  });
  const total=()=>div.querySelector('.category-total')?.textContent;
  const select=div.querySelector<HTMLSelectElement>('.category-spending select')!;
  await act(async()=>{select.value='Travel';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(total()).toContain('170');
  rows=[...today,purchase('taxi',10000,{category:'Travel'})];
  categories=[...categories,{name:'Skin Care',archived:false}];
  await click('Refresh');
  expect([...select.options].map(option=>option.value)).toContain('Skin Care');
  expect(div.textContent).toContain('295.00 CAD');
  expect(total()).toContain('270');
  expect(refreshWorkspace).not.toHaveBeenCalled();
});

it('lists every currency total beside the chosen one, and keeps the choice when it has no spending',async()=>{
  await render(url=>{
    const currency=url.searchParams.get('currency'),from=url.searchParams.get('from')!,to=url.searchParams.get('to')!;
    const rows=from===march.from?mixed.filter(row=>!currency||row.currency===currency):[];
    return report({...unconverted,from,to,filters:{category:null,currency}} as never,rows);
  },'chart',{host:{preferredCurrency:null,accounts:[{id:march.accountIds[0],currencies:['CAD','CNY','USD']}]}});
  const tabs=()=>[...div.querySelectorAll('.home-lanes button')].map(tab=>[tab.textContent,tab.getAttribute('aria-pressed')]);
  expect(tabs()).toEqual([['CAD\u00a0·\u00a0195.00','true'],['CNY\u00a0·\u00a088.00','false'],['USD\u00a0·\u00a00.00','false']]);
  await click('CNY');
  expect(tabs()).toEqual([['CAD\u00a0·\u00a0195.00','false'],['CNY\u00a0·\u00a088.00','true'],['USD\u00a0·\u00a00.00','false']]);
  await click('USD');
  expect(div.textContent).toContain('No spending in this period');
  expect(tabs()).toContainEqual(['USD\u00a0·\u00a00.00','true']);
  await click('CAD');
  expect(div.textContent).toContain('195.00 CAD');
});

it('says what the total counts, whose rates it uses and which day was highest',async()=>{
  const full=(url:URL)=>({...answer(url),includeProvisional:false,reviewCount:0,sourceCoverage:{},dailyTotals:[],convertedDailyTotals:[],
    excludedCount:0,fx:{provider:'frankfurter',complete:true,unavailableSourceCurrencies:[],lockedDateCount:0,observedDateRange:{earliest:null,latest:null},chineseBankBand:null}});
  await render(full);
  expect(div.querySelector('.spending-basis')?.textContent).toBe('Confirmed onlyTransfers excluded, refunds netted');
  expect(div.textContent).toContain('Frankfurter daily rates locked to purchase dates.');
  await click('Highest day · Mar 8 · 205.00\u00a0CAD');
  expect(div.querySelector('.home-point')?.textContent).toContain('Mar 8 only · 205.00 CAD');
});

it('tells a new owner how to begin instead of offering an entry that needs an account',async()=>{
  const scope={...march,accountIds:[]},empty=(url:URL)=>report({...scope,from:url.searchParams.get('from')!,to:url.searchParams.get('to')!} as never,[]);
  await render(empty,'chart',{host:{accounts:[]}});
  expect(div.textContent).toContain('Connect a source or import a statement to begin.');
  expect(find('Add transaction')).toBeUndefined();
  await click('Accounts & settings');
  await click('Import & review');
  expect(onNavigate.mock.calls).toEqual([['accounts'],['imports']]);
});

it('says why the ledger did not load when the reason is known',async()=>{
  await render(answer,'chart',{host:{workspaceStatus:'error',workspaceError:'This private connection needs Cloudflare Access before it can open.'}});
  expect(div.querySelector('[role=alert]')?.textContent).toContain('needs Cloudflare Access');
});

it.each([
  ['empty',false,'No earlier period to compare','The comparison could not be loaded'],
  ['failed',true,'The comparison could not be loaded. Refresh to try again.','No earlier period to compare'],
] as const)('shows the %s previous copy (%s)',async(kind,shouldFail,shown,hidden)=>{
  await render(url=>{
    if(url.searchParams.get('from')===february.from&&shouldFail)throw new TypeError('offline');
    return url.searchParams.get('from')===march.from?current:report(february,[]);
  });
  expect(div.querySelector('.home-delta')?.textContent).toContain(shown);
  expect(div.textContent).not.toContain(hidden);
  void kind;
});

it('selects the highlighted last day and exposes zero, refund and grouping data separately',async()=>{
  await render();
  await act(async()=>{slider().dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));});
  expect(div.querySelector('.home-point')?.textContent).toContain('Mar 9 only · -10.00 CAD');
  expect(div.querySelector('.home-point')?.textContent).toContain('Through Mar 9 · 195.00 CAD');
  await click('Daily');
  await click('Weekly');
  expect(div.querySelectorAll('.home-table tbody tr')).toHaveLength(2);
  await act(async()=>{slider().dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));});
  expect(div.querySelector('.home-point')?.textContent).toContain('Mar 8 – Mar 9 · 195.00 CAD');
  expect(div.querySelector('.home-table tbody tr:last-child td')?.textContent).toBe('195.00 CAD');
  expect(div.querySelectorAll('.home-evidence .home-payment')).toHaveLength(4);
  for(const label of ['View payments','See all']){
    await click(label);
    expect(openActivity).toHaveBeenLastCalledWith({selection:march,day:'2026-03-08',throughDay:march.to});
  }
  await click('Latest payments');
  await click('See all');
  expect(openActivity).toHaveBeenLastCalledWith({selection:march});
});

it('keeps Ask on the selected interval for weekly/monthly, the single day for daily/dayOnly, and nothing when unselected',()=>{
  const copy=homeCopy('en',march);
  // march fixture is 2026-03-01..2026-03-09: the weekly bucket containing 2026-03-08 is {2026-03-08, 2026-03-09}.
  expect(chartAsk({...freshHome(),grouping:'weekly',day:'2026-03-09'},march,copy))
    .toMatchObject({day:'2026-03-08',throughDay:'2026-03-09',label:'Ask · Mar 8 – Mar 9'});
  expect(chartAsk({...freshHome(),grouping:'weekly',day:'2026-03-04'},march,copy))
    .toMatchObject({day:'2026-03-01',throughDay:'2026-03-07',label:'Ask · Mar 1 – Mar 7'});
  // monthly fixture scope above (March 1..9): whole scope is one bucket, so throughDay must not collapse to a day.
  expect(chartAsk({...freshHome(),grouping:'monthly',day:'2026-03-04'},march,copy))
    .toMatchObject({day:'2026-03-01',throughDay:'2026-03-09',label:'Ask · Mar 1 – Mar 9'});
  // daily and dayOnly narrow to the single selected day: no throughDay.
  expect(chartAsk({...freshHome(),grouping:'daily',day:'2026-03-08'},march,copy))
    .toMatchObject({day:'2026-03-08',throughDay:undefined,label:'Ask'});
  expect(chartAsk({...freshHome(),grouping:'weekly',day:'2026-03-08',dayOnly:true},march,copy))
    .toMatchObject({day:'2026-03-08',throughDay:undefined,label:'Ask'});
  // no selection: no day/throughDay at all.
  expect(chartAsk({...freshHome(),grouping:'weekly'},march,copy))
    .toMatchObject({day:undefined,throughDay:undefined,label:'Ask'});
  expect(chartAsk({...freshHome(),grouping:'monthly'},march,copy))
    .toMatchObject({day:undefined,throughDay:undefined,label:'Ask'});
});

it.each([1,2,15,31,62])('round-trips every painted point over web and Android insets for %i days',count=>{
  const samples=Array.from({length:count},()=>({throughMinor:100})) as Parameters<typeof plot>[0];
  for(const width of [280,320,360,598]){
    const web=plot(samples,[],360,150);
    const native=plot(samples,[],width,150);
    for(let i=0;i<count;i++){
      expect(pointIndex(web.x(i)*width/360,width,count,width*16/360)).toBe(i);
      expect(pointIndex(native.x(i),width,count,16)).toBe(i);
    }
    expect(pointIndex(0,width,count,16)).toBe(0);
    expect(pointIndex(width,width,count,16)).toBe(count-1);
    expect(pointIndex(width*.5,width,count)).toBe(Math.round((count-1)/2));
  }
});

it('keeps fractional cents in comparison headings and full precision in ledger amounts',()=>{
  const copy=homeCopy('en',march);
  expect(copy.headlineAmount(12000,'CAD')).toBe('120');
  expect(copy.headlineAmount(1672,'CAD')).toBe('16.72');
  expect(copy.headlineAmount(5,'CAD')).toBe('0.05');
  expect(copy.amount(12000,'CAD')).toBe('120.00');
  expect(copy.text('compareWeek')).toBe('Compare this week’s payments');
});

it.each(['en','zh-Hans','zh-Hant','ja','fr','es'] as const)('keeps a # in a shop name out of the amount in %s',locale=>{
  const copy=homeCopy(locale),plain=copy.headline({name:'METRO',deltaMinor:5000},'CAD');
  expect(plain).toContain('50');
  expect(copy.headline({name:'METRO #12',deltaMinor:5000},'CAD')).toBe(plain.replace('METRO','METRO #12'));
});

it('names the category when its only shop was also paid in another one',()=>{
  const row=(id:string,category:string,spendingMinorUnits:number)=>({id,merchant:id==='d'?'METRO':'Metro',category,spendingMinorUnits,convertedMinorUnits:spendingMinorUnits});
  const before=[row('a','Groceries',10000),row('b','Household',7000)],now=[row('c','Groceries',15000),row('d','Household',1000)];
  const change=(name:string,deltaMinor:number,currentIds:string[],previousIds:string[])=>({name,deltaMinor,currentIds,previousIds});
  const data=(changes:object[],deltaMinor:number)=>({current:{lanes:[{rows:now}]},previous:{lanes:[{rows:before}]},
    comparison:{deltaMinor,categories:{changes,remainderMinor:0,remainderCurrentIds:[],remainderPreviousIds:[]}}}) as unknown as HomeData;
  const household=change('Household',-6000,['d'],['b']),groceries=change('Groceries',5000,['c'],['a']);
  expect(mainChange(data([household,groceries],-1000))).toMatchObject({name:'Household',deltaMinor:-6000,restMinor:5000});
  expect(mainChange(data([household],-6000))?.name).toBe('METRO');
});
