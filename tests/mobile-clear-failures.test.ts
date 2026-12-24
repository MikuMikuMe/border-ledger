import {createRequire} from 'node:module';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView'}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  useWindowDimensions:()=>({width:360,fontScale:1}),Keyboard:{isVisible:()=>false,dismiss:()=>{}},Alert:{alert:()=>{}},
  BackHandler:{addEventListener:()=>({remove(){}})},
  StatusBar:{currentHeight:0},Image:'Image',FlatList:({data,renderItem,initialNumToRender,...props}:any)=>React.createElement('FlatList',{...props,data,initialNumToRender},data.slice(0,initialNumToRender).map((item:any)=>renderItem({item}))),
  NativeModules:{NativeReceiptScanner:{scan:async()=>null}},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const native=vi.hoisted(()=>({
  matchesCalls:0,
  matchesImpl:vi.fn(async(_offset?:number)=>{native.matchesCalls++;void _offset;return JSON.stringify({matches:[]});}),
  changedListeners:new Set<(value:unknown)=>void>(),
  operations:[] as unknown[],
}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{
  readCategories:async()=>JSON.stringify({categories:[{name:'Food',archived:false}]}),
  readManualMatches:async(_offset:number)=>native.matchesImpl(_offset),
  startManualWrite:vi.fn(async()=>({status:'completed',operationId:'op'})),
  onChanged:(listener:(value:unknown)=>void)=>{native.changedListeners.add(listener);return {remove:()=>native.changedListeners.delete(listener)};},
}}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{
  readOperations:async()=>native.operations,
  queryOperation:async()=>null,
}}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:vi.fn(async()=>{throw new Error('unavailable');})}}));
const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const categoryServices={readCategories:async()=>JSON.stringify({categories:[{name:'Food',archived:false}]}),categoryAction:async()=>JSON.stringify({ok:true})};
const {EntryLayer}=await import('../mobile/src/components/ui/DetailModal');
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({Canvas:'Canvas',Path:'Path'}));
const {ManualTransactions}=await import('../mobile/src/features/finance/ManualTransactions');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
const account={id:'boc',displayName:'Bank',institution:null,instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null};
const controller:any={snapshot:{current:()=>({phase:'ready',data:{accounts:[account],transactions:[]},message:null})},mutation:{current:()=>({blocked:false,status:'completed'}),submit:vi.fn()},reload:vi.fn(),recover:vi.fn(async()=>{})};
const element=(overview?:boolean)=>React.createElement(EntryLayer,null,React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
  React.createElement(ManualTransactions,{dark:false,controller,operationId:()=>'op',addRequest:null,overview})));
const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});

const BUSY_MESSAGE='The ledger database is busy right now. Your data is safe. Try again shortly.';

function resetNative() {
  native.matchesCalls = 0;
  native.matchesImpl.mockReset().mockImplementation(async () => {
    native.matchesCalls++;
    return JSON.stringify({matches: []});
  });
  native.changedListeners.clear();
  native.operations = [];
}
beforeEach(resetNative);

async function mountSurface(overview: boolean) {
  let tree: any;
  await act(async () => { tree = create(element(overview)); });
  await settle();
  const notify = () => act(async () => {
    for (const listener of native.changedListeners) listener({sequence: 2});
  });
  const content = () => JSON.stringify(tree.toJSON());
  const unmount = () => act(() => tree.unmount());
  return {tree, notify, content, unmount};
}

function expectBusyCopy(content: string) {
  expect(content).toContain(BUSY_MESSAGE);
  expect(content).not.toContain('Access is not enabled');
  expect(content).not.toContain('Renew your owner session');
}

describe('mobile manual matches clear failures',()=>{
  it('does not reload matches on a background ledger change (Activity surface)',async()=>{
    const {notify, unmount} = await mountSurface(false);
    expect(native.matchesCalls).toBe(1);
    await notify();
    await settle();
    expect(native.matchesCalls).toBe(1);
    unmount();
  });

  it('never loads matches on the Overview surface, even on background changes',async()=>{
    const {notify, unmount} = await mountSurface(true);
    expect(native.matchesCalls).toBe(0);
    await notify();
    await settle();
    expect(native.matchesCalls).toBe(0);
    unmount();
  });

  it('shares one in-flight matches load across concurrent reads',async()=>{
    let release!:()=>void;
    native.matchesImpl.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve(JSON.stringify({matches:[]}));native.matchesCalls++;}));
    let first:any,second:any;
    await act(async()=>{first=create(element(false));});
    // A genuinely concurrent second read (a second surface mounting while the
    // first load is still in flight) must share the same native call.
    await act(async()=>{
      second=create(element(false));
      release();
    });
    await settle();
    expect(native.matchesCalls).toBe(1);
    act(()=>first.unmount());
    act(()=>second.unmount());
  });

  it('refetches matches after a failed shared load so Retry recovers',async()=>{
    const busyError=Object.assign(new Error('ledger_unavailable'),{code:'ledger_unavailable'});
    native.matchesImpl.mockImplementationOnce(async()=>{native.matchesCalls++;throw busyError;});
    let tree:any;
    await act(async()=>{tree=create(element(false));});
    await settle();
    expect(native.matchesCalls).toBe(1);
    expectBusyCopy(JSON.stringify(tree.toJSON()));
    // Retry (the Refresh action) must issue a fresh native read, not replay
    // the rejected shared promise.
    const pressable=tree.root.findAllByType('Pressable').find((node:any)=>String(node.props.accessibilityLabel??'')==='Refresh manual transaction status');
    expect(pressable).toBeTruthy();
    await act(async()=>{ pressable.props.onPress(); });
    await settle();
    expect(native.matchesCalls).toBe(2);
    act(()=>tree.unmount());
  });

  it('does not show the busy message for a native_unavailable failure',async()=>{
    const nativeError=Object.assign(new Error('native_unavailable'),{code:'native_unavailable'});
    native.matchesImpl.mockRejectedValue(nativeError);
    const {content, unmount} = await mountSurface(false);
    const text=content();
    expect(text).toContain('Could not load possible duplicates. Refresh and try again.');
    expect(text).not.toContain(BUSY_MESSAGE);
    unmount();
  });

  it('shows the busy message for a ledger_unavailable failure without sign-out copy',async()=>{
    const busyError=Object.assign(new Error('ledger_unavailable'),{code:'ledger_unavailable'});
    native.matchesImpl.mockRejectedValue(busyError);
    const {content, unmount} = await mountSurface(false);
    expectBusyCopy(content());
    unmount();
  });
});
