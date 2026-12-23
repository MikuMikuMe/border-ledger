import {createRequire} from 'node:module';
import {expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
const alert=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Alert:{alert},RefreshControl:'RefreshControl',Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',BackHandler:{addEventListener:()=>({remove(){}})},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const stub=vi.hoisted(()=>({current:null as any}));
vi.mock('../mobile/src/features/budget/useMobileBudget',()=>({useMobileBudget:()=>stub.current}));
vi.mock('../mobile/src/features/budget/AnalysisContent',()=>({AnalysisContent:()=>null}));
const {BudgetScreen}=await import('../mobile/src/screens/BudgetScreen');
const refreshModule='../mobile/src/components/ui/RouteRefresh';
const {RouteRefreshFrame}=await import(refreshModule);
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
it('uses the route menu to refresh a healthy budget and shows an inline retry after a load failure',async()=>{
 const load=vi.fn();
 stub.current={month:'2026-10',configured:true,loading:false,mutation:{blocked:false,status:'ready'},view:null,load};
 const screen=()=>React.createElement(RouteRefreshFrame,{dark:false,header:(actions:unknown)=>actions},React.createElement(BudgetScreen,{dark:false}));
 let tree:any;act(()=>{tree=create(screen());});
 expect(tree.root.findAllByProps({accessibilityLabel:'Refresh budget'})).toHaveLength(0);
 act(()=>tree.root.findByProps({accessibilityLabel:'More options'}).props.onPress());
 const options=alert.mock.calls.at(-1)![2];
 await act(async()=>options.find((option:any)=>option.text==='Refresh').onPress());
 expect(load).toHaveBeenCalledTimes(1);
 act(()=>{stub.current={...stub.current,error:'Could not load the budget.'};tree.update(screen());});
 act(()=>tree.root.findByProps({accessibilityLabel:'Refresh budget'}).props.onPress());
 expect(load).toHaveBeenCalledTimes(2);
 act(()=>tree.unmount());
});
it.each(['works','fails'])('reads the account list before the plan on refresh and still reads the plan when that %s',async result=>{
 const steps:string[]=[];
 stub.current={month:'2026-10',configured:true,loading:false,mutation:{blocked:false,status:'ready'},view:null,load:async()=>{steps.push('plan');}};
 const refreshLedger=async()=>{await Promise.resolve();steps.push('accounts');if(result==='fails')throw Error('offline');};
 let tree:any;act(()=>{tree=create(React.createElement(RouteRefreshFrame,{dark:false,header:(actions:unknown)=>actions},React.createElement(BudgetScreen,{dark:false,refreshLedger})));});
 act(()=>tree.root.findByProps({accessibilityLabel:'More options'}).props.onPress());
 await act(async()=>alert.mock.calls.at(-1)![2].find((option:any)=>option.text==='Refresh').onPress());
 expect(steps).toEqual(['accounts','plan']);
 act(()=>tree.unmount());
});
it('retains an open dirty forecast while refreshing a409 conflict and another revision',()=>{
 const view={mode:'tracking',settings:{currency:'CAD',revision:4},summary:{month:'2026-10',plannedIncomeMinor:0,plannedExpenseMinor:10000,plannedSavingsMinor:-10000,actualIncomeMinor:0,actualExpenseMinor:0,actualSavingsMinor:0,categories:[{direction:'expense',category:'Food',plannedMinor:10000,actualMinor:0,varianceMinor:10000,missingTransactionIds:[]}]},plans:[],activity:[],asOf:'now',currentMonth:'2026-10'};
 stub.current={month:'2026-10',draftMonth:'2026-10',mode:'tracking',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view,write:()=>{},load:()=>{}};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Edit expense Food'}).props.onPress());
 act(()=>tree.root.findByProps({accessibilityLabel:'Planned expense for Food'}).props.onChangeText('125.50'));
 act(()=>{stub.current={...stub.current,loading:true};tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(tree.root.findByProps({accessibilityLabel:'Planned expense for Food'}).props.value).toBe('125.50');
 act(()=>{stub.current={...stub.current,loading:false,view:{...view,settings:{...view.settings,revision:5}}};tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(tree.root.findByProps({accessibilityLabel:'Planned expense for Food'}).props.value).toBe('125.50');act(()=>tree.unmount());
});

it('shows budget save errors inside the open forecast editor',()=>{
 const view={mode:'tracking',settings:{currency:'CAD',revision:4},summary:{month:'2026-10',plannedIncomeMinor:0,plannedExpenseMinor:10000,plannedSavingsMinor:-10000,actualIncomeMinor:0,actualExpenseMinor:0,actualSavingsMinor:0,categories:[{direction:'expense',category:'Food',plannedMinor:10000,actualMinor:0,varianceMinor:10000,missingTransactionIds:[]}]},plans:[],activity:[],asOf:'now',currentMonth:'2026-10'};
 stub.current={month:'2026-10',draftMonth:'2026-10',mode:'tracking',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view,write:()=>{},load:()=>{}};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Edit expense Food'}).props.onPress());
 act(()=>tree.root.findByProps({accessibilityLabel:'Save expense plan for Food'}).props.onPress());
 act(()=>{stub.current={...stub.current,error:'Could not save forecast'};tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(JSON.stringify(tree.root.findByType('Modal').findAllByType('Text').map((n:any)=>n.children))).toContain('Could not save forecast');
});

it('opens a rollover preview for explicit confirmation',()=>{
 stub.current={month:'2026-10',draftMonth:'2026-10',mode:'envelope',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view:null,write:()=>{},load:()=>{},cancelPreview:()=>{},rolloverPreview:{category:'Food',effectiveMonth:'2026-10',policy:'reset',revision:1,changes:[]}};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(tree.root.findByType('Modal').findByProps({accessibilityLabel:'Confirm rollover policy'})).toBeTruthy();
});
it('opens a month picker and selects a month directly',()=>{
 const chooseMonth=vi.fn();stub.current={month:'2026-10',draftMonth:'2026-10',mode:'envelope',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view:null,write:()=>{},load:()=>{},chooseMonth};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Choose budget month'}).props.onPress());
 act(()=>tree.root.findByProps({accessibilityLabel:'January 2026'}).props.onPress());
 expect(chooseMonth).toHaveBeenCalledWith('2026-01');
});
it('keeps the result visible after a confirmed rollover preview is cleared',()=>{
 stub.current={month:'2026-10',draftMonth:'2026-10',mode:'envelope',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view:null,write:()=>{},load:()=>{},cancelPreview:()=>{},rolloverPreview:{category:'Food',effectiveMonth:'2026-10',policy:'reset',revision:1,changes:[]}};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Confirm rollover policy'}).props.onPress());
 act(()=>{stub.current={...stub.current,rolloverPreview:null,error:'Budget changed. Review the refreshed amounts.',mutation:{blocked:false,status:'revision_conflict'}};tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(JSON.stringify(tree.root.findByType('Modal').findAllByType('Text').map((n:any)=>n.children))).toContain('Budget changed.');
 expect(tree.root.findByProps({accessibilityLabel:'Close budget result'})).toBeTruthy();
});
it('keeps operation recovery available on the budget screen after closing an uncertain preview',()=>{
 stub.current={month:'2026-10',draftMonth:'2026-10',mode:'envelope',configured:true,loading:false,previewLoading:false,mutation:{blocked:false,status:'ready'},view:null,write:()=>{},load:()=>{},recover:()=>{},cancelPreview:()=>{stub.current={...stub.current,rolloverPreview:null};},rolloverPreview:{category:'Food',effectiveMonth:'2026-10',policy:'reset',revision:1,changes:[]}};
 let tree:any;act(()=>{tree=create(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Confirm rollover policy'}).props.onPress());
 act(()=>{stub.current={...stub.current,mutation:{blocked:true,status:'reconciliation_required'}};tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 act(()=>{tree.root.findByProps({accessibilityLabel:'Close preview'}).props.onPress();tree.update(React.createElement(BudgetScreen,{dark:false,showAnalysis:false}));});
 expect(tree.root.findAllByProps({accessibilityLabel:'Confirm rollover policy'})).toHaveLength(0);
 expect(tree.root.findByProps({accessibilityLabel:'Refresh submitted operation status'})).toBeTruthy();
});
