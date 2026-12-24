import {createRequire} from 'node:module';
import {act as webAct,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import type {LedgerApi} from '../src/domain/api';
import {PulsePreferences} from '../src/components/PulsePreferences';
import {describe,expect,it,onTestFinished,vi} from 'vitest';
import {usePulseFixture,provider,remember,sharing} from './helpers/pulse-preferences';
import {localeTags,translatorFor} from '../shared/i18n';
import {settingsCopy} from '../shared/i18n/pulse-settings';
import {SettingsEditor} from '../shared/pulse-settings-editor';
import {webPulsePreferences} from '../src/pulse-preferences';
import {ToolsController} from '../mobile/src/features/tools/ToolsController';
import {fixture} from '../mobile/src/dev/toolsFixtures';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const local=vi.hoisted(()=>({read:vi.fn().mockResolvedValue(false),begin:vi.fn(),request:vi.fn(),permitted:vi.fn(),activate:vi.fn(),stop:vi.fn()}));
const screen=vi.hoisted(()=>({width:360,fontScale:1}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  useWindowDimensions:()=>screen,NativeModules:{NativeReminders:local},Platform:{OS:'android',Version:36},
  PermissionsAndroid:{PERMISSIONS:{POST_NOTIFICATIONS:'android.permission.POST_NOTIFICATIONS'},RESULTS:{GRANTED:'granted'},request:local.request},
  AppState:{addEventListener:()=>({remove(){}})},Text:'Text',Image:'Image',Switch:'Switch',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',
  Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',RefreshControl:'RefreshControl',
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v},
}));
const modulePath='../mobile/src/features/tools/SettingsView';
const {SettingsView}=await import(modulePath);
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const db=usePulseFixture();
const owner={userId:'owner',ledgerId:'personal'};

async function chooseQuickLookOnWeb(){
  const {JSDOM}=createRequire(import.meta.url)('jsdom');
  const {window}=new JSDOM('<div id="root"></div>');
  vi.stubGlobal('window',window);
  vi.stubGlobal('document',window.document);
  const root=createRoot(document.getElementById('root')!);
  const requests:Promise<unknown>[]=[];
  const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
    if(path==='/api/analysis')return {configurations:[]} as T;
    expect(path).toBe('/api/analysis/pulse');
    const reply=db.request('web',JSON.parse(String(init?.body))).then(response=>response.json());
    requests.push(reply);
    return reply as Promise<T>;
  };
  async function flush(){
    while(requests.length)await webAct(async()=>{await Promise.all(requests.splice(0));});
  }
  try{
    await webAct(async()=>root.render(createElement(PulsePreferences,{api,identity:owner,onAnalysis:vi.fn()})));
    await flush();
    await webAct(async()=>document.querySelector<HTMLElement>('.preference-row')!.click());
    const option=[...document.querySelectorAll('label')].find(label=>label.textContent==='Quick look');
    expect(option).toBeDefined();
    await webAct(async()=>option!.click());
    await flush();
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Saved');
    expect(option!.querySelector('input')?.checked).toBe(true);
  }finally{
    await webAct(async()=>root.unmount());
    window.close();
    vi.unstubAllGlobals();
  }
}

async function mount(){
  const controller=new ToolsController(fixture().ports);
  await controller.start();
  let client='owner',failed=false;
  const operations:string[]=[];
  let online:((value:boolean)=>void)|undefined;
  const onOnline=(callback:(value:boolean)=>void)=>{online=callback;return {remove(){online=undefined;}};};
  const requests:Promise<string>[]=[];
  async function flush(){
    while(requests.length)await act(async()=>{await Promise.allSettled(requests.splice(0));});
  }
  const analysis={
    async execute(){
      return JSON.stringify({configurations:[{provider:'openai',model:'test',revision:provider.configurationRevision,sharingConfirmed:true}],
        detailedTransactions:true,preferences:{merchantSummary:true,transactionDetails:true}});
    },
    executePulse(body:string){
      const pending=send(body);
      requests.push(pending);
      return pending;
    },
  };
  async function send(body:string){
      const payload=JSON.parse(body);
      operations.push(payload.operation);
      if(failed&&payload.operation==='edit') throw Error('failed save');
      const reply=await db.request(client,payload);
      if(!reply.ok) throw Error('rejected');
      return reply.text();
  }
  const render=(identity:typeof owner)=>React.createElement(SettingsView,{controller,dark:true,identity,analysis,onOnline,operationId:()=> 'test'});
  let tree:any;
  await act(async()=>{tree=create(render(owner));});
  await flush();
  onTestFinished(async()=>{await act(async()=>tree.unmount());controller.dispose();});
  const find=(label:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&
    (n.props.accessibilityLabel===label||n.props.accessibilityLabel?.startsWith(label+' · ')))[0];
  const press=async(label:string)=>{
    await act(async()=>{expect(find(label),label).toBeTruthy();find(label).props.onPress();});
    await flush();
  };
  const checked=(label:string)=>find(label)?.props.accessibilityState.checked;
  const text=()=>tree.root.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ');
  const toggle=async(label:string,value:boolean)=>{
    await act(async()=>tree.root.findByProps({accessibilityLabel:label}).props.onValueChange(value));
    await flush();
  };
  const row=(label:string)=>tree.root.findByProps({accessibilityLabel:label}).props;
  return {press,checked,text,toggle,row,operations,find,async reconnect(){
    await act(async()=>{online?.(false);online?.(true);});
    await flush();
  },fail(){failed=true;},async switchOwner(){
    const second=await (await db.request('second',{version:1,operation:'read'})).json();
    const identity:typeof owner=second.settings;
    client=identity.userId;
    await act(async()=>tree.update(render(identity)));
    await flush();
  }};
}

