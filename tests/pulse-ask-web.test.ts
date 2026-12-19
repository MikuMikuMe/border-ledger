// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import {AnalysisPanel} from '../src/components/AnalysisPanel';
import {RouteRefresh} from '../src/workspace-refresh';
import {february,march,prior,report,today} from './fixtures/pulse-chart';
import type {LedgerApi} from '../src/domain/api';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const config={provider:'openai',revision:'c1',endpoint:'https://api.openai.com/v1/chat/completions',model:'synthetic',sharingConfirmed:true};
const settings={...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,memory:[],
  sharing:[{provider:'openai',configurationRevision:'c1',merchantSummary:true,transactionDetails:true}]};
function pulseReply(init?:RequestInit){
  const data=JSON.parse(String(init?.body));
  if(data.operation==='read')return {version:1,operation:'read',settings};
  if(data.operation==='preview')return {version:1,operation:'preview',...identity,
    proof:{previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300},
    disclosure:{...data.change,configurationRevision:'c1',endpoint:config.endpoint,model:config.model,prompt:'Reviewed payload'}};
  throw Error('Unexpected send');
}
function mockApi(provider=false){
  const configurations=provider?[config]:[];
  return vi.fn(async(path:string,init?:RequestInit):Promise<unknown>=>{
    if(path==='/api/analysis')return {configurations,detailedTransactions:true};
    if(path.startsWith('/api/reports/'))return path.includes(march.from)?report(march,today):report(february,prior);
    return pulseReply(init);
  });
}
async function mount(api:LedgerApi){
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const evidence=vi.fn();
  const scope={},setReading=vi.fn();
  const render=async(user:{userId:string;ledgerId:string}=identity,revision=0)=>act(async()=>root.render(
    createElement(RouteRefresh.Provider,{value:{scope,revision,setReading}},createElement(AnalysisPanel,{
    api,identity:user,month:'2026-03',evidence:{selection:march,periodKey:'month'},onEvidence:evidence,
  }))));
  await render();
  const find=(label:string)=>[...host.querySelectorAll('button')].find(item=>item.textContent===label);
  const click=async(label:string)=>act(async()=>{expect(find(label),label).toBeTruthy();find(label)!.click();});
  const type=(value:string)=>act(()=>{
    const input=host.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  return {host,evidence,render,click,type,close:()=>{act(()=>root.unmount());host.remove();}};
}

describe('Pulse Ask happy',()=>{
  it('opens a current comparison only once when provider settings arrive',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));
    const api=mockApi(true);
    const screen=await mount(api as LedgerApi);
    try{
      expect(screen.host.querySelectorAll('.pulse-ask textarea')).toHaveLength(1);
      expect(api.mock.calls.filter(([path])=>path.endsWith('/pulse'))).toHaveLength(1);
    }finally{screen.close();vi.useRealTimers();}
  });
  it('links exact rows and keeps actuals and scenarios chronological without a provider',async()=>{
    const api=mockApi();
    const screen=await mount(api as LedgerApi);
    try{
      await screen.click('What changed?');
      expect(screen.host.textContent).toContain('+120.00 CAD');
      await screen.click('Exclude rail');
      expect(screen.host.textContent).toContain('Scenario · Ledger unchanged');
      expect(screen.host.textContent).toContain('-50.00 CAD');
      expect(screen.host.querySelectorAll('textarea')).toHaveLength(1);
      const payment=screen.host.querySelector<HTMLButtonElement>('[data-payment="rail"]');
      act(()=>payment!.click());
      expect(screen.evidence).toHaveBeenCalledWith(expect.objectContaining({selection:march,paymentId:'rail'}));
      expect(api.mock.calls.some(([,init])=>String(init?.body).includes('confirm'))).toBe(false);
    }finally{screen.close();}
  });
  it('restores provider-specific choices on reopen without sending',async()=>{
    const api=mockApi(true);
    for(let i=0;i<2;i++){
      const screen=await mount(api as LedgerApi);
      try{
        const fields=[...screen.host.querySelectorAll<HTMLInputElement>('.pulse-ask input[type=checkbox]')];
        expect(fields.map(input=>input.checked)).toEqual([true,true]);
      }finally{screen.close();}
    }
    expect(api.mock.calls.filter(([path])=>path.endsWith('/pulse')).map(([,init])=>JSON.parse(String(init?.body)).operation)).toEqual(['read','read']);
  });
});
describe('Pulse Ask failure',()=>{
  it('ignores a settings check that arrives after a provider removal',async()=>{
    const configured=mockApi(true);
    const empty=mockApi(false);
    let removed=false,late!:(value:unknown)=>void,reads=0;
    const api=async(path:string,init?:RequestInit)=>{
      if(init?.method==='DELETE'){removed=true;return {};}
      if(path==='/api/analysis'&&++reads===2)return new Promise(resolve=>{late=resolve;});
      return (removed?empty:configured)(path,init);
    };
    const screen=await mount(api as LedgerApi);
    try{
      await screen.render(identity,1);
      await screen.click('Remove key');
      expect(screen.host.textContent).not.toContain('Review AI request');
      await act(async()=>late(await configured('/api/analysis')));
      expect(screen.host.textContent).not.toContain('Review AI request');
      expect(screen.host.textContent).not.toContain('Remove key');
    }finally{screen.close();}
  });
  it('preserves same-owner unsent inputs but retires approval when a settings check fails',async()=>{
    const api=mockApi(true);
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Explain this change');
      await screen.click('Review AI request');
      expect(screen.host.textContent).toContain('Reviewed payload');
      act(()=>screen.host.querySelector<HTMLButtonElement>('.public-toggle')!.click());
      const shop=()=>screen.host.querySelector<HTMLInputElement>('.public-shop input[type=text]');
      act(()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(shop(),'Maple Cafe');
        shop()!.dispatchEvent(new Event('input',{bubbles:true}));
      });
      api.mockRejectedValueOnce(Error('offline'));
      await screen.render(identity,1);
      expect(screen.host.textContent).toContain('Analysis settings are unavailable.');
      expect(screen.host.textContent).not.toContain('Reviewed payload');
      expect(screen.host.textContent).not.toContain('Send once');
      expect(screen.host.querySelector('textarea')?.value).toBe('Explain this change');
      expect(shop()?.value).toBe('Maple Cafe');
      await screen.render(identity,2);
      expect(screen.host.textContent).not.toContain('Analysis settings are unavailable.');
      expect(screen.host.querySelector('textarea')?.value).toBe('Explain this change');
      expect(shop()?.value).toBe('Maple Cafe');
      expect(api.mock.calls.some(([,init])=>String(init?.body).includes('"operation":"confirm"'))).toBe(false);
    }finally{screen.close();}
  });
  it('keeps local Ask available when provider settings fail',async()=>{
    const fallback=mockApi();
    const api=async(path:string,init?:RequestInit)=>{
      if(path==='/api/analysis')throw Error('offline');
      return fallback(path,init);
    };
    const screen=await mount(api as LedgerApi);
    try{
      await screen.click('What changed?');
      expect(screen.host.textContent).toContain('+120.00 CAD');
    }finally{screen.close();}
  });
  it('rejects a preview that silently changes the selected fields',async()=>{
    const initial=mockApi(true);
    const api=vi.fn(async(path:string,init?:RequestInit)=>{
      const result=await initial(path,init) as {disclosure?:{ask:{transactionDetails:boolean}}};
      if(result.disclosure)result.disclosure.ask.transactionDetails=false;
      return result;
    });
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('What changed?');
      await screen.click('Review AI request');
      expect(screen.host.textContent).not.toContain('Reviewed payload');
      expect(screen.host.textContent).not.toContain('Send once');
      expect(screen.host.querySelector('textarea')?.value).toBe('What changed?');
    }finally{screen.close();}
  });
  it('stops a reviewed send, keeps the draft, rejects its late answer and clears another owner',async()=>{
    const initial=mockApi(true);
    let finish!:(value:unknown)=>void;
    const api=vi.fn(async(path:string,init?:RequestInit)=>String(init?.body).includes('"operation":"confirm"')
      ?new Promise(resolve=>{finish=resolve;}):initial(path,init));
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Explain this change');
      await screen.click('Review AI request');
      expect(screen.host.textContent).toContain('Reviewed payload');
      expect(screen.host.textContent).toContain(config.endpoint);
      await screen.click('Send once');
      await screen.click('Stop');
      await act(async()=>finish({version:1,operation:'confirm',analysis:'Late result'}));
      expect(screen.host.textContent).not.toContain('Late result');
      expect(screen.host.querySelector('textarea')?.value).toBe('Explain this change');
      await screen.render({...identity,userId:'other'});
      expect(screen.host.querySelector('textarea')?.value??'').toBe('');
      expect(screen.host.textContent).not.toContain('Reviewed payload');
      expect(screen.host.textContent).not.toContain(march.from);
      expect(api.mock.calls.filter(([,init])=>String(init?.body).includes('"operation":"confirm"'))).toHaveLength(1);
    }finally{screen.close();}
  });
});
