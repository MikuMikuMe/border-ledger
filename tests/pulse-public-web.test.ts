// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {AskLedger} from '../src/components/AskLedger';
import type {LedgerApi} from '../src/domain/api';
import {march,february,report,prior,today} from './fixtures/pulse-chart';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const context={identity,evidence:{selection:march},detailsAllowed:false};
const sharing=[{provider:'openai',configurationRevision:'synthetic-revision',merchantSummary:true,transactionDetails:true}];
const settings={...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,memory:[],sharing};
const rootEl=document.createElement('div');
document.body.append(rootEl);
let root:ReturnType<typeof createRoot>;
afterEach(()=>{act(()=>root?.unmount());vi.useRealTimers();vi.restoreAllMocks();});
type PulseRequest={operation:string;change?:{kind?:string;sharing?:unknown}};
const reportFor=(path:string)=>path.includes(march.from)?report(march,today):report(february,prior);
const previewEdit=(req:PulseRequest)=>({version:1,operation:'preview',...identity,proof:{previewHash:'a'.repeat(64),nonce:'b'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+60},disclosure:req.change});
function editRequestReply(req:PulseRequest,current=settings){
  if(req.operation==='preview'&&req.change?.kind==='edit')return previewEdit(req);
  if(req.operation==='edit')return {version:1,operation:'edit',settings:{...current,revision:2,sharing:[req.change?.sharing]}};
  return undefined;
}
const analysisRead=(path:string,init?:RequestInit,activeSettings=settings)=>{
  if(path==='/api/analysis')return {configurations:[{provider:'openai',revision:'synthetic-revision',model:'gpt-6-luna'}]};
  if(path==='/api/analysis/pulse'&&!init?.body)return {version:1,operation:'read',settings:activeSettings};
  return undefined;
};
type ShopCtx={activeSettings:typeof settings;requests:{operation:string}[];send?:(body:string)=>Promise<string>};
function saveSharedEdit(req:PulseRequest,ctx:ShopCtx){
  const saved=[req.change?.sharing] as typeof sharing;
  (ctx.activeSettings as {sharing:typeof sharing}).sharing=saved;
  ctx.activeSettings.revision=2;
  return editRequestReply(req,ctx.activeSettings);
}
async function shopApi(path:string,init:RequestInit|undefined,ctx:ShopCtx,pulseReply:(req:PulseRequest,init?:RequestInit,activeSettings?:typeof settings)=>Promise<unknown>){
  const report=path.startsWith('/api/reports/')?reportFor(path):undefined;
  const direct=report??analysisRead(path,init,ctx.activeSettings);
  if(direct!==undefined)return direct;
  const req=JSON.parse(String(init?.body)) as PulseRequest & {change?:{sharing:unknown}};
  if(req.operation==='edit')return saveSharedEdit(req,ctx);
  return editRequestReply(req,ctx.activeSettings)??pulseReply(req,init,ctx.activeSettings);
}
async function openShop(send?:(body:string)=>Promise<string>,options:{consent?:boolean;answer?:boolean}={}){
  const requests:{operation:string}[]=[];
  const consented=options.consent??true;
  const activeSharing=consented?sharing:[];
  const activeSettings={...settings,sharing:activeSharing};
  const pulseReply=async(req:PulseRequest,init?:RequestInit,current=activeSettings)=>{
    if(req.operation==='read')return {version:1,operation:'read',settings:current};
    const editReply=editRequestReply(req,current);
    if(editReply)return editReply;
    requests.push(req as {operation:string});
    if(!send)throw Error('offline');
    return {...JSON.parse(await send(String(init?.body))),...identity};
  };
  const ctx={activeSettings,requests,send};
  const api=(path:string,init?:RequestInit)=>shopApi(path,init,ctx,pulseReply as never) as Promise<never>;
  root=createRoot(rootEl);
  await act(async()=>root.render(createElement(AskLedger,{api:api as LedgerApi,context})));
  expect(requests).toEqual([]);
  const press=async(label:string)=>act(async()=>{
    const choice=[...rootEl.querySelectorAll('button')].find(el=>el.textContent===label);
    expect(choice,label).toBeDefined();
    choice!.focus();
    choice!.click();
  });
  await press('Look up a shop');
  const name=rootEl.querySelector<HTMLInputElement>('dialog input[type=text]')!;
  const type=(value:string)=>act(()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(name,value);
    name.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const chooseRegion=()=>act(()=>{
    const region=rootEl.querySelector('select')!;
    region.value='Canada';
    region.dispatchEvent(new Event('change',{bubbles:true}));
  });
  return {requests,name,type,press,chooseRegion};
}
it('keeps the composer private and requires public fields and an explicit offer choice',async()=>{
  const {requests,name,type,press,chooseRegion}=await openShop();
  expect(name.value).toBe('');
  expect(rootEl.querySelectorAll('textarea')).toHaveLength(1);
  const review=()=>rootEl.querySelector<HTMLButtonElement>('dialog .public-primary')!;
  type('Page1');
  expect(rootEl.querySelector('dialog [role=status]')!.textContent).toMatch(/letters/i);
  type('Page One');
  expect(review().disabled).toBe(true);
  chooseRegion();
  await press('Current offers');
  expect(review().disabled).toBe(true);
  await act(async()=>rootEl.querySelector<HTMLInputElement>('dialog input[type=checkbox]')!.click());
  expect(requests).toEqual([]);
  await press('Review search');
  expect(requests).toEqual([{version:1,operation:'preview',change:{kind:'tool',tool:'web_search',provider:'openai',
    name:'Page One',region:'Canada',topic:'offers',purpose:'check_offer',offerConsent:true}}]);
  expect(name.value).toBe('Page One');
  expect(rootEl.querySelector('dialog [role=status]')!.textContent).toBeTruthy();
  expect(document.activeElement).toBe(review());
});

async function previewShop(hold?:'preview'|'confirm'){
  const probePath='../mobile/qa/public-pulse.js';
  const {createPublicProbe}=await import(probePath);
  const reply=createPublicProbe({id:'comparison-focus'});
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  const shop=await openShop(async body=>{
    if(JSON.parse(body).operation===hold)await pending;
    return reply(body);
  });
  shop.type('Page One');
  shop.chooseRegion();
  await shop.press('Review search');
  return {...shop,release:()=>act(async()=>release())};
}

function escape(){
  const dialog=rootEl.querySelector('dialog')!;
  act(()=>{dialog.dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true}));});
  expect(rootEl.querySelector('dialog')).toBeNull();
  expect(rootEl.querySelector('.public-toggle')).toBeTruthy();
}

