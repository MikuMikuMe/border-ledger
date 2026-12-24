// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {AnalysisPanel} from '../src/components/AnalysisPanel';
import type {LedgerApi} from '../src/domain/api';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
afterEach(()=>vi.restoreAllMocks());

const base='/api/analysis';
const configuration={provider:'openai',model:'configured-model',endpoint:'https://api.openai.com/v1/chat/completions',revision:'revision-1',sharingConfirmed:true};
const comparison={from:'2026-09-01',to:'2026-09-30',currencies:[]};

type ApiMock=(path:string,init?:RequestInit)=>Promise<unknown>;

type Sharing={provider:string;configurationRevision:string;merchantSummary:boolean;transactionDetails:boolean};
function pulseSettings(sharing:Sharing[],revision=1){return {userId:'owner',ledgerId:'personal',revision,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing,memory:[]};}
const defaultSharing:Sharing[]=[{provider:'openai',configurationRevision:'revision-1',merchantSummary:true,transactionDetails:true}];
const fallbackSharing:Sharing={provider:'openai',configurationRevision:'revision-1',merchantSummary:true,transactionDetails:true};
type FixtureState={config:typeof configuration|null;detailedTransactions:boolean;saved:Sharing[]};
function configureOpenAi(state:FixtureState,body:{model?:string;sharingConfirmed?:unknown}){
  state.config={...configuration,model:body.model as string,sharingConfirmed:body.sharingConfirmed===true||state.config?.sharingConfirmed===true};
  return {};
}
function removeOpenAi(state:FixtureState){state.config=null;return {};}
function confirmSharing(state:FixtureState){
  if(state.config)state.config={...state.config,sharingConfirmed:true};
  return {};
}
function setDetailedTransactions(state:FixtureState,body:{enabled?:unknown}){
  state.detailedTransactions=body.enabled as boolean;
  return {};
}
function previewReply(state:FixtureState,body:Record<string,unknown>){
  return {...body,configurationRevision:state.config?.revision,reportingCurrency:'CAD',comparison};
}
function runReply(){return {analysis:'Synthetic observations',comparison};}
function pulseRead(state:FixtureState){return {version:1,operation:'read',settings:pulseSettings(state.saved,1)};}
function pulsePreview(body:{change?:unknown}){
  return {version:1,operation:'preview',userId:'owner',ledgerId:'personal',disclosure:body.change,proof:{previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+60,nonce:'b'.repeat(36)}};
}
function pulseEdit(state:FixtureState,body:{change?:{sharing?:Sharing}}){
  state.saved=[body.change?.sharing??fallbackSharing];
  return {version:1,operation:'edit',settings:pulseSettings(state.saved,2)};
}
function pulseReply(state:FixtureState,body:{
  operation?:string;change?:{sharing?:Sharing};
}) {
  const change=body.change;
  if(body.operation==='read')return pulseRead(state);
  if(body.operation==='preview')return pulsePreview({change});
  return pulseEdit(state,{change});
}
function defaultReply(state:FixtureState){
  return {configurations:state.config?[state.config]:[],detailedTransactions:state.detailedTransactions};
}
function fixtureReply(state:FixtureState,path:string,body:Record<string,unknown>){
  switch(path) {
    case `${base}/configuration`: return configureOpenAi(state,body);
    case `${base}/configuration/openai`: return removeOpenAi(state);
    case `${base}/consent`: return confirmSharing(state);
    case `${base}/sharing`: return setDetailedTransactions(state,body);
    case `${base}/preview`: return previewReply(state,body);
    case `${base}/run`: return runReply();
    case `${base}/pulse`: return pulseReply(state,body as {operation?:string;change?:{sharing?:Sharing}});
    default: return defaultReply(state);
  }
}
function fixture(initial:typeof configuration|null=configuration,initialPermission=false,sharing:Sharing[]=defaultSharing) {
  const state:FixtureState={config:initial,detailedTransactions:initialPermission,saved:sharing};
  return vi.fn<ApiMock>(async(path,init)=>{
    const body=JSON.parse(String(init?.body??'{}'));
    return fixtureReply(state,path,body);
  });
}

async function mountPanel(api:ApiMock,period?:{from:string;to:string}) {
  const node=document.createElement('div');
  document.body.append(node);
  const root=createRoot(node);
  await act(async()=>{root.render(createElement(AnalysisPanel,{api:api as LedgerApi,month:'2026-10',period}));});
  const button=(label:string)=>[...node.querySelectorAll('button')].find(item=>item.textContent===label)!;
  return {
    node,button,
    click:async(label:string)=>await act(async()=>{button(label).click();}),
    openSettings:async()=>{await act(async()=>{[...node.querySelectorAll('button')].find(item=>item.getAttribute('aria-label')==='Show provider and privacy settings')!.click();});},
    openMonthly:async()=>{await act(async()=>{[...node.querySelectorAll('button')].find(item=>item.textContent?.includes('Monthly analysis with AI'))!.click();});},
    close:()=>{act(()=>root.unmount());node.remove();},
  };
}

