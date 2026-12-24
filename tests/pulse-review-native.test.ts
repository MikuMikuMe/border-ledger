import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';
import {alert} from './fixtures/mobile-details';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',Modal:'Modal',ScrollView:'ScrollView',
  ActivityIndicator:'ActivityIndicator',KeyboardAvoidingView:'KeyboardAvoidingView',StyleSheet:{create:(v:unknown)=>v},
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,
  TurboModuleRegistry:{getEnforcing:()=>({executePulse:async(body:string)=>body,execute:async()=>'{}'})},
}));
const {ReviewView}=await import('../mobile/src/features/details/DetailsViews');
const view=(overrides:object={})=>React.createElement(ReviewView,{
  dark:true,selected:null,state:{phase:'ready',data:{items:[{...alert,eventId:'prior',state:'superseded'},alert],nextCursor:null}},
  mutation:{blocked:false,status:'ready'},housekeeping:React.createElement('Text',{},'Metro group'),...overrides,
});
function renderReview(props:object={}){
  let tree:any;
  act(()=>{tree=create(view(props));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel===label);
  const text=()=>tree.root.findAllByType('Text').map((n:any)=>n.children.join('')).join('\n');
  return {button,text,update:(next:object)=>act(()=>tree.update(view({...props,...next}))),close:()=>act(()=>tree.unmount())};
}
it('orders financial notices ahead of history and optional suggestions without counting either',()=>{
  const ui=renderReview();
  expect(ui.text()).toContain('Needs a decision · 1');
  expect(ui.text()).toMatch(/Needs a decision[\s\S]*Fixture merchant[\s\S]*Alert history[\s\S]*Optional housekeeping[\s\S]*Metro group/);
  ui.close();
});
it('preserves a separate choice across explicit evidence refresh and requires confirmation at the new revision',()=>{
  const onRetry=vi.fn(),onResolve=vi.fn();
  const ui=renderReview({selected:alert,onRetry,onResolve});
  act(()=>ui.button('Keep separate').props.onPress());
  ui.update({mutation:{blocked:false,status:'revision_conflict'}});
  expect(ui.button('Confirm decision').props.disabled).toBe(true);
  expect(ui.button('Refresh evidence')).toBeDefined();
  act(()=>ui.button('Refresh evidence').props.onPress());
  expect(onRetry).toHaveBeenCalledOnce();
  ui.update({selected:{...alert,revision:8}});
  expect(ui.button('Keep separate').props.accessibilityState.checked).toBe(true);
  expect(onResolve).not.toHaveBeenCalled();
  act(()=>ui.button('Confirm decision').props.onPress());
  expect(onResolve).toHaveBeenCalledWith(expect.objectContaining({revision:8}),'keep_separate');
  ui.close();
});
it('drops a prior link preview when the approved target changes and leaves no automatic write',()=>{
  const onResolve=vi.fn(),ui=renderReview({selected:alert,onResolve});
  act(()=>ui.button('Link candidate').props.onPress());
  expect(ui.button('Confirm decision')).toBeDefined();
  ui.update({selected:{...alert,revision:8,linkAction:null}});
  expect(ui.button('Confirm decision')).toBeUndefined();
  expect(onResolve).not.toHaveBeenCalled();
  ui.close();
});

it('shows the original payment for a bounded authorization reversal before confirmation',()=>{
  const {transactionId}=alert;
  const original={...alert,state:'provisional',sourceEvidence:{...alert.sourceEvidence,merchant:'Original store'}};
  const reversal={...alert,eventId:'reverse',eventType:'authorization_reversal',transactionId:null,candidates:[],annotation:null,
    linkAction:{relation:'partially_reverses',targetId:alert.eventId,candidateTransactionId:transactionId,allocatedMoney:{currency:'CAD',amountMinor:'500'}}};
  const ui=renderReview({selected:reversal,state:{phase:'ready',data:{items:[reversal,original],nextCursor:null}}});
  expect(ui.button('Link candidate').props.disabled).toBe(false);
  act(()=>ui.button('Link candidate').props.onPress());
  expect(ui.text()).toMatch(/Apply the bank reversal to this pending payment[\s\S]*Original store/);
  expect(ui.button('Confirm decision').props.disabled).toBe(false);
  ui.close();
});

it('dismisses the housekeeping sheet when the area outside it is tapped',async()=>{
  const {Housekeeping}=await import('../mobile/src/features/details/Housekeeping');
  const path='../mobile/qa/housekeeping-pulse.js';
  const {housekeepingProbe}=await import(path);
  const seed={missing:false};
  const send=async(body:string)=>housekeepingProbe(JSON.parse(body),seed);
  let tree:any;
  await act(async()=>{tree=create(React.createElement(Housekeeping,{dark:false,send,refresh:vi.fn(async()=>{})}));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel?.includes(label));
  try{
    await act(async()=>{button('Find suggestions').props.onPress();});
    expect(tree.root.findByType('Modal')).toBeTruthy();
    const dismiss=tree.root.findAllByType('Pressable').find((item:any)=>String(item.props.accessibilityLabel).startsWith('Dismiss'));
    expect(dismiss).toBeTruthy();
    await act(async()=>{dismiss.props.onPress();});
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    expect(button('Find suggestions')).toBeTruthy();
  }finally{act(()=>tree.unmount());}
});

it('previews only the selected alias on Android and reloads undo from the server journal',async()=>{
  const {Housekeeping}=await import('../mobile/src/features/details/Housekeeping');
  const path='../mobile/qa/housekeeping-pulse.js';
  const {housekeepingProbe}=await import(path);
  const seed={missing:false};
  const refresh=vi.fn(async()=>{});
  const send=async(body:string)=>housekeepingProbe(JSON.parse(body),seed);
  let tree:any;
  await act(async()=>{tree=create(React.createElement(Housekeeping,{dark:false,send,refresh}));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel?.includes(label));
  const press=async(label:string)=>act(async()=>{button(label).props.onPress();});
  await press('Find suggestions');
  expect(button('Confirm decision')).toBeUndefined();
  await press('Group names');
  await press('Preview change');
  expect(refresh).not.toHaveBeenCalled();
  await press('Confirm decision');
  expect(refresh).toHaveBeenCalledTimes(1);
  await press('Decision history');
  await press('Metro Inc');
  await press('Preview undo');
  await press('Confirm decision');
  expect(refresh).toHaveBeenCalledTimes(2);
  await press('Find suggestions');
  await press('Possible duplicate');
  await press('Preview change');
  seed.missing=true;
  await press('Confirm decision');
  expect(button('Refresh evidence')).toBeDefined();
  expect(button('Confirm decision')).toBeUndefined();
  expect(refresh).toHaveBeenCalledTimes(2);
  act(()=>tree.unmount());
});