describe('Settings radio labels',()=>{
  const languagePath='../mobile/src/i18n/mobile-language';
  it.each(localeTags.flatMap(locale=>[1,2].map(fontScale=>({locale,fontScale}))))('allows full labels in $locale at scale $fontScale',async({locale,fontScale})=>{
    screen.fontScale=fontScale;
    onTestFinished(()=>{screen.fontScale=1;});
    const language=await import(languagePath);
    const t=translatorFor('mobile',locale);
    vi.spyOn(language,'useMobileLanguage').mockReturnValue({language:locale,status:'idle',t});
    const view=await mount();
    const {text}=settingsCopy(locale);
    const visible=(name:string,expected:string)=>{
      const button=view.find(name);
      const label=button.findByType('Text');
      expect(label.children.join('').replaceAll('\u00a0',' ')).toBe(expected);
      expect(label.props.numberOfLines).toBeUndefined();
      const cell=button.parent.parent.props.style;
      expect(cell.flexGrow).toBe(1);
      expect(cell.flexBasis).toBeGreaterThanOrEqual(132*fontScale);
      expect(cell.maxWidth).toBe('100%');
    };
    await view.press(text('defaultScreen'));
    visible(text('chart'),text('chart'));
    visible(text('quick_look'),text('quick_look'));
    const index=localeTags.indexOf(locale);
    await view.press(['Private reminder','私密提醒','私人提醒','プライベートな通知','Rappel privé','Recordatorio privado'][index]!);
    const phone=view.find(['Remind me on this phone','在此手机上提醒我','在這部手機上提醒我','この端末で通知する',
      'Me le rappeler sur ce téléphone','Avisarme en este teléfono'][index]!);
    expect(view.text()).toContain('72');
    expect(phone.props.accessibilityRole).toBe('checkbox');
    expect(phone.props.style.minHeight).toBeGreaterThanOrEqual(48);
    expect(phone.findByType('Text').props.numberOfLines).toBeUndefined();
    const words=view.find(text('quick_look')).findByType('Text').children.join('');
    expect(words).not.toContain(' ');
    for(const filter of [t('All'),t('Needs review'),t('Provisional')])visible(t('Device filter: {value1}',{value1:filter}),filter);
    await view.press(t('Appearance'));
    for(const mode of [t('System'),t('Light'),t('Dark')])visible(t('Appearance: {value1}',{value1:mode}),mode);
    await view.press(t('Currency and dates'));
    for(const day of [t('Sunday'),t('Monday')])visible(t('Week starts: {value1}',{value1:day}),day);
    await view.press(t('Choose currency'));
    const currency=view.find(t('Currency: {value1}',{value1:'JPY'}));
    expect(currency.findByType('Text').children.join('')).toEqual('JPY');
    expect(currency.findByType('Text').props.numberOfLines).toBeUndefined();
  });
});

