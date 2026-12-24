import {createRequire} from 'node:module';
import {beforeEach,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
const {alert,nativeFocus,pulse}=vi.hoisted(()=>({alert:vi.fn(),nativeFocus:vi.fn(),pulse:{sharing:[] as {provider:string;configurationRevision:string;merchantSummary:boolean;transactionDetails:boolean}[],executePulse:vi.fn(async(body:string)=>'')}}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Alert:{alert},NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Platform:{OS:'android'},Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',Image:'Image',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:{tag?:number})=>node?.tag??null,StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:async()=>'{"configurations":[],"detailedTransactions":false}',executePulse:(body:string)=>pulse.executePulse(body)}}));
type AnalysisExecute=typeof import('../mobile/src/native/specs/NativeAnalysis').default.execute;
const {AnalysisContent}=await import('../mobile/src/features/budget/AnalysisContent');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

const configuration={provider:'openai',model:'test-model',revision:'test-revision',sharingConfirmed:true};
const preview={provider:configuration.provider,configurationRevision:configuration.revision,
  from:'2026-10-01',to:'2026-10-10',detail:false,mode:'ledger',merchantPatterns:'local'};
const initialSettings={configurations:[configuration],detailedTransactions:false};
const analysis={analysis:'Synthetic analysis result.'};

const fold='Monthly analysis with AI';
function pulseSettings(revision=1){return {userId:'owner',ledgerId:'personal',revision,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:pulse.sharing,memory:[]};}
beforeEach(()=>{
  alert.mockClear();
  pulse.sharing=[{provider:'openai',configurationRevision:'test-revision',merchantSummary:true,transactionDetails:true}];
  pulse.executePulse.mockReset().mockImplementation(async(body:string)=>{
    const sent=JSON.parse(body);
    if(sent.operation==='read')return JSON.stringify({version:1,operation:'read',settings:pulseSettings(1)});
    if(sent.operation==='preview')return JSON.stringify({version:1,operation:'preview',userId:'owner',ledgerId:'personal',disclosure:sent.change,proof:{previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+60,nonce:'b'.repeat(36)}});
    pulse.sharing=[sent.change?.sharing??{provider:'openai',configurationRevision:'test-revision',merchantSummary:true,transactionDetails:true}];
    return JSON.stringify({version:1,operation:'edit',settings:pulseSettings(2)});
  });
});

async function renderAnalysis(execute?:AnalysisExecute,props:Record<string,unknown>={},unfold=true) {
  let tree:ReturnType<typeof create>;
  const element=(active:boolean)=>React.createElement(AnalysisContent,{dark:true,month:'2026-10',through:preview.to,execute,...props,active});
  await act(async()=>{tree=create(element(true),{
    createNodeMock:(element:{props:{accessibilityLabel?:string}})=>({tag:['Set up an AI provider','Provider and privacy settings','Monthly analysis with AI'].includes(element.props.accessibilityLabel??'')?(element.props.accessibilityLabel==='Monthly analysis with AI'?112:111):17}),
  });});
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  const enter=(label:string,value:string)=>act(()=>control(label).props.onChangeText(value));
  const press=(label:string)=>act(()=>control(label).props.onPress());
  const text=()=>tree.root.findAllByType('Text').map((node:{children:string[]})=>node.children.join(''));
  const labels=()=>tree.root.findAll((node:{props:{accessibilityLabel?:string}})=>Boolean(node.props.accessibilityLabel))
    .map((node:{props:{accessibilityLabel:string}})=>node.props.accessibilityLabel);
  const focus=(active:boolean)=>act(async()=>{tree.update(element(active));});
  // The monthly analysis starts folded under the conversation, on first opening and after a result.
  const monthly=()=>act(async()=>{const opening=labels().find((label:string)=>label===fold||label.includes('月次'));if(opening)control(opening).props.onPress();});
  if(unfold)await monthly();
  return {control,enter,press,text,labels,focus,monthly,unmount:()=>act(()=>tree.unmount())};
}

async function answerConsent(label:'Allow'|'Cancel') {
  const button=alert.mock.lastCall?.[2].find((choice:{text:string})=>choice.text===label);
  expect(button).toBeDefined();
  await act(async()=>{button.onPress();});
}

it('opens Ask only with the final provider scope so a saved update survives startup',async()=>{
  let ready!:(body:string)=>void;
  const pending=new Promise<string>(resolve=>{ready=resolve;});
  const ask=(config?:typeof configuration)=>React.createElement('Text',null,config?.model??'Local Ask');
  const screen=await renderAnalysis(()=>pending,{ask,scoped:true});
  try{
    expect(screen.text()).not.toContain('Local Ask');
    await act(async()=>ready(JSON.stringify(initialSettings)));
    expect(screen.text()).toContain(configuration.model);
  }finally{screen.unmount();}
});

it('keeps the monthly analysis folded under the conversation until it is opened',async()=>{
  const execute=vi.fn<AnalysisExecute>(async()=>JSON.stringify(initialSettings));
  const ask=()=>React.createElement('Text',null,'Local Ask');
  const screen=await renderAnalysis(execute,{ask},false);
  try{
    expect(screen.text()).toContain('Local Ask');
    for(const label of ['Run analysis','From (YYYY-MM-DD)','Share merchant summaries with AI','Group merchant names'])expect(screen.labels()).not.toContain(label);
    expect(screen.control(fold).props.accessibilityState.expanded).toBeUndefined();
    await screen.monthly();
    expect(screen.labels()).toEqual(expect.arrayContaining(['Run analysis','From (YYYY-MM-DD)','Share merchant summaries with AI','Group merchant names']));
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings']);
  }finally{screen.unmount();}
});

it('keeps local Ask available after Android provider settings fail',async()=>{
  const ask=()=>React.createElement('Text',null,'Local Ask');
  const screen=await renderAnalysis(async()=>{throw Error('offline');},{ask,scoped:true});
  try{expect(screen.text()).toContain('Local Ask');}
  finally{screen.unmount();}
});

it('runs an approved provider once from one action and renders result context',async()=>{
  let finishPreview!:(value:string)=>void;
  const reviewed={...preview,detail:true,merchantPatterns:'share',reportingCurrency:'CAD',
    comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}};
  const execute=vi.fn((action:string,_body:string)=>{
    if(action==='preview') return new Promise<string>(resolve=>{finishPreview=resolve;});
    return Promise.resolve(JSON.stringify(action==='run'?analysis:{configurations:[{...configuration,detailsAllowed:true}]}));
  });
  const screen=await renderAnalysis(execute);
  try {
    act(()=>{
      screen.control('Include transaction details').props.onValueChange(true);
      screen.control('Share merchant summaries with AI').props.onValueChange(true);
    });
    const run=screen.control('Run analysis').props.onPress;
    act(()=>{run();run();});
    expect(screen.control('Run analysis').props.accessibilityState.disabled).toBe(true);
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
    expect(JSON.parse(execute.mock.calls[1][1])).toMatchObject({detail:true,merchantPatterns:'share'});
    await act(async()=>{finishPreview(JSON.stringify(reviewed));});
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview','run']);
    expect(JSON.parse(execute.mock.calls[2][1])).toMatchObject({
      provider:'openai',configurationRevision:configuration.revision,from:reviewed.from,to:reviewed.to,
      detail:true,merchantPatterns:'share',reportingCurrency:'CAD',comparePreviousMonth:true,
      usePreferredCurrency:true,confirmed:true,consentMode:'provider',
    });
    expect(alert).not.toHaveBeenCalled();
    expect(screen.text()).toEqual(expect.arrayContaining(['Spending changes','AI observations',analysis.analysis]));
  } finally {screen.unmount();}
});

it.each([undefined,null,-1,1.5,'2'])('rejects an incompatible Budget preview revision %s before sending',async budgetRevision=>{
  const execute=vi.fn<AnalysisExecute>(async action=>JSON.stringify(action==='preview'
    ? {...preview,mode:'budget',budgetRevision}:action==='run'?analysis:initialSettings));
  const screen=await renderAnalysis(execute);
  try{
    screen.press('Switch to budget');
    await act(async()=>screen.control('Run analysis').props.onPress());
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
    expect(screen.text().join(' ')).toMatch(/budget analysis/i);
  }finally{screen.unmount();}
});

it('switches scope in one sentence in Japanese and Spanish',async()=>{
 const {translatorFor}=await import('../shared/i18n');
 expect(translatorFor('mobile','ja')('Switch to {value1}',{value1:'予算'})).toBe('切り替え先：予算');
 expect(translatorFor('mobile','es')('Switch to {value1}',{value1:'presupuesto'})).toBe('Cambiar a presupuesto');
 const language=await import('../mobile/src/i18n/mobile-language');
 const locale=vi.spyOn(language,'useMobileLanguage').mockReturnValue({language:'ja',status:'idle',t:translatorFor('mobile','ja')});
 try{
  const screen=await renderAnalysis(async()=>JSON.stringify(initialSettings));
  expect(screen.labels()).toContain('切り替え先：予算');
  expect(screen.labels()).not.toContain('Switch to budget');
  screen.unmount();
}finally{locale.mockRestore();}
});
it('keeps the reviewed Android budget revision on run',async()=>{
  const budget={...preview,mode:'budget',budgetRevision:42};
  const execute=vi.fn<AnalysisExecute>(async action=>{
    if(action==='settings')return JSON.stringify(initialSettings);
    return JSON.stringify(action==='preview'?budget:analysis);
  });
  const screen=await renderAnalysis(execute);
  try{
    screen.press('Switch to budget');
    await act(async()=>screen.control('Run analysis').props.onPress());
    expect(JSON.parse(execute.mock.calls.find(([name])=>name==='run')![1])).toMatchObject({mode:'budget',budgetRevision:42});
  }finally{screen.unmount();}
});
it('cancels a pending Android analysis when the date changes',async()=>{
  let finishPreview!:(value:string)=>void;
  const execute=vi.fn((action:string)=>action==='preview'
    ? new Promise<string>(resolve=>{finishPreview=resolve;})
    : Promise.resolve(JSON.stringify(initialSettings)));
  const screen=await renderAnalysis(execute);
  try {
    screen.press('Run analysis');
    expect(screen.text()).toContain('Preparing analysis…');
    screen.enter('From (YYYY-MM-DD)','2026-10-02');
    await act(async()=>{finishPreview(JSON.stringify(preview));});
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
    expect(screen.control('From (YYYY-MM-DD)').props.value).toBe('2026-10-02');
    expect(screen.control('Run analysis').props.accessibilityState.disabled).toBe(false);
  } finally {screen.unmount();}
});

it('blocks an analysis when the preview used a different credential revision',async()=>{
  const execute=vi.fn(async(action:string)=>JSON.stringify(action==='preview'
    ? {...preview,configurationRevision:'rotated-revision'}
    : initialSettings));
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
    expect(screen.text()).toContain('Provider settings changed. Reopen analysis and try again.');
  } finally {screen.unmount();}
});

it('requires permission on first key save and keeps a confirmed replacement prompt-free',async()=>{
  let configured=false;
  const execute=vi.fn(async(action:string,_body:string)=>{
    if(action==='configuration') configured=true;
    return JSON.stringify({...initialSettings,configurations:configured?[configuration]:[]});
  });
  const screen=await renderAnalysis(execute);
  try {
    expect(screen.labels()).not.toContain('Run analysis');
    screen.press('Set up an AI provider');
    screen.enter('Model','test-model');
    screen.enter('API key','draft-key');
    screen.press('Save or replace key');
    expect(alert.mock.lastCall?.slice(0,2)).toEqual(['Allow AI?',expect.stringMatching(/OpenAI.*may charge.*Settings/)]);
    await answerConsent('Cancel');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings']);
    expect(screen.control('API key').props.value).toBe('draft-key');

    screen.press('Save or replace key');
    await answerConsent('Allow');
    expect(JSON.parse(execute.mock.calls[1][1])).toMatchObject({
      provider:'openai',model:'test-model',endpoint:'https://api.openai.com/v1/chat/completions',sharingConfirmed:true,
    });
    expect(screen.control('API key').props.value).toBe('');

    screen.enter('API key','replacement-key');
    await act(async()=>{screen.control('Save or replace key').props.onPress();});
    expect(alert).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','configuration','settings','configuration','settings']);
    expect(JSON.parse(execute.mock.calls[3][1])).not.toHaveProperty('sharingConfirmed');
  } finally {screen.unmount();}
});

it.each([
  {configurations:[{...configuration,provider:'anthropic'}],expected:'anthropic'},
  {configurations:[{...configuration,provider:'anthropic'},configuration],expected:'openai'},
])('puts Run analysis before optional context and defaults to $expected',async({configurations,expected})=>{
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>JSON.stringify(action==='settings'?
    {...initialSettings,configurations}:action==='preview'?{...preview,...JSON.parse(body)}:analysis));
  const screen=await renderAnalysis(execute);
  try {
    const labels=screen.labels();
    expect(labels).not.toContain('Set up an AI provider');
    expect(labels.indexOf('Run analysis')).toBeLessThan(labels.indexOf('Share merchant summaries with AI'));
    // Provider settings opens a screen, so its row navigates (forward chevron,
    // no disclosure/expanded state) instead of implying an inline expansion.
    const providerRow=screen.control('Provider and privacy settings');
    expect(providerRow.accessibilityState?.expanded).toBeUndefined();
    expect(screen.control('Run analysis').props.accessibilityState.disabled).toBe(false);
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(JSON.parse(execute.mock.calls[2][1])).toMatchObject({provider:expected,detail:false,merchantPatterns:'local'});
    expect(alert).not.toHaveBeenCalled();
  } finally {screen.unmount();}
});

