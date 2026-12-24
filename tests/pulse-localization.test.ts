// @vitest-environment jsdom
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {act,createElement,Fragment} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,onTestFinished,vi} from 'vitest';
import {localeTags,systemMessage,translatorFor} from '../shared/i18n';
import {LanguageSync} from '../shared/i18n/sync';
import {AnalysisError} from '../src/components/AnalysisReview';
import {ManualTransactions} from '../src/components/ManualTransactions';
import {PublicShop} from '../src/components/PublicShop';
import {WebLanguageProvider} from '../src/i18n/web-language';
import {browserLanguagePorts} from '../src/i18n/web-language-ports';
import {analysisInputError} from '../worker/ai-input-error';

const require=createRequire(resolve('mobile/package.json'));
const React=require('react');
const renderer=require('react-test-renderer');
const permission=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Keyboard:{addListener:()=>({remove(){}})},NativeModules:{NativeReminders:{read:async()=>false,begin:async()=>'test',permitted:permission}},Platform:{OS:'android'},
  TurboModuleRegistry:{getEnforcing:()=>({executePulse:async(body:string)=>body==='{"version":1,"operation":"read"}'?JSON.stringify({version:1,operation:'read',settings:{userId:'ux-user',ledgerId:'ux-ledger',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[{provider:'openai',configurationRevision:'synthetic-revision',merchantSummary:true,transactionDetails:true}],memory:[]}}):body,execute:async()=>'{"configurations":[{"provider":"openai","revision":"synthetic-revision","model":"gpt-6-luna"}]}'})},
  Alert:{alert:(_t:string,_m:string,buttons:{text?:string;onPress?:()=>void}[])=>{buttons?.find(b=>b.text==='Allow')?.onPress?.();}},
  Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',Image:'Image',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v},
}));
const probePath='../mobile/qa/public-pulse.js';
const {createPublicProbe}=await import(probePath);
const {PublicShop:MobileShop}=await import('../mobile/src/features/budget/PublicShop');
const {ReminderSettings}=await import('../mobile/src/features/tools/ReminderSettings');
const language=await import('../mobile/src/i18n/mobile-language');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);

function web(){
  const host=document.createElement('div');
  const root=createRoot(host);
  const sync=new LanguageSync({...browserLanguagePorts(),deviceLanguage:'en',saveDevice:()=>{}});
  onTestFinished(()=>{act(()=>root.unmount());sync.dispose();});
  return {host,sync,render:(children:React.ReactNode)=>act(async()=>{
    root.render(createElement(WebLanguageProvider,{controller:sync,children}));
  })};
}

