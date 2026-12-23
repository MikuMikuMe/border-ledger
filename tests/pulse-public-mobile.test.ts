import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const openURL=vi.hoisted(()=>vi.fn(async()=>{}));
const keyboard=vi.hoisted(()=>({metrics:vi.fn(),addListener:vi.fn((_event:string,_listener:(payload?:unknown)=>void)=>({remove:vi.fn()}))}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Linking:{openURL},Keyboard:keyboard,Dimensions:{get:()=>({height:768})},
  NativeModules:{},Platform:{OS:'android'},Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',
  ScrollView:'ScrollView',KeyboardAvoidingView:'KeyboardAvoidingView',RefreshControl:'RefreshControl',StyleSheet:{create:(v:unknown)=>v},
  TurboModuleRegistry:{getEnforcing:()=>({executePulse:async(body:string)=>JSON.stringify({version:1,operation:'read',settings:{userId:'ux-user',ledgerId:'ux-ledger',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing:[{provider:'openai',configurationRevision:'synthetic-revision',merchantSummary:true,transactionDetails:true}],memory:[]}}),execute:async()=>'{}'})},
  Alert:{alert:(_t:string,_m:string,buttons:{text?:string;onPress?:()=>void}[])=>{buttons?.find(b=>b.text==='Allow')?.onPress?.();}},
}));
const {PublicShop}=await import('../mobile/src/features/budget/PublicShop');
const {RouteRefreshFrame}=await import('../mobile/src/components/ui/RouteRefresh');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;

it('reveals the focused name in the owning route and exposes one full-height consent action',async()=>{
  const scrollTo=vi.fn(),send=vi.fn();
  const content={};
  const scroll={scrollTo,getInnerViewRef:()=>content};
  const input={isFocused:()=>true,measureLayout:(target:object,done:(x:number,y:number)=>void)=>{
    expect(target).toBe(content);
    done(8,680);
  }};
  let tree:ReturnType<typeof create>;
  await act(async()=>{
    tree=create(React.createElement(RouteRefreshFrame,{dark:false,header:()=>null,scrollRef:React.createRef()},
      React.createElement(PublicShop,{dark:false,send})),{
      createNodeMock:({type}:{type:string})=>type==='ScrollView'?scroll:input,
    });
  });
  const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
    act(()=>control('Look up a shop').props.onPress());
    expect(scrollTo).not.toHaveBeenCalled();
    act(()=>control('Public shop name').props.onFocus());
    expect(scrollTo).toHaveBeenCalledWith({y:664,animated:false});
    const event=(name:string)=>keyboard.addListener.mock.calls.find(args=>args[0]===name)![1];
    const panel=()=>tree.root.findAllByType('View').find((node:{props:{onLayout?:unknown}})=>node.props.onLayout);
    expect(panel()?.props.style.paddingBottom).toBe(768);
    scrollTo.mockClear();
    act(()=>panel().props.onLayout());
    expect(scrollTo).toHaveBeenCalledOnce();
    const show=event('keyboardDidShow');
    expect(show).toBeTypeOf('function');
    act(()=>show({endCoordinates:{height:332}}));
    expect(panel().props.style.paddingBottom).toBe(332);
    scrollTo.mockClear();
    act(()=>panel().props.onLayout());
    expect(scrollTo).toHaveBeenCalledOnce();
    act(()=>event('keyboardDidHide')());
    expect(panel().props.style.paddingBottom).toBe(0);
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