it('asks once for a legacy key and records consent before analysis for its revision',async()=>{
  pulse.sharing=[];
  const execute=vi.fn(async(action:string,_body:string)=>{
    if(action==='preview') return JSON.stringify(preview);
    if(action==='run') return JSON.stringify(analysis);
    return JSON.stringify({...initialSettings,configurations:[{...configuration,sharingConfirmed:false}]});
  });
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>{screen.control('Run analysis').props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    await answerConsent('Cancel');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings']);
    await act(async()=>{screen.control('Run analysis').props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    await answerConsent('Allow');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','consent','preview','run']);
    expect(JSON.parse(execute.mock.calls[1][1])).toEqual({provider:'openai',configurationRevision:configuration.revision});
    expect(screen.text()).toContain(analysis.analysis);
    screen.press('New analysis');
    await screen.monthly();
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(alert).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','consent','preview','run','preview','run']);
  } finally {screen.unmount();}
});

it('keeps provider errors and the draft visible in the settings panel',async()=>{
  const execute=vi.fn(async(action:string)=>{
    if(action==='configuration') throw new Error('Cannot save');
    return JSON.stringify(initialSettings);
  });
  const screen=await renderAnalysis(execute);
  try {
    screen.press('Provider and privacy settings');
    screen.enter('Model','draft-model');
    screen.enter('API key','draft-key');
    await act(async()=>{screen.control('Save or replace key').props.onPress();});
    expect(screen.text()).toContain('Cannot save');
    expect(screen.control('Model').props.value).toBe('draft-model');
    expect(screen.control('API key').props.value).toBe('draft-key');
    screen.press('Dismiss Provider and privacy settings');
    screen.press('Provider and privacy settings');
    expect(screen.control('API key').props.value).toBe('draft-key');
  } finally {screen.unmount();}
});

it('returns focus to provider settings after closing',async()=>{
  vi.useFakeTimers();
  nativeFocus.mockClear();
  const screen=await renderAnalysis();
  try {
    screen.press('Set up an AI provider');
    screen.press('Dismiss Provider and privacy settings');
    act(()=>vi.runAllTimers());
    expect(nativeFocus).toHaveBeenCalledWith(111);
  } finally {screen.unmount();vi.useRealTimers();}
});

it('returns focus to monthly analysis after closing its sheet',async()=>{
  vi.useFakeTimers();
  nativeFocus.mockClear();
  const screen=await renderAnalysis(undefined,{},false);
  try {
    await screen.monthly();
    screen.press('Dismiss Monthly analysis with AI');
    act(()=>vi.runAllTimers());
    expect(nativeFocus).toHaveBeenCalledWith(112);
  } finally {screen.unmount();vi.useRealTimers();}
});

it('names the provider settings action with its visible text',async()=>{
  const screen=await renderAnalysis(async()=>JSON.stringify(initialSettings));
  try {
    const action=screen.control('Provider and privacy settings');
    expect(action.props.accessibilityLabel).toContain('Provider and privacy settings');
    expect(action.findByType('Text').children.join('')).toBe('Provider and privacy settings');
  } finally {screen.unmount();}
});

it('keeps payments opt-in for each Android analysis, and asks once when AI was not allowed to receive them',async()=>{
  pulse.sharing=[];
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return JSON.stringify(initialSettings);
    return JSON.stringify(action==='preview'?{...preview,...JSON.parse(body),comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}}:analysis);
  });
  const screen=await renderAnalysis(execute);
  const run=()=>act(async()=>{screen.control('Run analysis').props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
  const sent=()=>execute.mock.calls.filter(([action])=>action==='run').map(([,body])=>JSON.parse(body).detail);
  try {
    expect(screen.labels()).not.toContain('Allow transaction details');
    expect(screen.control('Include transaction details').props.value).toBe(false);
    act(()=>screen.control('Include transaction details').props.onValueChange(true));
    await run();
    await answerConsent('Cancel');
    expect(sent()).toEqual([]);
    await run();
    await answerConsent('Allow');
    expect(sent()).toEqual([true]);
    const asked=alert.mock.calls.length;
    screen.press('New analysis');
    await screen.monthly();
    await run();
    expect([alert.mock.calls.length,sent()]).toEqual([asked,[true,true]]);
  } finally {screen.unmount();}
});

it('opens a filtered period with local evidence and no provider calls',async()=>{
  const scope={from:'2026-10-01',to:'2026-10-10',widerScope:true};
  const onCategoryActivity=vi.fn();
  const comparison={from:'2026-09-01',to:'2026-09-10',currencies:[{currency:'CAD',currentMinor:300,previousMinor:100,changes:[{category:'Books',currentMinor:300,previousMinor:100,deltaMinor:200}]}]};
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>JSON.stringify(action==='settings'?initialSettings:{...preview,merchantPatterns:undefined,...JSON.parse(body),comparison}));
  const screen=await renderAnalysis(execute,{scope,onCategoryActivity});
  try {
    expect(screen.control('To (YYYY-MM-DD)').props.value).toBe(scope.to);
    expect(screen.text()).toContain('Analysis includes confirmed activity across all categories and source currencies.');
    screen.press('View category activity: Books');
    expect(onCategoryActivity).toHaveBeenCalledWith({from:scope.from,to:scope.to,category:'Books'});
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
  } finally {screen.unmount();}
});
it('keeps invalid contextual dates editable and blocks preview and run',async()=>{
  const execute=vi.fn(async()=>JSON.stringify(initialSettings));
  const screen=await renderAnalysis(execute,{scope:{from:'2025-02-30',to:'2026-10-01'}});
  try {
    expect(screen.text()).toContain('Choose a valid period of up to one year.');
    expect(screen.control('Run analysis').props.accessibilityState.disabled).toBe(true);
    screen.press('Run analysis');
    expect(execute.mock.calls).toHaveLength(1);
  } finally {screen.unmount();}
});

