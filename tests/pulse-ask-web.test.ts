// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import {AnalysisPanel} from '../src/components/AnalysisPanel';
import {RouteRefresh} from '../src/workspace-refresh';
import {february,march,prior,purchase,report,today} from './fixtures/pulse-chart';
import type {LedgerApi} from '../src/domain/api';
import {askConfig,askServer,spoken} from './helpers/ask-server';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const identity={userId:march.ownerId,ledgerId:march.ledgerId};
const config={provider:'openai',revision:'c1',endpoint:'https://api.openai.com/v1/chat/completions',model:askConfig.model,sharingConfirmed:true};
const pulseOps=(api:{mock:{calls:unknown[][]}})=>api.mock.calls.filter(([path])=>String(path).endsWith('/pulse'))
  .map(([,init])=>JSON.parse(String((init as RequestInit)?.body)).operation);
type Server=ReturnType<typeof askServer>;
function mockApi(provider=false,server:Server=askServer(identity)){
  const configurations=provider?[config]:[];
  return vi.fn(async(path:string,init?:RequestInit):Promise<unknown>=>{
    if(path==='/api/analysis')return {configurations,detailedTransactions:true};
    if(path.startsWith('/api/reports/'))return path.includes(march.from)?report(march,today):report(february,prior);
    return server.send(JSON.parse(String(init?.body)));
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
  const click=async(label:string)=>{
    if(label==='Remove key'&&!find(label)){
      await act(async()=>{[...host.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')==='Show provider and privacy settings')!.click();});
    }
    await act(async()=>{expect(find(label),label).toBeTruthy();find(label)!.click();});
  };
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
      screen.type('How much did I spend?');
      await screen.click('Send question');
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
  it('shows only the period, the welcome and the field, without a word about privacy or a cost, with a key and without',async()=>{
    for(const provider of [false,true]){
      const screen=await mount(mockApi(provider) as LedgerApi);
      try{
        const ask=screen.host.querySelector('.pulse-ask')!;
        expect(ask.querySelectorAll('input[type=checkbox],[role=switch]')).toHaveLength(0);
        expect(ask.querySelector('.ask-foot')!.textContent).toBe('');
        expect(ask.textContent).not.toMatch(/Preview fields|Nothing is sent|on this device|review every|may charge/i);
        for(const question of ['What did I spend yesterday?','How much did I spend last week?'])expect(screen.find(question),question).toBeTruthy();
      }finally{screen.close();}
    }
  });
  it('keeps one send button: the ledger answers what it can, and the AI explains on request',async()=>{
    const api=mockApi(true),screen=await mount(api as LedgerApi);
    try{
      expect(screen.find('Send question')?.disabled).toBe(true);
      screen.type('What changed?');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('+CAD\u00a0120.00');
      expect(pulseOps(api)).toEqual(['read']);
      await screen.click('Ask AI to explain');
      expect(screen.host.querySelector('.ask-spoken')?.textContent).toBe('Rail rose.');
      expect(pulseOps(api)).toEqual(['read','preview','confirm']);
    }finally{screen.close();}
  });
});
// A tracked budget with one payment against its plan.
function budgetApi(selection:Parameters<typeof report>[0]){
  const base=mockApi(true,askServer(identity,{answer:()=>spoken('A short trip fits.')}));
  return vi.fn(async(path:string,init?:RequestInit)=>{
    if(path.startsWith('/api/reports/'))return report(selection,[purchase('rail',35000)]);
    if(path.startsWith('/api/budget/view'))return {
      mode:'tracking',settings:{revision:5,currency:'CAD',preferredMode:'tracking'},
      summary:{month:'2026-03',categories:[{category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:35000,varianceMinor:15000}]},
      activity:[{id:'rail',date:'2026-03-08',category:'Travel',activityMinor:-35000,kind:'expense'}],
    };
    return base(path,init);
  });
}
describe('Pulse Ask and the one consent',()=>{
  it('answers a question about a budget in one go, with the plan one tap away',async()=>{
    const selection={...march,filters:{category:'Travel',currency:null}};
    const api=budgetApi(selection);
    const screen=await mount(api as LedgerApi,{selection,periodKey:'month',budgetMode:'tracking',budgetRevision:5});
    try{
      screen.type('Can I afford another trip?');
      await screen.click('Send question');
      expect(screen.host.querySelector('.ask-spoken')?.textContent).toBe('A short trip fits.');
      expect(screen.host.querySelector('.ask-outcome')?.textContent).toBe('You have 150.00 CAD left in your plan.');
      expect(pulseOps(api)).toEqual(['read','preview','confirm']);
    }finally{screen.close();}
  });
  it('shows one card before the first question, sends it with the yes, and none after that',async()=>{
    const server=askServer(identity,{allowed:false}),api=mockApi(true,server);
    let screen=await mount(api as LedgerApi);
    const card=()=>screen.host.querySelector('.ask-card');
    try{
      screen.type('Why is it higher?');
      await screen.click('Send question');
      expect(card()?.textContent).toMatch(/OpenAI.*payments.*4 requests.*charge.*Settings/);
      expect([...card()!.querySelectorAll('button')].map(item=>item.textContent)).toEqual(['Allow and ask','Not now']);
      expect(screen.host.querySelector('.ask-question')?.textContent).toBe('Why is it higher?');
      expect(server.asked).toEqual([]);
      await screen.click('Not now');
      expect([card(),screen.host.querySelector('textarea')?.value]).toEqual([null,'Why is it higher?']);
      await screen.click('Send question');
      await screen.click('Allow and ask');
      expect([card(),screen.host.querySelector('.ask-spoken')?.textContent]).toEqual([null,'Rail rose.']);
      screen.close();
      screen=await mount(api as LedgerApi);
      screen.type('And now?');
      await screen.click('Send question');
      expect([card(),server.asked.length]).toEqual([null,2]);
      expect(screen.host.querySelector('.pulse-ask')!.textContent).not.toMatch(/may charge|receives|Nothing is sent/);
    }finally{screen.close();}
  });
  it('keeps the card and says so when the yes could not be saved',async()=>{
    const server=askServer(identity,{allowed:false}),screen=await mount(mockApi(true,server) as LedgerApi);
    try{
      screen.type('Why is it higher?');
      await screen.click('Send question');
      server.fail('edit');
      await screen.click('Allow and ask');
      expect(screen.host.querySelector('.ask-card [role=alert]')?.textContent).toContain('could not be saved');
      expect(server.asked).toEqual([]);
    }finally{screen.close();}
  });
  it('offers a web search as one line to tap',async()=>{
    const server=askServer(identity,{answer:change=>change.ask?.web?spoken('It opens at nine.'):spoken('I can check.',{search:'Union Station hours'})});
    const screen=await mount(mockApi(true,server) as LedgerApi);
    try{
      screen.type('When does the station open?');
      await screen.click('Send question');
      await screen.click('Search the web for: Union Station hours');
      expect(server.asked.map(change=>change.ask!.web)).toEqual([undefined,'Union Station hours']);
      expect(screen.host.textContent).toContain('It opens at nine.');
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
      await screen.click('Remove key');
      await act(async()=>late(await configured('/api/analysis')));
      screen.type('Why is it higher?');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('so it shows no amount');
      expect(screen.host.textContent).not.toContain('Remove key');
    }finally{screen.close();}
  });
  it('preserves same-owner unsent inputs but retires the open card when a settings check fails',async()=>{
    const api=mockApi(true,askServer(identity,{allowed:false}));
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Explain this change');
      await screen.click('Send question');
      expect(screen.host.textContent).toContain('Allow and ask');
      act(()=>screen.host.querySelector<HTMLButtonElement>('.public-toggle')!.click());
      const shop=()=>screen.host.querySelector<HTMLInputElement>('.public-shop input[type=text]');
      act(()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(shop(),'Maple Cafe');
        shop()!.dispatchEvent(new Event('input',{bubbles:true}));
      });
      api.mockRejectedValueOnce(Error('offline'));
      await screen.render(identity,1);
      expect(screen.host.textContent).toContain('Analysis settings are unavailable.');
      expect(screen.host.textContent).not.toContain('Allow and ask');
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
      if(result.disclosure?.ask)result.disclosure.ask.transactionDetails=false;
      return result;
    });
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Why is it higher?');
      await screen.click('Send question');
      expect(pulseOps(api)).toEqual(['read','preview']);
      expect(screen.host.querySelector('textarea')?.value).toBe('Why is it higher?');
    }finally{screen.close();}
  });
  it('stops a question on its way, keeps the draft, rejects its late answer and clears another owner',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    const initial=mockApi(true);
    let finish!:(value:unknown)=>void;
    const api=vi.fn(async(path:string,init?:RequestInit)=>String(init?.body).includes('"operation":"confirm"')
      ?new Promise(resolve=>{finish=resolve;}):initial(path,init));
    const screen=await mount(api as LedgerApi);
    try{
      screen.type('Explain this change');
      await screen.click('Send question');
      expect(pulseOps(api)).toEqual(['read','preview','confirm']);
      expect(screen.host.querySelector('textarea')?.value).toBe('');
      expect(screen.host.querySelector('.ask-question')?.textContent).toBe('Explain this change');
      vi.setSystemTime(Date.now()+1000);
      await screen.click('Stop');
      await act(async()=>finish({version:1,operation:'confirm',analysis:'Late result'}));
      expect(screen.host.textContent).not.toContain('Late result');
      expect(screen.host.querySelector('textarea')?.value).toBe('Explain this change');
      await screen.render({...identity,userId:'other'});
      expect(screen.host.querySelector('textarea')?.value??'').toBe('');
      expect(screen.host.textContent).not.toContain(march.from);
      expect(api.mock.calls.filter(([,init])=>String(init?.body).includes('"operation":"confirm"'))).toHaveLength(1);
    }finally{screen.close();vi.useRealTimers();}
  });
});
