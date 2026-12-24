import {renderNativeList} from './helpers/render-native-list';
import {describe,expect,it,vi} from 'vitest';
const confirmDiscard=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
const dismissKeyboard=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Keyboard:{isVisible:()=>false,dismiss:dismissKeyboard},Animated:{Value:class{setValue(){}},View:'AnimatedView',timing:()=>({start(){},stop(){}})},FlatList:renderNativeList,RefreshControl:'RefreshControl',Image:'Image',NativeModules:{NativeAccessibilityFocus:{focus:vi.fn()}},Platform:{OS:'android'},Alert:{alert:confirmDiscard},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:vi.fn()},findNodeHandle:(node:{handle:number}|null)=>node?.handle??null,StyleSheet:{create:(v:unknown)=>v}}));
// Runtime import keeps RN ambient declarations out of the independent React 18 web typecheck.
const viewModule='../mobile/src/features/finance/FinanceViews';
const {ReportPeriodPicker,OverviewView,ActivityView,RecurringView,Action}=await import(viewModule);
const {ManualEntryForm}=await import('../mobile/src/features/finance/ManualEntryForm');
const {PlanEditor}=await import('../mobile/src/features/finance/PlanEditor');
import {report,transaction,stream,states} from './fixtures/mobile-finance';
import {React,act,render,text,modalText,ready,actions,press} from './helpers/finance-views';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
// Named so that the tests read as what they look for.
const dayHeadings=(tree:any):string[]=>tree.root.findAll((node:any)=>node.type==='Text'&&node.props.accessibilityRole==='header').map((node:any)=>node.children.join(''));
const activityRows=(tree:any):any[]=>tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity:'));
const activityList=(tree:any,firstId:string)=>tree.root.find((node:any)=>typeof node.type!=='string'&&node.props.data?.[0]?.id===firstId&&node.props.renderItem);
it('leaves a button label its natural line height, because Android can otherwise hide its last word',()=>{
  const tree=render(Action,{dark:false,label:'Ask your ledger',onPress:()=>{}});
  expect(Object.assign({},...[tree.root.findByType('Text').props.style].flat(3).filter(Boolean)).lineHeight).toBeUndefined();
  // A growing label would take the whole row beside a message such as Undo.
  expect(Object.assign({},...[tree.root.findByType('Text').props.style].flat(3).filter(Boolean)).flexGrow).toBeUndefined();
  act(()=>tree.unmount());
});
describe('native financial view fixtures and accessibility',()=>{
  it('opens the same period picker from a compact chart label',()=>{
    const tree=render(ReportPeriodPicker,{dark:false,compactLabel:'Spending · Oct',report,lens:{window:'Month',include:false,source:null},onLens:vi.fn()});
    expect(text(tree)).toContain('Spending · Oct');
    press(tree,'Choose spending period');
    expect(tree.root.findByProps({accessibilityLabel:'Report window: Month'}).props.accessibilityState.checked).toBe(true);
    act(()=>tree.unmount());
  });
  it('opens one period sheet, keeps the committed range on cancel, and applies a preset',()=>{
    const onLens=vi.fn();
    const lens={window:'Month',include:false,source:null};
    const tree=render(OverviewView,{...actions,onLens,dark:false,state:ready(report),snapshot:null,lens,currencies:['CAD','CNY']});
    expect(tree.root.findAllByProps({accessibilityLabel:'Report window: Week'})).toHaveLength(0);
    const period=tree.root.findByProps({accessibilityLabel:'Choose spending period'});
    expect(period.props.accessibilityValue.text).toContain('Oct 1, 2026');
    act(()=>period.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Report window: Month'}).props.accessibilityState.checked).toBe(true);
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    expect(onLens).not.toHaveBeenCalled();
    act(()=>period.props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Report window: Week'}).props.onPress());
    expect(onLens).toHaveBeenCalledExactlyOnceWith({...lens,window:'Week'});
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    act(()=>tree.unmount());
  });
  it('uses the same refresh handler from the native overflow and Activity pull gesture',()=>{
    const reload=vi.fn();
    const tree=render(ActivityView,{...actions,onRetry:reload,dark:false,state:ready({items:[transaction],limit:50,nextCursor:null}),filters:{},selected:null});
    press(tree,'More options');
    const options=confirmDiscard.mock.calls.at(-1)![2];
    act(()=>options.find((option:any)=>option.text==='Refresh').onPress());
    act(()=>tree.root.findByType(renderNativeList).props.onRefresh());
    expect(reload).toHaveBeenCalledTimes(2);act(()=>tree.unmount());confirmDiscard.mockClear();
  });
  it('selects owner accounts independently of loaded pages and keeps an empty filtered page navigable',()=>{
    const onFilter=vi.fn(),filters={category:'Food',accountId:'other',from:'2026-03-01',to:'2026-03-08'};
    const accounts=['other','fixture_account','earlier'].map(id=>({id,displayName:'Cash',institution:id==='earlier'?'A':'Bank',currencies:['CAD']}));
    const tree=render(ActivityView,{...actions,onFilter,dark:false,accounts,filters,state:ready({items:[transaction],limit:50,nextCursor:'next'}),selected:null});
    expect(tree.root.findByType(renderNativeList).props.data).toEqual([]);
    expect(text(tree)).not.toContain('No activity matches this search.');
    expect(tree.root.findByProps({accessibilityLabel:'Load more Activity'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.accessibilityValue.text).toBe('3 active filters');
    press(tree,'Activity filters');
    expect(tree.root.findByProps({accessibilityLabel:'Account: 2 · Bank · Cash'}).props.accessibilityState.checked).toBe(true);
    press(tree,'Account: 1 · Bank · Cash');
    expect(onFilter).toHaveBeenLastCalledWith({...filters,accountId:'fixture_account'});
    press(tree,'Account: All');
    expect(onFilter).toHaveBeenLastCalledWith({...filters,accountId:null});
    act(()=>tree.update(React.createElement(ActivityView,{...actions,onFilter,dark:false,accounts:[],filters,state:ready({items:[transaction],limit:50,nextCursor:null}),selected:null})));
    expect(text(tree)).toContain('Account unavailable');
    expect(text(tree)).toContain('No activity matches this search.');
    press(tree,'Account: All');
    expect(onFilter).toHaveBeenCalledTimes(3);
    act(()=>tree.unmount());
  });
  it('bounds large account lists, searches across pages and preserves the selected ID and filters',()=>{
    const accounts=Array.from({length:500},(_,i)=>({id:'id-'+i,displayName:'Cash '+(i+1),institution:'Bank',currencies:['CAD']}));
    const filters={accountId:'id-499',query:'Cafe',from:'2026-03-01',to:'2026-03-08'};
    const onFilter=vi.fn();
    const tree=render(ActivityView,{...actions,onFilter,dark:true,accounts,filters,state:ready({items:[],limit:50,nextCursor:null}),selected:null});
    const button=(accessibilityLabel:string)=>tree.root.findByProps({accessibilityLabel});
    const radios=()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityRole==='radio'&&n.props.accessibilityLabel?.startsWith('Account: '));
    const search=(term:string)=>act(()=>button('Search accounts').props.onChangeText(term));
    expect(button('Activity filters').props.accessibilityValue.text).toBe('2 active filters');
    press(tree,'Activity filters');
    expect(button('Account').props.accessibilityValue.text).toBe('Bank · Cash 500');
    expect(radios()).toHaveLength(0);
    press(tree,'Account');
    expect(button('Account').props.accessibilityState.expanded).toBe(true);
    expect(radios()).toHaveLength(11);
    expect(text(tree)).toContain('1–10 of 500');
    expect(button('Previous accounts').props.disabled).toBe(true);
    press(tree,'Next accounts');
    expect(text(tree)).toContain('11–20 of 500');
    expect(radios()).toHaveLength(11);
    press(tree,'Previous accounts');
    expect(button('Account: Bank · Cash 1')).toBeTruthy();
    press(tree,'Next accounts');
    search('  CASH 500 ');
    expect(button('Account: Bank · Cash 500').props.accessibilityState.checked).toBe(true);
    search('missing');
    expect(text(tree)).toContain('No matching accounts.');
    expect(button('Account').props.accessibilityValue.text).toBe('Bank · Cash 500');
    expect(radios()).toHaveLength(1);
    expect(onFilter).not.toHaveBeenCalled();
    press(tree,'Account: All');
    expect(onFilter).toHaveBeenLastCalledWith({...filters,accountId:null});
    search('Cash 49');
    expect(text(tree)).toContain('1–10 of 11');
    press(tree,'Next accounts');
    expect(button('Next accounts').props.disabled).toBe(true);
    press(tree,'Account: Bank · Cash 499');
    expect(onFilter).toHaveBeenLastCalledWith({...filters,accountId:'id-498'});
    press(tree,'Account');press(tree,'Account');
    expect(button('Search accounts').props.value).toBe('');
    expect(text(tree)).toContain('1–10 of 500');
    act(()=>tree.unmount());
  });
  it('opens the review destination from its report count',()=>{
    const open=vi.fn();
    const tree=render(OverviewView,{...actions,onOpenReview:open,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    act(()=>tree.root.findByProps({accessibilityLabel:'1 transaction needs review'}).props.onPress());
    expect(open).toHaveBeenCalledOnce();
    act(()=>tree.unmount());
  });
  it('groups posted records by their reporting date without reordering them',()=>{
    const rows=[
      {...transaction,id:'a',occurredAt:'2026-10-17T12:00:00Z',merchant:'Morning'},
      {...transaction,id:'b',occurredAt:'2026-10-17T03:55:00Z',merchant:'Night'},
      {...transaction,id:'c',occurredAt:'2026-10-16T22:00:00Z',merchant:'Evening'},
    ];
    const onOpen=vi.fn();
    const tree=render(ActivityView,{...actions,onOpen,dark:false,state:ready({items:rows,nextCursor:null,limit:50}),timeZone:'America/Toronto',filters:{},selected:null});
    expect(dayHeadings(tree)).toEqual(['Oct 17, 2026','Oct 16, 2026']);
    for(const row of activityRows(tree)) act(()=>row.props.onPress());
    expect(onOpen.mock.calls).toEqual([['a'],['b'],['c']]);
    // Otherwise the search keyboard returns after the payment closes, over the tabs.
    expect(dismissKeyboard).toHaveBeenCalledTimes(3);
    // Otherwise the first tap after a search only closes the keyboard.
    expect(activityList(tree,'a').props.keyboardShouldPersistTaps).toBe('handled');
    act(()=>tree.unmount());
  });
  it('requests the next Activity cursor once after a user scroll, retaining the explicit load-more action',()=>{
    const load=vi.fn(),props={...actions,dark:false,onLoadMore:load,filters:{},selected:null};
    const page=(cursor:string)=>ready({items:[transaction],nextCursor:cursor,limit:50});
    const tree=render(ActivityView,{...props,state:page('p2')});
    const list=()=>tree.root.findByType(renderNativeList).props;
    act(()=>list().onEndReached());expect(load).not.toHaveBeenCalled();
    act(()=>{list().onScrollBeginDrag();list().onEndReached();list().onEndReached();});expect(load).toHaveBeenCalledTimes(1);
    act(()=>tree.update(React.createElement(ActivityView,{...props,state:page('p3')})));
    act(()=>list().onEndReached());expect(load).toHaveBeenCalledTimes(2);
    expect(tree.root.findByProps({accessibilityLabel:'Load more Activity'})).toBeTruthy();act(()=>tree.unmount());
  });
  it('selects a leap day in the manual draft by jumping to a year and month',()=>{
    const draft={accountId:'account',date:'2026-10-01',merchant:'Coffee',amount:'1.00',currency:'CAD',kind:'expense',direction:'out',category:'Food',note:''};
    const onDraft=vi.fn(),onSave=vi.fn();
    const tree=render(ManualEntryForm,{dark:true,accounts:[],draft,onDraft,mutation:{blocked:false,status:'ready'},onSave,onClose:()=>{}});
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.endsWith(', Choose date')).props.onPress());
    press(tree,'Choose year');
    act(()=>tree.root.findByProps({accessibilityLabel:'Calendar year'}).props.onChangeText('2024'));
    press(tree,'Go to year');
    press(tree,'Choose month');
    press(tree,'February 2024');
    press(tree,'February 29, 2024');
    expect(onDraft).toHaveBeenCalledExactlyOnceWith({...draft,date:'2024-02-29'});
    expect(onSave).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('keeps the recurring end-date calendar within the plan range',()=>{
    const draft={accountId:'account',merchant:'Coffee',amount:'1.00',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn(),onSave=vi.fn();
    const tree=render(PlanEditor,{dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:true,busy:false,onChange,onSave,onClose:()=>{}});
    press(tree,'Direction');
    press(tree,'Choose end date');
    expect(tree.root.findByProps({accessibilityLabel:'Previous month'}).props.disabled).toBe(true);
    expect(tree.root.findByProps({accessibilityLabel:'May 9, 2035'}).props.disabled).toBe(true);
    press(tree,'May 10, 2035');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({...draft,endDate:'2035-05-10'});
    expect(onSave).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('shows the recurring amount as the centred hero input and strips typed letters',()=>{
    const draft={accountId:'account',merchant:'Coffee',amount:'',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn();
    const tree=render(PlanEditor,{dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:true,busy:false,onChange,onSave:()=>{},onClose:()=>{}});
    const amount=tree.root.findByProps({accessibilityLabel:'Amount'});
    expect(amount.props.keyboardType).toBe('decimal-pad');
    act(()=>amount.props.onChangeText('a1b2'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({...draft,amount:'12'});
    act(()=>tree.unmount());
  });
  it('opens the currency pill to account currencies only and returns on choice',()=>{
    let draft:any={accountId:'account',merchant:'Coffee',amount:'1.00',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn((value:any)=>{draft=value;});
    const props=()=>({dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD','USD']}],editing:true,busy:false,onChange,onSave:()=>{},onClose:()=>{}});
    const tree=render(PlanEditor,props());
    const pill=tree.root.findAll((node:any)=>node.type==='Pressable'&&typeof node.props.accessibilityLabel==='string'&&node.props.accessibilityLabel.startsWith('CAD, Currency'))[0];
    expect(pill).toBeTruthy();
    act(()=>pill.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'USD'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'JPY'})).toHaveLength(0);
    press(tree,'USD');
    expect(draft.currency).toBe('USD');
    act(()=>tree.update(React.createElement(PlanEditor,props())));
    expect(tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='USD, Currency')).toHaveLength(1);
    act(()=>tree.unmount());
  });
  it('expands the Direction disclosure to choose direction and repeats',()=>{
    let draft:any={accountId:'account',merchant:'Coffee',amount:'1.00',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn((value:any)=>{draft=value;});
    const props=()=>({dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:true,busy:false,onChange,onSave:()=>{},onClose:()=>{}});
    const tree=render(PlanEditor,props());
    press(tree,'Direction');
    expect(tree.root.findByProps({accessibilityLabel:'Income'}).props.accessibilityState.checked).toBe(false);
    press(tree,'Income');
    expect(draft.direction).toBe('income');
    act(()=>tree.update(React.createElement(PlanEditor,props())));
    press(tree,'Weekly');
    expect(draft.frequency).toBe('weekly');
    act(()=>tree.unmount());
  });
  it('labels the Payee line and enables Save recurring plan only with an account and payee',()=>{
    const draft={accountId:'',merchant:'',amount:'1.00',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn(),onSave=vi.fn();
    const tree=render(PlanEditor,{dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:false,busy:false,onChange,onSave,onClose:()=>{}});
    expect(tree.root.findByProps({accessibilityLabel:'Payee'}).props.placeholder).toBe('Shop or person');
    const save=()=>tree.root.findByProps({accessibilityLabel:'Save recurring plan'});
    expect(save().props.disabled).toBe(true);
    act(()=>tree.update(React.createElement(PlanEditor,{dark:false,draft:{...draft,accountId:'account',merchant:'Coffee'},accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:false,busy:false,onChange,onSave,onClose:()=>{}})));
    expect(save().props.disabled).toBe(false);
    act(()=>save().props.onPress());
    expect(onSave).toHaveBeenCalledOnce();
    act(()=>tree.unmount());
  });
  it('keeps Direction expanded and does not refocus the amount after an account round-trip, and hides the footer on sub-steps',()=>{
    let draft:any={accountId:'account',merchant:'Coffee',amount:'1.00',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const onChange=vi.fn((value:any)=>{draft={...draft,...value};});
    const props=()=>({dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']},{id:'other',displayName:'Savings',currencies:['USD']}],editing:false,busy:false,onChange,onSave:()=>{},onClose:()=>{}});
    const tree=render(PlanEditor,props());
    press(tree,'Direction');
    expect(tree.root.findByProps({accessibilityLabel:'Income'})).toBeTruthy();
    press(tree,'Account');
    expect(tree.root.findAllByProps({accessibilityLabel:'Save recurring plan'})).toHaveLength(0);
    press(tree,'Savings · USD');
    expect(tree.root.findByProps({accessibilityLabel:'Income'})).toBeTruthy();
    expect(draft.accountId).toBe('other');
    act(()=>tree.unmount());
  });
  it('marks the amount field invalid when the save is rejected for the amount',()=>{
    const draft={accountId:'account',merchant:'Coffee',amount:'0',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2035-05-10',endDate:null};
    const border=(amountError:boolean)=>{
      const tree=render(PlanEditor,{dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:true,busy:false,amountError,onChange:()=>{},onSave:()=>{},onClose:()=>{}});
      const amount=tree.root.findByProps({accessibilityLabel:'Amount'});
      const color=[amount.props.style].flat(2).filter(Boolean).map((entry:any)=>entry?.borderColor).filter(Boolean).pop();
      act(()=>tree.unmount());
      return color;
    };
    expect(border(true)).toBeDefined();
    expect(border(true)).not.toBe(border(false));
  });
  it('prefills the edited plan and renders feedback once above the fields',()=>{
    const draft={accountId:'account',merchant:'Transit',amount:'0',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2026-10-10',endDate:null};
    const feedback=React.createElement('Text',{accessibilityRole:'alert'},'Enter a valid amount greater than zero.');
    const tree=render(PlanEditor,{dark:false,draft,accounts:[{id:'account',displayName:'Account',currencies:['CAD']}],editing:true,busy:false,onChange:()=>{},onSave:()=>{},onClose:()=>{},feedback});
    expect(tree.root.findByProps({accessibilityLabel:'Amount',value:'0'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Payee'}).props.value).toBe('Transit');
    expect(tree.root.findAll((node:any)=>node.props.accessibilityRole==='alert')).toHaveLength(1);
    act(()=>tree.unmount());
  });
  it('visually distinguishes actions from selection controls in both themes',()=>{
    for(const dark of [false,true]){
      const button=render(Action,{dark,label:'Save',onPress:()=>{}});
      const choice=render(Action,{dark,label:'Expense',radio:true,selected:false,onPress:()=>{}});
      const selected=render(Action,{dark,label:'Expense',radio:true,selected:true,onPress:()=>{}});
      const primary=render(Action,{dark,label:'Save',variant:'primary',onPress:()=>{}}),danger=render(Action,{dark,label:'Delete',variant:'danger',onPress:()=>{}});
      const b=button.root.findByType('Pressable'),c=choice.root.findByType('Pressable'),s=selected.root.findByType('Pressable');
      expect(b.props.style.backgroundColor).not.toBe(c.props.style.backgroundColor);
      expect(primary.root.findByType('Pressable').props.style.backgroundColor).not.toBe(b.props.style.backgroundColor);
      expect(danger.root.findByType('Pressable').props.style.backgroundColor).not.toBe(b.props.style.backgroundColor);
      expect(s.props.accessibilityState.checked).toBe(true);
      expect(s.props.style.backgroundColor).not.toBe(c.props.style.backgroundColor);
      act(()=>{button.unmount();choice.unmount();selected.unmount();primary.unmount();danger.unmount();});
    }
  });

  it('distinguishes currency choices from the more-currencies disclosure',()=>{
    const draft={accountId:'account',date:'2026-11-07',merchant:'Coffee',amount:'1.00',currency:'CAD',kind:'expense',direction:'out',category:'Food',note:''};
    const account={id:'account',displayName:'Bank',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null};
    const tree=render(ManualEntryForm,{dark:false,accounts:[account],draft,onDraft:()=>{},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose:()=>{}});
    press(tree,'CAD, Currency');
    const choice=tree.root.findByProps({accessibilityLabel:'CAD'}),more=tree.root.findByProps({accessibilityLabel:'More currencies'});
    expect(choice.props.accessibilityRole).toBe('radio');expect(choice.findByProps({testID:'selection-indicator'})).toBeTruthy();
    expect(more.props.accessibilityRole).toBe('button');expect(more.props.accessibilityState.expanded).toBe(false);expect(more.props.style.borderWidth).toBe(0);
    act(()=>more.props.onPress());expect(tree.root.findByProps({accessibilityLabel:'Hide currencies'}).props.accessibilityState.expanded).toBe(true);
    act(()=>tree.unmount());
  });

  it('shows category and note as read-only when the full editor is available',()=>{
    const selected={...transaction,editRevision:0,sourceAmountMinor:'-1234',accountId:'acct',category:'Food',note:'Dinner'};
    const onEdit=vi.fn(),onDelete=vi.fn();
    const tree=render(ActivityView,{...actions,dark:false,state:ready({items:[selected],nextCursor:null,limit:50}),filters:{},selected,draft:{category:'Food',note:'Dinner'},mutation:{blocked:false,status:'ready'},onEdit,onDelete});
    expect(tree.root.findByProps({accessibilityLabel:'Edit transaction'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Save annotation'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Note'})).toHaveLength(0);
    const detail=modalText(tree);
    expect(detail).toEqual(expect.arrayContaining(['Category','Food','Note','Dinner']));
    expect(detail.indexOf('Dinner')).toBeLessThan(detail.indexOf('Edit transaction'));
    expect(detail.indexOf('Food')).toBeLessThan(detail.indexOf('Delete transaction'));
    press(tree,'Edit transaction');press(tree,'Delete transaction');
    expect(onEdit).toHaveBeenCalledTimes(1);expect(onDelete).toHaveBeenCalledTimes(1);
    act(()=>tree.unmount());
  });
  it('shows the original and converted amounts together in the payment detail',()=>{
    const cny={...transaction,id:'cny-detail',currency:'CNY',signedMinorUnits:'6649',sourceAmountMinor:'-6649',kind:'expense',merchant:'Maple Kitchen'};
    const evidence={id:cny.id,accountId:'acct',revision:0,annotationRevision:cny.revision,date:'2026-10-17',source:'alert',merchant:'Maple Kitchen',category:'Food',kind:'expense' as const,status:'confirmed' as const,currency:'CNY',sourceMinorUnits:-6649,spendingMinorUnits:6649,convertedMinorUnits:1263,requestedDate:'2026-10-17',effectiveDate:'2026-10-17',snapshotDigest:'a'.repeat(64),reason:'converted' as const};
    const tree=render(ActivityView,{...actions,dark:false,state:ready({items:[cny],nextCursor:null,limit:50}),filters:{},selected:cny,draft:{category:'Food',note:''},mutation:{blocked:false,status:'ready'},onEdit:()=>{},evidenceById:new Map([[cny.id,evidence]]),reportingCurrency:'CAD'});
    const detail=modalText(tree);
    expect(detail).toContain('−CNY\u00a066.49');
    expect(detail).toContain('−CAD\u00a012.63');
    expect(detail).toContain('Converted');
    act(()=>tree.unmount());
  });
  it('shows no converted amount when the rate is missing, without fabricating one',()=>{
    const cny={...transaction,id:'cny-missing',currency:'CNY',signedMinorUnits:'6649',sourceAmountMinor:'-6649',kind:'expense',merchant:'Maple Kitchen'};
    const evidence={id:cny.id,accountId:'acct',revision:0,annotationRevision:cny.revision,date:'2026-10-17',source:'alert',merchant:'Maple Kitchen',category:'Food',kind:'expense' as const,status:'confirmed' as const,currency:'CNY',sourceMinorUnits:-6649,spendingMinorUnits:6649,convertedMinorUnits:null,requestedDate:'2026-10-17',effectiveDate:null,snapshotDigest:null,reason:'rate_unavailable' as const};
    const tree=render(ActivityView,{...actions,dark:false,state:ready({items:[cny],nextCursor:null,limit:50}),filters:{},selected:cny,draft:{category:'Food',note:''},mutation:{blocked:false,status:'ready'},onEdit:()=>{},evidenceById:new Map([[cny.id,evidence]]),reportingCurrency:'CAD'});
    const detail=modalText(tree);
    expect(detail).toContain('−CNY\u00a066.49');
    expect(detail).toContain('No converted amount');
    expect(detail.join(' ')).not.toContain('12.63');
    act(()=>tree.unmount());
  });
  it('shows ledger time and discloses the stored timestamp, without the revision, on demand',()=>{
    const selected={...transaction,occurredAt:'2026-10-17T01:30:00.123Z',note:'  '};
    const props={...actions,dark:false,timeZone:'America/Toronto',state:ready({items:[selected],nextCursor:null,limit:50}),filters:{},selected,draft:{category:'Food',note:'  '},mutation:{blocked:false,status:'ready'},onEdit:()=>{}};
    const tree=render(ActivityView,props);
    const disclosure=()=>tree.root.findByProps({accessibilityLabel:'Technical details'});
    expect(disclosure().props.accessibilityRole).toBe('button');
    expect(disclosure().props.accessibilityState.expanded).toBe(false);
    expect(modalText(tree)).toContain('Oct 16, 2026, 9:30 PM EDT · Expense');
    expect(modalText(tree)).not.toContain('Note');
    expect(modalText(tree)).not.toContain('Revision');
    expect(modalText(tree)).not.toContain(selected.occurredAt);
    press(tree,'Technical details');
    expect(disclosure().props.accessibilityState.expanded).toBe(true);
    expect(modalText(tree)).toEqual(expect.arrayContaining(['Source','Plaid','Stored timestamp',selected.occurredAt]));
    expect(modalText(tree)).not.toContain('Revision');
    press(tree,'Technical details');
    expect(disclosure().props.accessibilityState.expanded).toBe(false);
    expect(modalText(tree)).not.toContain(selected.occurredAt);
    act(()=>tree.update(React.createElement(ActivityView,{...props,selected:{...selected,occurredAt:'2026-10-17'}})));
    expect(modalText(tree)).toContain('Oct 17, 2026 · Expense');
    act(()=>tree.unmount());
  });
  it.each([
    {dark:false, ink:'#092324', accent:'#00654E'},
    {dark:true, ink:'#F1FAF7', accent:'#6CF1C1'},
  ])('uses the active canvas for chart controls, values and scrub marks (dark=$dark)',({dark,ink,accent})=>{
    const tree=render(OverviewView,{...actions,dark,state:ready(report),snapshot:null,lens:{window:'Month',source:null,include:false},currencies:['CAD','CNY']});
    const labels=tree.root.findAllByType('Text');
    const style=(node:any)=>Object.assign({},...[node.props.style].flat(Infinity));
    const total=labels.find((node:any)=>style(node).fontSize===48);
    expect(style(total)).toMatchObject({color:ink,fontFamily:'Manrope-670'});
    const breakdown=labels.find((node:any)=>node.children.join('')==='Daily breakdown');
    expect(style(breakdown).color).toBe(accent);
    const selected=tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityState?.selected && node.props.accessibilityLabel?.includes(', CAD,'));
    expect(selected.props.android_ripple.color).toBe(accent+'29');
    act(()=>tree.unmount());
  });
  it('labels CNY spending bars and gives them Android touch feedback',()=>{
    const cnyReport={...report,dailyTotals:[{date:'2026-10-17',currency:'CNY',confirmedMinorUnits:'2000',provisionalMinorUnits:'0'}]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(cnyReport),snapshot:null,lens:{window:'Month',source:null,include:false},currencies:['CAD','CNY']});
    const bar=tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.includes(', CNY,'))[0];
    expect(bar.props.accessibilityLabel).toContain(', CNY,');
    expect(bar.props.android_ripple?.color).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('gives the report filters immediate Android touch feedback in both themes',()=>{
    for(const dark of [false,true]){
      const tree=render(OverviewView,{...actions,dark,state:ready(report),snapshot:null,lens:{window:'Month',source:null,include:false},currencies:['CAD','CNY']});
      expect(tree.root.findByProps({accessibilityLabel:'Report filters'}).props.android_ripple?.color).toBeTruthy();
      act(()=>tree.unmount());
    }
  });
  it('dismisses an unchanged Activity detail on backdrop press and confirms a dirty draft',()=>{
    const onClose=vi.fn();
    const props={...actions,onClose,dark:false,state:ready({items:[transaction],nextCursor:null,limit:50}),filters:{},selected:transaction,draft:{category:transaction.category??'',note:transaction.note??''},mutation:{blocked:false,status:'ready'}};
    const tree=render(ActivityView,props);
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Activity detail'}).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
    act(()=>tree.update(React.createElement(ActivityView,{...props,draft:{category:'Changed',note:''}})));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Activity detail'}).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);expect(confirmDiscard).toHaveBeenCalled();
  });
  it('uses the same guarded close for Back and preserves a draft while saving',()=>{
    confirmDiscard.mockClear();const onClose=vi.fn();
    const props={...actions,onClose,dark:false,state:ready({items:[transaction],nextCursor:null,limit:50}),filters:{},selected:transaction,draft:{category:'Changed',note:''},mutation:{blocked:false,status:'ready'}};
    const tree=render(ActivityView,props);
    act(()=>tree.root.findAllByType('Modal')[0].props.onRequestClose());
    expect(confirmDiscard).toHaveBeenCalledTimes(1);expect(onClose).not.toHaveBeenCalled();
    act(()=>confirmDiscard.mock.calls[0][2][1].onPress());expect(onClose).toHaveBeenCalledTimes(1);
    act(()=>tree.update(React.createElement(ActivityView,{...props,mutation:{blocked:true,status:'saving'}})));
    act(()=>tree.root.findAllByType('Modal')[0].props.onRequestClose());expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Choose category')[0].props.disabled).toBe(true);
    expect(tree.root.findByProps({accessibilityLabel:'Note'}).props.editable).toBe(false);
  });
  it('does not claim an uncertain Activity save was unsuccessful',()=>{
    confirmDiscard.mockClear();
    const props={...actions,dark:false,state:ready({items:[transaction],nextCursor:null,limit:50}),filters:{},selected:transaction,draft:{category:'Changed',note:''},mutation:{blocked:true,status:'reconciliation_required'}};
    const tree=render(ActivityView,props);
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Activity detail'}).props.onPress());
    expect(confirmDiscard.mock.calls[0][1]).not.toContain('have not been saved');
  });
  it('protects a changed recurring plan from outside dismissal',()=>{
    confirmDiscard.mockClear();const onClose=vi.fn();
    const draft={accountId:'a',currency:'CAD',merchant:'',amount:'',direction:'expense',frequency:'monthly',startDate:'2026-11-01',endDate:null,enabled:true};
    const props={dark:false,draft,accounts:[],editing:false,busy:false,onChange:()=>{},onSave:()=>{},onClose};
    const tree=render(PlanEditor,props);
    act(()=>tree.update(React.createElement(PlanEditor,{...props,draft:{...draft,merchant:'Coffee'}})));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Add recurring plan'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalledTimes(1);expect(onClose).not.toHaveBeenCalled();
    act(()=>tree.update(React.createElement(PlanEditor,{...props,saving:true,draft:{...draft,merchant:'Coffee'}})));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Add recurring plan'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalledTimes(1);expect(onClose).not.toHaveBeenCalled();
  });
  it('labels manual fields and lets a transfer specify its direction',()=>{
    let draft={accountId:'account',date:'2026-11-07',merchant:'Coffee',amount:'12.34',currency:'CAD',kind:'transfer',direction:'out',category:'Food',note:''};
    const account={id:'account',displayName:'Chequing',institution:'Bank',instrument:null,currencies:['CAD','USD'],lastSuccessfulSyncAt:null};
    const props=()=>({dark:false,accounts:[account],draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.keyboardType).toBe('decimal-pad');
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='Type').props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Transfer'}).props.accessibilityState.selected).toBe(true);
    act(()=>tree.root.findByProps({accessibilityLabel:'Into account'}).props.onPress());
    expect(draft.direction).toBe('in');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    expect(tree.root.findByProps({accessibilityLabel:'Into account'}).props.accessibilityState.selected).toBe(true);
    act(()=>tree.update(React.createElement(ManualEntryForm,{...props(),mutation:{blocked:true,status:'reconciliation_required'}})));
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.editable).toBe(false);
    expect(tree.root.findByProps({accessibilityLabel:'Close'}).props.onPress).toBeTypeOf('function');
  });
  it('confirms before dismissing a changed manual transaction',()=>{
    confirmDiscard.mockClear();const onClose=vi.fn();
    const initial={accountId:'account',date:'2026-11-07',merchant:'',amount:'',currency:'CAD',kind:'expense',direction:'out',category:'',note:''};
    const account={id:'account',displayName:'Chequing',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null};
    const props={dark:false,accounts:[account],draft:initial,onDraft:()=>{},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose};
    const tree=render(ManualEntryForm,props);
    act(()=>tree.update(React.createElement(ManualEntryForm,{...props,draft:{...initial,merchant:'Coffee'}})));
    act(()=>tree.root.findByProps({accessibilityLabel:'Close'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalled();expect(onClose).not.toHaveBeenCalled();
  });
  it('offers quick currencies and searches additional supported currencies',()=>{
    let draft={accountId:'account',date:'2026-11-07',merchant:'Coffee',amount:'12',currency:'CNY',kind:'expense',direction:'out',category:'Food',note:''};
    const account={id:'account',displayName:'BOC',institution:'Bank',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null};
    const props=()=>({dark:false,accounts:[account],draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    act(()=>tree.root.findByProps({accessibilityLabel:'CNY, Currency'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'USD'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'More currencies'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Search currencies'}).props.onChangeText('euro'));
    act(()=>tree.root.findByProps({accessibilityLabel:'EUR'}).props.onPress());
    expect(draft.currency).toBe('EUR');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    act(()=>tree.root.findByProps({accessibilityLabel:'EUR, Currency'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'EUR'}).props.accessibilityState.selected).toBe(true);
  });
  it('keeps the selection on picker cancellation and defaults when changing accounts',()=>{
    let draft={accountId:'boc',date:'2026-11-07',merchant:'Coffee',amount:'1.01',currency:'CNY',kind:'expense',direction:'out',category:'Food',note:''};
    const accounts=[{id:'boc',displayName:'BOC',institution:'Bank',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null},{id:'rbc',displayName:'RBC',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null}];
    const save=vi.fn(),props=()=>({dark:false,accounts,draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:save,onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    act(()=>tree.root.findByProps({accessibilityLabel:'CNY, Currency'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'More currencies'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Hide currencies'}).props.onPress());
    expect(draft.currency).toBe('CNY');
    act(()=>tree.root.findByProps({accessibilityLabel:'JPY'}).props.onPress());
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    act(()=>tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress());
    expect(save).not.toHaveBeenCalled();
    act(()=>tree.root.findByProps({accessibilityLabel:'Account'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Bank · RBC · CAD'}).props.onPress());
    expect(draft.currency).toBe('CAD');
  });
  it('prevents invalid currency precision from being submitted',()=>{
    const onSave=vi.fn();
    const draft={accountId:'account',date:'2026-11-07',merchant:'Coffee',amount:'1.001',currency:'CAD',kind:'expense',direction:'out',category:'Food',note:''};
    const account={id:'account',displayName:'Chequing',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null};
    const tree=render(ManualEntryForm,{dark:false,accounts:[account],draft,onDraft:()=>{},mutation:{blocked:false,status:'ready'},onSave,onClose:()=>{}});
    act(()=>tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress());
    expect(onSave).not.toHaveBeenCalled();expect(text(tree)).toContain('Check the decimal places');
  });
  it('discards pending Activity dates on Back and applies only valid calendar bounds',()=>{
    const onFilter=vi.fn(),filters={query:'Cafe',currency:'CAD',accountId:'other'};
    const props={...actions,dark:false,onFilter,state:ready({items:[],nextCursor:null,limit:50}),filters,selected:null};
    const tree=render(ActivityView,props);
    const input=(label:string)=>tree.root.findByProps({accessibilityLabel:label+' date (YYYY-MM-DD)'});
    const edit=(label:string,date:string)=>act(()=>input(label).props.onChangeText(date));
    press(tree,'Activity filters');press(tree,'Custom date range');
    edit('Start','2026-03-08');edit('End','2026-03-07');
    expect(tree.root.findByProps({accessibilityLabel:'Apply range'}).props.disabled).toBe(true);
    press(tree,'Apply range');
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    expect(onFilter).not.toHaveBeenCalled();
    press(tree,'Activity filters');press(tree,'Custom date range');
    expect(input('Start').props.value).toBe('');
    edit('Start','2026-02-29');edit('End','2026-03-08');
    expect(tree.root.findByProps({accessibilityLabel:'Apply range'}).props.disabled).toBe(true);
    edit('Start','2026-03-08');press(tree,'Apply range');
    const applied={...filters,from:'2026-03-08',to:'2026-03-08'};
    expect(onFilter).toHaveBeenCalledExactlyOnceWith(applied);
    act(()=>tree.update(React.createElement(ActivityView,{...props,filters:applied})));
    press(tree,'Dismiss Activity filters');
    expect(tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.accessibilityValue.text).toBe('3 active filters');
    expect(text(tree)).toContain('Mar 8, 2026');
    act(()=>tree.root.findByProps({accessibilityLabel:'Search merchant, account, status'}).props.onChangeText('Tea'));
    expect(onFilter).toHaveBeenLastCalledWith({...applied,query:'Tea'});
    press(tree,'Activity filters');press(tree,'Full history');
    expect(onFilter).toHaveBeenLastCalledWith({...filters,from:null,to:null});
    act(()=>tree.unmount());
  });
  it('keeps drill-in dates fixed when changing Activity search',()=>{
    const filters={from:'2026-03-08',to:'2026-03-09',category:'Food'},onFilter=vi.fn();
    const tree=render(ActivityView,{...actions,dark:true,onFilter,state:ready({items:[],nextCursor:null,limit:50}),filters,selected:null,dateLocked:true});
    press(tree,'Activity filters');
    for(const label of ['Full history','Custom date range'])expect(tree.root.findAllByProps({accessibilityLabel:label})).toHaveLength(0);
    press(tree,'Dismiss Activity filters');
    act(()=>tree.root.findByProps({accessibilityLabel:'Search merchant, account, status'}).props.onChangeText('Tea'));
    expect(onFilter).toHaveBeenCalledExactlyOnceWith({...filters,query:'Tea'});
    act(()=>tree.unmount());
  });
  it('keeps independent Activity facets available across selection, loading and reset',()=>{
    const cny={...transaction,id:'cny',currency:'CNY',category:'Travel',status:'provisional',sourceLabel:'capture'};
    const facetRows=[transaction,cny];let filters:any={};
    const props=(state:unknown)=>({...actions,dark:false,state,filters,facetRows,selected:null,onFilter:(value:unknown)=>{filters=value;}});
    const tree=render(ActivityView,props(ready({items:facetRows,nextCursor:null,limit:50})));
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Activity filters')[0].props.onPress());
    const labels=()=>tree.root.findAll((n:any)=>n.type==='Pressable').map((n:any)=>n.props.accessibilityLabel);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Currency: CAD')[0].props.onPress());
    act(()=>tree.update(React.createElement(ActivityView,props({phase:'loading',data:null,message:null}))));
    expect(labels()).toEqual(expect.arrayContaining(['Currency: CAD','Currency: CNY','Category: Travel','State: Provisional','Source: Capture']));
    act(()=>tree.update(React.createElement(ActivityView,props(ready({items:[transaction],nextCursor:null,limit:50})))));
    expect(labels()).toContain('Currency: CNY');
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Currency: CNY')[0].props.onPress());
    expect(filters.currency).toBe('CNY');
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Currency: All')[0].props.onPress());
    act(()=>tree.update(React.createElement(ActivityView,props(ready({items:[],nextCursor:null,limit:50})))));
    expect(filters.currency).toBeNull();expect(labels()).toContain('Currency: CAD');expect(labels()).toContain('Currency: CNY');
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Activity filters'}).props.onPress());
    expect(labels()).not.toContain('Currency: CNY');
  });
  const retries=(tree:any)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Refresh Activity');
  const words=(tree:any)=>tree.root.findAllByType('Text').map((n:any)=>n.children.join('')).join(' | ');
  const spinners=(tree:any)=>tree.root.findAll((n:any)=>n.type==='ActivityIndicator');
  it('shows only a circle on the first load, with its name for a screen reader',()=>{
    const tree=render(ActivityView,{...actions,dark:false,state:{phase:'loading',data:null,message:null},filters:{},selected:null});
    expect(spinners(tree).map((n:any)=>[n.props.accessibilityLabel,n.props.accessibilityLiveRegion])).toEqual([['Loading Activity','polite']]);
    expect(words(tree)).not.toContain('Loading');expect(retries(tree)).toHaveLength(0);
  });
  it('keeps the list still while it reloads after a save or a delete',()=>{
    const data={items:[transaction],nextCursor:null,limit:50},view={...actions,dark:false,filters:{},selected:null};
    const tree=render(ActivityView,{...view,state:ready(data)}),before=words(tree);
    act(()=>tree.update(React.createElement(ActivityView,{...view,state:{phase:'loading',data,message:null}})));
    expect(before).toContain(transaction.merchant);expect(words(tree)).toBe(before);expect(spinners(tree)).toHaveLength(0);expect(retries(tree)).toHaveLength(0);
    expect(tree.root.findAll((n:any)=>n.props.refreshing===true&&n.props.onRefresh).length).toBeGreaterThan(0);
    act(()=>tree.update(React.createElement(ActivityView,{...view,state:{phase:'offline',data,message:'Recoverable fixture status'}})));
    expect(text(tree)).toContain('Recoverable fixture status');expect(retries(tree)).toHaveLength(1);
  });
  it.each(['offline','error','locked'])('renders %s with a labeled retry and live status',phase=>{
    const tree=render(ActivityView,{...actions,dark:false,state:{phase,data:null,message:'Recoverable fixture status'},filters:{},selected:null});
    expect(text(tree)).toContain('Recoverable fixture status');
    expect(tree.root.findAll((n:any)=>n.props.accessibilityLiveRegion==='polite').length).toBeGreaterThan(0);
    expect(retries(tree)).toHaveLength(1);
  });
  it('shows a compact reporting-timezone date and one source currency per Activity row',()=>{
    const occurredAt='2026-10-17T02:05:01.234Z';
    const rows=[{...transaction,occurredAt},{...transaction,id:'exceptional',status:'needs_review',merchant:'Pending store'}];
    const view={...actions,dark:false,state:ready({items:rows,nextCursor:null,limit:50}),timeZone:'America/Toronto',filters:{},selected:null};
    const tree=render(ActivityView,view);
    const [row,exceptional]=activityRows(tree);
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).not.toContain(transaction.status);
    expect(row.props.accessibilityLabel).toContain('Source:');
    const rowText=row.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ');
    expect(rowText).toContain(transaction.merchant);
    expect(rowText).toContain('−CAD\u00a010.00');
    expect(rowText.match(/CAD/g)).toHaveLength(1);
    expect(row.props.accessibilityLabel).toContain('Oct 16, 2026');
    expect(rowText).not.toContain('Oct 16, 2026');
    expect(rowText).not.toContain(occurredAt);
    expect(rowText).not.toContain('confirmed');
    expect(exceptional.props.accessibilityLabel).toContain('Needs review');
    const detail=render(ActivityView,{...view,selected:rows[0]});
    expect(modalText(detail).join(' ')).toContain('Oct 16, 2026, 10:05 PM EDT · Expense');
    expect(modalText(detail)).toContain('Confirmed');
  });
  it('opens the actual transaction and exposes editable labeled fields with draft preservation',()=>{
    let opened='';let saved:any;
    const tree=render(ActivityView,{...actions,onOpen:(id:string)=>{opened=id;},onSave:()=>{saved=true;},dark:false,state:ready({items:[transaction],nextCursor:'fixture_cursor',limit:50}),filters:{},selected:transaction,draft:{category:'Food',note:'Keep me'},mutation:{blocked:false,status:'revision_conflict'}});
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open activity'))[0].props.onPress());
    expect(opened).toBe('fixture_tx');
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Choose category')).toHaveLength(1);expect(text(tree)).toContain('Food');
    expect(text(tree)).toContain('Keep me');expect(text(tree)).toContain('changed elsewhere');
    expect(text(tree)).toContain('Changes affect only the category and note.');
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Save annotation')[0].props.disabled).toBe(true);
    expect(tree.root.findAll((n:any)=>n.type==='Modal')[0].props.onRequestClose).toBeTypeOf('function');
  });
  it.each(states)('renders recurring %s source state without inventing estimates',state=>{
    const tree=render(RecurringView,{...actions,dark:false,state:ready({page:{items:[],nextCursor:null,limit:50,state,checkedAt:null,sourceUpdatedAt:null,lastError:null,coverageWarnings:[]},summary:null}),filters:{},currencies:['CAD','CNY','JPY']});
    expect(text(tree)).toContain(state==='empty'?'No recurring streams':state==='waiting'?'still being prepared':state==='incomplete'?'incomplete':state==='stale'?'last good':state==='unavailable'?'unavailable':'reported an error');
  });
  it('shows only non-zero recurring summary amounts and explains empty sections',()=>{
    const money=[{currency:'CAD',amountMinor:'0'},{currency:'CNY',amountMinor:'-1250'},{currency:'JPY',amountMinor:'0'}];
    const summary={monthlyByCurrency:money,yearlyByCurrency:money,subscriptionByCurrency:[{currency:'CAD',amountMinor:'0'}],actualCostByCurrency:[{currency:'JPY',amountMinor:'700'},{currency:'CAD',amountMinor:'0'}],upcoming:[],latestPaymentChanges:[],streamCount:1,coverageWarnings:[],checkedAt:null,sourceUpdatedAt:null,lastError:null,state:'ready'};
    const page={items:[],nextCursor:null,limit:50,state:'ready',coverageWarnings:[],checkedAt:null,sourceUpdatedAt:null,lastError:null};
    const tree=render(RecurringView,{...actions,dark:false,state:ready({page,summary}),filters:{},currencies:['CAD','CNY','JPY']});
    const labels=tree.root.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join(''));
    expect(labels.filter((v:string)=>/CNY\s/.test(v))).toHaveLength(2);
    expect(labels.filter((v:string)=>/JPY\s/.test(v))).toHaveLength(1);
    expect(labels.filter((v:string)=>/CAD\s/.test(v))).toHaveLength(0);
    expect(labels.find((v:string)=>v.includes('12.50'))).toMatch(/^−CNY\s12\.50$/);
    expect(labels).toContain('No non-zero totals.');
  });
  it('keeps recurring refresh reachable in a route, standalone, and after a failed read',async()=>{
    const {RouteRefreshFrame}=await import('../mobile/src/components/ui/RouteRefresh');
    const reload=vi.fn(),retry=vi.fn();
    const props={...actions,dark:false,state:ready({page:null,summary:null}),filters:{},currencies:[],onRouteRefresh:reload,onRetry:retry};
    const child=(state:unknown)=>React.createElement(RecurringView,{...props,state});
    const frame=(state:unknown)=>React.createElement(RouteRefreshFrame,{dark:false,scrollRef:{current:null},header:(menu:unknown)=>menu},child(state));
    const tree=render(RecurringView,props);
    press(tree,'Refresh Recurring');expect(retry).toHaveBeenCalledTimes(1);
    act(()=>tree.update(frame(props.state)));
    expect(tree.root.findAllByProps({accessibilityLabel:'Refresh Recurring'})).toHaveLength(0);
    await act(()=>tree.root.findByType('ScrollView').props.refreshControl.props.onRefresh());
    expect(reload).toHaveBeenCalledOnce();
    act(()=>tree.update(frame({phase:'error',message:'Unavailable',data:null})));
    press(tree,'Refresh Recurring');expect(retry).toHaveBeenCalledTimes(2);
    act(()=>tree.unmount());
  });
  it('dismisses recurring selection outside unless a save is running',()=>{
    const onClose=vi.fn(),props={...actions,onClose,dark:false,state:ready({page:null,summary:null}),filters:{},currencies:[],selected:stream,mutation:{blocked:false,status:'ready'}};
    const tree=render(RecurringView,props);
    act(()=>tree.root.findByProps({accessibilityLabel:`Dismiss ${stream.merchantName}`}).props.onPress());expect(onClose).toHaveBeenCalledTimes(1);
    act(()=>tree.update(React.createElement(RecurringView,{...props,mutation:{blocked:true,status:'saving'}})));
    act(()=>tree.root.findByProps({accessibilityLabel:`Dismiss ${stream.merchantName}`}).props.onPress());expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('renders recurring monthly/yearly/subscription/actual separately and opens the stream',()=>{
    let id='';
    const money=[{currency:'CAD',amountMinor:'1000'}];
    const tree=render(RecurringView,{...actions,onOpen:(value:string)=>{id=value;},dark:false,state:ready({page:{items:[stream],nextCursor:'next',limit:50,state:'ready',coverageWarnings:['Limited coverage'],checkedAt:'2026-10-17T12:00:00.000Z',sourceUpdatedAt:null,lastError:null},summary:{monthlyByCurrency:money,yearlyByCurrency:[{currency:'CAD',amountMinor:'12000'}],subscriptionByCurrency:money,actualCostByCurrency:[{currency:'CAD',amountMinor:'800'}],upcoming:[{stream,nextExpectedAmountMinor:'1000'}],latestPaymentChanges:[stream],streamCount:1,state:'ready',coverageWarnings:[],checkedAt:'2026-10-17',sourceUpdatedAt:null,lastError:null}}),filters:{},currencies:['CAD']});
    expect(text(tree)).toMatch(/Checked.*Oct 17, 2026, \d/);expect(text(tree)).not.toContain('T12:00');expect(text(tree)).toContain('Expected yearly');expect(text(tree)).toContain('Actual posted cost');expect(text(tree)).toMatch(/CAD\s8\.00/);expect(text(tree)).not.toMatch(/\+CAD\s8\.00/);expect(tree.root.findAll((n:any)=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='Expected yearly')).toHaveLength(1);expect(text(tree)).toContain('Limited coverage');
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open recurring'))[0].props.onPress());expect(id).toBe('fixture_stream');
  });
});