it('discards a late provider answer when the signed-in shell changes owner',async()=>{
  let finish!:(value:string)=>void;
  const scrollToTop=vi.fn();
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='run')return new Promise<string>(resolve=>{finish=resolve;});
    return JSON.stringify(action==='settings'?initialSettings:{...preview,...JSON.parse(body)});
  });
  const first=await renderAnalysis(execute,{scrollToTop});
  await act(async()=>{first.control('Run analysis').props.onPress();});
  expect(execute.mock.calls.filter(([action])=>action==='run')).toHaveLength(1);
  first.unmount();
  const other=await renderAnalysis(execute);
  try {
    await act(async()=>{finish(JSON.stringify(analysis));});
    expect(scrollToTop).not.toHaveBeenCalled();
    expect(other.text()).not.toContain(analysis.analysis);
    expect(other.labels()).toContain('Run analysis');
    expect(execute.mock.calls.filter(([action])=>action==='run')).toHaveLength(1);
  } finally {other.unmount();}
});

it.each([{detail:true},{merchantPatterns:'share'},{from:'2026-09-01'},{provider:'anthropic'}])('keeps a mismatched preview out of the provider request (%j)',async change=>{
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>JSON.stringify(action==='settings'?initialSettings:action==='run'?analysis:{...preview,...JSON.parse(body),...change}));
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview']);
  } finally {screen.unmount();}
});