it('keeps Stop reachable, then focuses the disclosure without arming a paid action',async()=>{
  const {requests,release,name,press}=await previewShop('preview');
  expect(document.activeElement?.textContent).toBe('Stop');
  await release();
  expect(document.activeElement).toBe(rootEl.querySelector('.public-finding strong'));
  expect(rootEl.querySelector('dialog details pre')?.textContent).toBeTruthy();
  await press('Cancel');
  expect(document.activeElement?.textContent).toBe('Review search');
  expect(name.value).toBe('Page One');
  await press('Review search');
  escape();
  expect(requests.map(r=>r.operation)).toEqual(['preview','preview']);
});

it('leaves focus in the composer if the reader moves away during a preview',async()=>{
  const {release}=await previewShop('preview');
  const composer=rootEl.querySelector('textarea')!;
  composer.focus();
  await release();
  expect(rootEl.querySelector('.public-finding strong')).toBeTruthy();
  expect(document.activeElement).toBe(composer);
});

it('keeps Escape local while a search is pending and ignores its late result',async()=>{
  const {press,requests,release}=await previewShop('confirm');
  await press('Search once');
  expect(document.activeElement?.textContent).toBe('Stop');
  escape();
  await press('Look up a shop');
  const name=rootEl.querySelector<HTMLInputElement>('dialog input[type=text]')!;
  name.focus();
  await release();
  expect(document.activeElement).toBe(name);
  expect(rootEl.querySelector('dialog [role=status]')?.textContent).toMatch(/Stopped waiting/);
  expect(rootEl.querySelector('.public-finding')).toBeNull();
  expect(requests.map(r=>r.operation)).toEqual(['preview','confirm']);
});

it('returns from an expired disclosure to review without confirming',async()=>{
  vi.useFakeTimers();
  const {requests}=await previewShop();
  rootEl.querySelector<HTMLElement>('.public-finding summary')!.focus();
  act(()=>{vi.advanceTimersByTime(300000);});
  expect(document.activeElement?.textContent).toBe('Review search');
  expect(requests.map(r=>r.operation)).toEqual(['preview']);
});

it('returns to the result title after explicit confirmation and on a cache hit',async()=>{
  const {press,requests}=await previewShop();
  await press('Search once');
  expect(document.activeElement?.textContent).toBe('Founded · 1976');
  escape();
  await press('Look up a shop');
  await press('Review search');
  expect(document.activeElement?.textContent).toBe('Founded · 1976');
  expect(requests.map(r=>r.operation)).toEqual(['preview','confirm','preview']);
});

it('asks once before the first preview when provider consent is not saved, and sends nothing on no',async()=>{
  vi.spyOn(window,'confirm').mockImplementation(()=>false);
  const probePath='../mobile/qa/public-pulse.js';
  const {createPublicProbe}=await import(probePath);
  const reply=createPublicProbe({id:'comparison-focus'});
  const shop=await openShop(async body=>reply(body),{consent:false});
  shop.type('Page One');
  shop.chooseRegion();
  await shop.press('Review search');
  expect(shop.requests.map(r=>r.operation)).toEqual([]);
  expect(window.confirm).toHaveBeenCalledTimes(1);
});

it('asks once before the preview, saves the yes, then previews and sends; a second search asks no question',async()=>{
  vi.spyOn(window,'confirm').mockImplementation(()=>true);
  const probePath='../mobile/qa/public-pulse.js';
  const {createPublicProbe}=await import(probePath);
  const reply=createPublicProbe({id:'comparison-focus'});
  const shop=await openShop(async body=>reply(body),{consent:false});
  shop.type('Page One');
  shop.chooseRegion();
  await shop.press('Review search');
  await shop.press('Search once');
  expect(shop.requests.map(r=>r.operation)).toEqual(['preview','confirm']);
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(document.activeElement?.textContent).toBe('Founded · 1976');
});
