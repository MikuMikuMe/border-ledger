import {expect,it,vi} from 'vitest';
import {HousekeepingSession} from '../shared/housekeeping-session';
import {reviewPanel} from '../shared/i18n/housekeeping';
import type {HousekeepingResponse} from '../shared/housekeeping';
import {localeTags} from '../shared/i18n/locales';

const probePath='../mobile/qa/housekeeping-pulse.js';
const {housekeepingProbe}=await import(probePath);
type Reply=HousekeepingResponse & {version:1};
function review(transform:(reply:Reply)=>Reply|Promise<Reply>){
  const seed={};
  const refresh=vi.fn(async()=>{});
  const send=vi.fn(async(body:unknown)=>transform(JSON.parse(await housekeepingProbe(body,seed))));
  const session=new HousekeepingSession(send,()=>{});
  const panel=()=>reviewPanel(session,'en',refresh);
  return {session,send,panel,refresh};
}

it('discards a late list after close even when native transport cannot abort it',async()=>{
  const {session}=review(value=>value);
  const pending=session.load('list');
  session.close();
  await pending;
  expect(session.page).toBeUndefined();
  expect(session.proposals).toEqual([]);
});

it('rejects a malformed preview and never presents an invented monetary effect',async()=>{
  const {session,panel}=review(reply=>{
    if(reply.action==='preview')reply.disclosure.budget.spendingDeltaMinor=Number.NaN;
    return reply;
  });
  await session.load('list');
  session.select(session.proposals[2]);
  await session.inspect();
  expect(session.preview).toBeUndefined();
  expect(panel().options.map(item=>item.label)).toEqual(['Refresh evidence']);
});

it('recovers a lost receipt from durable history without duplicate submission',async()=>{
  const {session,panel,send,refresh}=review(reply=>{
    if(reply.action==='apply')throw Error('disconnected');
    return reply;
  });
  await session.load('list');
  session.select(session.proposals[0]);
  await session.inspect();
  await Promise.all([session.apply(refresh),session.apply(refresh)]);
  expect(session.message).toBe('unknown');
  expect(session.preview).toBeUndefined();
  await panel().options[0].run();
  expect(session.history.length).toBe(1);
  expect(send.mock.calls).toHaveLength(4);
  expect(refresh).not.toHaveBeenCalled();
});

it('shows the signed two-payment group total on every preview without changing spending',async()=>{
  const {session,refresh}=review(reply=>reply);
  await session.load('list');
  session.select(session.proposals[0]);
  await session.inspect();
  for(const locale of localeTags){
    const detail=reviewPanel(session,locale,refresh).detail;
    expect(detail?.impact.join(' ')).toMatch(/Metro.*−CAD\s80[.,]00/);
  }
});

it('returns an unanswered apply to history after the deadline and ignores late success',async()=>{
  vi.useFakeTimers();
  try{
    let release=()=>{};
    const delayed=new Promise<void>(resolve=>{release=resolve;});
    const {session,refresh,panel}=review(async reply=>{
      if(reply.action==='apply')await delayed;
      return reply;
    });
    await session.load('list');
    session.select(session.proposals[0]);
    await session.inspect();
    const pending=session.apply(refresh);
    await vi.advanceTimersByTimeAsync(30001);
    expect(session.busy).toBe(false);
    expect(session.message).toBe('unknown');
    expect(session.preview).toBeUndefined();
    await panel().options[0].run();
    release();
    await pending;
    expect(session.page).toBe('history');
    expect(session.history.length).toBe(1);
    expect(refresh).not.toHaveBeenCalled();
  }finally{vi.useRealTimers();}
});

it('updates the title and eligible rows when the user changes the desired spelling',async()=>{
  const {session,panel}=review(reply=>reply);
  await session.load('list');
  session.select(session.proposals[0]);
  session.toggle('b');
  panel().detail!.spelling[1].run();
  expect(panel().label).toBe('Group names · Metro → Metro Inc');
  expect(panel().detail!.rows.map(row=>row.checked)).toEqual([true,undefined]);
  expect(panel().options.some(option=>option.label.includes('future'))).toBe(false);
});
