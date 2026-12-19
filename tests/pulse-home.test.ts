// @vitest-environment jsdom
import {act,createElement,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {HomeOutlet} from '../src/HomeOutlet';
import {freshHome,type HomeNavigation} from '../shared/pulse-navigation';
import {march,february,report,purchase,today,prior} from './fixtures/pulse-chart';
import {plot,pointIndex} from '../shared/pulse-home';
import {webChart} from '../src/workspace-report-chart';
import type {LedgerApi} from '../src/domain/api';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const div=document.createElement('div');
const month={key:'month',label:'Month',start:march.from,end:march.to} as const;
const openActivity=vi.fn(),ask=vi.fn();
const current=report(march,today);
const previous=report(february,prior);
let root:ReturnType<typeof createRoot>;
const find=(text:string)=>[...div.querySelectorAll('button')].find(b=>b.textContent?.includes(text))!;
const click=async(text:string)=>act(async()=>find(text).click());
const slider=()=>div.querySelector<HTMLElement>('[role=slider]')!;
const answer=(url:URL)=>url.searchParams.get('from')===march.from?current:previous;

async function render(read:(url:URL)=>unknown=answer,screen='chart'){
  document.body.append(div);
  root=createRoot(div);
  const api=vi.fn(async(path:string)=>{
    if(path==='/api/analysis/pulse')return {version:1,operation:'read',settings:{
      userId:march.ownerId,ledgerId:march.ledgerId,revision:1,forgetGeneration:0,defaultScreen:screen,
      learningPaused:false,remindersDisabled:false,sharing:[],memory:[],
    }};
    if(path.startsWith('/api/reports/summary'))return read(new URL(path,'https://example.test'));
    return {categories:[],treeVersion:'1'};
  });
  function Host(){
    const [state,set]=useState(freshHome);
    const home:HomeNavigation={
      identity:{userId:march.ownerId,ledgerId:march.ledgerId},visible:true,state,openActivity,ask,
      update:change=>set(old=>({...old,...change})),review:vi.fn(),add:vi.fn(),
    };
    return createElement(HomeOutlet,{home,ledgerApi:api as LedgerApi,reportingWindows:[month],monthWindow:month,
      preferredCurrency:'CAD',reportingTimezone:'America/Toronto',accounts:[{id:march.accountIds[0]}] as never,
      transactions:[],workspaceStatus:'ready',workspaceError:null,refreshWorkspace:vi.fn(),onNavigate:vi.fn()});
  }
  await act(async()=>root.render(createElement(Host)));
  return api;
}
afterEach(()=>{if(root)act(()=>root.unmount());div.remove();vi.clearAllMocks();});

it('uses authoritative evidence without a transaction page and carries the selected point to Activity and Ask',async()=>{
  const api=await render();
  expect(slider()).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
  expect(div.querySelectorAll('svg [data-trace]')).toHaveLength(2);
  await act(async()=>{slider().dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));});
  expect(div.textContent).toContain('Through Mar 8');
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
  await click('Why the CAD 120.00 increase?');
  for(const item of ['Travel','160.00','Taxi','50.00','Other changes','5.00'])expect(div.textContent).toContain(item);
  expect(api.mock.calls.filter(([path])=>path==='/api/analysis/pulse')).toHaveLength(1);
});

it('loads an authorized default, never invents a zero or delta and keeps source evidence accessible',async()=>{
  const missing=purchase('Page One',8800,{currency:'CNY',convertedMinorUnits:null,reason:'rate_unavailable'});
  await render(url=>url.searchParams.get('from')===march.from
    ?report({...march,coverage:'unavailable'},[missing]):previous,'quick_look');
  expect(find('Chart')).toBeTruthy();
  expect(div.textContent).toContain('Conversion unavailable');
  expect(div.textContent).toContain('88.00 CNY');
  expect(div.querySelector('.pulse-hero')).toBeNull();
  expect(div.querySelector('.home-primary')!.textContent).not.toContain('0.00 CAD');
  expect(div.querySelectorAll('.home-table tbody tr')[7].textContent).toContain('——');
  expect(div.querySelector('[data-trace="prior"]')).toBeNull();
  expect(find('See original amounts')).toBeTruthy();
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
  await click('Refresh');
  expect(slider()).toBeTruthy();
  expect(div.textContent).toContain('195.00 CAD');
  expect(div.querySelector('.home-refresh small')?.textContent).toBe(previous);
  expect(div.querySelector('[role=alert]')?.textContent).toContain('Retry');
  offline=false;
  await click('Retry');
  expect(div.querySelector('[role=alert]')).toBeNull();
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
