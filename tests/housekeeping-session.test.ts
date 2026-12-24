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

it('long press starts selection with the pressed suggestion chosen and checkboxes shown',async()=>{
  const {session,panel}=review(reply=>reply);
  await session.load('list');
  const rows=panel().options as Array<{label:string;longPress?:()=>void;checked?:boolean}>;
  rows[0].longPress?.();
  expect(session.selecting).toBe(true);
  expect(session.chosen.size).toBe(1);
  expect(session.chosen.has(session.proposals[0].id)).toBe(true);
  const selected=panel().options as Array<{checked?:boolean}>;
  expect(selected.map(row=>row.checked)).toEqual([true,false,false]);
});

it('shows Select when at least two suggestions exist and toggling keeps the exact Review count',async()=>{
  const {session,panel}=review(reply=>reply);
  await session.load('list');
  expect(panel().bar.map(item=>item.label)).toContain('Select');
  panel().bar.find(item=>item.label==='Select')!.run();
  expect(session.selecting).toBe(true);
  expect(panel().bar.map(item=>item.label)).toContain('0 selected');
  const rows=panel().options as Array<{run():unknown}>;
  rows[0].run(); rows[2].run();
  expect(session.chosen.size).toBe(2);
  expect(panel().bar.map(item=>item.label)).toContain('2 selected');
  expect(panel().bar.map(item=>item.label)).toContain('Review 2 changes');
  expect(panel().bar.map(item=>item.label)).toContain('Select all');
  expect(panel().bar.map(item=>item.label)).toContain('Cancel');
});

it('back leaves review then selection before closing',async()=>{
  const {session,panel}=review(reply=>reply);
  await session.load('list');
  session.startSelecting(session.proposals[1]);
  session.toggleProposal(session.proposals[0]);
  panel().bar.find(item=>item.label==='Review 2 changes')!.run();
  expect(session.reviewing).toBe(true);
  expect(session.back()).toBe(true);
  expect(session.reviewing).toBe(false);
  expect(session.selecting).toBe(true);
  expect(session.back()).toBe(true);
  expect(session.selecting).toBe(false);
  expect(session.page).toBe('list');
});

it('review page lists shop date amount and change, removes a line and applies once',async()=>{
  const {session,panel,refresh,send}=review(reply=>reply);
  await session.load('list');
  session.startSelecting(session.proposals[0]);
  session.toggleProposal(session.proposals[1]);
  panel().bar.find(item=>item.label==='Review 2 changes')!.run();
  expect(panel().lines).toHaveLength(2);
  expect(panel().lines.map(line=>line.detail).join(' ')).toContain('Metro');
  expect(panel().lines.map(line=>line.detail).join(' ')).toContain('2026-12-12');
  panel().lines[0].remove?.();
  expect(session.chosen.size).toBe(1);
  expect(panel().lines).toHaveLength(1);
  session.toggleProposal(session.proposals[2]);
  await panel().options.find(item=>item.label==='Review 2 changes')!.run();
  expect(session.preview).toBeDefined();
  expect(panel().options.map(item=>item.label)).toContain('Apply 2 changes');
  await panel().options.find(item=>item.label==='Apply 2 changes')!.run();
  expect(session.message).toBe('savedMany');
  expect(refresh).toHaveBeenCalled();
  const panelAfter=panel();
  expect(panelAfter.status).toContain('2 changes saved.');
  expect(panelAfter.saved?.text).toContain('2 changes saved.');
  expect(panelAfter.saved?.options.map(item=>item.label)).toContain('Undo');
  const applies=send.mock.calls.filter(([body])=>(body as {action?:string}).action==='apply');
  expect(applies).toHaveLength(1);
});

it('removing a line after preview requires a fresh preview of the remaining set',async()=>{
  const {session,panel,refresh,send}=review(reply=>reply);
  await session.load('list');
  session.startSelecting(session.proposals[0]);
  session.toggleProposal(session.proposals[1]);
  session.toggleProposal(session.proposals[2]);
  panel().bar.find(item=>item.label==='Review 3 changes')!.run();
  await panel().options.find(item=>item.label==='Review 3 changes')!.run();
  expect(panel().options.map(item=>item.label)).toContain('Apply 3 changes');
  const removedId=session.proposals[1].id;
  panel().lines.find(line=>line.proposalId===removedId)!.remove?.();
  expect(session.preview).toBeUndefined();
  expect(session.previewChoice).toBeUndefined();
  expect(panel().options.map(item=>item.label)).toContain('Review 2 changes');
  expect(panel().options.map(item=>item.label)).not.toContain('Apply 3 changes');
  await panel().options.find(item=>item.label==='Review 2 changes')!.run();
  await panel().options.find(item=>item.label==='Apply 2 changes')!.run();
  expect(session.message).toBe('savedMany');
  const applies=send.mock.calls.map(([body])=>body as {action?:string;choice?:{proposalIds?:string[]}})
    .filter(body=>body.action==='apply');
  expect(applies).toHaveLength(1);
  for(const applied of applies)expect(applied.choice?.proposalIds).not.toContain(removedId);
  expect(session.savedManyIds).toHaveLength(2);
});

