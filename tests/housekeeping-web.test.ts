// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {Housekeeping} from '../src/components/Housekeeping';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
afterEach(()=>document.body.replaceChildren());

const probePath='../mobile/qa/housekeeping-pulse.js';
const {housekeepingProbe}=await import(probePath);

function overlapSecondHistoryEntry(history:any[]){
  if(history.length<2)return history;
  const [first,...rest]=history;
  const overlapped={...rest[0],operationId:'00000000-0000-4000-8000-000000009099',disclosure:{...rest[0].disclosure,proposal:{...rest[0].disclosure.proposal,rows:first.disclosure.proposal.rows}}};
  return [first,overlapped,...rest.slice(1)];
}
async function overlappingHistory(seed:object){
  const history=await housekeepingProbe({version:1,operation:'housekeeping',action:'history'},seed).then((raw:string)=>JSON.parse(raw));
  history.history=overlapSecondHistoryEntry(history.history);
  return history;
}
async function setup(overlapHistory=false){
  const seed={};
  const calls:unknown[]=[];
  const api=vi.fn(async(_path:string,init?:RequestInit)=>{
    const body=init?.body?JSON.parse(String(init.body)):null;
    if(body)calls.push(body);
    if(overlapHistory&&body?.action==='history')return overlappingHistory(seed);
    return JSON.parse(await housekeepingProbe(body,seed));
  });
  const onChanged=vi.fn(async()=>{});
  const el=document.createElement('div');
  document.body.append(el);
  const root=createRoot(el);
  await act(async()=>root.render(createElement(Housekeeping,{api:api as never,onChanged})));
  const button=(label:string)=>Array.from(el.querySelectorAll('button')).find(item=>item.textContent?.trim()===label);
  const press=async(label:string)=>act(async()=>{button(label)!.click();});
  return {el,button,press,calls,onChanged,close:()=>act(()=>root.unmount())};
}

it('web: Select button starts selection, long press via context menu selects, review count is exact',async()=>{
  const ui=await setup();
  await ui.press('Find suggestions');
  expect(ui.el.textContent).toContain('2026-12-12');
  expect(ui.button('Select')).toBeDefined();
  await ui.press('Select');
  const rows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  expect(rows).toHaveLength(3);
  expect(rows[0].querySelector('input[type="checkbox"]')).toBeTruthy();
  await act(async()=>{rows[0].click();});
  await act(async()=>{rows[1].click();});
  expect(ui.el.textContent).toContain('2 selected');
  expect(ui.button('Review 2 changes')).toBeDefined();
  expect(ui.button('Select all')).toBeDefined();
  expect(ui.button('Cancel')).toBeDefined();
  // Long press (context menu) on the third row enters selection with it chosen after cancel.
  await ui.press('Cancel');
  const fresh=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{fresh[2].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));});
  expect(ui.el.textContent).toContain('1 selected');
  ui.close();
});

it('web: review page removes a line, apply writes once and shows saved with Undo',async()=>{
  const ui=await setup();
  await ui.press('Find suggestions');
  await ui.press('Select');
  const rows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{rows[0].click();});
  await act(async()=>{rows[1].click();});
  await ui.press('Review 2 changes');
  expect(ui.el.querySelectorAll('.review-many-line')).toHaveLength(2);
  expect(ui.el.textContent).toContain('Metro Inc');
  const removeButtons=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-many-line button'));
  expect(removeButtons.map(b=>b.textContent)).toEqual(['Remove','Remove']);
  await act(async()=>{removeButtons[0].click();});
  expect(ui.el.querySelectorAll('.review-many-line')).toHaveLength(1);
  const again=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  // Removing drops below 2, so Review disappears; re-select the third from the list via Back.
  await ui.press('Back');
  const listRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  void again; void listRows;
  const firstList=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{firstList[0].click();});
  await ui.press('Review 2 changes');
  await ui.press('Review 2 changes');
  const appliesBefore=ui.calls.filter((c:any)=>c.action==='apply').length;
  await ui.press('Apply 2 changes');
  expect(ui.calls.filter((c:any)=>c.action==='apply').length).toBe(appliesBefore+1);
  expect(ui.el.textContent).toContain('2 changes saved.');
  expect(ui.button('Undo')).toBeDefined();
  expect(ui.onChanged).toHaveBeenCalled();
  ui.close();
});

