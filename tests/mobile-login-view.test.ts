import {createRequire} from 'node:module';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const nativeFocus=vi.hoisted(()=>vi.fn());
const animationTrace=vi.hoisted(()=>({durations:[] as number[],delays:[] as number[]}));
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Platform:{OS:'android'},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:any)=>node?.tag??null,Image:'Image',Text:'Text',View:'View',Pressable:'Pressable',Modal:'Modal',ScrollView:'ScrollView',useColorScheme:()=> 'light',useWindowDimensions:()=>({width:412,height:915,fontScale:1}),StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:52,bottom:24,left:0,right:0})}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({Canvas:'Canvas',Path:'Path'}));
vi.mock('@/components/ui/button',()=>({Button:'Pressable'}));
vi.mock('@/components/ui/text',()=>({NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Platform:{OS:'android'},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:any)=>node?.tag??null,Text:'Text'}));
vi.mock('@/components/threads/ThreadField',()=>({ThreadField:'ThreadField'}));
vi.mock('@/features/auth/authModel',async()=>await import('../mobile/src/features/auth/authModel'));
vi.mock('@/features/auth/presentationPolicy',()=>({LOGIN_ACTION_COLORS:{background:'#174B37',foreground:'#F4F0E6'}}));
vi.mock('../mobile/node_modules/react-native-reanimated/lib/module/index.js',()=>({default:{View:'Animated.View'},Easing:{bezier:()=> 'canonical-easing'},useSharedValue:(value:unknown)=>({value}),useAnimatedStyle:(style:()=>unknown)=>style(),withTiming:(value:unknown,config:{duration:number})=>{animationTrace.durations.push(config.duration);return value;},withDelay:(delay:number,value:unknown)=>{animationTrace.delays.push(delay);return value;},cancelAnimation:()=>{}}));
vi.mock('../mobile/src/components/threads/ThreadField',()=>({ThreadField:'ThreadField'}));
vi.mock('../mobile/src/components/threads/LoginIcon',()=>({LoginIcon:'LoginIcon'}));
const modulePath='../mobile/src/screens/LoginScreen';
const {LoginScreen}=await import(modulePath);
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const session={state:'signed_out',expiresAt:null,pendingDestination:null,reason:null,pendingRevocations:0,environment:'synthetic'};
const defaults={session,display:{appearanceMode:'System',reducedMotion:false,filter:'All'},active:true,onSignIn:async()=>{},onAppearance:async()=>{},onAbout:()=>{}};
beforeEach(()=>{animationTrace.durations.length=0;animationTrace.delays.length=0;});
const render=(extra={})=>{let tree:any;act(()=>{tree=create(React.createElement(LoginScreen,{...defaults,...extra}));});return tree;};
const control=(tree:any,label:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel===label)[0];
describe('canonical native login without auth behavior changes',()=>{
 it('returns focus to login options after dismissal but not after About navigation',()=>{
  vi.useFakeTimers();nativeFocus.mockClear();let tree:any;
  act(()=>{tree=create(React.createElement(LoginScreen,defaults),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Login options'?88:17})});});
  act(()=>control(tree,'Login options').props.onPress());act(()=>control(tree,'Dismiss login options').props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(88);
  nativeFocus.mockClear();act(()=>control(tree,'Login options').props.onPress());act(()=>control(tree,'About').props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).not.toHaveBeenCalled();act(()=>tree.unmount());vi.useRealTimers();
 });
 it('closes login options when tapping outside',()=>{const tree=render();act(()=>control(tree,'Login options').props.onPress());act(()=>control(tree,'Dismiss login options').props.onPress());expect(tree.root.findAll((n:any)=>n.type==='Modal')[0].props.visible).toBe(false);});
 it('does not clip the 48dp options target inside a shorter header row',()=>{const tree=render();const options=control(tree,'Login options');expect(options.parent.props.style[0].minHeight).toBeGreaterThanOrEqual(48);expect(options.props.style({pressed:false})[0].minWidth).toBeGreaterThanOrEqual(48);expect(options.props.style({pressed:false})[0].minHeight).toBeGreaterThanOrEqual(48);});
 it('keeps the wordmark and sign-in guidance with an unchecked session choice',()=>{
  const tree=render();
  const json=JSON.stringify(tree.toJSON());
  for(const text of ['Border Ledger','See the flow.','Keep the perspective.','Continue in your verified browser.'])expect(json).toContain(text);
  expect(json).not.toContain('Bank passwords never enter Border Ledger.');
  for(const text of ['Personal finance, composed.','Welcome back','Passkey ready'])expect(json).not.toContain(text);
  expect(control(tree,'Stay signed in for up to 30 days').props.accessibilityState.checked).toBe(false);
 });
 it('passes only the chosen stay flag and keeps busy sign-in disabled',async()=>{const sign=vi.fn(async()=>{});const tree=render({onSignIn:sign});await act(async()=>control(tree,'Sign in securely').props.onPress());expect(sign).toHaveBeenLastCalledWith(false);act(()=>control(tree,'Stay signed in for up to 30 days').props.onPress());await act(async()=>control(tree,'Sign in securely').props.onPress());expect(sign).toHaveBeenLastCalledWith(true);act(()=>tree.update(React.createElement(LoginScreen,{...defaults,session:{...session,state:'signing_in'}})));expect(control(tree,'Sign in securely').props.disabled).toBe(true);});
 it('retains native-only accessible options with selected appearance and About',async()=>{const appearance=vi.fn(async()=>{}),about=vi.fn();const tree=render({onAppearance:appearance,onAbout:about});act(()=>control(tree,'Login options').props.onPress());expect(tree.root.findAll((n:any)=>n.type==='Modal')[0].props.visible).toBe(true);const radio=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityRole==='radio');expect(radio).toHaveLength(3);expect(radio[0].props.accessibilityState.checked).toBe(true);expect(radio[2].props.accessibilityState.checked).toBe(false);await act(async()=>radio[2].props.onPress());expect(appearance).toHaveBeenCalledWith('Dark');act(()=>control(tree,'Login options').props.onPress());act(()=>control(tree,'About').props.onPress());expect(about).toHaveBeenCalledOnce();});
 it.each(['System','Light','Dark'])('marks %s with a visible check and matching radio state',appearanceMode=>{
  const tree=render({display:{...defaults.display,appearanceMode}});
  act(()=>control(tree,'Login options').props.onPress());
  for(const mode of ['System','Light','Dark']){
    const radio=control(tree,'Appearance: '+mode);
    expect(radio.props.accessibilityState.checked).toBe(mode===appearanceMode);
    const text=radio.findAllByType('Text').map((item:any)=>item.children.join('')).join('');
    expect(text.includes('✓')).toBe(mode===appearanceMode);
  }
  act(()=>tree.unmount());
 });
 it('preserves the staggered entrance for the wordmark, hero and sign-in card',()=>{const tree=render();expect(animationTrace.durations).toEqual([120,120,180,180,200,200,200]);expect(animationTrace.delays).toEqual([10,10,20,20,20]);const entrances=tree.root.findAll((n:any)=>n.type==='Animated.View');expect(entrances).toHaveLength(3);expect(entrances[0].props.style[1]).toEqual({opacity:0,transform:[{translateY:-8}]});expect(entrances[1].props.style[1]).toEqual({opacity:0,transform:[{translateY:16}]});expect(entrances[2].props.style[1]).toEqual({opacity:0,transform:[{translateY:24},{scale:.985}]});});
 it('skips entrance animations and menu motion under reduced motion',()=>{const tree=render({display:{...defaults.display,appearanceMode:'Dark',reducedMotion:true}});expect(animationTrace.durations).toEqual([]);expect(animationTrace.delays).toEqual([]);expect(tree.root.findAll((n:any)=>n.type==='Modal')[0].props.animationType).toBe('none');expect(tree.root.findAll((n:any)=>n.type==='ThreadField')[0].props.reducedMotion).toBe(true);});
 it('keeps truthful session feedback live rather than hiding it for artwork',()=>{const tree=render({session:{...session,reason:'Offline',pendingRevocations:1}});expect(JSON.stringify(tree.toJSON())).toContain('Signed out locally.');expect(tree.root.findAll((n:any)=>n.props.accessibilityLiveRegion==='polite').length).toBeGreaterThan(0);});
});
