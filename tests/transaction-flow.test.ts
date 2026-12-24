import {renderNativeList} from './helpers/render-native-list';
import {describe,it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
const mocks=vi.hoisted(()=>({alert:vi.fn(),focus:vi.fn(),write:vi.fn(async()=>({status:'completed'})),display:vi.fn(async()=>({appearanceMode:'System',filter:'All',reducedMotion:false})),follow:null as any,readDeleted:vi.fn(async()=>JSON.stringify({items:[{id:'tx',merchant:'Store',date:'2026-10-25',accountName:'Bank',amountMinor:-1234,currency:'CAD',deletedAt:'2026-11-01',revision:1}]})),controller:null as any}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({FlatList:renderNativeList,Image:'Image',NativeModules:{NativeAccessibilityFocus:{focus:mocks.focus}},Platform:{OS:'android'},Alert:{alert:mocks.alert},AppState:{addEventListener:()=>({remove(){}})},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:{tag:number}|null)=>node?.tag??null,StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{startManualWrite:mocks.write,readDeletedTransactions:mocks.readDeleted,readCategories:async()=>'{"categories":[]}'}}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{queryOperation:vi.fn()}}));
vi.mock('../mobile/src/native/specs/NativeRecurring',()=>({default:{}}));
vi.mock('../mobile/src/native/specs/NativePreferences',()=>({default:{getSnapshot:mocks.display,onChanged:(handler:unknown)=>{mocks.follow=handler;return {remove(){mocks.follow=null;}};}}}));
vi.mock('../mobile/src/native/specs/NativeReview',()=>({default:{}}));
vi.mock('../mobile/src/features/finance/ManualTransactions',()=>({ManualTransactions:()=>null}));
vi.mock('../mobile/src/screens/HomeOutlet',()=>({HomeOutlet:()=>null}));
vi.mock('../mobile/src/features/finance/PlanPanel',()=>({PlanPanel:()=>null}));
vi.mock('../mobile/src/features/finance/FinanceController',()=>({FinanceController:class {constructor(){return mocks.controller;}}}));
const {FinanceScreen}=await import('../mobile/src/screens/FinanceScreen');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
const transaction={id:'tx',occurredAt:'2026-10-25',currency:'CAD',signedMinorUnits:'1234',sourceAmountMinor:'-1234',merchant:'Store',accountId:'account',accountLabel:'Bank',status:'confirmed',sourceLabel:'manual',category:'Food',note:null,kind:'expense',revision:0,editRevision:0};
function controller(){
 const ready=(data:unknown)=>({phase:'ready',message:null,data});
 return {snapshot:{current:()=>ready({accounts:[{id:'account',displayName:'Bank',institution:null,currencies:['CAD']}],transactions:[transaction]})},report:{current:()=>ready({currencyTotals:[]})},activity:{current:()=>ready({items:[transaction],nextCursor:null,limit:50})},activityFacetRows:[transaction],activityFilters:{},mutation:{current:()=>({blocked:false,status:'completed'}),submit:async(_:string,write:()=>Promise<unknown>)=>write()},setFocused:vi.fn(),start:vi.fn(),dispose:vi.fn(),recover:vi.fn(),reload:vi.fn(),loadActivity:vi.fn()};
}
function open(tree:any){const row=tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity: Store'))[0];act(()=>row.props.onPress());}
describe('Android transaction flow',()=>{
 it.each(['category','unauthorized selection'])('keeps %s date bounds fixed inside Activity filters',async origin=>{
  mocks.controller=controller();
  const category={from:'2026-10-21',to:'2026-10-25',category:'Food'};
  const selection={ownerId:'other',ledgerId:'other',from:category.from,to:category.to,filters:{category:'Food',currency:'CAD'}};
  const route=origin==='category'?{analysisCategory:category}:{evidence:{selection,day:category.to}};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity',...route}));});
  expect(mocks.controller.activityFilters).toMatchObject(origin==='category'?category:{from:category.to,to:category.to});
  act(()=>tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.onPress());
  expect(tree.root.findAllByProps({accessibilityLabel:'Custom date range'})).toHaveLength(0);
  expect(tree.root.findAllByProps({accessibilityLabel:'Full history'})).toHaveLength(0);
  if(origin!=='category')expect(tree.root.findAll((node:any)=>node.props.accessibilityLabel?.startsWith('Open activity: Store'))).toHaveLength(0);
  act(()=>tree.unmount());
 });
 it.each([['the list fails too','Unavailable offline.',1],['only the accounts fail',null,1]] as const)('says once why data is missing when %s',async(_name,message,times)=>{
  mocks.controller=controller();
  const offline=(current:any,text:string|null)=>({current:()=>({...current.current(),phase:text?'offline':'ready',message:text})});
  mocks.controller.snapshot=offline(mocks.controller.snapshot,'Unavailable offline.');
  mocks.controller.activity=offline(mocks.controller.activity,message);
  let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity'}));});
  const found=tree.root.findAllByType('Text').filter((node:any)=>[node.props.children].flat().join('')==='Unavailable offline.');
  expect(found).toHaveLength(times);
  expect(Object.assign({},...[found[0].props.style].flat(3).filter(Boolean)).fontFamily).toContain('Manrope');
  act(()=>tree.unmount());
 });
 it('lists everything on a date that Home passes without a report scope',async()=>{
  mocks.controller=controller();let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity',evidence:{day:'2026-10-24',throughDay:'2026-10-25',returnKey:'overview'}}));});
  expect(mocks.controller.activityFilters).toEqual({from:'2026-10-24',to:'2026-10-25'});
  expect(tree.root.findAll((node:any)=>node.props.accessibilityLabel?.startsWith('Open activity: Store')).length).toBeGreaterThan(0);
  act(()=>tree.unmount());
 });
 it.each([['NeedsReview','needs_review'],['Provisional','provisional'],['All',undefined]])('opens the plain list with the %s device default and shows it',async(filter,status)=>{
  mocks.controller=controller();
  const started:unknown[]=[];mocks.controller.start=vi.fn(async()=>{started.push(mocks.controller.activityFilters.status);});
  mocks.display.mockResolvedValueOnce({appearanceMode:'System',filter,reducedMotion:false});let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity'}));});
  expect(started).toEqual([status]);
  act(()=>tree.update(React.createElement(FinanceScreen,{dark:false,destination:'activity'})));
  const summary=tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.accessibilityValue.text;
  expect(summary).toBe(status?'1 active filter':'0 active filters');
  act(()=>tree.unmount());expect(mocks.follow).toBeNull();
 });
 it('follows a changed default, ignores other display changes and shows everything when the setting cannot be read',async()=>{
  mocks.controller=controller();mocks.controller.start=vi.fn(async()=>{});mocks.controller.filterActivity=vi.fn(async()=>{});
  mocks.display.mockRejectedValueOnce(Error('unavailable'));let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity'}));});
  expect(mocks.controller.start).toHaveBeenCalledOnce();expect(mocks.controller.activityFilters.status).toBeUndefined();
  act(()=>mocks.follow({appearanceMode:'Dark',filter:'All',reducedMotion:false}));
  expect(mocks.controller.filterActivity).not.toHaveBeenCalled();
  act(()=>mocks.follow({appearanceMode:'Dark',filter:'NeedsReview',reducedMotion:false}));
  expect(mocks.controller.filterActivity).toHaveBeenCalledExactlyOnceWith({status:'needs_review'});
  act(()=>tree.unmount());
 });
 it.each(['category','unauthorized selection'])('never narrows a list opened from a %s with the device default',async origin=>{
  mocks.controller=controller();mocks.display.mockClear();
  const category={from:'2026-10-21',to:'2026-10-25',category:'Food'};
  const route=origin==='category'?{analysisCategory:category}:{evidence:{selection:{ownerId:'other',ledgerId:'other',from:category.from,to:category.to,filters:{category:'Food',currency:'CAD'}}}};let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity',...route}));});
  expect(mocks.display).not.toHaveBeenCalled();expect(mocks.controller.activityFilters.status).toBeUndefined();
  act(()=>tree.unmount());
 });
 it('opens the full editor, confirms deletion and restores the entry',async()=>{
  mocks.controller=controller();mocks.write.mockClear();mocks.alert.mockClear();let tree:any;
  await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity'}));});
  open(tree);act(()=>tree.root.findByProps({accessibilityLabel:'Edit transaction'}).props.onPress());
  act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='Type').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel:'Date (YYYY-MM-DD)'}).props.value).toBe('2026-10-25');
  act(()=>tree.root.findByProps({accessibilityLabel:'Date (YYYY-MM-DD)'}).props.onChangeText('2026-10-26'));
  await act(async()=>{tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress();await Promise.resolve();await Promise.resolve();});
  const [,edit,editBody]=mocks.write.mock.calls[0] as unknown as [string,string,string];
  expect(edit).toBe('edit');expect(JSON.parse(editBody)).toMatchObject({transactionId:'tx',date:'2026-10-26',expectedRevision:0});
  open(tree);act(()=>tree.root.findByProps({accessibilityLabel:'Delete transaction'}).props.onPress());
  expect(mocks.write).toHaveBeenCalledTimes(1);
  const actions=mocks.alert.mock.calls.at(-1)![2];
  await act(async()=>{actions.find((action:any)=>action.text==='Delete').onPress();await Promise.resolve();await Promise.resolve();});
  const [,action,body]=mocks.write.mock.calls[1] as unknown as [string,string,string];
  expect(action).toBe('delete');expect(JSON.parse(body)).toMatchObject({transactionId:'tx',expectedRevision:0});expect(mocks.controller.reload).toHaveBeenCalled();
  act(()=>tree.root.findByProps({accessibilityLabel:'More options'}).props.onPress());
  await act(async()=>{tree.root.findByProps({accessibilityLabel:'Recently deleted'}).props.onPress();await Promise.resolve();});
  await act(async()=>{tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Restore Store,'))[0].props.onPress();await Promise.resolve();await Promise.resolve();});
  const [,restore,restoreBody]=mocks.write.mock.calls[2] as unknown as [string,string,string];
  expect(restore).toBe('restore');expect(JSON.parse(restoreBody)).toMatchObject({transactionId:'tx',expectedRevision:1});
  act(()=>tree.unmount());
 });
 it('loads recovery only after selection and returns focus to More options on Back',async()=>{
  mocks.controller=controller();mocks.readDeleted.mockClear();mocks.focus.mockClear();
  mocks.controller.activityFilters={category:'Food'};
  let tree:any;
  vi.useFakeTimers();
  try {
   await act(async()=>{tree=create(React.createElement(FinanceScreen,{dark:false,destination:'activity'}),{
    createNodeMock:(element:{props:{accessibilityLabel?:string}})=>element.props.accessibilityLabel==='More options'?{tag:61}:null,
   });});
   const activityRow=()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity: Store'))[0];
   const rowBeforeOpening=activityRow();
   expect(rowBeforeOpening).toBeDefined();
   expect(tree.root.findAllByProps({accessibilityLabel:'Recently deleted'})).toHaveLength(0);
   expect(mocks.readDeleted).not.toHaveBeenCalled();
   act(()=>tree.root.findByProps({accessibilityLabel:'More options'}).props.onPress());
   expect(mocks.readDeleted).not.toHaveBeenCalled();
   await act(async()=>{tree.root.findByProps({accessibilityLabel:'Recently deleted'}).props.onPress();});
   expect(mocks.readDeleted).toHaveBeenCalledTimes(1);
   expect(tree.root.findByProps({accessibilityLabel:'Close Recently deleted'})).toBeTruthy();
   expect(tree.root.findAllByProps({accessibilityLabel:'Recently deleted'})).toHaveLength(0);
   act(()=>tree.root.findByType('Modal').props.onRequestClose());
   act(()=>vi.runAllTimers());
   expect(mocks.focus).toHaveBeenCalledWith(61);
   expect(activityRow()).toBe(rowBeforeOpening);
  } finally {
   if(tree)act(()=>tree.unmount());
   vi.useRealTimers();
  }
 });
});