it('undo of all goes through one preview and one apply',async()=>{
  const {session,panel,refresh}=review(reply=>reply);
  await session.load('list');
  session.startSelecting(session.proposals[0]);
  session.toggleProposal(session.proposals[1]);
  panel().bar.find(item=>item.label==='Review 2 changes')!.run();
  await panel().options.find(item=>item.label==='Review 2 changes')!.run();
  await panel().options.find(item=>item.label==='Apply 2 changes')!.run();
  expect(session.message).toBe('savedMany');
  await panel().saved!.options.find(item=>item.label==='Undo')!.run();
  expect(session.previewChoice?.decision).toBe('undo_many');
  await panel().saved!.options.find(item=>item.label==='Confirm decision')!.run();
  expect(session.message).toBe('undoneMany');
});

it('shows date and amount or payment count on every list row',async()=>{
  const {session,panel}=review(reply=>reply);
  await session.load('list');
  const rows=panel().options as Array<{meta?:string}>;
  expect(rows[0].meta).toContain('2 payments');
  expect(rows[0].meta).toContain('2026-12-12');
  expect(rows[1].meta).toContain('2026-12-12');
  for(const locale of localeTags){
    const localized=reviewPanel(session,locale,vi.fn(async()=>{}));
    const meta=(localized.options[0] as {meta?:string}).meta??'';
    expect(meta.length).toBeGreaterThan(0);
  }
});

type HistoryRow=Parameters<HousekeepingSession['toggleHistory']>[0];
function historyEntry(operationId:string,rowIds:string[],undoneAt:number|null=null):HistoryRow{
  return {
    operationId,appliedAt:1,undoneAt,
    disclosure:{
      proposal:{id:'p-'+operationId,selected:false,kind:'category',category:'Food',categoryId:'food',reason:'previous_correction',rows:rowIds.map(id=>({id,date:'2026-12-12',accountId:'a',source:'statement',merchant:'Shop',originalMerchant:'Shop',amountMinor:-100,currency:'CAD',category:'Uncategorized',revision:0,annotationRevision:0}))},
      choice:{decision:'selected',proposalId:'p-'+operationId},
      budget:{startMonth:null,mode:null,currency:'CAD',revision:null,fromCategory:null,toCategory:null,spendingDeltaMinor:null,currencyCovered:true},
      userId:'u',ledgerId:'l',reportingTimezone:'UTC',revision:'r',
    },
  } as HistoryRow;
}
function directSession(history:HistoryRow[]){
  const session=new HousekeepingSession(vi.fn(async()=>{throw Error('unused');}) as never,()=>{});
  session.page='history';
  session.history=history;
  session.startUndoSelecting();
  return session;
}

it('history toggle rejects an overlapping entry, unticks freely, and select-all skips clashes and stops at the limit',()=>{
  const first=historyEntry('op-1',['r1']);
  const clash=historyEntry('op-2',['r1']);
  const free=historyEntry('op-3',['r2']);
  const session=directSession([first,clash,free]);
  expect(session.toggleHistory(first)).toBe(true);
  expect(session.isHistoryBlocked(clash)).toBe(true);
  expect(session.toggleHistory(clash)).toBe(false);
  expect(session.undoChosen.size).toBe(1);
  expect(session.toggleHistory(first)).toBe(true);
  expect(session.undoChosen.size).toBe(0);
  expect(session.toggleHistory(free)).toBe(true);
  expect(session.undoChosen.size).toBe(1);
  session.selectAllHistory();
  expect(session.undoChosen).toEqual(new Set(['op-1','op-3']));
  const many=directSession(Array.from({length:21},(_,index)=>historyEntry('op-'+index,['row-'+index])));
  many.selectAllHistory();
  expect(many.undoChosen.size).toBeLessThanOrEqual(20);
  expect(many.undoChosen.size).toBe(20);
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
