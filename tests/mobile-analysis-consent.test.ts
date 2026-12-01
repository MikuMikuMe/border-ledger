import {createRequire} from 'node:module';
import {beforeEach,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
const {alert,nativeFocus}=vi.hoisted(()=>({alert:vi.fn(),nativeFocus:vi.fn()}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Alert:{alert},NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Platform:{OS:'android'},Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:{tag?:number})=>node?.tag??null,StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:async()=>'{"configurations":[],"detailedTransactions":false}'}}));
const {AnalysisContent}=await import('../mobile/src/features/budget/AnalysisContent');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

const configuration={provider:'openai',model:'test-model',revision:'test-revision',sharingConfirmed:true};
const preview={provider:configuration.provider,configurationRevision:configuration.revision,
  from:'2026-10-01',to:'2026-10-10',detail:false,mode:'ledger',merchantPatterns:'local'};
const initialSettings={configurations:[configuration],detailedTransactions:false};
const analysis={analysis:'Synthetic analysis result.'};

beforeEach(()=>{alert.mockClear();});

async function renderAnalysis(execute?:(action:string,body:string)=>Promise<string>) {
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(React.createElement(AnalysisContent,{dark:true,month:'2026-10',execute}),{
    createNodeMock:(element:{props:{accessibilityLabel?:string}})=>({tag:['Set up an AI provider','Show provider and privacy settings'].includes(element.props.accessibilityLabel??'')?111:17}),
  });});
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  const enter=(label:string,value:string)=>act(()=>control(label).props.onChangeText(value));
  const press=(label:string)=>act(()=>control(label).props.onPress());
  const text=()=>tree.root.findAllByType('Text').map((node:{children:string[]})=>node.children.join(''));
  const labels=()=>tree.root.findAll((node:{props:{accessibilityLabel?:string}})=>Boolean(node.props.accessibilityLabel))
    .map((node:{props:{accessibilityLabel:string}})=>node.props.accessibilityLabel);
  return {control,enter,press,text,labels,unmount:()=>act(()=>tree.unmount())};
}

async function answerConsent(label:'Allow'|'Cancel') {
  const button=alert.mock.lastCall?.[2].find((choice:{text:string})=>choice.text===label);
  expect(button).toBeDefined();
  await act(async()=>{button.onPress();});
}

it('runs an approved provider once from one action and renders result context',async()=>{
  let finishPreview!:(value:string)=>void;
  const reviewed={...preview,detail:true,merchantPatterns:'share',reportingCurrency:'CAD',
    comparison:{from:'2026-09-01',to:'2026-09-10',currencies:[]}};
  const execute=vi.fn((action:string,_body:string)=>{
    if(action==='preview') return new Promise<string>(resolve=>{finishPreview=resolve;});
    return Promise.resolve(JSON.stringify(action==='run'?analysis:{...initialSettings,detailedTransactions:true}));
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
    expect(alert.mock.lastCall?.slice(0,2)).toEqual(['Allow AI analysis?',expect.stringMatching(/OpenAI.*account names and notes.*charges/)]);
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
  const execute=vi.fn(async(action:string,body:string)=>JSON.stringify(action==='settings'?
    {...initialSettings,configurations}:action==='preview'?{...preview,...JSON.parse(body)}:analysis));
  const screen=await renderAnalysis(execute);
  try {
    const labels=screen.labels();
    expect(labels).not.toContain('Set up an AI provider');
    expect(labels.indexOf('Run analysis')).toBeLessThan(labels.indexOf('Share merchant summaries with AI'));
    expect(screen.control('Run analysis').props.accessibilityState.disabled).toBe(false);
    await act(async()=>{screen.control('Run analysis').props.onPress();});
    expect(JSON.parse(execute.mock.calls[2][1])).toMatchObject({provider:expected,detail:false,merchantPatterns:'local'});
    expect(alert).not.toHaveBeenCalled();
  } finally {screen.unmount();}
});

it('asks once for a legacy key and records consent before analysis for its revision',async()=>{
  const execute=vi.fn(async(action:string,_body:string)=>{
    if(action==='preview') return JSON.stringify(preview);
    if(action==='run') return JSON.stringify(analysis);
    return JSON.stringify({...initialSettings,configurations:[{...configuration,sharingConfirmed:false}]});
  });
  const screen=await renderAnalysis(execute);
  try {
    screen.press('Run analysis');
    await answerConsent('Cancel');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings']);
    screen.press('Run analysis');
    await answerConsent('Allow');
    expect(execute.mock.calls.map(([action])=>action)).toEqual(['settings','consent','preview','run']);
    expect(JSON.parse(execute.mock.calls[1][1])).toEqual({provider:'openai',configurationRevision:configuration.revision});
    expect(screen.text()).toContain(analysis.analysis);
    screen.press('New analysis');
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
    screen.press('Show provider and privacy settings');
    screen.enter('Model','draft-model');
    screen.enter('API key','draft-key');
    await act(async()=>{screen.control('Save or replace key').props.onPress();});
    expect(screen.text()).toContain('Cannot save');
    expect(screen.control('Model').props.value).toBe('draft-model');
    expect(screen.control('API key').props.value).toBe('draft-key');
    screen.press('Dismiss Provider and privacy settings');
    screen.press('Show provider and privacy settings');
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

it.each([false,true])('keeps detailed data opt-in when saved Android permission is %s',async(initiallyAllowed)=>{
  let detailedTransactions=initiallyAllowed;
  const execute=vi.fn(async(action:string,body:string)=>{
    if(action==='sharing') detailedTransactions=JSON.parse(body).enabled;
    return JSON.stringify({...initialSettings,detailedTransactions});
  });
  const screen=await renderAnalysis(execute);
  const permission=()=>screen.control('Allow transaction details').props;
  const request=()=>screen.control('Include transaction details').props;
  try {
    screen.press('Show provider and privacy settings');
    expect(permission().value).toBe(initiallyAllowed);
    expect(permission().accessibilityHint).toContain('for each request');
    expect(request().disabled).toBe(!initiallyAllowed);
    if(!initiallyAllowed) await act(async()=>{permission().onValueChange(true);});
    screen.press('Close provider and privacy settings');
    expect(request().disabled).toBe(false);
    expect(request().value).toBe(false);

    act(()=>request().onValueChange(true));
    screen.press('Show provider and privacy settings');
    await act(async()=>{permission().onValueChange(false);});
    expect(permission().value).toBe(false);
    screen.press('Close provider and privacy settings');
    expect(request().value).toBe(false);
    expect(request().disabled).toBe(true);
    expect(execute.mock.calls.filter(([action])=>action==='preview'||action==='run')).toEqual([]);
  } finally {screen.unmount();}
});
