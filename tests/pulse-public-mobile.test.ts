import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const openURL=vi.hoisted(()=>vi.fn(async()=>{}));
const keyboard=vi.hoisted(()=>({metrics:vi.fn(),addListener:vi.fn((_event:string,_listener:(payload?:unknown)=>void)=>({remove:vi.fn()}))}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Linking:{openURL},Keyboard:keyboard,Dimensions:{get:()=>({height:768})},
  NativeModules:{},Platform:{OS:'android'},Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',Image:'Image',Modal:'Modal',
  ScrollView:'ScrollView',KeyboardAvoidingView:'KeyboardAvoidingView',RefreshControl:'RefreshControl',StyleSheet:{create:(v:unknown)=>v},
  TurboModuleRegistry:{getEnforcing:()=>({executePulse:async(body:string)=>JSON.stringify({version:1,operation:'read',settings:{userId:'ux-user',ledgerId:'ux-ledger',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[{provider:'openai',configurationRevision:'synthetic-revision',merchantSummary:true,transactionDetails:true}],memory:[]}}),execute:async()=>'{"configurations":[{"provider":"openai","revision":"synthetic-revision","model":"gpt-6-luna"}]}'})},
  Alert:{alert:(_t:string,_m:string,buttons:{text?:string;onPress?:()=>void}[])=>{buttons?.find(b=>b.text==='Allow')?.onPress?.();}},
}));
const {PublicShop}=await import('../mobile/src/features/budget/PublicShop');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

it('opens the shop form in its own sheet, not inline, and exposes one full-height consent action',async()=>{
  const send=vi.fn();
  let tree:ReturnType<typeof create>;
  await act(async()=>{
    tree=create(React.createElement(PublicShop,{dark:false,send}));
  });
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
    act(()=>control('Look up a shop').props.onPress());
    // The form lives in a sheet (Modal) now; the host screen no longer grows an
    // inline accordion under the trigger, so there is nothing to scroll-reveal.
    expect(tree.root.findByType('Modal').props.visible).toBe(true);
    expect(control('Look up a shop').props.accessibilityState.expanded).toBeUndefined();
    act(()=>control('Public shop name').props.onFocus());
    act(()=>control('Current offers').props.onPress());
    const toggle=control('Show offers this time');
    expect(toggle.props.style.minHeight).toBeGreaterThanOrEqual(48);
    expect(toggle.props.accessibilityState.checked).toBe(false);
    act(()=>toggle.props.onPress());
    expect(control('Show offers this time').props.accessibilityState.checked).toBe(true);
    expect(send).not.toHaveBeenCalled();
  }finally{act(()=>tree.unmount());}
});
it('Task 39 wraps a long source at a domain boundary without changing its name or link',async()=>{
  const probePath='../mobile/qa/public-pulse.js';
  const {createPublicProbe}=await import(probePath);
  const send=vi.fn(createPublicProbe({id:'comparison-reach'}));
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(React.createElement(PublicShop,{dark:true,send,owner:{userId:'ux-user',ledgerId:'ux-ledger'}}));});
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  const press=async(label:string)=>act(async()=>control(label).props.onPress());
  try{
    await press('Look up a shop');
    act(()=>control('Public shop name').props.onChangeText('Page One'));
    await press('Choose a region');
    await press('Canada');
    expect(send).not.toHaveBeenCalled();
    await press('Review search');
    await press('Search once');
    const host='pageone.example.org';
    const link=control(host);
    expect(link.props.accessibilityRole).toBe('link');
    const text=link.findByType('Text').children.join('');
    expect(text.replaceAll('\u200b','')).toBe(host);
    expect(text).toContain('pageone.\u200bexample.org');
    await press(host);
    expect(openURL).toHaveBeenCalledWith('https://pageone.example.org/books');
    expect(send).toHaveBeenCalledTimes(2);
  }finally{act(()=>tree.unmount());}
});
