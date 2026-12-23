// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import {AnalysisPanel} from '../src/components/AnalysisPanel';
import {RouteRefresh} from '../src/workspace-refresh';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';
import type {LedgerApi} from '../src/domain/api';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const config={provider:'openai',revision:'c1',endpoint:'https://api.openai.com/v1/chat/completions',model:'synthetic',sharingConfirmed:true};
const settings={...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,memory:[],
  sharing:[{provider:'openai',configurationRevision:'c1',merchantSummary:true,transactionDetails:true}]};
const unsavedSettings={...identity,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,memory:[],
  sharing:[{provider:'openai',configurationRevision:'c1',merchantSummary:false,transactionDetails:false}]};
function sharingApi(initial=unsavedSettings){
  const base=mockApi(true);
  return vi.fn(async(path:string,init?:RequestInit):Promise<unknown>=>{
    if(!path.endsWith('/pulse'))return base(path,init);
    const data=JSON.parse(String(init?.body));
    if(data.operation==='read')return {version:1,operation:'read',settings:initial};
    if(data.operation==='preview'&&data.change?.sharing)return {version:1,operation:'preview',...identity,
      proof:{previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300},disclosure:data.change};
    if(data.operation==='edit')return {version:1,operation:'edit',settings:{...unsavedSettings,revision:2,sharing:[data.change.sharing]}};
    return pulseReply(init);
  });
}
const pulseOps=(api:{mock:{calls:unknown[][]}})=>api.mock.calls.filter(([path])=>String(path).endsWith('/pulse'))
  .map(([,init])=>JSON.parse(String((init as RequestInit)?.body)).operation);