it.each([
  {name:'same revision',next:configuration,restored:true},
  {name:'rotated credential',next:{...configuration,revision:'rotated'},restored:false},
  {name:'revoked sharing',next:{...configuration,sharingConfirmed:false},restored:false},
])('checks $name before showing a retained analysis after returning from evidence',async({next,restored})=>{
  let readSettings=()=>Promise.resolve(JSON.stringify(initialSettings));
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return readSettings();
    return JSON.stringify(action==='preview'?{...preview,...JSON.parse(body)}:analysis);
  });
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(screen.text()).toContain(analysis.analysis);
    await screen.focus(false);
    let finish!:(value:string)=>void;
    readSettings=()=>new Promise<string>(resolve=>{finish=resolve;});
    await screen.focus(true);
    expect(screen.text()).not.toContain(analysis.analysis);
    await act(async()=>finish(JSON.stringify({...initialSettings,configurations:[next]})));
    expect(screen.text().includes(analysis.analysis)).toBe(restored);

    await screen.focus(false);
    readSettings=()=>Promise.resolve(JSON.stringify(initialSettings));
    await screen.focus(true);
    expect(screen.text().includes(analysis.analysis)).toBe(restored);
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview','run','settings','settings']);
  } finally {screen.unmount();}
});

it('drops an in-flight preview on blur and never runs it after returning',async()=>{
  let finish!:(value:string)=>void;
  const execute=vi.fn<AnalysisExecute>(async(action)=>{
    if(action==='preview')return new Promise<string>(resolve=>{finish=resolve;});
    return JSON.stringify(initialSettings);
  });
  const screen=await renderAnalysis(execute);
  try {
    screen.press('Run analysis');
    await screen.focus(false);
    await screen.focus(true);
    await act(async()=>finish(JSON.stringify(preview)));
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview','settings']);
    expect(screen.labels()).toContain('Run analysis');
  } finally {screen.unmount();}
});

