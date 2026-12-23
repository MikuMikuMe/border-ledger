import {createRequire} from 'node:module';
import {march,purchase,report} from './fixtures/pulse-chart';
import {describe,it,expect,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{act,create}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',BackHandler:{addEventListener:()=>({remove(){}})},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{
  getSnapshot:async()=>({accounts:[{id:'ledger-0-bank'}]}),
  readReportEvidence:async({startDate,includeProvisional}:{startDate:string;includeProvisional:boolean})=>JSON.stringify({report:report({...march,from:startDate,lens:includeProvisional?'with_provisional':'confirmed',filters:{category:'Travel',currency:null}},[purchase('rail',35000)])}),
}}));
vi.mock('../mobile/src/native/specs/NativePreferences',()=>({default:{readReporting:async()=>({reportingTimezone:'America/Toronto'})}}));
vi.mock('../mobile/src/native/specs/NativeBudget',()=>({default:{readModeView:async()=>JSON.stringify(state.view)}}));
vi.mock('../mobile/src/native/specs/NativeRecurring',()=>({default:{
  readPlans:async()=>[{id:'pass',merchant:'Cinema',enabled:true,direction:'expense',currency:'CAD',amountMinor:'6000'}],
  readPlanOccurrences:async()=>[{planId:'pass',date:'2026-03-14',status:'expected',candidateCount:0}],
}}));
const state=vi.hoisted(()=>({view:null as unknown,mutation:{status:'completed',blocked:false}}));
vi.mock('../mobile/src/features/budget/useMobileBudget',()=>({useMobileBudget:()=>({view:state.view,month:'2026-03',configured:true,loading:false,mutation:state.mutation})}));
const {BudgetRoute}=await import('../mobile/src/features/budget/BudgetRoute');
const {BudgetContent}=await import('../mobile/src/features/budget/BudgetContent');
const {TrackingContent}=await import('../mobile/src/features/budget/TrackingContent');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const base={settings:{currency:'CAD',revision:2,preferredMode:'envelope'},currentMonth:'2026-03',asOf:'2026-03-09T16:00:00Z',balances:[],startMonth:'2026-02'};
const activity=[{id:'rail',date:'2026-03-08',category:'Travel',sourceCurrency:'CAD',sourceMinor:-35000,activityMinor:-35000,rate:null,rateDate:null}];
const envelope={...base,activity:[...activity,{...activity[0],id:'prior',date:'2026-02-28'}],summary:{month:'2026-03',cashMinor:55000,unassignedMinor:37500,categories:[{category:'Travel',assignedMinor:50000,openingMinor:0,availableMinor:15000,activityMinor:-35000,targetMinor:null,suggestedMinor:null,suggestionBasis:null,missingTransactionIds:[]}]}};
const tracking={...base,mode:'tracking',settings:{...base.settings,preferredMode:'tracking'},activity,plans:[],summary:{month:'2026-03',plannedIncomeMinor:80000,plannedExpenseMinor:50000,plannedSavingsMinor:30000,actualIncomeMinor:80000,actualExpenseMinor:35000,actualSavingsMinor:45000,categories:[{category:'Travel',direction:'expense',plannedMinor:50000,actualMinor:35000,varianceMinor:15000,missingTransactionIds:[]}]}};
function mount(view:typeof envelope|typeof tracking){
  let tree:any;
  act(()=>{tree=create(React.createElement('mode' in view?TrackingContent:BudgetContent,{dark:true,currency:'CAD',view,busy:false,onWrite:vi.fn(),onCopy:vi.fn()}));});
  return tree;
}
describe('Pulse Budget happy',()=>{
  it('previews a separate bill against the available balance',async()=>{
    const home={visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId},ask:vi.fn()};
    state.view=envelope;
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:{}}));});
    const press=async(label:string)=>act(async()=>tree.root.findByProps({accessibilityLabel:label}).props.onPress());
    try{
      await press('Edit envelope Travel');
      await press('Check the numbers');
      const find=()=>tree.root.findAllByType('Pressable').find((n:any)=>n.props.accessibilityLabel?.includes('Cinema'));
      await act(async()=>find().props.onPress());
      expect(JSON.stringify(tree.toJSON())).toContain('90.00 CAD');
      await press('Discard scenario');
      expect(JSON.stringify(tree.toJSON())).not.toContain('Balance in this scenario');
      expect(JSON.stringify(tree.toJSON())).toContain('Setting aside 60.00 CAD');
    }finally{act(()=>tree.unmount());}
  });
  it('keeps a mode confirmation out of the editor and acknowledges a subsequent plan save',async()=>{
    const {BudgetScreen}=await import('../mobile/src/screens/BudgetScreen');
    state.view=tracking;
    const screen=()=>React.createElement(BudgetScreen,{dark:false});
    let tree:any;
    await act(async()=>{tree=create(screen());});
    try{
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Edit expense Travel'}).props.onPress());
      const editor=()=>tree.root.findByType('Modal').findAllByType('Text').flatMap((n:any)=>n.children);
      expect(editor()).not.toContain('Saved');
      state.mutation={status:'saving',blocked:true};
      await act(async()=>tree.update(screen()));
      state.mutation={status:'completed',blocked:false};
      await act(async()=>tree.update(screen()));
      expect(editor()).toContain('Saved');
    }finally{act(()=>tree.unmount());}
  });
  it.each([['Corner Market','Corner Market','Mar 8, 2026 · Travel','Corner Market, Travel, Mar 8, 2026, '],[undefined,'Travel','Mar 8, 2026','Travel, Mar 8, 2026, ']])('titles a counted payment with its shop %s',async(merchant,title,detail,spoken)=>{
    const {BudgetActivityRow}=await import('../mobile/src/features/budget/BudgetControls');
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetActivityRow,{...activity[0],merchant,dark:false,currency:'CAD'}));});
    try{
      const lines=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
      expect(lines[0]).toBe(title);
      expect(lines).toContain(detail);
      expect(lines).toContain('−CAD\u00a0350.00');
      expect(tree.root.findByProps({accessible:true}).props.accessibilityLabel.startsWith(spoken)).toBe(true);
      expect(tree.root.findByProps({accessible:true}).props.accessibilityLabel).toContain(', Minus CAD 350.00.');
    }finally{act(()=>tree.unmount());}
  });
  it('names a missing rate once in both visible and spoken activity',async()=>{
    const {BudgetActivityRow}=await import('../mobile/src/features/budget/BudgetControls');
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetActivityRow,{...activity[0],dark:false,sourceCurrency:'CNY',currency:'CAD',activityMinor:null}));});
    try{
      const text=tree.root.findAllByType('Text').flatMap((node:any)=>node.children).join('');
      const spoken=tree.root.findByProps({accessible:true}).props.accessibilityLabel;
      for(const value of [text,spoken]){
        expect(value).toContain('rate unavailable');
        expect(value).not.toMatch(/approximate rate|Approx\. rate|rate date unavailable/);
      }
    }finally{act(()=>tree.unmount());}
  });
  it('shows only the saved status after an automatic budget reload',async()=>{
    state.view=envelope;
    const {BudgetScreen}=await import('../mobile/src/screens/BudgetScreen');
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetScreen,{dark:false}));});
    try{
      expect(JSON.stringify(tree.toJSON())).not.toContain('Refresh to see the latest data');
      expect(JSON.stringify(tree.toJSON())).toContain('Saved');
    }finally{act(()=>tree.unmount());}
  });
  it('passes the confirmed category to local Ask and reopens only its original route',async()=>{
    const home={visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId},ask:vi.fn()};
    const entry={};
    state.view=envelope;
    let tree:any;
    const open=async(route:object)=>act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:route}));});
    await open(entry);
    act(()=>tree.root.findByProps({accessibilityLabel:'Edit envelope Travel'}).props.onPress());
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Ask your ledger'}).props.onPress());
    expect(home.ask).toHaveBeenCalledWith({...march,filters:{category:'Travel',currency:null}},{budgetMode:'envelope',budgetRevision:2,periodKey:'month'});
    act(()=>tree.unmount());
    await open(entry);
    expect(tree.root.findAllByType('Modal')).toHaveLength(1);
    act(()=>tree.unmount());
    await open({});
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    act(()=>tree.unmount());
  });
  it.each([['envelope',envelope],['expense',tracking]] as const)('exposes plan progress and only selected-month payments in %s', (direction,view)=>{
    const tree=mount(view);
    try{
      expect(JSON.stringify(tree.toJSON())).toContain('150.00');
      act(()=>tree.root.findByProps({accessibilityLabel:'Edit '+direction+' Travel'}).props.onPress());
      const modal=JSON.stringify(tree.root.findByType('Modal').findAllByType('Text').map((n:any)=>n.children));
      expect(modal).toContain('150.00');
      expect(modal).toContain('Left in the Travel plan');
      expect(modal).toContain('Mar 8, 2026');
      expect(modal).not.toContain('Feb 28, 2026');
    }finally{act(()=>tree.unmount());}
  });
});
describe('Task 39 Budget reach',()=>{
  it.each([
    ['envelope',envelope,'Assignment for Travel','Close envelope editor'],
    ['expense',tracking,'Planned expense for Travel','Close plan editor'],
  ] as const)('narrows %s in place and retains a dirty amount after clearing', (kind,view,field,close)=>{
    const rows=Array.from({length:20},(_,i)=>({...view.summary.categories[0],category:'Books '+i}));
    const long={...view,summary:{...view.summary,categories:[...rows,...view.summary.categories]}};
    const writes=vi.fn();
    let tree:any;
    act(()=>{tree=create(React.createElement(kind==='expense'?TrackingContent:BudgetContent,
      {dark:true,currency:'CAD',view:long,busy:false,onWrite:writes,onCopy:vi.fn()}));});
    const control=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    const search=(value:string)=>act(()=>control('Search categories').props.onChangeText(value));
    const press=(label:string)=>act(()=>control(label).props.onPress());
    const edits=()=>tree.root.findAllByType('Pressable').filter((node:any)=>{
      if(!node.props.accessibilityLabel?.startsWith('Edit '+kind+' '))return false;
      for(let parent=node.parent;parent;parent=parent.parent)if(parent.props.style?.display==='none')return false;
      return true;
    }).map((node:any)=>node.props.accessibilityLabel);
    try{
      expect(edits()).toHaveLength(21);
      search(' ＴＲav ');
      const label='Edit '+kind+' Travel';
      expect(edits()).toEqual([label]);
      press(label);
      expect(tree.root.findAllByType('Modal')).toHaveLength(1);
      expect(JSON.stringify(tree.root.findByType('Modal').findAllByType('Text').map((n:any)=>n.children))).toContain('150.00');
      act(()=>control(field).props.onChangeText('173.45'));
      press(close);
      search('missing');
      expect(edits()).toEqual([]);
      expect(JSON.stringify(tree.toJSON())).toContain('No matching names found.');
      const clear=control('Clear search');
      expect(clear.props.style).toMatchObject({minHeight:48,minWidth:48});
      press('Clear search');
      expect(edits()).toHaveLength(21);
      press(label);
      expect(control(field).props.value).toBe('173.45');
      expect(writes).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
});
