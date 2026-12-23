// @vitest-environment jsdom
// What the web page really shows in Ask's less common cases.
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it} from 'vitest';
import {AskLedger} from '../src/components/AskLedger';
import type {LedgerApi} from '../src/domain/api';
import type {EvidenceScope} from '../shared/pulse-navigation';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
async function screen(rows:typeof today,evidence:EvidenceScope,question:string){
  const api=(async(path:string)=>{
    if(path.includes('from=2026-03-01'))return report(march,rows);
    if(path.includes('from=2026-02-01'))return report(february,prior);
    throw Error('offline '+path);
  }) as unknown as LedgerApi;
  const host=document.createElement('div'),root=createRoot(host);
  document.body.append(host); // A detached form cannot be submitted.
  await act(async()=>root.render(createElement(AskLedger,{api,context:{identity:{userId:march.ownerId,ledgerId:march.ledgerId},evidence,detailsAllowed:false}})));
  const input=host.querySelector('textarea')!;
  act(()=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,question);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send question"]')!.click();});
  const text=(selector:string)=>host.querySelector(selector)?.textContent;
  const seen={scope:text('.ask-scope .ask-period'),title:text('article h3'),label:text('article small'),total:text('.ask-total'),all:text('article'),note:text('[role=status]')};
  act(()=>root.unmount());
  host.remove();
  return seen;
}

it('says that an answer covers one payment, not the whole period',async()=>{
  const seen=await screen(today,{selection:march,paymentId:'bar'},'How much did I spend?');
  expect(seen).toMatchObject({scope:'One payment · Mar 1–9, 2026',title:'How much did I spend?',label:'One payment · Mar 1–9, 2026 · Actual spending',total:'5.00 CAD'});
  expect(await screen(today,{selection:march,paymentId:'bar'},'What changed?')).toMatchObject({label:'One payment · Mar 1–9, 2026 · Actual spending',total:'5.00 CAD'});
  const whole=await screen(today,{selection:march,periodKey:'month'},'How much did I spend?');expect(whole.total).toBe('195.00 CAD');
});
it('names the shop that was left out',async()=>{
  const food={category:'Groceries'};
  const rows=[purchase('a',1000,{...food,merchant:'Groceries Plus'}),purchase('b',8000,{...food,merchant:'Corner'}),purchase('c',5000,{merchant:'Rail'})];
  const seen=await screen(rows,{selection:march,periodKey:'month'},'How much did I spend without corner?');
  expect(seen.total).toBe('60.00 CAD');
  expect(seen.label).toContain('Exclude Corner');
});