it('restores analysis display preferences and saves the next choice for the ledger',async()=>{
  let preferences={merchantSummary:false,transactionDetails:true,revision:4};
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return JSON.stringify({...initialSettings,detailedTransactions:true,preferences});
    if(action==='preferences'){
      const request=JSON.parse(body) as {merchantSummary:boolean;transactionDetails:boolean;expectedRevision:number};
      expect(request.expectedRevision).toBe(preferences.revision);
      preferences={...preferences,merchantSummary:request.merchantSummary,transactionDetails:request.transactionDetails,revision:preferences.revision+1};
      return JSON.stringify(preferences);
    }
    return JSON.stringify(action==='preview'?{...preview,...JSON.parse(body),comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}}:analysis);
  });
  const screen=await renderAnalysis(execute);
  try {
    expect(screen.control('Include transaction details').props.value).toBe(true);
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(false);
    await act(async()=>screen.control('Share merchant summaries with AI').props.onValueChange(true));
    expect(preferences.merchantSummary).toBe(true);
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    screen.press('New analysis');
    await screen.monthly();
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(true);
    expect(screen.control('Include transaction details').props.value).toBe(true);
    expect(JSON.parse(execute.mock.calls.find(([action])=>action==='preferences')![1])).toMatchObject({merchantSummary:true,transactionDetails:true,expectedRevision:4});
  } finally {screen.unmount();}
});

