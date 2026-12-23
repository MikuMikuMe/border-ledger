import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));const React=require('react');const {create,act}=require('react-test-renderer');
const nativeFocus=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Platform:{OS:'android'},NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Image:'Image',Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',Alert:{alert:vi.fn()},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:any)=>node?.tag,StyleSheet:{create:(v:unknown)=>v}}));
const api=vi.hoisted(()=>({categoryAction:vi.fn(async(action:string)=>JSON.stringify(action==='preview'?{from:'Food',to:'Dining',transactions:2,budget:{allocations:1},conflicts:[],version:'a'.repeat(64)}:{ok:true}))}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:api}));
const {CategoryManager}=await import('../mobile/src/features/finance/CategoryManager');const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
describe('mobile category management',()=>{it('previews effects before confirming a rename',async()=>{
 const onChanged=vi.fn();let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{dark:false,categories:[{name:'Food',archived:false}],onChanged})));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Manage Food'}).props.onPress());
 act(()=>tree.root.findByProps({accessibilityLabel:'Rename or merge into'}).props.onChangeText('Dining'));
 await act(async()=>tree.root.findByProps({accessibilityLabel:'Preview changes'}).props.onPress());
 expect(JSON.stringify(tree.toJSON())).toContain('Transactions: 2 · Budget entries: 1');
 expect(tree.root.findByProps({accessibilityLabel:'Confirm changes'})).toBeTruthy();
 await act(async()=>tree.root.findByProps({accessibilityLabel:'Confirm changes'}).props.onPress());
 expect(api.categoryAction).toHaveBeenCalledWith('cleanup',expect.stringContaining('Dining'));expect(onChanged).toHaveBeenCalledWith('Food','Dining');act(()=>tree.unmount());
});
 it('keeps restore available without a tree version',async()=>{
  const ui=await removedSheet(undefined,'');
  expect(ui.has('Delete permanently…')).toBe(false);
  await ui.press('Restore Old');
  expect(ui.categoryAction).toHaveBeenCalledWith('restore',JSON.stringify({name:'Old'}));
  expect(ui.onChanged).toHaveBeenCalledOnce();
  ui.close();
 });
});

const removed={name:'Old',categoryId:'old-id',archived:true};
const review={name:'Old',categoryId:'old-id',treeVersion:'tree-1',version:'a'.repeat(64),
 transactions:12,plans:3,aliases:2,children:['Lunch'],retained:true};
const action='Delete permanently…',confirm='Delete permanently';

async function removedSheet(categoryAction=vi.fn().mockResolvedValue(JSON.stringify(review)),treeVersion='tree-1'){
 const onChanged=vi.fn();
 const service={categoryAction};
 const render=(version:string)=>React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryManager,{
  dark:true,categories:[removed,{name:'Lunch',archived:true,restorable:false}],treeVersion:version,onChanged,
 }));
 let tree:any;
 const focused:string[]=[];
 const createNodeMock=({props}:any)=>({tag:props.accessibilityLabel,
  // Screen-reader focus now arrives via the native module (nativeFocus above);
  // the touch-mode TV focus prop must never be set (stuck ripple), so record
  // failures only: a pushed entry means the old buggy path ran.
  setNativeProps:(props:any)=>{focused.push(JSON.stringify(props));}});
 await act(async()=>{tree=create(render(treeVersion),{createNodeMock});});
 const find=(accessibilityLabel:string)=>tree.root.findByProps({accessibilityLabel});
 const has=(accessibilityLabel:string)=>tree.root.findAllByProps({accessibilityLabel}).length>0;
 const press=(label:string)=>act(async()=>{find(label).props.onPress();});
 await press('Removed categories (1)');
 expect(has('Actions for Lunch')).toBe(false);
 expect(has(action)).toBe(false);
 await press('Actions for Old');
 return {tree,press,has,find,onChanged,categoryAction,focused,close:()=>act(()=>tree.unmount()),
  refresh:()=>act(()=>tree.update(render('tree-2')))};
}