describe('Pulse settings happy',()=>{
  it('restores Quick look from web and resets Chart for this owner',async()=>{
    await chooseQuickLookOnWeb();
    const {web}=db.clients();
    const view=await mount();
    expect(view.row('Default screen').accessibilityValue).toEqual({text:'Quick look'});
    await view.press('Default screen');
    expect(view.checked('Quick look')).toBe(true);
    await view.press('Chart');
    expect(view.checked('Chart')).toBe(true);
    expect(await web.read()).toMatchObject({defaultScreen:'chart',remindersDisabled:true});
  });
  it('switches purchase puzzles off and on, and keeps one saved choice',async()=>{
    const {web}=db.clients();
    const view=await mount();
    const modes=async()=>(await web.read()).memory.map(item=>item.value);
    expect(view.row('Purchase puzzles').value).toBe(true);
    await view.toggle('Purchase puzzles',false);
    expect(view.row('Purchase puzzles').value).toBe(false);
    expect(await modes()).toEqual([{type:'discoveries',mode:'off'}]);
    await view.toggle('Purchase puzzles',true);
    expect(view.row('Purchase puzzles').value).toBe(true);
    expect(await modes()).toEqual([{type:'discoveries',mode:'question'}]);
  });
  it('switches the one consent on after saying once what it means, and off at once',async()=>{
    await db.install();
    const view=await mount();
    await view.press('AI and privacy');
    expect(view.row('OpenAI').value).toBe(false);
    expect(view.text()).not.toMatch(/Merchant summaries|Transaction details|Review each request/);
    await view.toggle('OpenAI',true);
    expect(view.text()).toMatch(/OpenAI answers.*amounts, dates, shops.*charge.*Settings/);
    await view.press('Cancel');
    expect([view.operations,view.row('OpenAI').value]).toEqual([['read','preview'],false]);
    await view.toggle('OpenAI',true);
    await view.press('Allow');
    expect(view.row('OpenAI').value).toBe(true);
    expect((await db.clients().web.read()).sharing).toEqual([{...sharing,merchantSummary:true,transactionDetails:true}]);
    await view.toggle('OpenAI',false);
    expect(view.row('OpenAI').value).toBe(false);
    expect((await db.clients().web.read()).sharing).toEqual([{...sharing,merchantSummary:false,transactionDetails:false}]);
  });
  it('shows half of an older choice as off',async()=>{
    await db.install();
    const {web}=db.clients();
    await web.read();
    await (await web.review({sharing})).approve();
    const view=await mount();
    await view.press('AI and privacy');
    expect(view.row('OpenAI').value).toBe(false);
  });
  it('explains edits pauses and forgets memory before reconnect',async()=>{
    const {web,android,connect}=db.clients();
    await web.read();
    await (await web.review({remember:remember.remember})).approve();
    await android.read();
    connect(false);
    const view=await mount();
    await view.press('AI and privacy');
    await view.press('Why this?');
    expect(view.text()).toContain('Last used');
    expect(view.text()).toContain('Expires');
    await view.press('Edit');
    await view.press('Monthly summaries');
    await view.press('Save preference');
    expect((await web.read()).memory[0].value).toEqual({type:'summary',frequency:'monthly'});
    await view.press('Resume learning');
    await view.press('Pause learning');
    await view.press('Forget');
    await view.press('Confirm removal');
    connect(true);
    expect(await android.read()).toMatchObject({memory:[],learningPaused:true,remindersDisabled:true});
  });
});
describe('Pulse settings failure',()=>{
  it('keeps failed writes unconfirmed and permits a fresh read',async()=>{
    const view=await mount();
    view.fail();
    await view.press('Default screen');
    await view.press('Quick look');
    expect(view.text()).toContain('Couldn’t confirm');
    expect(view.text()).not.toContain('Saved');
    await view.press('Retry');
    expect(view.checked('Chart')).toBe(true);
    expect(view.operations).toEqual(['read','preview','edit','read']);
  });
  it('rejects a credential replaced between review and save',async()=>{
    await db.install();
    const view=await mount();
    await view.press('AI and privacy');
    await view.toggle('OpenAI',true);
    await db.db.prepare("UPDATE ai_credentials SET ciphertext='replacement'").run();
    await view.press('Allow');
    expect(view.text()).toContain('Couldn’t confirm');
    expect((await db.clients().web.read()).sharing).toEqual([]);
  });
  it('removes a memory forgotten on another device after reconnect',async()=>{
    const {web}=db.clients();
    await web.read();
    await (await web.review({remember:remember.remember})).approve();
    const view=await mount();
    await view.press('AI and privacy');
    expect(view.text()).toContain('Weekly summaries');
    await (await web.review({clearAll:true})).approve();
    await view.reconnect();
    expect(view.text()).not.toContain('Weekly summaries');
    expect(view.text()).toContain('No saved preferences yet.');
  });
  it('keeps the newest read after a delayed reply',async()=>{
    const current=await db.clients().web.read();
    let release!:(value:unknown)=>void;
    const delayed=new Promise<unknown>(resolve=>{release=resolve;});
    let reads=0;
    const editor=new SettingsEditor(owner,()=>webPulsePreferences(async()=>{
      if(++reads===1)return delayed;
      return {version:1,operation:'read',settings:current};
    }),async()=>({configurations:[]}));
    const close=editor.subscribe(()=>{});
    await editor.reload();
    release({version:1,operation:'read',settings:current});
    await new Promise(resolve=>setImmediate(resolve));
    expect(editor.snapshot().profile).toEqual(current);
    close();
  });
  it('retires memory and approvals on an owner change',async()=>{
    const {web}=db.clients();
    await web.read();
    await (await web.review({remember:remember.remember})).approve();
    const view=await mount();
    await view.press('AI and privacy');
    expect(view.text()).toContain('Weekly summaries');
    await view.press('Clear all');
    await view.switchOwner();
    await view.press('Default screen');
    expect(view.text()).not.toContain('Weekly summaries');
    expect(view.text()).not.toContain('Confirm removal');
    expect(view.checked('Chart')).toBe(true);
    expect((await web.read()).memory).toHaveLength(1);
  });
});