const cents=(value:number)=>(value/100).toFixed(2);
// The page names what leaves by reading the text itself, so the text has the server's shape.
function reviewedText({question,budgetAmounts}:{question:string;budgetAmounts?:{planned:number;remaining:number}}){
  const budget=budgetAmounts&&{planned:cents(budgetAmounts.planned),remaining:cents(budgetAmounts.remaining)};
  return 'Reviewed payload\n'+JSON.stringify({question,budget});
}
const askFields=(host:HTMLElement)=>[...host.querySelectorAll<HTMLInputElement>('.pulse-ask input[type=checkbox]')];
function pulseReply(init?:RequestInit){
  const data=JSON.parse(String(init?.body));
  if(data.operation==='read')return {version:1,operation:'read',settings};
  if(data.operation==='preview')return {version:1,operation:'preview',...identity,
    proof:{previewHash:'a'.repeat(64),nonce:'x'.repeat(36),expiresAt:Math.floor(Date.now()/1000)+300},
    disclosure:{...data.change,configurationRevision:'c1',endpoint:config.endpoint,model:config.model,prompt:reviewedText(data.change.ask)}};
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
async function mount(api:LedgerApi,scopeEvidence:import('../shared/pulse-navigation').EvidenceScope|undefined={selection:march,periodKey:'month'},more:Partial<Parameters<typeof AnalysisPanel>[0]>={}){
  const host=document.createElement('div');
  document.body.append(host);
  const root=createRoot(host);
  const evidence=vi.fn();
  const scope={},setReading=vi.fn();
  const render=async(user:{userId:string;ledgerId:string}=identity,revision=0)=>act(async()=>root.render(
    createElement(RouteRefresh.Provider,{value:{scope,revision,setReading}},createElement(AnalysisPanel,{
    api,identity:user,month:'2026-03',evidence:scopeEvidence,onEvidence:evidence,...more,
  }))));
  await render();
  const find=(label:string)=>[...host.querySelectorAll('button')].find(item=>item.textContent===label||item.getAttribute('aria-label')===label);
  const click=async(label:string)=>act(async()=>{expect(find(label),label).toBeTruthy();find(label)!.click();});
  const type=(value:string)=>act(()=>{
    const input=host.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  return {host,evidence,render,find,click,type,close:()=>{act(()=>root.unmount());host.remove();}};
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
      expect(screen.host.textContent).toContain('Answered on this device. Nothing is sent.');
      await screen.click('What changed?');
      expect(screen.host.textContent).toContain('+CAD\u00a0120.00');
      expect([...screen.host.querySelectorAll('.ask-payments > *:not(summary)')].slice(0,-1).map(item=>item.getAttribute('data-payment')??item.textContent))
        .toEqual(['Mar 1–9, 2026','return','rail','hotel','bar','Feb 1–9, 2026','room','bus']);
      await screen.click('Exclude rail');
      expect(screen.host.textContent).toContain('Scenario · Ledger unchanged');
      expect(screen.host.textContent).toContain('−CAD\u00a050.00');
      expect(screen.host.querySelectorAll('textarea')).toHaveLength(1);
      const payment=screen.host.querySelector<HTMLButtonElement>('[data-payment="rail"]');
      act(()=>payment!.click());
      expect(screen.evidence).toHaveBeenCalledWith(expect.objectContaining({selection:march,paymentId:'rail'}),expect.anything());
      expect(api.mock.calls.some(([,init])=>String(init?.body).includes('confirm'))).toBe(false);
    }finally{screen.close();}
  });
  it('keeps the conversation and the chosen period when a person returns from a payment',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));
    const base=mockApi();
    const api=async(path:string,init?:RequestInit)=>{
      if(!path.startsWith('/api/reports/'))return base(path,init);
      const query=new URL(path,'https://ledger.test').searchParams,from=query.get('from')!;
      return report({...march,from,to:query.get('to')!,revision:from},from===february.from?prior:[]);
    };
    // Opened from the menu, so the page itself makes up the period.
    const menu={evidence:undefined,through:march.to,accountIds:march.accountIds.slice(),reportingTimezone:march.timeZone,preferredCurrency:'CAD'};
    const period=(host:HTMLElement)=>host.querySelector<HTMLSelectElement>('.ask-period select')!;
    let screen=await mount(api as LedgerApi,undefined,menu);
    try{
      await act(async()=>{period(screen.host).value='lastMonth';period(screen.host).dispatchEvent(new Event('change',{bubbles:true}));});
      await screen.click('How much did I spend?');
      act(()=>screen.host.querySelector<HTMLButtonElement>('[data-payment="cab"]')!.click());
      const [,visit]=screen.evidence.mock.calls[0];
      screen.close();
      screen=await mount(api as LedgerApi,undefined,{...menu,visit});
      expect(period(screen.host).value).toBe('lastMonth');
      expect(screen.host.querySelector('article .ask-question')?.textContent).toBe('How much did I spend?');
      expect(document.activeElement?.getAttribute('data-payment')).toBe('cab');
    }finally{screen.close();vi.useRealTimers();}
  });
  it('shows the payments behind a purchase puzzle, with the categories link after them',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-03-09T16:00:00Z'));
    const groceries=[['Bakery',1000],['Market',2000],['Corner',3000]].map(([name,amount])=>purchase(String(name),Number(amount),{category:'Groceries'}));
    const base=mockApi();
    const screen=await mount(vi.fn(async(path:string,init?:RequestInit)=>path.startsWith('/api/reports/')
      ?path.includes(march.from)?report(march,groceries):report(february,[]):base(path,init)) as LedgerApi);
    try{
      await vi.waitFor(()=>expect(screen.host.querySelector('.ask-invite')).toBeTruthy());
      await act(async()=>screen.host.querySelector<HTMLButtonElement>('.ask-invite')!.click());
      const payments=screen.host.querySelector<HTMLDetailsElement>('.ask-payments')!;
      expect(payments.open).toBe(true);
      expect([...payments.querySelectorAll('[data-payment]')].map(item=>item.getAttribute('data-payment'))).toEqual(['Bakery','Market','Corner']);
      expect(payments.querySelector('h5')).toBeNull();
      expect(payments.nextElementSibling?.textContent).toBe('Compare categories');
    }finally{screen.close();vi.useRealTimers();}
  });
  it('shows no amount under a question it cannot answer, and puts a period on every amount it does show',async()=>{
    const screen=await mount(mockApi() as LedgerApi);
    try{
      screen.type('How much did I spend on groceries last year?');
      await screen.click('Send question');
      expect(screen.host.querySelector('.ask-total')).toBeNull();
      expect(screen.host.querySelector('article')).toBeNull();
      expect(screen.host.textContent).toContain('so it shows no amount');
      expect(screen.host.querySelector('textarea')!.value).toBe('How much did I spend on groceries last year?');
      await screen.click('What changed?');
      expect(screen.host.querySelector('article small')?.textContent).toBe('Mar 1–9, 2026 · Actual spending');
      expect(screen.host.textContent).not.toContain('so it shows no amount');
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
  it('keeps the sharing switches under Preview fields and one send button for every question',async()=>{
    const api=mockApi(true);
    const screen=await mount(api as LedgerApi);
    try{
      const panel=askFields(screen.host)[0].closest<HTMLElement>('.ask-panel')!;
      expect(panel.hidden).toBe(true);
      await screen.click('Preview fields');
      expect(panel.hidden).toBe(false);
      expect(screen.find('Hide fields')?.getAttribute('aria-expanded')).toBe('true');
      expect(screen.find('Send question')?.disabled).toBe(true);
      screen.type('What changed?');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('+CAD\u00a0120.00');
      expect(pulseOps(api)).toEqual(['read']);
      await screen.click('Ask AI to explain');
      expect(screen.host.textContent).toContain('Send once');
      expect(pulseOps(api)).toEqual(['read','preview']);
    }finally{screen.close();}
  });
});
// A tracked budget with one payment against its plan, and a provider that explains it.
function budgetApi(selection:Parameters<typeof report>[0]){
  const base=mockApi(true);
  return vi.fn(async(path:string,init?:RequestInit)=>{
    if(path.endsWith('/pulse')){
      if(JSON.parse(String(init?.body)).operation==='confirm')return {version:1,operation:'confirm',analysis:'Reviewed budget explanation'};
    }
    if(path.startsWith('/api/reports/'))return report(selection,[purchase('rail',35000)]);
    if(path.startsWith('/api/budget/view'))return {
      mode:'tracking',settings:{revision:5,currency:'CAD',preferredMode:'tracking'},
      summary:{month:'2026-03',categories:[{category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:35000,varianceMinor:15000}]},
      activity:[{id:'rail',date:'2026-03-08',category:'Travel',activityMinor:-35000,kind:'expense'}],
    };
    return base(path,init);
  });
}
describe('Pulse Ask sharing grant consent',()=>{
  it('shows the exact plan amounts only after opting in and clears consent on cancellation',async()=>{
    const selection={...march,filters:{category:'Travel',currency:null}};
    const api=budgetApi(selection);
    const screen=await mount(api as LedgerApi,{selection,periodKey:'month',budgetMode:'tracking',budgetRevision:5});
    try{
      screen.type('Can I afford another trip?');
      await screen.click('Send question');
      expect(pulseOps(api)).toEqual(['read']);
      expect(screen.host.querySelector('.ask-total')).toBeNull();
      expect(screen.find('Review AI request')).toBeUndefined();
      expect(screen.host.textContent).not.toContain('500.00');
      const consent=askFields(screen.host)[2];
      expect(consent.checked).toBe(false);
      await act(async()=>consent.click());
      await screen.click('Send question');
      expect(screen.host.querySelector('.ask-disclosure p')?.textContent).toContain('your budget');
      expect(screen.host.querySelector('.ask-disclosure pre')?.textContent).toContain('"planned":"500.00","remaining":"150.00"');
      await screen.click('Cancel');
      expect(consent.checked).toBe(false);
      expect(pulseOps(api)).toEqual(['read','preview']);
      await act(async()=>consent.click());
      await screen.click('Send question');
      await screen.click('Send once');
      expect(screen.host.querySelector('.ask-spoken')?.textContent).toBe('Reviewed budget explanation');
      expect(screen.host.querySelector('.ask-outcome')?.textContent).toBe('You have 150.00 CAD left in your plan.');
      expect(pulseOps(api)).toEqual(['read','preview','preview','confirm']);
    }finally{screen.close();}
  });
  it.each([0,1])('keeps saved field %i off for this question when granting the other field',async saved=>{
    const api=sharingApi({...settings,sharing:[{...settings.sharing[0],merchantSummary:saved===0,transactionDetails:saved===1}]});
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Why is it higher?');
      await act(async()=>askFields(screen.host)[saved].click());
      await act(async()=>askFields(screen.host)[1-saved].click());
      await screen.click('Confirm');
      expect(askFields(screen.host).map(input=>input.checked)).toEqual([saved===1,saved===0]);
      await screen.click('Send question');
      const changes=api.mock.calls.filter(([path])=>path.endsWith('/pulse')).map(([,init])=>JSON.parse(String(init?.body)).change);
      expect(changes[2].sharing).toEqual(settings.sharing[0]);
      expect(changes[3].ask).toMatchObject({lookups:true,merchantSummary:saved===1,transactionDetails:saved===0});
    }finally{screen.close();}
  });
  it('replaces competing reviews without saving or sending a cancelled choice',async()=>{
    const api=sharingApi();
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Why is it higher?');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('Send once');
      await act(async()=>askFields(screen.host)[1].click());
      expect(screen.host.textContent).not.toContain('Send once');
      // Only one consent is on screen at a time: the question waits until this one is decided.
      expect(screen.find('Send question')?.disabled).toBe(true);
      await screen.click('Cancel');
      expect(screen.host.textContent).not.toContain('Allow sharing');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('Send once');
      await screen.click('Cancel');
      expect(askFields(screen.host).map(input=>input.checked)).toEqual([false,false]);
      expect(pulseOps(api)).toEqual(['read','preview','preview','preview']);
    }finally{screen.close();}
  });
  it('shows provider/field disclosure on unsaved toggle and saves only on explicit confirm',async()=>{
    const api=sharingApi();
    const screen=await mount(api as LedgerApi);
    try{
      const fields=askFields(screen.host);
      expect(fields.map(input=>input.checked)).toEqual([false,false]);
      await act(async()=>fields[0].click());
      // Only the preview (session.read + preview) so far: no edit/save request yet.
      expect(pulseOps(api)).toEqual(['read','preview']);
      expect(screen.host.textContent).toContain('OpenAI');
      expect(screen.host.textContent).toContain('Merchant summaries');
      expect(screen.host.textContent).toContain('Allow sharing');
      expect(askFields(screen.host).map(input=>input.checked)).toEqual([false,false]);
      // Second toggle press while pending must not create a duplicate review request.
      await act(async()=>askFields(screen.host)[0].click());
      expect(pulseOps(api)).toEqual(['read','preview']);
      const confirm=[...screen.host.querySelectorAll('button')].find(button=>button.textContent==='Confirm');
      expect(confirm).toBeTruthy();
      await act(async()=>confirm!.click());
      // exactly one save after confirm: preview then edit/approve
      expect(pulseOps(api)).toEqual(['read','preview','edit']);
      expect(askFields(screen.host).map(input=>input.checked)).toEqual([true,false]);
    }finally{screen.close();}
  });
  it('cancels a pending sharing grant without saving and keeps the field off',async()=>{
    const api=sharingApi();
    const screen=await mount(api as LedgerApi);
    try{
      await act(async()=>askFields(screen.host)[1].click());
      expect(pulseOps(api)).toEqual(['read','preview']);
      expect(screen.host.textContent).toContain('Transaction details');
      const cancel=[...screen.host.querySelectorAll('button')].find(button=>button.textContent==='Cancel');
      expect(cancel).toBeTruthy();
      await act(async()=>cancel!.click());
      expect(pulseOps(api)).toEqual(['read','preview']);
      expect(screen.host.textContent).not.toContain('Allow sharing');
      expect(askFields(screen.host).map(input=>input.checked)).toEqual([false,false]);
    }finally{screen.close();}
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
      expect(screen.host.textContent).toContain('You review every AI request before it is sent.');
      await screen.click('Remove key');
      expect(screen.host.textContent).toContain('Answered on this device. Nothing is sent.');
      await act(async()=>late(await configured('/api/analysis')));
      expect(screen.host.textContent).toContain('Answered on this device. Nothing is sent.');
      expect(screen.host.textContent).not.toContain('You review every AI request');
      expect(screen.host.textContent).not.toContain('Remove key');
    }finally{screen.close();}
  });
  it('preserves same-owner unsent inputs but retires approval when a settings check fails',async()=>{
    const api=mockApi(true);
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Explain this change');
      await screen.click('Send question');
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
      expect(screen.host.textContent).toContain('+CAD\u00a0120.00');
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
      screen.type('Why is it higher?');
      await screen.click('Send question');
      expect(screen.host.textContent).not.toContain('Reviewed payload');
      expect(screen.host.textContent).not.toContain('Send once');
      expect(screen.host.querySelector('textarea')?.value).toBe('Why is it higher?');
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
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('Reviewed payload');
      expect(screen.host.textContent).toContain(config.endpoint);
      await screen.click('Send once');
      expect(screen.host.querySelector('textarea')?.value).toBe('');
      expect(screen.host.querySelector('.ask-question')?.textContent).toBe('Explain this change');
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
