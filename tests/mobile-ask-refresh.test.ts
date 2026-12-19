import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';
import {march} from './fixtures/pulse-chart';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const ports=vi.hoisted(()=>({execute:vi.fn(),executePulse:vi.fn(),readReporting:async()=>({reportingTimezone:'America/Toronto'})}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  TurboModuleRegistry:{getEnforcing:()=>ports},AppState:{currentState:'active',addEventListener:()=>({remove(){}})},
  Keyboard:{addListener:()=>({remove(){}}),metrics:()=>null},Dimensions:{get:()=>({height:768})},
  NativeModules:{},Platform:{OS:'android'},Text:'Text',View:'View',Switch:'Switch',Pressable:'Pressable',TextInput:'TextInput',
  ScrollView:'ScrollView',RefreshControl:'RefreshControl',StyleSheet:{create:(v:unknown)=>v},useWindowDimensions:()=>({width:390,fontScale:1}),
}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView'}));
const path='../mobile/qa/public-pulse.js';
const {createPublicProbe}=await import(path);
const {AnalysisScreen}=await import('../mobile/src/screens/AnalysisScreen');
const {RouteRefreshFrame}=await import('../mobile/src/components/ui/RouteRefresh');
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});

const question='Question about this spending';
const shop='Public shop name';
const settings=(revision:string)=>JSON.stringify({configurations:[{provider:'openai',revision,model:'sample',sharingConfirmed:true}],detailedTransactions:false});

function route(userId='ux-user'){
  const identity={userId,ledgerId:'ux-ledger'};
  const evidence={selection:{...march,ownerId:userId,ledgerId:identity.ledgerId}};
  return React.createElement(RouteRefreshFrame,{dark:false,header:()=>null,scrollRef:React.createRef()},
    React.createElement(AnalysisScreen,{dark:false,identity,evidence,scrollToTop(){}}));
}

async function mount(){
  const send=createPublicProbe({id:'comparison-ask-refresh'});
  ports.execute.mockReset().mockResolvedValue(settings('r1'));
  ports.executePulse.mockReset().mockImplementation((body:string)=>JSON.parse(body).operation==='read'?Promise.resolve('{}'):send(body));
  let tree:ReturnType<typeof create>;
  await act(async()=>{tree=create(route());});
  const fields=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label});
  const control=(label:string)=>fields(label)[0].props;
  const type=(label:string,value:string)=>act(()=>control(label).onChangeText(value));
  const press=(label:string)=>act(async()=>control(label).onPress());
  const refresh=()=>tree.root.findByType('ScrollView').props.refreshControl.props.onRefresh();
  return {tree,fields,control,type,press,refresh};
}

it('keeps only authorized draft fields through a held, changed or failed settings read',async()=>{
  const {tree,fields,control,type,press,refresh}=await mount();
  try{
    type(question,'Private visit');
    await press('Look up a shop');
    type(shop,'Page One');
    await press('Choose a region');
    await press('Canada');
    await press('Review search');
    expect(fields('Search once')).toHaveLength(1);
    let finish!:(body:string)=>void;
    ports.execute.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    await act(async()=>{void refresh();void refresh();});
    expect(fields(question)).toHaveLength(1);
    type(question,'Edited during refresh');
    await act(async()=>finish(settings('r2')));
    expect(control(question).value).toBe('Edited during refresh');
    expect(control(shop).value).toBe('Page One');
    expect(fields('Search once')).toHaveLength(0);
    expect(ports.execute).toHaveBeenCalledTimes(2);
    await press('Review search');
    expect(fields('Search once')).toHaveLength(1);
    ports.execute.mockRejectedValueOnce(Error('offline'));
    await act(async()=>refresh());
    expect(control(question).value).toBe('Edited during refresh');
    expect(control(shop).value).toBe('Page One');
    expect(fields('Search once')).toHaveLength(0);
    await act(async()=>tree.update(route('other')));
    expect(control(question).value).toBe('');
    await press('Look up a shop');
    expect(control(shop).value).toBe('');
  }finally{act(()=>tree.unmount());}
});

it('retires a late shop answer on provider change and avoids another preference read on unchanged refresh',async()=>{
  const {tree,fields,control,type,press,refresh}=await mount();
  try{
    const reads=()=>ports.executePulse.mock.calls.filter(([body])=>JSON.parse(body).operation==='read').length;
    expect(reads()).toBe(1);
    await act(async()=>refresh());
    expect(reads()).toBe(1);
    await press('Look up a shop');
    type(shop,'Page One');
    await press('Choose a region');
    await press('Canada');
    await press('Review search');
    const send=ports.executePulse.getMockImplementation()!;
    let release!:()=>void;
    ports.executePulse.mockImplementationOnce(async(body:string)=>{
      const result=await send(body);
      return new Promise(resolve=>{release=()=>resolve(result);});
    });
    await press('Search once');
    ports.execute.mockResolvedValueOnce(settings('r2'));
    await act(async()=>refresh());
    await act(async()=>release());
    expect(reads()).toBe(2);
    expect(control(shop).value).toBe('Page One');
    expect(fields('pageone.example.org')).toHaveLength(0);
    expect(fields('Search once')).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
});
