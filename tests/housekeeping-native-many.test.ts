import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',Modal:'Modal',ScrollView:'ScrollView',
  ActivityIndicator:'ActivityIndicator',KeyboardAvoidingView:'KeyboardAvoidingView',StyleSheet:{create:(v:unknown)=>v},
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,
  TurboModuleRegistry:{getEnforcing:()=>({executePulse:async(body:string)=>body,execute:async()=>'{}'})},
}));
const {Housekeeping}=await import('../mobile/src/features/details/Housekeeping');
const path='../mobile/qa/housekeeping-pulse.js';
const {housekeepingProbe}=await import(path);

it('android: long press selects, Select button and exact Review count are shown, back leaves selection first',async()=>{
  const seed={};
  const refresh=vi.fn(async()=>{});
  const send=async(body:string)=>housekeepingProbe(JSON.parse(body),seed);
  let tree:any;
  await act(async()=>{tree=create(React.createElement(Housekeeping,{dark:false,send,refresh}));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel?.includes(label));
  const text=()=>tree.root.findAllByType('Text').map((n:any)=>n.children.join('')).join('\n');
  const press=async(label:string)=>act(async()=>{button(label).props.onPress();});
  const longPress=async(label:string)=>act(async()=>{button(label).props.onLongPress();});
  await press('Find suggestions');
  expect(text()).toContain('2026-12-12');
  expect(text()).toContain('2 payments');
  await longPress('Group names');
  expect(text()).toContain('1 selected');
  expect(button('Select all')).toBeDefined();
  expect(button('Cancel')).toBeDefined();
  await press('Correct category');
  expect(text()).toContain('2 selected');
  expect(button('Review 2 changes')).toBeDefined();
  // Android back goes through DetailModal onRequestClose; selection must survive it.
  const modal=tree.root.findAllByType('Modal')[0];
  expect(modal).toBeDefined();
  await act(async()=>{modal.props.onRequestClose();});
  expect(button('Select')).toBeDefined();
  act(()=>tree.unmount());
});

it('android: Decision history Select toggles and undoes the batch in one step',async()=>{
  const seed={};
  const refresh=vi.fn(async()=>{});
  const bodies:unknown[]=[];
  const send=async(body:string)=>{bodies.push(JSON.parse(body));return housekeepingProbe(JSON.parse(body),seed);};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(Housekeeping,{dark:false,send,refresh}));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel?.includes(label));
  const text=()=>tree.root.findAllByType('Text').map((n:any)=>n.children.join('')).join('\n');
  const press=async(label:string)=>act(async()=>{button(label).props.onPress();});
  await press('Find suggestions');
  await press('Select');
  await press('Group names');
  await press('Correct category');
  await press('Review 2 changes');
  await press('Review 2 changes');
  await press('Apply 2 changes');
  expect(text()).toContain('2 changes saved.');
  await press('Decision history');
  expect(button('Select')).toBeDefined();
  await press('Select');
  await act(async()=>{button('Group names').props.onPress();});
  await act(async()=>{button('Correct category').props.onPress();});
  expect(text()).toContain('2 selected');
  await press('Review 2 changes');
  await press('Review 2 changes');
  expect(button('Apply 2 changes')).toBeDefined();
  const appliesBefore=bodies.filter((b:any)=>b.action==='apply').length;
  await press('Apply 2 changes');
  expect(bodies.filter((b:any)=>b.action==='apply').length).toBe(appliesBefore+1);
  const undoApply=bodies.filter((b:any)=>b.action==='apply').at(-1) as any;
  expect(undoApply.choice.decision).toBe('undo_many');
  expect(undoApply.choice.operationIds).toHaveLength(2);
  expect(text()).toContain('Changes undone.');
  act(()=>tree.unmount());
});

it('android: Select button, review page removes a line, apply once with saved notice and Undo, undo of all works',async()=>{
  const seed={};
  const refresh=vi.fn(async()=>{});
  const bodies:unknown[]=[];
  const send=async(body:string)=>{bodies.push(JSON.parse(body));return housekeepingProbe(JSON.parse(body),seed);};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(Housekeeping,{dark:false,send,refresh}));});
  const button=(label:string)=>tree.root.findAllByType('Pressable').find((item:any)=>item.props.accessibilityLabel?.includes(label));
  const text=()=>tree.root.findAllByType('Text').map((n:any)=>n.children.join('')).join('\n');
  const press=async(label:string)=>act(async()=>{button(label).props.onPress();});
  await press('Find suggestions');
  expect(button('Select')).toBeDefined();
  await press('Select');
  await press('Group names');
  await press('Correct category');
  expect(text()).toContain('2 selected');
  await press('Review 2 changes');
  expect(text()).toContain('Metro Inc');
  expect(text()).toContain('2026-12-12');
  expect(button('Remove')).toBeDefined();
  await press('Remove');
  expect(tree.root.findAllByType('Pressable').filter((item:any)=>item.props.accessibilityLabel==='Remove')).toHaveLength(1);
  await press('Back');
  await press('Group names');
  await press('Review 2 changes');
  await press('Review 2 changes');
  expect(button('Apply 2 changes')).toBeDefined();
  const appliesBefore=bodies.filter((b:any)=>b.action==='apply').length;
  await press('Apply 2 changes');
  expect(bodies.filter((b:any)=>b.action==='apply').length).toBe(appliesBefore+1);
  expect(text()).toContain('2 changes saved.');
  expect(button('Undo')).toBeDefined();
  expect(refresh).toHaveBeenCalled();
  await press('Undo');
  expect(button('Confirm decision')).toBeDefined();
  await press('Confirm decision');
  expect(text()).not.toContain('2 changes saved.');
  act(()=>tree.unmount());
});
