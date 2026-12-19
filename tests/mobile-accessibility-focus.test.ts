import {renderNativeList} from './helpers/render-native-list';
import {createRequire} from 'node:module';
import {afterEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{act,create}=require('react-test-renderer');
const focus=vi.hoisted(()=>vi.fn());
const nativeFocus=vi.hoisted(()=>vi.fn());
const budgetActions=vi.hoisted(()=>({load:vi.fn(),shiftMonth:vi.fn()}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Animated:{Value:class{setValue(){}},View:'AnimatedView',timing:()=>({start(){},stop(){}})},FlatList:renderNativeList,NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},Platform:{OS:'android'},BackHandler:{addEventListener:()=>({remove(){}})},Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',Alert:{alert:vi.fn()},AccessibilityInfo:{setAccessibilityFocus:focus},findNodeHandle:(node:any)=>node?.tag??null,StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/src/features/budget/useMobileBudget',()=>({useMobileBudget:()=>({month:'2026-11',loading:false,error:null,configured:true,view:null,mutation:{blocked:false,status:'ready'},write:()=>{},chooseMonth:()=>{},shiftMonth:budgetActions.shiftMonth,load:budgetActions.load,selectMode:()=>{}})}));
vi.mock('../mobile/src/features/budget/AnalysisContent',()=>({AnalysisContent:()=>null}));
const {BudgetScreen}=await import('../mobile/src/screens/BudgetScreen');
const {ActivityView,OverviewView}=await import('../mobile/src/features/finance/FinanceViews');
const {useAccessibilityReturnFocus}=await import('../mobile/src/features/finance/accessibilityFocus');
const {TrackingContent}=await import('../mobile/src/features/budget/TrackingContent');
const {ReviewView,AccountsView}=await import('../mobile/src/features/details/DetailsViews');
const {alert,account,connection,link}=await import('./fixtures/mobile-details');
import {transaction,report} from './fixtures/mobile-finance';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const state={phase:'ready',data:{items:[transaction],nextCursor:null,limit:50},message:null};
const actions={onRetry:()=>{},onFilter:()=>{},onOpen:()=>{},onLoadMore:()=>{},onClose:()=>{},onDraft:()=>{},onSave:()=>{}};
const props={...actions,dark:false,state,filters:{},selected:null as typeof transaction|null,draft:{category:transaction.category??'',note:transaction.note??''},mutation:{blocked:false,status:'ready'}};
afterEach(()=>{vi.useRealTimers();focus.mockClear();nativeFocus.mockClear();});
describe('Android dialog focus restoration',()=>{
 it('keeps the compact budget month controls callable by their accessible names',()=>{
  let tree:any;
  act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false}));});
  const press=(label:string)=>act(()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel===label)[0].props.onPress());
  press('Previous budget month');
  press('Next budget month');
  expect(tree.root.findAllByProps({accessibilityLabel:'Refresh budget'})).toHaveLength(0);
  expect(budgetActions.shiftMonth.mock.calls).toEqual([[-1],[1]]);
  act(()=>tree.unmount());
 });
 it('returns focus to the selected transaction after its dialog closes',()=>{
  vi.useFakeTimers();let tree:any;
  act(()=>{tree=create(React.createElement(ActivityView,props),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel?.startsWith('Open activity:')?42:17})});});
  act(()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity:'))[0].props.onPress());
  act(()=>tree.update(React.createElement(ActivityView,{...props,selected:transaction})));
  act(()=>tree.update(React.createElement(ActivityView,props)));
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(42);act(()=>tree.unmount());
 });
 it('returns focus to the Review row after evidence closes',()=>{
  vi.useFakeTimers();let tree:any;
  const base={...actions,dark:false,state:{phase:'ready',data:{items:[alert],nextCursor:null,limit:50},message:null},selected:null,mutation:{blocked:false,status:'ready'},draft:{category:'Food',note:''},onResolve:()=>{}};
  act(()=>{tree=create(React.createElement(ReviewView,base),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel?.startsWith('Review Fixture merchant')?44:17})});});
  act(()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Review Fixture merchant'))[0].props.onPress());
  act(()=>tree.update(React.createElement(ReviewView,{...base,selected:alert})));
  act(()=>tree.update(React.createElement(ReviewView,base)));
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(44);act(()=>tree.unmount());
 });
 it('returns focus to the account row after details close',()=>{
  vi.useFakeTimers();let tree:any;
  const base={...actions,dark:false,state:{phase:'ready',data:{page:{accounts:[account],nextCursor:null},connections:[connection],link},message:null},mutation:{blocked:false,status:'ready'},onConnect:()=>{},onCancelConnect:()=>{},onSelect:()=>{},onCancel:()=>{},onSync:()=>{},onDisconnect:()=>{}};
  act(()=>{tree=create(React.createElement(AccountsView,base),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel?.startsWith('Open account Everyday CAD')?45:17})});});
  act(()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open account Everyday CAD'))[0].props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Account detail'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(45);act(()=>tree.unmount());
 });
 it('returns focus to the disconnect action when confirmation is canceled',()=>{
  vi.useFakeTimers();let tree:any;
  const base={...actions,dark:false,state:{phase:'ready',data:{page:{accounts:[account],nextCursor:null},connections:[connection],link},message:null},mutation:{blocked:false,status:'ready'},onConnect:()=>{},onCancelConnect:()=>{},onSelect:()=>{},onCancel:()=>{},onSync:()=>{},onDisconnect:()=>{}};
  act(()=>{tree=create(React.createElement(AccountsView,base),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Disconnect Fixture Bank'?46:17})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Connection details for Fixture Bank'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Disconnect Fixture Bank'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Keep connection'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(46);act(()=>tree.unmount());
 });
 it('returns focus to the filter trigger after the sheet closes',()=>{
  vi.useFakeTimers();let tree:any;
  act(()=>{tree=create(React.createElement(ActivityView,props),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Activity filters'?55:17})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Activity filters'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(55);act(()=>tree.unmount());
 });
 it('returns focus to the period trigger after dismissing the custom dates',()=>{
  vi.useFakeTimers();let tree:any;
  const viewProps={...actions,dark:false,state:{phase:'ready',data:report,message:null},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
  act(()=>{tree=create(React.createElement(OverviewView,viewProps),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Choose spending period'?99:17,scrollTo:()=>{}})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose spending period'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Report window: Custom'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Custom date range'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(99);act(()=>tree.unmount());
 });
 it.each(['Close','Android Back'])('returns focus to Report details after %s',dismissal=>{
  vi.useFakeTimers();let tree:any;
  const viewProps={...actions,dark:false,state:{phase:'ready',data:report,message:null},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
  act(()=>{tree=create(React.createElement(OverviewView,viewProps),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Report details'?119:17,scrollTo:()=>{}})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Report details'}).props.onPress());
  const dialog=tree.root.findByType('Modal');
  act(()=>dialog.props.onShow());
  expect(focus).toHaveBeenCalledWith(17);
  act(()=>dismissal==='Close'?tree.root.findByProps({accessibilityLabel:'Close Report details'}).props.onPress():dialog.props.onRequestClose());
  expect(tree.root.findAllByType('Modal')).toHaveLength(0);
  act(()=>vi.runAllTimers());
  expect(nativeFocus).toHaveBeenCalledWith(119);
  act(()=>tree.unmount());
 });
 it('returns focus to the nested date field when Android Back closes its calendar',()=>{
  vi.useFakeTimers();let tree:any;
  const viewProps={...actions,dark:false,state:{phase:'ready',data:report,message:null},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
  act(()=>{tree=create(React.createElement(OverviewView,viewProps),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Choose start date'?109:17,scrollTo:()=>{}})});});
  for (const accessibilityLabel of ['Choose spending period','Report window: Custom','Choose start date']) act(()=>tree.root.findByProps({accessibilityLabel}).props.onPress());
  act(()=>tree.root.findAllByType('Modal').at(-1).props.onRequestClose());
  act(()=>vi.runAllTimers());
  expect(nativeFocus).toHaveBeenCalledWith(109);
  expect(tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.value).toBe('2026-10-01');
  act(()=>tree.unmount());
 });
 it('returns focus to the budget month trigger after dismissal',()=>{
  vi.useFakeTimers();let tree:any;
  act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Choose budget month'?101:17})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose budget month'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Choose budget month'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(101);act(()=>tree.unmount());
 });
 it('returns focus to a budget plan opener after dismissal',()=>{
  vi.useFakeTimers();let tree:any;
  const view={settings:{currency:'CAD',revision:1},summary:{month:'2026-10',plannedIncomeMinor:0,plannedExpenseMinor:10000,plannedSavingsMinor:-10000,actualIncomeMinor:0,actualExpenseMinor:0,actualSavingsMinor:0,categories:[{direction:'expense',category:'Food',plannedMinor:10000,actualMinor:0,varianceMinor:0,missingTransactionIds:[]}]},activity:[]};
  act(()=>{tree=create(React.createElement(TrackingContent,{dark:false,view,busy:false,onWrite:()=>{},onCopy:()=>{}}),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel==='Edit expense Food'?66:17})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Edit expense Food'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Edit Food plan'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).toHaveBeenCalledWith(66);act(()=>tree.unmount());
 });
 it('does not steal focus when a dialog hands off to another screen',()=>{
  vi.useFakeTimers();let tree:any;
  function Handoff(){const [open,setOpen]=React.useState(false),trigger=React.useRef(null),{remember,suppress}=useAccessibilityReturnFocus(open);return React.createElement('View',null,React.createElement('Pressable',{ref:trigger,accessibilityLabel:'Open',onPress:()=>{remember(trigger);setOpen(true);}}),open?React.createElement('Pressable',{accessibilityLabel:'Continue',onPress:()=>{suppress();setOpen(false);}}):null);}
  act(()=>{tree=create(React.createElement(Handoff),{createNodeMock:()=>({tag:77})});});
  act(()=>tree.root.findByProps({accessibilityLabel:'Open'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Continue'}).props.onPress());
  act(()=>vi.runAllTimers());expect(nativeFocus).not.toHaveBeenCalled();act(()=>tree.unmount());
 });
 it('does not restore focus when the page unmounts or another dialog opens first',()=>{
  vi.useFakeTimers();let tree:any;
  act(()=>{tree=create(React.createElement(ActivityView,props),{createNodeMock:(element:any)=>({tag:element.props.accessibilityLabel?.startsWith('Open activity:')?42:17})});});
  act(()=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity:'))[0].props.onPress());
  act(()=>tree.update(React.createElement(ActivityView,{...props,selected:transaction})));
  act(()=>tree.update(React.createElement(ActivityView,props)));
  act(()=>tree.update(React.createElement(ActivityView,{...props,selected:transaction})));
  act(()=>vi.runAllTimers());expect(nativeFocus).not.toHaveBeenCalledWith(42);act(()=>tree.unmount());
 });
});