it('reloads authoritative preferences after a failed preference write',async()=>{
  const preferences={merchantSummary:false,transactionDetails:false,revision:2};
  let writes=0;
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return JSON.stringify({...initialSettings,preferences});
    if(action==='preferences'){
      writes++;
      if(writes===1)throw new Error('offline');
      return JSON.stringify({...preferences,...JSON.parse(body),revision:3});
    }
    return JSON.stringify(action==='preview'?preview:analysis);
  });
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>screen.control('Share merchant summaries with AI').props.onValueChange(true));
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(false);
    expect(screen.text()).toContain('Analysis preferences could not be saved.');
    expect(execute.mock.calls.filter(([action])=>action==='settings').length).toBeGreaterThan(1);
    await act(async()=>screen.control('Share merchant summaries with AI').props.onValueChange(true));
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(true);
    expect(screen.text()).not.toContain('Analysis preferences could not be saved.');
  } finally {screen.unmount();}
});

it('keeps a newer preference choice when an earlier write fails',async()=>{
  const initial={merchantSummary:false,transactionDetails:false,revision:2};
  let settingsReads=0,preferenceWrites=0;
  let rejectFirst!:(error:Error)=>void,resolveSecond!:(value:string)=>void;
  const execute=vi.fn<AnalysisExecute>((action,body)=>{
    if(action==='settings'){
      settingsReads++;
      return Promise.resolve(JSON.stringify({...initialSettings,detailedTransactions:true,preferences:initial}));
    }
    if(action==='preferences'){
      preferenceWrites++;
      if(preferenceWrites===1)return new Promise<string>((_resolve,reject)=>{rejectFirst=reject;});
      return new Promise<string>(resolve=>{resolveSecond=resolve;});
    }
    return Promise.resolve(JSON.stringify(action==='preview'?{...preview,...JSON.parse(body),comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}}:analysis));
  });
  const screen=await renderAnalysis(execute);
  try {
    act(()=>screen.control('Share merchant summaries with AI').props.onValueChange(true));
    act(()=>screen.control('Include transaction details').props.onValueChange(true));
    await act(async()=>{await Promise.resolve();});
    expect(preferenceWrites).toBe(1);
    await act(async()=>{rejectFirst(new Error('offline'));await Promise.resolve();await Promise.resolve();});
    expect(preferenceWrites).toBe(2);
    await act(async()=>resolveSecond(JSON.stringify({...initial,merchantSummary:true,transactionDetails:true,revision:3})));
    expect(settingsReads).toBe(1);
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(true);
    expect(screen.control('Include transaction details').props.value).toBe(true);
    expect(screen.text()).not.toContain('Analysis preferences could not be saved.');
  } finally {screen.unmount();}
});