async function previewShop(host:HTMLElement){
  const input=host.querySelector<HTMLInputElement>('dialog input');
  const region=host.querySelector<HTMLSelectElement>('dialog select');
  if(!input||!region)throw Error('Missing public name or region');
  act(()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(input,'Page One');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    region.value='Canada';
    region.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await act(async()=>host.querySelector<HTMLButtonElement>('dialog .public-primary')?.click());
}

const locales=localeTags.map((locale,i)=>({
  locale,
  model:['OpenAI model','OpenAI 模型','OpenAI 模型','OpenAI モデル','Modèle OpenAI','Modelo de OpenAI'][i],
  budget:['Budget changed','预算已更改','預算已變更','予算が変更されました','Le budget a changé','El presupuesto cambió'][i],
  account:['This account is not available. Choose another account.','此账户无法使用，请选择其他账户。','此帳戶無法使用，請選擇其他帳戶。','この口座は利用できません。別の口座を選んでください。','Ce compte n’est pas disponible. Choisissez-en un autre.','Esta cuenta no está disponible. Elige otra.'][i],
}));

it.each(locales)('shows the verified shop model in $locale on both clients without sending a search',async({locale,model})=>{
  const {host,sync,render}=web();
  const send=vi.fn<(body:string)=>Promise<string>>(createPublicProbe({id:'comparison-reach'}));
  await render(createElement(PublicShop,{api:async(path,init)=>path==='/api/analysis'?{configurations:[{provider:'openai',revision:'synthetic-revision',model:'gpt-6-luna'}]}:path==='/api/analysis/pulse'&&JSON.parse(String(init?.body)).operation==='read'?{version:1,operation:'read',settings:{userId:'owner',ledgerId:'personal',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[{provider:'openai',configurationRevision:'synthetic-revision',merchantSummary:true,transactionDetails:true}],memory:[]}}:JSON.parse(await send(String(init?.body)))}));
  await act(async()=>host.querySelector<HTMLButtonElement>('.public-toggle')?.click());
  await previewShop(host);
  act(()=>sync.select(locale));

  const lang=vi.spyOn(language,'useMobileLanguage').mockReturnValue({language:'en',status:'idle',t:translatorFor('mobile','en')});
  onTestFinished(()=>{lang.mockRestore();});
  const shop=()=>React.createElement(MobileShop,{dark:true,send});
  let tree:ReturnType<typeof renderer.create>;
  await renderer.act(async()=>{tree=renderer.create(shop());});
  onTestFinished(()=>renderer.act(()=>tree.unmount()));
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  const press=async(label:string)=>renderer.act(async()=>control(label).props.onPress());
  await press('Look up a shop');
  renderer.act(()=>control('Public shop name').props.onChangeText('Page One'));
  await press('Choose a region');
  await press('Canada');
  await press('Review search');
  lang.mockReturnValue({language:locale,status:'idle',t:translatorFor('mobile',locale)});
  renderer.act(()=>tree.update(shop()));
  const heading=model+' · gpt-6-luna';
  expect(send.mock.calls.map(([body])=>JSON.parse(String(body)).operation)).toEqual(['preview','preview']);
  expect(host.querySelector('dialog .public-finding strong')?.textContent).toBe(heading);
  expect(tree.root.findAllByType('Text').map((n:{children:string[]})=>n.children.join(''))).toContain(heading);
});

it.each(locales)('localizes stale budgets and missing accounts in $locale without a write',async({locale,budget,account})=>{
  const {host,sync,render}=web();
  const error=analysisInputError('Budget changed. Review the plan again.');
  const writes:string[]=[];
  const bank={id:'a',name:'Chequing',institution:'Bank',currency:'CAD'};
  const show=(accounts:typeof bank[])=>render(createElement(Fragment,null,
    createElement(AnalysisError,{message:error.message}),
    createElement(ManualTransactions,{accounts,onChanged:async()=>{},activity:false,api:async(path,init)=>{
      if(init?.body)writes.push(path);
      return JSON.parse('{"categories":[]}');
    }}),
  ));
  await show([bank]);
  await act(async()=>host.querySelector<HTMLButtonElement>('.section-heading button')?.click());
  await show([]);
  await act(async()=>{host.querySelector('form')?.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
  act(()=>sync.select(locale));
  expect(writes).toEqual([]);
  expect(host.querySelector('[role=status]')?.textContent).toBe(account);
  const message=host.querySelector('[role=alert]')?.textContent;
  expect(message).toContain(budget);
  expect(systemMessage(translatorFor('mobile',locale),error.message)).toBe(message);
});

it('distinguishes notification denial from a failed phone check in French',async()=>{
  const lang=vi.spyOn(language,'useMobileLanguage').mockReturnValue({language:'fr',status:'idle',t:translatorFor('mobile','fr')});
  onTestFinished(()=>{lang.mockRestore();});
  const profile={remindersDisabled:false};
  const editor={snapshot:()=>({profile}),busy:false};
  const identity={userId:'synthetic',ledgerId:'test'};
  permission.mockResolvedValueOnce(false).mockRejectedValueOnce(Error('offline'));
  let tree:ReturnType<typeof renderer.create>;
  await renderer.act(async()=>{
    tree=renderer.create(React.createElement(ReminderSettings,{dark:false,identity,editor,requesting:{current:false}}));
  });
  onTestFinished(()=>renderer.act(()=>tree.unmount()));
  const press=async(label:string)=>renderer.act(async()=>tree.root.findByProps({accessibilityLabel:label}).props.onPress());
  const notice=()=>tree.root.findByProps({accessibilityLiveRegion:'polite'}).children.join('');
  const settings=()=>tree.root.findAllByProps({accessibilityLabel:'Ouvrir les paramètres Android'});
  await press('Rappel privé');
  await press('Me le rappeler sur ce téléphone');
  expect(notice()).toContain('Autorisez les notifications');
  expect(settings()).toHaveLength(1);
  await press('Me le rappeler sur ce téléphone');
  expect(notice()).toContain('Réglage de ce téléphone non confirmé');
  expect(settings()).toHaveLength(0);
});
