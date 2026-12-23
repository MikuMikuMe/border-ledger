// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,describe,expect,it} from 'vitest';
import {formatMoney,formatDate,formatSigned} from '../src/domain/format';
import {analysisPeriodLabel} from '../shared/spending-comparison';
import {TransactionTable} from '../src/components/TransactionTable';
import {snapshot,report,mount} from './wealth-web-fixtures';
import type {LedgerApi} from '../src/domain/api';
import type {Transaction} from '../src/domain/types';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
let host:HTMLDivElement|null=null,root:ReturnType<typeof createRoot>|null=null,close:()=>void;
afterEach(()=>{if(root)act(()=>root?.unmount());root=null;host?.remove();host=null;close?.();});

describe('format fallbacks',()=>{
  it('shows a dash instead of a wrong amount, and an unreadable date as written',()=>{
    expect(formatMoney(1234,'ZZZ')).toBe('ZZZ\u00a0—');
    expect(formatMoney(12.5,'CAD')).toBe('CAD\u00a0—');
    expect(formatMoney(1234,'CAD',{style:'decimal',minimumFractionDigits:5,maximumFractionDigits:1})).toBe('CAD 12.34');
    expect(formatDate('')).toBe('');
    expect(formatDate('not-a-date')).toBe('not-a-date');
    expect(formatSigned(-1234,'ZZZ')).toBe('ZZZ\u00a0—');
    expect(analysisPeriodLabel('','2026-01-01')).toBe('');
    expect(analysisPeriodLabel('2026-01-01','bad')).toBe('bad');
  });

  it('draws a payment table and a wealth cash flow with odd values',async()=>{
    const transaction={id:'t',accountId:'a',date:'',merchant:'Shop',category:'Food',amountMinor:-100,currency:'CAD',kind:'expense',status:'confirmed',source:'manual',fingerprint:'f'} as Transaction;
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
    act(()=>root?.render(createElement(TransactionTable,{transactions:[transaction]})));
    expect(host.textContent).toContain('Shop');
    const odd={...snapshot,totalByCurrency:{ZZZ:35000},totalStatusByCurrency:{ZZZ:'complete'}};
    const oddReport={...report,...odd,cashFlows:[{sourceId:'f',date:'2026-10-01',accountId:'brokerage',money:{currency:'ZZZ',amountMinor:4200},direction:'outflow',kind:'bank',bankKind:'expense',classification:'ambiguous',includedInPerformance:false,reason:'x'}],householdCashFlows:undefined,investmentCashFlows:[],history:[],modifiedDietz:{value:null,available:false,reason:null},fx:{convertedCadMinor:null,complete:true,unavailable:[]},allocations:[]};
    const api=(async(path:string)=>path.startsWith('/api/wealth/report')?oddReport:odd) as LedgerApi;
    const view=await mount(api);
    close=view.close;
    const button=[...view.node.querySelectorAll('button')].find(item=>item.textContent?.trim()==='Cash flow');
    await act(async()=>{button?.click();});
    expect(view.node.textContent).toContain('Household cash flow');
    expect(view.node.textContent).toContain('ZZZ');
    expect(view.node.textContent).not.toContain('4200');
  });
});