function setInput(input:HTMLInputElement,value:string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
}

function enterKey(panel:Awaited<ReturnType<typeof mountPanel>>,model='new model',credential='new key') {
  const fields=panel.node.querySelectorAll<HTMLInputElement>('dialog input:not([type="checkbox"])');
  act(()=>{setInput(fields[0],model);setInput(fields[1],credential);});
  return {model:fields[0],credential:fields[1]};
}

it('rejects an unversioned Budget preview before sending',async()=>{
  const api=fixture();
  const panel=await mountPanel(api);
  try{
    await panel.openMonthly();
    const mode=panel.node.querySelector<HTMLOptionElement>('option[value="budget"]')!.closest('select')!;
    act(()=>{mode.value='budget';mode.dispatchEvent(new Event('change',{bubbles:true}));});
    await panel.click('Run analysis');
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/preview`]);
    expect(panel.node.querySelector('[role="alert"]')?.textContent).toMatch(/budget/i);
  }finally{panel.close();}
});

it('keeps the monthly analysis in its own sheet until it is opened',async()=>{
  const api=fixture();
  const panel=await mountPanel(api);
  try{
    const trigger=[...panel.node.querySelectorAll('button')].find(item=>item.textContent?.includes('Monthly analysis with AI'))!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(panel.node.querySelector('dialog')?.textContent ?? '').not.toContain('Share merchant summaries with AI');
    await act(async()=>{trigger.click();});
    const sheet=panel.node.querySelector('dialog')!;
    expect(sheet.textContent).toContain('Share merchant summaries with AI');
    expect(api.mock.calls.map(([path])=>path)).toEqual([base]);
  }finally{panel.close();}
});

it('associates the merchant fields shared with the optional checkbox', async()=>{
  const panel=await mountPanel(fixture());
  try {
    await panel.openMonthly();
    const label=[...panel.node.querySelectorAll('label')].find(item=>item.textContent?.trim()==='Share merchant summaries with AI');
    const description=label?.querySelector('input')?.getAttribute('aria-describedby');
    expect(document.getElementById(description??'')?.textContent).toBe('Merchant names, totals and payment counts for this request.');
  } finally {panel.close();}
});

it('does not send a pending preview after the period changes, even on a double activation',async()=>{
  let finish!:(payload:unknown)=>void;
  const api=vi.fn<ApiMock>(path=>path.endsWith('/preview')
    ? new Promise(resolve=>{finish=resolve;})
    : Promise.resolve({configurations:[configuration],detailedTransactions:false}));
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    const run=panel.button('Run analysis');
    await act(async()=>{run.click();run.click();});
    expect(run.disabled).toBe(true);
    expect(panel.node.querySelector('[role="status"]')?.textContent).toBe('Running analysis…');
    const from=panel.node.querySelector<HTMLInputElement>('input[type="date"]')!;
    act(()=>setInput(from,'2026-10-02'));
    await act(async()=>{finish({configurationRevision:configuration.revision});});
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/preview`]);
    expect(run.disabled).toBe(false);
  } finally {panel.close();}
});

it.each(['consent','preview','run'])('ignores a rejected %s after the analysis period changes',async(stage)=>{
  vi.spyOn(window,'confirm').mockReturnValue(true);
  let reject!:(error:Error)=>void;
  const respond=fixture({...configuration,sharingConfirmed:stage!=='consent'});
  const api:ApiMock=(path,init)=>path.endsWith(`/${stage}`)
    ? new Promise((_resolve,fail)=>{reject=fail;})
    : respond(path,init);
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    await panel.click('Run analysis');
    const from=panel.node.querySelector<HTMLInputElement>('input[type="date"]')!;
    act(()=>setInput(from,'2026-10-02'));
    await act(async()=>{reject(new Error('Stale request failed'));});
    expect(panel.node.querySelector('[role="alert"]')).toBeNull();
    expect(panel.button('Run analysis').disabled).toBe(false);
  } finally {panel.close();}
});