async function openReminder(){
  vi.clearAllMocks();
  let active=false;
  local.read.mockImplementation(async(_user,_ledger,disabled)=>{if(disabled)active=false;return active;});
  local.begin.mockResolvedValue('permission-token');
  local.request.mockResolvedValue('granted');
  local.permitted.mockResolvedValue(true);
  local.activate.mockImplementation(async()=>active=true);
  local.stop.mockImplementation(async()=>{active=false;});
  const view=await mount();
  await view.press('Private reminder');
  return view;
}

describe('private reminder happy',()=>{
  it('opts in on this phone separately and disables across devices',async()=>{
    const view=await openReminder();
    const web=db.clients().web;
    expect(view.text()).toContain('72 hours');
    expect(view.checked('Remind me on this phone')).toBe(false);
    await view.press('Remind me on this phone');
    expect(local.begin).toHaveBeenCalledWith('owner','personal');
    expect(local.request.mock.calls).toEqual([['android.permission.POST_NOTIFICATIONS']]);
    expect(local.activate).toHaveBeenCalledWith('permission-token');
    expect(view.checked('Remind me on this phone')).toBe(true);
    expect((await web.read()).remindersDisabled).toBe(false);
    await view.press('Remind me on this phone');
    expect(view.checked('Remind me on this phone')).toBe(false);
    expect((await web.read()).remindersDisabled).toBe(false);
    await view.press('Turn off on all devices');
    expect(local.stop).toHaveBeenCalledWith('owner','personal');
    expect((await web.read()).remindersDisabled).toBe(true);
    expect(view.checked('Remind me on this phone')).toBe(false);
  });
  it('never enables another phone from a synced setting',async()=>{
    const web=db.clients().web;
    await web.read();
    await (await web.review({remindersDisabled:false})).approve();
    const view=await openReminder();
    expect(view.checked('Remind me on this phone')).toBe(false);
    expect(view.find('Turn off on all devices')).toBeTruthy();
    expect(local.activate).not.toHaveBeenCalled();
  });
});

describe('private reminder failure',()=>{
  it('keeps notification denial separate from consent',async()=>{
    const view=await openReminder();
    local.request.mockResolvedValueOnce('denied');
    await view.press('Remind me on this phone');
    expect(view.find('Open Android settings')).toBeTruthy();
    expect(view.checked('Remind me on this phone')).toBe(false);
    expect(view.operations).toEqual(['read']);
    expect(local.activate).not.toHaveBeenCalled();
  });
  it('leaves this phone off on a failed preference save',async()=>{
    const view=await openReminder();
    view.fail();
    await view.press('Remind me on this phone');
    expect(view.checked('Remind me on this phone')).toBe(false);
    expect(local.activate).not.toHaveBeenCalled();
    expect((await db.clients().web.read()).remindersDisabled).toBe(true);
  });
  it('honors remote disable with settings collapsed on reconnect',async()=>{
    const view=await openReminder();
    await view.press('Remind me on this phone');
    await view.press('Private reminder');
    const web=db.clients().web;
    await web.read();
    await (await web.review({remindersDisabled:true})).approve();
    local.read.mockClear();
    await view.reconnect();
    expect(local.read).toHaveBeenCalledWith('owner','personal',true);
    await view.press('Private reminder');
    expect(view.checked('Remind me on this phone')).toBe(false);
    expect(view.find('Turn off on all devices')).toBeUndefined();
  });
  it('discards permission results after switching accounts',async()=>{
    const view=await openReminder();
    let release!:(value:string)=>void;
    local.request.mockReturnValueOnce(new Promise<string>(resolve=>{release=resolve;}));
    await view.press('Remind me on this phone');
    await view.switchOwner();
    await act(async()=>{release('granted');});
    expect(local.activate).not.toHaveBeenCalled();
    expect(view.operations).toEqual(['read','read']);
    expect((await db.clients().web.read()).remindersDisabled).toBe(true);
  });
});