describe('permanent deletion of a removed category',()=>{
 it('rereads categories and moves focus to the surviving row when the last removed item disappears',async()=>{
  const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
  const kept={name:'Food',archived:false};
  const readCategories=vi.fn().mockResolvedValueOnce(JSON.stringify({treeVersion:'tree-1',categories:[kept,removed]}))
   .mockResolvedValueOnce(JSON.stringify({treeVersion:'tree-2',categories:[kept]}));
  const categoryAction=vi.fn().mockResolvedValueOnce(JSON.stringify({...review,children:[]})).mockResolvedValueOnce('{"ok":true}');
  let tree:any;
  const createNodeMock=({props}:any)=>({tag:props.accessibilityLabel});
  await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{readCategories,categoryAction}}),{createNodeMock});});
  for(const label of ['Removed categories (1)','Actions for Old',action,confirm]){
   await act(async()=>{tree.root.findByProps({accessibilityLabel:label}).props.onPress();});
  }
  expect(readCategories).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByType('Modal')).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Removed categories (1)'})).toHaveLength(0);
  expect(nativeFocus).toHaveBeenLastCalledWith('Manage Food');
  expect(JSON.stringify(tree.toJSON())).toContain('Category permanently deleted.');
  act(()=>tree.unmount());
 });
 it('returns keyboard and accessibility focus one step at a time and rejects a queued tap after cancel',async()=>{
  const ui=await removedSheet();
  await ui.press(action);
  const stale=ui.find(confirm).props.onPress;
  expect(nativeFocus).toHaveBeenLastCalledWith('Delete “Old” permanently?');
  await ui.press('Cancel');
  expect(ui.focused).toEqual([]);
  expect(nativeFocus).toHaveBeenLastCalledWith(action);
  await act(async()=>{stale();});
  expect(ui.categoryAction).toHaveBeenCalledOnce();
  act(()=>ui.tree.root.findByType('Modal').props.onRequestClose());
  expect(ui.focused).toEqual([]);
  expect(nativeFocus).toHaveBeenLastCalledWith('Actions for Old');
  act(()=>ui.tree.root.findByType('Modal').props.onRequestClose());
  expect(ui.tree.root.findAllByType('Modal')).toHaveLength(0);
  ui.close();
 });
 it('drops a reviewed target on service change even with equal names and versions',async()=>{
  const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
  const readCategories=vi.fn().mockResolvedValue(JSON.stringify({treeVersion:'tree-1',categories:[removed]}));
  const categoryAction=vi.fn().mockResolvedValue(JSON.stringify(review));
  const screen=(read:typeof readCategories)=>React.createElement(CategoriesScreen,{dark:false,service:{readCategories:read,categoryAction}});
  let tree:any;
  await act(async()=>{tree=create(screen(readCategories));});
  const press=(label:string)=>act(async()=>{tree.root.findByProps({accessibilityLabel:label}).props.onPress();});
  await press('Removed categories (1)');
  await press('Actions for Old');
  await press(action);
  const stale=tree.root.findByProps({accessibilityLabel:confirm}).props.onPress;
  await act(async()=>tree.update(screen(vi.fn().mockRejectedValue(new Error('offline')))));
  expect(tree.root.findAllByType('Modal')).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Removed categories (1)'})).toHaveLength(0);
  await act(async()=>{stale();});
  expect(categoryAction).toHaveBeenCalledOnce();
  act(()=>tree.unmount());
 });
 it('never reports success without an explicit acknowledgement and ignores Back during a write',async()=>{
  let finish!:(value:string)=>void;
  const service=vi.fn().mockResolvedValueOnce(JSON.stringify(review)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const ui=await removedSheet(service);
  await ui.press(action);await ui.press(confirm);
  act(()=>ui.tree.root.findByType('Modal').props.onRequestClose());
  expect(JSON.stringify(ui.tree.toJSON())).toContain('Deleting category…');
  await act(async()=>finish('{}'));
  expect(JSON.stringify(ui.tree.toJSON())).toContain('Couldn’t confirm deletion');
  expect(JSON.stringify(ui.tree.toJSON())).not.toContain('Category permanently deleted.');
  expect(ui.onChanged).toHaveBeenCalledOnce();
  ui.close();
 });
 it('reviews impact in a single inset sheet, allows cancellation, and submits one fresh confirmation',async()=>{
  const service=vi.fn().mockResolvedValueOnce(JSON.stringify(review)).mockResolvedValueOnce(JSON.stringify(review)).mockResolvedValue('{"ok":true}');
  const ui=await removedSheet(service);
  expect(service).not.toHaveBeenCalled();
  await ui.press(action);
  expect(service).toHaveBeenCalledWith('purge-preview',JSON.stringify({name:'Old',categoryId:'old-id',treeVersion:'tree-1'}));
  expect(ui.tree.root.findAllByType('Modal')).toHaveLength(1);
  expect(ui.tree.root.findByType('SafeAreaView').props.edges).toContain('bottom');
  const content=JSON.stringify(ui.tree.root.findByType('Modal').findByType('ScrollView').findAllByType('Text').map((node:any)=>node.children));
  for(const value of ['Old','12','3','2','Lunch'])expect(content).toContain(value);
  await ui.press('Cancel');
  expect(ui.has(confirm)).toBe(false);
  expect(service).toHaveBeenCalledOnce();
  await ui.press(action);
  const submit=ui.find(confirm).props.onPress;
  await act(async()=>{submit();submit();});
  expect(service).toHaveBeenCalledTimes(3);
  expect(service.mock.calls[2][0]).toBe('purge');
  expect(JSON.parse(service.mock.calls[2][1])).toEqual({name:'Old',categoryId:'old-id',treeVersion:'tree-1',version:review.version,confirm:true});
  expect(ui.onChanged).toHaveBeenCalledOnce();
  expect(ui.tree.root.findAllByType('Modal')).toHaveLength(0);
  ui.close();
 });
 it('ignores an abandoned preview after Back and requires a new review after a remote refresh',async()=>{
  let reply!:(value:string)=>void;
  const service=vi.fn().mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;})).mockResolvedValue(JSON.stringify(review));
  const ui=await removedSheet(service);
  await ui.press(action);
  act(()=>ui.tree.root.findByType('Modal').props.onRequestClose());
  await act(async()=>reply(JSON.stringify(review)));
  expect(ui.has(confirm)).toBe(false);
  await ui.press(action);
  expect(ui.has(confirm)).toBe(true);
  const stale=ui.find(confirm).props.onPress;
  ui.refresh();
  expect(ui.has(confirm)).toBe(false);
  await act(async()=>{stale();});
  expect(service.mock.calls.map(([name])=>name)).toEqual(['purge-preview','purge-preview']);
  ui.close();
 });
 it('refuses a mismatched preview and reloads on a write conflict without replaying the write',async()=>{
  const service=vi.fn().mockResolvedValueOnce(JSON.stringify({...review,categoryId:'wrong'}))
   .mockResolvedValueOnce(JSON.stringify(review)).mockRejectedValueOnce({code:'revision_conflict'});
  const ui=await removedSheet(service);
  await ui.press(action);
  expect(ui.has(confirm)).toBe(false);
  await ui.press(action);
  await ui.press(confirm);
  expect(ui.has(confirm)).toBe(false);
  expect(ui.onChanged).toHaveBeenCalledOnce();
  expect(JSON.stringify(ui.tree.toJSON())).toContain('Categories changed. Review the updated list');
  expect(service.mock.calls.map(([name])=>name)).toEqual(['purge-preview','purge-preview','purge']);
  ui.close();
 });
});