it('web: clicking the backdrop dismisses the sheet, clicking inside does not',async()=>{
  const ui=await setup();
  await ui.press('Find suggestions');
  const dialog=ui.el.querySelector('dialog')!;
  expect(dialog).toBeTruthy();
  await act(async()=>{dialog.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));});
  expect(ui.el.querySelector('dialog')).toBeNull();
  expect(ui.button('Find suggestions')).toBeDefined();
  await ui.press('Find suggestions');
  const again=ui.el.querySelector('dialog')!;
  const inside=again.querySelector('button')!;
  await act(async()=>{inside.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));});
  expect(ui.el.querySelector('dialog')).toBeTruthy();
  ui.close();
});

it('web: Decision history selects many, previews once and undoes the batch in one step',async()=>{
  const ui=await setup();
  await ui.press('Find suggestions');
  await ui.press('Select');
  const listRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{listRows[0].click();});
  await act(async()=>{listRows[1].click();});
  await act(async()=>{listRows[2].click();});
  expect(ui.el.textContent).toContain('3 selected');
  await ui.press('Review 3 changes');
  await ui.press('Review 3 changes');
  await ui.press('Apply 3 changes');
  expect(ui.el.textContent).toContain('3 changes saved.');
  await ui.press('Decision history');
  const historyRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  expect(historyRows).toHaveLength(3);
  expect(historyRows[0].getAttribute('aria-label')).toBeTruthy();
  expect(ui.button('Select')).toBeDefined();
  await ui.press('Select');
  const selectingRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  expect(selectingRows[0].querySelector('input[type="checkbox"]')).toBeTruthy();
  await act(async()=>{selectingRows[0].click();});
  await act(async()=>{selectingRows[1].click();});
  await act(async()=>{selectingRows[2].click();});
  expect(ui.el.textContent).toContain('3 selected');
  await ui.press('Review 3 changes');
  expect(ui.el.querySelectorAll('.review-many-line')).toHaveLength(3);
  await ui.press('Review 3 changes');
  const appliesBefore=ui.calls.filter((c:any)=>c.action==='apply').length;
  await ui.press('Apply 3 changes');
  expect(ui.calls.filter((c:any)=>c.action==='apply').length).toBe(appliesBefore+1);
  const undoApply=ui.calls.filter((c:any)=>c.action==='apply').at(-1) as any;
  expect(undoApply.choice.decision).toBe('undo_many');
  expect(undoApply.choice.operationIds).toHaveLength(3);
  expect(ui.el.textContent).toContain('Changes undone.');
  ui.close();
});



it('web: history selection refuses the overlapping row and Review shows one change',async()=>{
  const ui=await setup(true);
  await ui.press('Find suggestions');
  await ui.press('Select');
  const listRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{listRows[0].click();});
  await act(async()=>{listRows[1].click();});
  await act(async()=>{listRows[2].click();});
  await ui.press('Review 3 changes');
  await ui.press('Review 3 changes');
  await ui.press('Apply 3 changes');
  expect(ui.el.textContent).toContain('3 changes saved.');
  await ui.press('Decision history');
  await ui.press('Select');
  const selectingRows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  expect(selectingRows).toHaveLength(3);
  await act(async()=>{selectingRows[0].click();});
  await act(async()=>{selectingRows[1].click();});
  expect(ui.el.textContent).toContain('1 selected');
  expect(selectingRows[1].querySelector('input[type="checkbox"]')?.hasAttribute('checked')).toBe(false);
  expect(ui.el.textContent).not.toContain('Review 2 changes');
  expect(ui.button('Review 2 changes')).toBeUndefined();
  ui.close();
});

it('web: back (Escape/close) leaves selection first and keeps the sheet open',async()=>{
  const ui=await setup();
  await ui.press('Find suggestions');
  await ui.press('Select');
  const rows=Array.from(ui.el.querySelectorAll<HTMLButtonElement>('.review-suggestion'));
  await act(async()=>{rows[0].click();});
  await act(async()=>{ui.button('Close')!.click();});
  expect(ui.el.querySelector('dialog')).toBeTruthy();
  expect(ui.button('Select')).toBeDefined();
  ui.close();
});
