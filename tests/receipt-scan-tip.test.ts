// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {ReceiptScan} from '../src/components/ReceiptScan';
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

it('says how to take a readable receipt photo before a scan starts',async()=>{
  const host=document.createElement('div'),root=createRoot(host);
  const api=vi.fn(async()=>({configured:false,configurations:[]}));
  try{
    await act(async()=>root.render(createElement(ReceiptScan,{api:api as never,disabled:false,onBusy:vi.fn(),onBegin:vi.fn(),onResult:vi.fn()})));
    expect(host.textContent).toContain('keep the receipt flat, in focus, and evenly lit.');
  }finally{act(()=>root.unmount());}
});