it('runs a confirmed provider in one action with the selected fields and preview currency',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  const api=fixture({...configuration,detailsAllowed:true} as typeof configuration);
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    const options=panel.node.querySelectorAll<HTMLInputElement>('dialog .budget-form > label > input[type="checkbox"]');
    act(()=>{options[0].click();options[1].click();});
    await panel.click('Run analysis');
    expect(confirm).not.toHaveBeenCalled();
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/preview`,`${base}/run`]);
    expect(JSON.parse(String(api.mock.lastCall?.[1]?.body))).toEqual({
      provider:'openai',from:'2026-10-01',to:'2026-10-31',detail:true,mode:'ledger',merchantPatterns:'share',
      comparePreviousMonth:true,usePreferredCurrency:true,reportingCurrency:'CAD',configurationRevision:configuration.revision,
      confirmed:true,consentMode:'provider',
    });
    expect(panel.node.textContent).toContain('Synthetic observations');
    expect(panel.node.textContent).toContain('Spending changes');
    expect(panel.node.textContent).not.toContain('Send for analysis');
  } finally {panel.close();}
});

it('prompts once for an existing unconfirmed key and makes no request on cancellation',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const api=fixture({...configuration,sharingConfirmed:false},false,[]);
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect(api.mock.calls.filter(([path])=>path===`${base}/run`)).toHaveLength(0);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('OpenAI will receive what you choose to use here.'));
    await panel.click('Run analysis');
    expect(api.mock.calls.map(([path])=>path)).toContain(`${base}/run`);
    expect(api.mock.calls.map(([path])=>path)).toContain(`${base}/consent`);
    await panel.click('New analysis');
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect(api.mock.calls.filter(([path])=>path===`${base}/run`)).toHaveLength(2);
  } finally {panel.close();}
});
it('sends no monthly analysis when AI sharing was switched off',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  const api=fixture({...configuration,sharingConfirmed:false},false,[{provider:'openai',configurationRevision:'revision-1',merchantSummary:false,transactionDetails:false}]);
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect(api.mock.calls.filter(([path])=>path===`${base}/run`)).toHaveLength(0);
  } finally {panel.close();}
});

it('does not send a budget when a ledger preview unexpectedly changes scope',async()=>{
  const respond=fixture();
  const api=vi.fn<ApiMock>(async(path,init)=>{
    const value=await respond(path,init);
    return path.endsWith('/preview')?{...value as object,mode:'budget',budgetRevision:42}:value;
  });
  const panel=await mountPanel(api);
  try{
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/preview`]);
  }finally{panel.close();}
});
it('forwards the reviewed budget revision to the provider run',async()=>{
  const respond=fixture();
  const api=vi.fn<ApiMock>(async(path,init)=>{
    const value=await respond(path,init);
    return path.endsWith('/preview')?{...value as object,budgetRevision:42}:value;
  });
  const panel=await mountPanel(api);
  try{
    await panel.openMonthly();
    const mode=panel.node.querySelector<HTMLSelectElement>('option[value="budget"]')!.parentElement as HTMLSelectElement;
    act(()=>{mode.value='budget';mode.dispatchEvent(new Event('change',{bubbles:true}));});
    await panel.click('Run analysis');
    expect(JSON.parse(String(api.mock.lastCall?.[1]?.body))).toMatchObject({mode:'budget',budgetRevision:42});
  }finally{panel.close();}
});

it('does not send after a provider revision changes between consent and preview',async()=>{
  vi.spyOn(window,'confirm').mockReturnValue(true);
  const respond=fixture({...configuration,sharingConfirmed:false},false,[]);
  const api=vi.fn<ApiMock>(async(path,init)=>path.endsWith('/preview')
    ? {configurationRevision:'different-revision'}
    : respond(path,init));
  const panel=await mountPanel(api);
  try {
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect(api.mock.calls.map(([path])=>path)).toContain(`${base}/preview`);
    expect(api.mock.calls.filter(([path])=>path===`${base}/run`)).toHaveLength(0);
    expect(panel.node.querySelector('[role="alert"]')?.textContent).toContain('Provider settings changed');
  } finally {panel.close();}
});