it('offers follow-ups through Ask for the analyzed dates and sends nothing itself',async()=>{
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return JSON.stringify(initialSettings);
    return JSON.stringify(action==='preview'?{...preview,...JSON.parse(body),comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}}:analysis);
  });
  const ask=vi.fn((_config:unknown,period?:{from:string;to:string})=>period?React.createElement('Text',null,'Ask again'):null);
  const screen=await renderAnalysis(execute,{ask});
  try {
    await act(async()=>screen.control('Run analysis').props.onPress());
    expect(screen.text()).toContain('Ask again');
    expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({revision:configuration.revision}),{from:preview.from,to:preview.to});
    expect(screen.labels()).not.toContain('Ask about your spending');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preview','run']);
  } finally {screen.unmount();}
});

it('sends no merchant grouping request when AI sharing was switched off and the dialog is declined',async()=>{
  pulse.sharing=[{provider:'openai',configurationRevision:'test-revision',merchantSummary:false,transactionDetails:false}];
  const execute=vi.fn<AnalysisExecute>(async(action)=>{
    if(action==='settings')return JSON.stringify(initialSettings);
    if(action==='merchant_suggest')return JSON.stringify({suggestions:[]});
    return JSON.stringify({aliases:[]});
  });
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>{screen.control('Group merchant names').props.onPress();});
    await act(async()=>{screen.control('Find matches with AI').props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(alert).toHaveBeenCalled();
    const cancel=alert.mock.lastCall?.[2].find((choice:{text:string})=>choice.text==='Cancel');
    expect(cancel).toBeDefined();
    await act(async()=>{cancel.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(execute.mock.calls.filter(([action])=>action==='merchant_suggest')).toHaveLength(0);
  } finally {screen.unmount();}
});
it('keeps merchant grouping proposals separate from saved names until approval and supports undo',async()=>{
  const pair={alias:'Metro Inc',canonical:'Metro'};
  const execute=vi.fn<AnalysisExecute>(async(action,body)=>{
    if(action==='settings')return JSON.stringify(initialSettings);
    if(action==='merchant_suggest')return JSON.stringify({suggestions:[pair]});
    if(action==='merchant_update')return JSON.stringify({aliases:JSON.parse(body).remove?[]:[pair]});
    return JSON.stringify({aliases:[]});
  });
  const screen=await renderAnalysis(execute);
  const press=async(label:string)=>act(async()=>{screen.control(label).props.onPress();});
  try {
    await press('Group merchant names');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','merchants']);
    await press('Find matches with AI');
    expect(execute.mock.calls.at(-1)).toEqual(['merchant_suggest',JSON.stringify({
      provider:'openai',configurationRevision:configuration.revision,confirmed:true,consentMode:'provider',
    })]);
    await press('Group as Metro');
    expect(screen.labels()).toContain('Undo grouping for Metro Inc');
    await press('Undo grouping for Metro Inc');
    expect(screen.labels()).not.toContain('Undo grouping for Metro Inc');
    expect(execute.mock.calls.filter(([action])=>action==='merchant_update').map(([,body])=>JSON.parse(body)))
      .toEqual([{...pair,source:'ai'},{alias:'Metro Inc',canonical:'Metro',remove:true}]);
  } finally {screen.unmount();}
});

it('waits for the pending preference write before reading settings again on return',async()=>{
  let preferences={merchantSummary:false,transactionDetails:false,revision:2};
  let finish!:()=>void;
  const execute=vi.fn<AnalysisExecute>(async action=>{
    if(action==='settings')return JSON.stringify({...initialSettings,preferences});
    if(action!=='preferences')throw new Error(action);
    await new Promise<void>(resolve=>{finish=resolve;});
    preferences={...preferences,merchantSummary:true,revision:3};
    return JSON.stringify(preferences);
  });
  const screen=await renderAnalysis(execute);
  try {
    await act(async()=>screen.control('Share merchant summaries with AI').props.onValueChange(true));
    await screen.focus(false);
    await screen.focus(true);
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','preferences']);
    await act(async()=>finish());
    expect(screen.control('Share merchant summaries with AI').props.value).toBe(true);
  } finally {screen.unmount();}
});
