// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {LedgerReview} from '../src/components/TransactionRecords';
import {LedgerApiError} from '../src/domain/api';
import {alert} from './fixtures/mobile-details';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
afterEach(()=>document.body.replaceChildren());

async function setup(conflict=false,corrupt=false){
  let revision=7;
  const writes:unknown[]=[];
  const api=async <T>(path:string,init?:RequestInit)=>{
    expect(path).toBe('/api/review/alerts');
    if(init?.method==='PATCH'){
      writes.push(JSON.parse(String(init.body)));
      if(conflict&&revision===7){revision++;throw new LedgerApiError(409,'Changed');}
      return {id:alert.eventId,revision:++revision} as T;
    }
    const candidate=alert.candidates[0];
    return {reviewCount:1,page:{nextCursor:null,limit:50},items:[{...alert,direction:'outflow',revision,countedMoney:null,affectedMoney:{currency:'CAD',amountMinor:1299},
      sourceEvidence:{...alert.sourceEvidence,eventMoney:null},candidates:[{...candidate,targetTransaction:{...candidate.targetTransaction,amountMinor:corrupt?'not money':-1299}}]}]} as T;
  };
  const el=document.createElement('div');document.body.append(el);
  const root=createRoot(el);
  await act(async()=>root.render(createElement(LedgerReview,{transactions:[],api,onChanged:vi.fn(),onOpen:vi.fn(),housekeeping:'Metro group'})));
  const button=(label:string)=>Array.from(el.querySelectorAll('button')).find(item=>item.textContent?.trim()===label);
  const press=async (label:string)=>act(async()=>{button(label)!.click();});
  const open=async()=>act(async()=>{el.querySelector<HTMLButtonElement>('.review-alert')!.click();});
  return {el,writes,button,open,press,close:()=>act(()=>root.unmount())};
}
it('separates optional work from notices, discloses originals and cancels a decision without publication',async()=>{
  const ui=await setup();
  expect(ui.el.textContent).toMatch(/1 transaction needs review[\s\S]*Fixture merchant[\s\S]*Optional housekeeping[\s\S]*Metro group/);
  expect(ui.el.querySelector('.review-number')?.textContent).toBe('−CAD\u00a012.99');
  // The import form sits beside this list, so the list does not link to it.
  expect(ui.el.querySelector('a[href="#statement-import"]')).toBeNull();
  await ui.open();
  expect(ui.el.querySelector('details')?.textContent).toContain('2026-10-16T12:00:00Z');
  await ui.press('Link candidate');
  expect(ui.el.textContent).toContain('Count the posted payment once.');
  await ui.press('Cancel');
  expect(ui.el.querySelector('dialog')).toBeNull();
  expect(ui.writes).toEqual([]);
  ui.close();
});
it('keeps a deliberate separate choice through a stale decision without resubmitting',async()=>{
  const ui=await setup(true);
  expect(ui.el.querySelector('.review-alert')).toBeTruthy();
  await ui.open();await ui.press('Keep separate');await ui.press('Confirm decision');
  expect(ui.button('Confirm decision')?.disabled).toBe(true);
  await ui.press('Refresh evidence');
  expect(ui.button('Keep separate')?.getAttribute('aria-pressed')).toBe('true');
  expect(ui.writes).toHaveLength(1);
  await ui.press('Confirm decision');
  expect(ui.writes).toEqual([7,8].map(expectedRevision=>({eventId:alert.eventId,decision:'keep_separate',expectedRevision})));
  ui.close();
});

it('does not render or approve a malformed comparison and offers a fresh read',async()=>{
  const ui=await setup(false,true);
  expect(ui.el.querySelector('.review-alert')).toBeNull();
  expect(ui.button('Refresh evidence')).toBeDefined();
  expect(ui.writes).toEqual([]);
  ui.close();
});

it('opens optional suggestions on demand and never offers confirmation for malformed data',async()=>{
  const calls:unknown[]=[];
  const api=async<T>(path:string,init?:RequestInit)=>{
    if(path==='/api/review/alerts')return {reviewCount:0,page:{nextCursor:null,limit:50},items:[]} as T;
    calls.push(JSON.parse(String(init?.body)));
    return {version:1,operation:'housekeeping',action:'list',proposals:[{kind:'alias',rows:[]}]} as T;
  };
  const el=document.createElement('div');
  document.body.append(el);
  const root=createRoot(el);
  await act(async()=>root.render(createElement(LedgerReview,{transactions:[],api,onChanged:vi.fn(),onOpen:vi.fn()})));
  const open=el.querySelector<HTMLButtonElement>('.review-optional button');
  expect(open?.textContent).toContain('Find suggestions');
  expect(calls).toEqual([]);
  await act(async()=>open!.click());
  expect(calls).toEqual([{version:1,operation:'housekeeping',action:'list'}]);
  expect(el.querySelector('dialog')?.textContent).toContain('Refresh evidence');
  expect(el.textContent).not.toContain('Confirm decision');
  act(()=>root.unmount());
});