it('requires consent on the first key save and makes no request on cancellation',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const api=fixture(null);
  const panel=await mountPanel(api);
  try {
    await panel.openSettings();
    const {credential}=enterKey(panel);
    await panel.click('Save or replace key');
    expect(api.mock.calls.map(([path])=>path)).toEqual([base]);
    expect(credential.value).toBe('new key');
    const notice=confirm.mock.calls[0][0];
    expect(notice).toContain('OpenAI will receive what you choose to use here.');
    expect(notice).toContain('may charge for its answers');
    await panel.click('Save or replace key');
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/configuration`,base]);
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toMatchObject({provider:'openai',credential:'new key',sharingConfirmed:true});
    expect([...panel.node.querySelectorAll('button')].find(item=>item.textContent?.includes('Monthly analysis with AI'))).toBeTruthy();
  } finally {panel.close();}
});

it('replaces a confirmed key silently and prompts again when the provider is added after removal',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const api=fixture();
  const panel=await mountPanel(api);
  try {
    await panel.openSettings();
    enterKey(panel);
    await panel.click('Save or replace key');
    expect(confirm).not.toHaveBeenCalled();
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).not.toHaveProperty('sharingConfirmed');
    await panel.click('Remove key');
    enterKey(panel);
    await panel.click('Save or replace key');
    expect(confirm).toHaveBeenCalledOnce();
    expect(api.mock.calls.map(([path])=>path)).toEqual([base,`${base}/configuration`,base,`${base}/configuration/openai`,base,`${base}/configuration`,base]);
  } finally {panel.close();}
});

it('selects the official DeepSeek endpoint without permitting an editable destination',async()=>{
  const panel=await mountPanel(fixture(null));
  try {
    await panel.openSettings();
    const provider=panel.node.querySelector<HTMLSelectElement>('dialog select')!;
    act(()=>{provider.value='deepseek';provider.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(panel.node.textContent).toContain('https://api.deepseek.com/chat/completions');
    expect(panel.node.querySelector('input[type="url"]')).toBeNull();
  } finally {panel.close();}
});

it('keeps payments opt-in for each analysis, and asks once when AI was not allowed to receive them',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const api=fixture(configuration,false,[]);
  const panel=await mountPanel(api);
  const runs=()=>api.mock.calls.filter(([path])=>path===`${base}/run`).map(([,init])=>JSON.parse(String(init?.body)).detail);
  try {
    await panel.openMonthly();
    const details=()=>panel.node.querySelectorAll<HTMLInputElement>('dialog input[type="checkbox"]')[0];
    expect(details().closest('label')?.textContent).toContain('Include transaction details');
    expect([details().checked,details().disabled]).toEqual([false,false]);
    act(()=>details().click());
    await panel.click('Run analysis');
    expect([confirm.mock.calls.length,runs()]).toEqual([1,[]]);
    await panel.click('Run analysis');
    await panel.click('New analysis');
    await panel.openMonthly();
    await panel.click('Run analysis');
    expect([confirm.mock.calls.length,runs()]).toEqual([2,[true,true]]);
  } finally {panel.close();}
});

it('keeps the web provider error and draft visible after a rejected save',async()=>{
  vi.spyOn(window,'confirm').mockReturnValue(true);
  const api:ApiMock=async path=>{
    if(path.endsWith('/configuration')) throw new Error('Cannot save');
    return {configurations:[],detailedTransactions:false};
  };
  const panel=await mountPanel(api);
  try {
    await panel.openSettings();
    const {model,credential}=enterKey(panel,'draft model','draft key');
    await panel.click('Save or replace key');
    expect(panel.node.querySelector('[role="alert"]')?.textContent).toBe('Cannot save');
    expect(panel.node.querySelector('dialog')?.textContent).toContain('Save or replace key');
    expect(panel.node.querySelector('[role="alert"]')?.textContent).toBe('Cannot save');
    expect(model.value).toBe('draft model');
    expect(credential.value).toBe('draft key');
  } finally {panel.close();}
});

it('keeps a newer credential draft after a pending save finishes',async()=>{
  let finish!:(value:unknown)=>void;
  const respond=fixture();
  const api:ApiMock=(path,init)=>path.endsWith('/configuration')
    ? new Promise(resolve=>{finish=resolve;})
    : respond(path,init);
  const panel=await mountPanel(api);
  try {
    await panel.openSettings();
    const {credential}=enterKey(panel);
    await panel.click('Save or replace key');
    act(()=>setInput(credential,'newer key draft'));
    await act(async()=>{finish({});});
    expect(credential.value).toBe('newer key draft');
    expect(panel.button('Save or replace key').disabled).toBe(false);
  } finally {panel.close();}
});

it('opens scoped Ask at the selected dates with no automatic send',async()=>{
  const api=fixture();
  const panel=await mountPanel(api,{from:'2026-09-28',to:'2026-10-04'});
  try {
    await panel.openMonthly();
    expect([...panel.node.querySelectorAll<HTMLInputElement>('input[type="date"]')].map(input=>input.value)).toEqual(['2026-09-28','2026-10-04']);
    expect(api.mock.calls.map(([path])=>path)).toEqual([base]);
  } finally {panel.close();}
});
