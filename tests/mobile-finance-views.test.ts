import {renderNativeList} from './helpers/render-native-list';
import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const confirmDiscard=vi.hoisted(()=>vi.fn());
const focusModalHeading=vi.hoisted(()=>vi.fn());
const focusAndroidView=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
const dismissKeyboard=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Keyboard:{isVisible:()=>false,dismiss:dismissKeyboard},Animated:{Value:class{setValue(){}},View:'AnimatedView',timing:()=>({start(){},stop(){}})},FlatList:renderNativeList,RefreshControl:'RefreshControl',Image:'Image',NativeModules:{NativeAccessibilityFocus:{focus:focusAndroidView}},Platform:{OS:'android'},Alert:{alert:confirmDiscard},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:focusModalHeading},findNodeHandle:(node:{handle:number}|null)=>node?.handle??null,StyleSheet:{create:(v:unknown)=>v}}));
// Runtime import keeps RN ambient declarations out of the independent React 18 web typecheck.
const mobileLanguage=await import('../mobile/src/i18n/mobile-language');
const {translatorFor}=await import('../shared/i18n');
const viewModule='../mobile/src/features/finance/FinanceViews';
const {ReportPeriodPicker,OverviewView,ActivityView,RecurringView,Action}=await import(viewModule);
const {ManualEntryForm}=await import('../mobile/src/features/finance/ManualEntryForm');
const {PlanEditor}=await import('../mobile/src/features/finance/PlanEditor');
const motion=await import('../mobile/src/features/auth/presentationPolicy');
import {report,transaction,stream,states} from './fixtures/mobile-finance';

(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const render=(Component:unknown,props:unknown)=>{let tree:any;act(()=>{tree=create(React.createElement(Component,props));});return tree;};
const text=(tree:any)=>JSON.stringify(tree.toJSON());
const modalText=(tree:any):string[]=>tree.root.findByType('Modal').findAllByType('Text').map((node:any)=>node.children.join(''));
const ready=(data:unknown)=>({phase:'ready',message:null,data});
const actions={onRetry:()=>{},onLens:()=>{},onFilter:()=>{},onOpen:()=>{},onLoadMore:()=>{},onClose:()=>{},onSave:()=>{},onDraft:()=>{}};
const press=(tree:any,accessibilityLabel:string)=>act(()=>tree.root.findByProps({accessibilityLabel}).props.onPress());
function openCustomRange(tree:any) {
  press(tree,'Choose spending period');
  press(tree,'Report window: Custom');
}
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
    expect(tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.accessibilityValue.text).toBe('3 active');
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
    expect(button('Activity filters').props.accessibilityValue.text).toBe('2 active');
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
    const dayHeadings=tree.root.findAll((node:any)=>node.type==='Text'&&node.props.accessibilityRole==='header').map((node:any)=>node.children.join(''));
    expect(dayHeadings).toEqual(['Oct 17, 2026','Oct 16, 2026']);
    for(const row of tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity:'))) act(()=>row.props.onPress());
    expect(onOpen.mock.calls).toEqual([['a'],['b'],['c']]);
    // Otherwise the search keyboard returns after the payment closes, over the tabs.
    expect(dismissKeyboard).toHaveBeenCalledTimes(3);
    // Otherwise the first tap after a search only closes the keyboard.
    expect(tree.root.find((node:any)=>typeof node.type!=='string'&&node.props.data?.[0]?.id==='a'&&node.props.renderItem).props.keyboardShouldPersistTaps).toBe('handled');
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
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='Choose date').props.onPress());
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
    press(tree,'Choose end date');
    expect(tree.root.findByProps({accessibilityLabel:'Previous month'}).props.disabled).toBe(true);
    expect(tree.root.findByProps({accessibilityLabel:'May 9, 2035'}).props.disabled).toBe(true);
    press(tree,'May 10, 2035');
    expect(onChange).toHaveBeenCalledExactlyOnceWith({...draft,endDate:'2035-05-10'});
    expect(onSave).not.toHaveBeenCalled();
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
    press(tree,'Currency');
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
    expect(detail).toContain('-66.49 CNY');
    expect(detail).toContain('-12.63 CAD');
    expect(detail).toContain('Converted');
    act(()=>tree.unmount());
  });
  it('shows no converted amount when the rate is missing, without fabricating one',()=>{
    const cny={...transaction,id:'cny-missing',currency:'CNY',signedMinorUnits:'6649',sourceAmountMinor:'-6649',kind:'expense',merchant:'Maple Kitchen'};
    const evidence={id:cny.id,accountId:'acct',revision:0,annotationRevision:cny.revision,date:'2026-10-17',source:'alert',merchant:'Maple Kitchen',category:'Food',kind:'expense' as const,status:'confirmed' as const,currency:'CNY',sourceMinorUnits:-6649,spendingMinorUnits:6649,convertedMinorUnits:null,requestedDate:'2026-10-17',effectiveDate:null,snapshotDigest:null,reason:'rate_unavailable' as const};
    const tree=render(ActivityView,{...actions,dark:false,state:ready({items:[cny],nextCursor:null,limit:50}),filters:{},selected:cny,draft:{category:'Food',note:''},mutation:{blocked:false,status:'ready'},onEdit:()=>{},evidenceById:new Map([[cny.id,evidence]]),reportingCurrency:'CAD'});
    const detail=modalText(tree);
    expect(detail).toContain('-66.49 CNY');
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
    expect(tree.root.findByProps({accessibilityLabel:'Description'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.keyboardType).toBe('decimal-pad');
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='Type').props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Into account'}).props.onPress());
    expect(draft.direction).toBe('in');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    expect(tree.root.findByProps({accessibilityLabel:'Into account'}).props.accessibilityState.selected).toBe(true);
    act(()=>tree.update(React.createElement(ManualEntryForm,{...props(),mutation:{blocked:true,status:'reconciliation_required'}})));
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.editable).toBe(false);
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
    act(()=>tree.root.findByProps({accessibilityLabel:'Currency'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'USD'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'More currencies'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Search currencies'}).props.onChangeText('euro'));
    act(()=>tree.root.findByProps({accessibilityLabel:'EUR'}).props.onPress());
    expect(draft.currency).toBe('EUR');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    act(()=>tree.root.findByProps({accessibilityLabel:'Currency'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'EUR'}).props.accessibilityState.selected).toBe(true);
  });
  it('keeps the selection on picker cancellation and defaults when changing accounts',()=>{
    let draft={accountId:'boc',date:'2026-11-07',merchant:'Coffee',amount:'1.01',currency:'CNY',kind:'expense',direction:'out',category:'Food',note:''};
    const accounts=[{id:'boc',displayName:'BOC',institution:'Bank',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null},{id:'rbc',displayName:'RBC',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null}];
    const save=vi.fn(),props=()=>({dark:false,accounts,draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:save,onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    act(()=>tree.root.findByProps({accessibilityLabel:'Currency'}).props.onPress());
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
    expect(onSave).not.toHaveBeenCalled();expect(text(tree)).toContain('correct decimal places');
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
    expect(tree.root.findByProps({accessibilityLabel:'Activity filters'}).props.accessibilityValue.text).toBe('3 active');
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
  it.each(['loading','offline','error','locked'])('renders %s with a labeled retry and live status',phase=>{
    const tree=render(ActivityView,{...actions,dark:false,state:{phase,data:null,message:phase==='loading'?null:'Recoverable fixture status'},filters:{},selected:null});
    expect(text(tree)).toContain(phase==='loading'?'Loading':'Recoverable fixture status');
    expect(tree.root.findAll((n:any)=>n.props.accessibilityLiveRegion==='polite').length).toBeGreaterThan(0);
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Refresh Activity').length).toBe(1);
  });
  it('renders full-window report totals, signed chart/table alternative and FX coverage',()=>{
    const tree=render(OverviewView,{...actions,dark:true,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).not.toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'2026-10-16, CAD, -2.00'})).toHaveLength(0);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Daily breakdown')[0].props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'2026-10-16, CAD, -2.00'}).props.accessible).toBe(true);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report details')[0].props.onPress());
    expect(text(tree)).toContain('Purchase date');expect(text(tree)).toContain('Excluded from spending');
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    press(tree,'Choose spending period');
    const week=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report window: Week')[0];
    expect(week.props.accessibilityRole).toBe('radio');expect(week.props.style.minHeight).toBeGreaterThanOrEqual(48);
  });
  it('applies a custom range only after valid dates are entered',()=>{
    const onLens=vi.fn();
    const tree=render(OverviewView,{...actions,onLens,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    const start=tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'});
    const end=tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'});
    act(()=>{start.props.onChangeText('2026-02-30');end.props.onChangeText('2026-03-01');});
    expect(tree.root.findByProps({accessibilityLabel:'Apply range'}).props.disabled).toBe(true);
    act(()=>start.props.onChangeText('2026-02-28'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Apply range'}).props.onPress());
    expect(onLens).toHaveBeenCalledWith(expect.objectContaining({window:'Custom',startDate:'2026-02-28',endDate:'2026-03-01'}));
  });
  it('asks before discarding an edited custom date range',()=>{
    confirmDiscard.mockClear();
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    act(()=>tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.onChangeText('2026-09-01'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Custom date range'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalledTimes(1);
    expect(tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.value).toBe('2026-09-01');
  });
  it('opens on the committed start date and updates the range draft after day selection',()=>{
    const onLens=vi.fn();
    const tree=render(OverviewView,{...actions,onLens,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    press(tree,'Choose start date');
    expect(tree.root.findByProps({accessibilityLabel:'October 1, 2026'}).props.accessibilityState.checked).toBe(true);
    press(tree,'Previous month');
    press(tree,'September 15, 2026');
    expect(tree.root.findByProps({accessibilityLabel:'Start date (YYYY-MM-DD)'}).props.value).toBe('2026-09-15');
    expect(onLens).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('preserves a typed date when the calendar is canceled after browsing',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    openCustomRange(tree);
    act(()=>tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'}).props.onChangeText('2026-10-20'));
    press(tree,'Choose end date');
    press(tree,'Next month');
    act(()=>tree.root.findAllByType('Modal').at(-1).props.onRequestClose());
    expect(tree.root.findByProps({accessibilityLabel:'End date (YYYY-MM-DD)'}).props.value).toBe('2026-10-20');
    act(()=>tree.unmount());
  });
  it('keeps reporting currency in Settings and leaves source filtering in Overview',()=>{
    const tree=render(OverviewView,{...actions,dark:true,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Reporting currency:')).length).toBe(0);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report filters')[0].props.onPress());
    expect(tree.root.findAll((n:any)=>n.type==='Modal')).toHaveLength(1);
    expect(tree.root.findByType('Modal').props.animationType).toBe('slide');
    expect(tree.root.findByType('Modal').findByType('KeyboardAvoidingView').props.behavior).toBe('padding');
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Source currency: All')).toHaveLength(1);
    expect(tree.root.findAll((n:any)=>n.type==='TextInput'&&n.props.accessibilityLabel==='Search reporting currency')).toHaveLength(0);
    act(()=>tree.root.findByType('Modal').props.onRequestClose());
    expect(tree.root.findAll((n:any)=>n.type==='Modal')).toHaveLength(0);
  });
  it('compares the dated prior period with one ISO code and a direction per amount',()=>{
    const previous={...report,from:'2026-09-14',to:'2026-09-30',currencyTotals:report.currencyTotals.map(total=>total.currency==='CAD'?{...total,confirmedMinorUnits:'2000'}:total)};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),previous:ready(previous),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    const copy=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
    expect(copy).toContain('Previous period');
    expect(copy).toContain('Sep 14, 2026 – Sep 30, 2026');
    expect(copy).toContain('CAD · 20.00 · 10.00 less');
    expect(text(tree)).not.toContain('Account coverage may differ');
    press(tree,'Report details');
    expect(text(tree)).toContain('Account coverage may differ');
    act(()=>tree.unmount());
  });
  it('removes filter panel motion when reduced motion is enabled',()=>{
    const {ReducedMotionContext}=motion;
    const props={...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
    let tree:any;act(()=>{tree=create(React.createElement(ReducedMotionContext.Provider,{value:true},React.createElement(OverviewView,props)));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Report filters'}).props.onPress());
    expect(tree.root.findByType('Modal').props.animationType).toBe('none');
  });
  it('shows one converted hero before the trend and keeps methods in one scrollable dialog',()=>{
    const complete={...report,reportingCurrency:'CAD',convertedTotals:{confirmedMinorUnits:'1400',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1400',provisionalMinorUnits:'0'}],fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],chineseBankBand:{eligible:true,currency:'CAD',baseMinorUnits:'400',lowerMinorUnits:'394',upperMinorUnits:'406',percentageBasisPoints:150}}};
    const tree=render(OverviewView,{...actions,dark:true,state:ready(complete),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    const landing=text(tree);
    expect(landing.indexOf('CAD 14.00')).toBeGreaterThan(landing.indexOf('Choose spending period'));
    expect(landing.indexOf('CAD 14.00')).toBeLessThan(landing.indexOf('Daily breakdown'));
    for(const detail of ['purchase_date','America/Toronto','Locked to purchase dates','Converted','Net spending','Chinese bank estimate band','Spending by source currency','Confirmed activity only','17 days']) expect(landing).not.toContain(detail);
    expect(tree.root.findAllByProps({accessibilityLabel:'CAD 14.00'})).toHaveLength(1);
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Refresh report')).toHaveLength(0);
    const help=tree.root.findByProps({accessibilityLabel:'Report details'});
    expect(help.findByType('Text').children).toEqual(['Report details']);
    expect(help.props.style.minHeight).toBeGreaterThanOrEqual(48);
    expect(help.props.style.minWidth).toBeGreaterThanOrEqual(48);
    act(()=>help.props.onPress());
    const dialog=tree.root.findByType('Modal');
    expect(dialog.findByType('ScrollView')).toBeTruthy();
    for(const detail of ['Purchase date','Frankfurter daily rates','Chinese bank estimate band','CAD 10.00','CNY 20.00','Confirmed activity only']) expect(text(tree)).toContain(detail);
    expect(modalText(tree)).toContain('3.94 – 4.06 CAD');
    expect(modalText(tree)).toContain('Estimate only · 1.5% · actual bank settlement may differ.');
    press(tree,'Close Report details');
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    expect(text(tree)).toBe(landing);
    act(()=>tree.unmount());
  });
  it.each(['Close','Back'])('focuses the dialog heading and restores the trigger after %s',closeWith=>{
    vi.useFakeTimers();
    focusModalHeading.mockClear();
    focusAndroidView.mockClear();
    const triggerHandle=101,headingHandle=102;
    const focusHandles=new Map([['Pressable Report details',triggerHandle],['Text Report details',headingHandle]]);
    let tree:any;
    try {
      const props={...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']};
      const createNodeMock=({type,props}:{type:string;props:{accessibilityLabel?:string;children?:string}})=>{
        const handle=focusHandles.get(`${type} ${props.accessibilityLabel??props.children}`);
        return handle===undefined?null:{handle};
      };
      act(()=>{tree=create(React.createElement(OverviewView,props),{createNodeMock});});
      press(tree,'Report details');
      const modal=tree.root.findByType('Modal');
      expect(modal.findByType('ScrollView').findAllByProps({accessibilityLabel:'Close Report details'})).toHaveLength(0);
      act(()=>modal.props.onShow());
      expect(focusModalHeading).toHaveBeenCalledExactlyOnceWith(headingHandle);
      if(closeWith==='Close')press(tree,'Close Report details');
      else act(()=>modal.props.onRequestClose());
      expect(tree.root.findAllByType('Modal')).toHaveLength(0);
      act(()=>vi.runOnlyPendingTimers());
      expect(focusAndroidView).toHaveBeenCalledExactlyOnceWith(triggerHandle);
    } finally {
      if(tree)act(()=>tree.unmount());
      vi.useRealTimers();
    }
  });
  it('starts at the highest spending day and updates the readout on selection',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('Highest day');
    expect(text(tree)).not.toContain('Selected day');
    const peak=tree.root.findByProps({accessibilityLabel:'Oct 17, 2026, CAD, 12.00, Highest day'});
    expect(peak.props.accessibilityState.selected).toBe(true);
    const day=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026'))[0];
    expect(day.props.accessibilityRole).toBe('button');act(()=>day.props.onPress());
    expect(text(tree)).toContain('Selected day');expect(day.props.accessibilityState.selected).toBe(true);
    act(()=>peak.props.onPress());
    expect(day.props.accessibilityState.selected).toBe(false);
    expect(text(tree)).toContain('Highest day');
  });
  it('keeps broad date evidence separate from the authoritative converted total and restores a cached day',async()=>{
    const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
    const open=vi.fn();
    const mixed={...report,reportingCurrency:'CAD',convertedTotals:{confirmedMinorUnits:'1000',provisionalMinorUnits:'0',confirmedCount:2,provisionalCount:0},convertedDailyTotals:report.dailyTotals.map(({date,confirmedMinorUnits,provisionalMinorUnits})=>({date,confirmedMinorUnits,provisionalMinorUnits})),fx:{...report.fx,complete:true}};
    const service={readCategories:async()=>'{"categories":[]}',readTransactions:vi.fn(async({from}:any)=>({items:[{...transaction,id:from,merchant:'Transfer '+from,kind:'transfer',currency:'CNY',signedMinorUnits:'-1100'}],nextCursor:null,limit:50}))};
    const props={...actions,onOpenCategoryActivity:open,dark:false,state:ready(mixed),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']};
    vi.useFakeTimers();let tree:any;
    try{
      await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(OverviewView,props)));});
      await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
      expect(service.readTransactions).toHaveBeenCalledWith(expect.objectContaining({from:'2026-10-17',to:'2026-10-17',currency:null}));
      expect(tree.root.findByProps({accessibilityLabel:'CAD 10.00'})).toBeTruthy();
      const transfer=tree.root.find((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open activity: Transfer 2026-10-17'));
      const screen=text(tree);
      expect(screen.indexOf('1 transaction needs review')).toBeGreaterThan(-1);
      expect(screen.indexOf('1 transaction needs review')).toBeLessThan(screen.indexOf('Open activity: Transfer'));
      expect(transfer.props.accessibilityLabel).toContain('Transfers are excluded from spending.');
      expect(transfer.props.accessibilityLabel).not.toMatch(/confirmed/i);
      act(()=>transfer.props.onPress());
      expect(open).toHaveBeenCalledWith(expect.objectContaining({currency:'CNY',accountLabel:'RBC',kind:'transfer'}));
      const mark=(day:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith(day+', CAD,'))[0];
      act(()=>mark('Oct 16, 2026').props.onPress());
      expect(text(tree)).not.toContain('Transfer 2026-10-17');
      await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
      expect(text(tree)).toContain('Transfer 2026-10-16');
      act(()=>mark('Oct 17, 2026').props.onPress());
      expect(text(tree)).toContain('Transfer 2026-10-17');expect(service.readTransactions).toHaveBeenCalledTimes(2);
      press(tree,'CAD 10.00');expect(tree.root.findByType('Modal')).toBeTruthy();
    }finally{act(()=>tree?.unmount());vi.useRealTimers();}
  });
  it('claims horizontal scrub only after directional intent and reads the mark at the touched position',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    const chart=tree.root.find((n:any)=>n.type==='View'&&n.props.onMoveShouldSetResponderCapture);
    const point=(pageX:number,pageY:number)=>({nativeEvent:{pageX,pageY}});
    act(()=>chart.props.onLayout({nativeEvent:{layout:{width:280}}}));
    chart.props.onStartShouldSetResponderCapture(point(10,10));
    expect(chart.props.onMoveShouldSetResponderCapture(point(12,55))).toBe(false);
    expect(chart.props.onMoveShouldSetResponderCapture(point(66,13))).toBe(true);
    act(()=>chart.props.onResponderMove(point(90,13)));
    const selected=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Oct 13, 2026, CAD'))[0];
    expect(selected.props.accessibilityState.selected).toBe(true);act(()=>tree.unmount());
  });
  it('gives both chart arrows 48dp targets and lets the compact range open dated values',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    for(const label of ['Previous days','Next days']){
      const arrow=tree.root.findByProps({accessibilityLabel:label});
      expect(arrow.props.style).toMatchObject({width:48,minHeight:48});
    }
    const range=tree.root.findByProps({accessibilityLabel:'Daily breakdown'});
    expect(range.findAllByType('Text').some((node:any)=>node.children.includes('Daily breakdown'))).toBe(true);
    expect(range.props.accessibilityValue.text).toContain('Oct 17, 2026');
    act(()=>range.props.onPress());expect(range.props.accessibilityState.expanded).toBe(true);
    expect(tree.root.findAll((node:any)=>node.type==='Pressable'&&/^2026-10-\d{2}, CAD,/.test(node.props.accessibilityLabel))).toHaveLength(7);
    const day=tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('2026-10-16, CAD,'))[0];
    act(()=>day.props.onPress());expect(range.props.accessibilityState.expanded).toBe(false);
    expect(text(tree)).toContain('Selected day');act(()=>tree.unmount());
  });
  it('changes the seven-day mark window and returns to later days',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    press(tree,'Previous days');
    expect(text(tree)).toContain('Oct 8, 2026');
    press(tree,'Next days');
    expect(text(tree)).toContain('Oct 17, 2026');
  });
  it('keeps an unavailable comparison in details and displays a signed refund only on selection',()=>{
    const negative={...report,from:'2026-10-16',to:'2026-10-16',dailyTotals:[report.dailyTotals[1]]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(negative),previous:{phase:'offline',data:null,message:'Offline'},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).not.toContain('First day');expect(text(tree)).not.toContain('Previous period unavailable');
    const bar=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026, CAD'))[0];
    expect(bar.props.accessibilityState.selected).toBe(true);
    act(()=>bar.props.onPress());
    expect(text(tree)).toContain('Selected day');
    expect(text(tree)).toContain('-2.00');
    press(tree,'Report details');
    expect(text(tree)).toContain('Previous period unavailable');
  });
  it('scrubs from the original amount to an FX gap and a known zero in their actual calendar slots',()=>{
    const partial={
      ...report,reportingCurrency:'CAD',
      dailyTotals:[report.dailyTotals[0],{...report.dailyTotals[1],currency:'CNY'}],
      convertedTotals:{confirmedMinorUnits:'100',provisionalMinorUnits:'0',confirmedCount:1,provisionalCount:0},
      convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'100',provisionalMinorUnits:'0'}],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-17, CAD 1.00'})).toBeTruthy();
    expect(text(tree)).toContain('Excludes CNY entries without rates.');
    expect(text(tree)).not.toContain('Highest day');
    const chart=tree.root.find((node:any)=>node.type==='View'&&node.props.onResponderMove);
    act(()=>chart.props.onLayout({nativeEvent:{layout:{width:280}}}));
    act(()=>chart.props.onResponderMove({nativeEvent:{pageX:220}}));
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, No converted amount'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Oct 16, 2026, CAD, No converted amount'}).props.accessibilityState.selected).toBe(true);
    act(()=>chart.props.onResponderMove({nativeEvent:{pageX:180}}));
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-15, CAD 0.00'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Oct 15, 2026, CAD, 0.00'}).props.accessibilityState.selected).toBe(true);
    press(tree,'Daily breakdown');
    press(tree,'2026-10-16, CAD, No converted amount');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, No converted amount'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('labels the recorded-day timeline when the report is open-ended',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready({...report,from:null}),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('Only days with recorded amounts are shown.');
    expect(tree.root.findAllByProps({accessibilityLabel:'Oct 15, 2026, CAD, 0.00'})).toHaveLength(0);
    press(tree,'Oct 16, 2026, CAD, -2.00');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-16, CAD -2.00'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('opens a 7-day group with partial FX and selects a different day from the accessible list',()=>{
    const missingDate={date:'2026-10-10',currency:'CNY',confirmedMinorUnits:'750',provisionalMinorUnits:'0'};
    const earlyDate={date:'2026-10-03',currency:'CAD',confirmedMinorUnits:'300',provisionalMinorUnits:'0'};
    const converted={...report,from:'2026-09-11',to:'2026-10-31',reportingCurrency:'CAD',
      dailyTotals:[report.dailyTotals[0],earlyDate,missingDate,{...missingDate,date:'2026-10-18'}],
      convertedTotals:{confirmedMinorUnits:'1500',provisionalMinorUnits:'0',confirmedCount:2,provisionalCount:0},
      convertedDailyTotals:[report.dailyTotals[0],earlyDate],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('7-day totals');
    expect(text(tree)).toContain('Excludes CNY entries without rates.');
    expect(tree.root.findByProps({accessibilityLabel:'Oct 9, 2026 – Oct 15, 2026, CAD, No converted amount'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-17, CAD 12.00'})).toBeTruthy();
    press(tree,'Choose chart range');
    press(tree,'Next ranges');
    expect(tree.root.findByProps({accessibilityLabel:'Oct 30, 2026 – Oct 31, 2026'}).props.accessibilityValue.text).toBe('CAD 0.00');
    press(tree,'Previous ranges');
    const group=tree.root.findByProps({accessibilityLabel:'Oct 2, 2026 – Oct 8, 2026'});
    expect(group.props.accessibilityValue.text).toBe('CAD 3.00');
    expect(group.props.style.minHeight).toBeGreaterThanOrEqual(48);
    act(()=>group.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-03, CAD 3.00'})).toBeTruthy();
    press(tree,'Daily breakdown');
    const day=tree.root.findByProps({accessibilityLabel:'2026-10-02, CAD, 0.00'});
    expect(day.props.style[0].minHeight).toBeGreaterThanOrEqual(48);
    act(()=>day.props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-02, CAD 0.00'})).toBeTruthy();
    press(tree,'Oct 9, 2026 – Oct 15, 2026, CAD, No converted amount');
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-10-10, No converted amount'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('groups longer reports into clipped months and keeps currency totals separate',()=>{
    const source={...report,from:'2026-07-15',
      dailyTotals:[...report.dailyTotals,
        {date:'2026-08-13',currency:'CAD',confirmedMinorUnits:'250',provisionalMinorUnits:'0'},
        {date:'2026-08-12',currency:'CNY',confirmedMinorUnits:'2000',provisionalMinorUnits:'0'}],
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(source),snapshot:null,lens:{window:'Custom',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('Monthly totals');
    expect(tree.root.findByProps({accessibilityLabel:'Highest day · 2026-10-17, CAD 12.00'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Jul 15, 2026 – Jul 31, 2026, CAD, 0.00'})).toBeTruthy();
    const august='Aug 1, 2026 – Aug 31, 2026';
    expect(tree.root.findByProps({accessibilityLabel:`${august}, CAD, 2.50`})).toBeTruthy();
    press(tree,'CNY');
    expect(tree.root.findAllByProps({accessibilityLabel:`${august}, CAD, 2.50`})).toHaveLength(0);
    press(tree,`${august}, CNY, 20.00`);
    expect(tree.root.findByProps({accessibilityLabel:'Selected day · 2026-08-12, CNY 20.00'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('marks partial spending beside the total and explains missing rates in details',()=>{
    const partial={...report,reportingCurrency:'CAD',currencyTotals:[...report.currencyTotals,{...report.currencyTotals[0],currency:'USD'}],convertedTotals:{confirmedMinorUnits:'1500',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1500',provisionalMinorUnits:'0'}],fx:{...report.fx,unavailableSourceCurrencies:['USD']}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('Excludes USD entries without rates.');
    expect(text(tree)).not.toContain('Foreign spending included:');
    expect(text(tree)).not.toContain('Entries without rates were excluded in USD.');
    press(tree,'Report details');
    expect(text(tree)).toContain('Foreign spending included:');
    expect(text(tree)).toContain('Entries without rates were excluded in USD.');
    expect(text(tree)).toContain('Oct 16, 2026 – Oct 17, 2026');
    expect(text(tree)).not.toContain('Source currency audit');
  });
  it.each([false,true])('distinguishes unavailable conversion from covered zero (covered: %s)', (covered)=>{
    const conversion={
      ...report,
      currencyTotals:[{...report.currencyTotals[0],confirmedMinorUnits:covered?'0':'2000'}],
      reportingCurrency:'CAD',
      convertedTotals:{confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:covered?1:0,provisionalCount:0},
      convertedDailyTotals:covered?[{date:'2026-10-17',confirmedMinorUnits:'0',provisionalMinorUnits:'0'}]:[],
      fx:{...report.fx,complete:covered,unavailableSourceCurrencies:covered?[]:['CNY'],earliest:covered?report.fx.earliest:null,latest:covered?report.fx.latest:null},
    };
    const tree=render(OverviewView,{...actions,dark:false,state:ready(conversion),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    if(covered)expect(tree.root.findAllByProps({accessibilityLabel:'CAD 0.00'}).length).toBeGreaterThan(0);
    else expect(text(tree)).toContain('Converted total unavailable');
    if(!covered){
      expect(text(tree)).not.toContain('$0.00');
      expect(text(tree)).not.toContain('Foreign spending included');
      expect(text(tree)).not.toContain('Entries without rates were excluded in CNY.');
      expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).toHaveLength(0);
      press(tree,'Report details');
      expect(text(tree)).toContain('Reporting currency');
      expect(text(tree)).toContain('Entries without rates were excluded in CNY.');
      expect(text(tree)).toContain('No effective rate date was recorded.');
      expect(text(tree)).not.toContain('Frankfurter');
    }
  });
  it.each([null,'CAD'])('shows empty spending for excluded activity rows (reporting currency: %s)',reportingCurrency=>{
    const empty={...report,currencyTotals:[{currency:'CAD',confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0}],dailyTotals:[{date:'2026-10-17',currency:'CAD',confirmedMinorUnits:'0',provisionalMinorUnits:'0'}],reportingCurrency,convertedTotals:reportingCurrency?{confirmedMinorUnits:'0',provisionalMinorUnits:'0',confirmedCount:0,provisionalCount:0}:null,fx:{...report.fx,complete:true,unavailableSourceCurrencies:[]}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(empty),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).toContain('No spending in this period');
    expect(tree.root.findAllByProps({accessibilityLabel:'CAD 0.00'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Daily breakdown'})).toHaveLength(0);
    expect(tree.root.findByProps({accessibilityLabel:'Choose spending period'})).toBeTruthy();
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('No spending in this period');
    expect(details).not.toContain('All spending was already in CAD.');
    expect(details).not.toContain('No effective rate date was recorded.');
  });
  it('uses transaction counts for zero-net CAD spending and skips provider evidence for identity conversion',()=>{
    const cad={...report.currencyTotals[1],confirmedMinorUnits:'0'};
    const identity={...report,reportingCurrency:'CAD',currencyTotals:[{...report.currencyTotals[0],confirmedCount:0,confirmedMinorUnits:'0',provisionalCount:1,provisionalMinorUnits:'25'},cad],dailyTotals:[],convertedTotals:cad,fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],earliest:null,latest:null}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(identity),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('All spending was already in CAD.');
    expect(details).toContain('CAD 0.00');
    expect(details).not.toContain('Frankfurter');
    expect(details).not.toContain('Effective rate date');
  });
  it.each([
    ['2026-10-16','2026-10-16','Effective rate date','Oct 16, 2026'],
    ['2026-10-16',null,'Earliest known rate date','Oct 16, 2026'],
    [null,'2026-10-17','Latest known rate date','Oct 17, 2026'],
    ['2026-02-30','2026-10-17','Latest known rate date','Oct 17, 2026'],
  ])('renders the known effective date evidence for %s and %s with a CAD source filter', (earliest,latest,label,date)=>{
    const converted={...report,reportingCurrency:'CAD',convertedTotals:{...report.currencyTotals[1],confirmedCount:3},fx:{...report.fx,complete:true,unavailableSourceCurrencies:[],earliest,latest}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Month',include:false,source:'CAD'},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('Frankfurter daily rates');
    expect(details).toContain('Transaction lock dates');
    expect(details).toContain(label);
    expect(details.filter((line:string)=>line===date)).toHaveLength(1);
    expect(details).not.toContain('All spending was already in CAD.');
  });
  it('uses the report scope for foreign conversion evidence when the displayed source amounts are filtered',()=>{
    const converted={...report,reportingCurrency:'CAD',convertedTotals:{...report.currencyTotals[1],confirmedMinorUnits:'1400',confirmedCount:3},fx:{...report.fx,complete:true,unavailableSourceCurrencies:[]}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(converted),snapshot:null,lens:{window:'Month',include:false,source:'CNY'},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    expect(details).toContain('CNY 20.00');
    expect(details).not.toContain('CAD 10.00');
    expect(details).toContain('Foreign spending included: 4.00 CAD. Covered sources: 20.00 CNY.');
  });
  it('renders report instants in the reporting zone and makes source coverage and counts readable',()=>{
    const dated={...report,from:'2026-10-17',asOf:'2026-10-17T00:30:00Z',timeBasis:'accounting_date',excludedCount:1,sourceCoverage:[{source:'lunchflow',count:1},{source:'custom-feed',count:2},{source:'__proto__',count:0},{source:'plaid',count:3}]};
    const snapshot={snapshotAt:'2026-10-17T01:30:00Z',timeZone:'Asia/Shanghai',accounts:[{}]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(dated),snapshot,previous:{phase:'error',message:'Fixture',data:null},lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const modal=tree.root.findByType('Modal');
    const details=modalText(tree);
    expect(details).toContain('Oct 17, 2026');
    expect(details).toEqual(expect.arrayContaining([expect.stringMatching(/Oct 16, 2026.*8:30\s*PM EDT/),expect.stringMatching(/Oct 16, 2026.*9:30\s*PM EDT/)]));
    for(const value of ['Accounting date','1 account','Excluded from spending','1 entry','2 entries','Lunch Flow','Plaid','Custom feed','Proto','Previous period unavailable. Refresh the report to try again.']) expect(details).toContain(value);
    expect(modal.findAllByType('Text').filter((node:any)=>node.props.accessibilityRole==='header').map((node:any)=>node.children.join(''))).toEqual(['Report details','Report scope','Original currencies','Dates and coverage','Source coverage']);
    expect(details.join(' ')).not.toContain('accounting_date');
  });
  it('keeps source amounts visible when date and zone metadata are invalid',()=>{
    const invalid={...report,asOf:'2026-03-00T00:01:00Z',timeZone:'invalid_zone',timeBasis:'bank_posted_date'};
    const snapshot={snapshotAt:'2026-10-17T01:30:00Z',accounts:[{},{}]};
    const tree=render(OverviewView,{...actions,dark:true,state:ready(invalid),snapshot,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    press(tree,'Report details');
    const details=modalText(tree);
    for(const value of ['Bank posted date','Unavailable','2 accounts','CAD 10.00','CNY 20.00']) expect(details).toContain(value);
    expect(details).toContainEqual(expect.stringMatching(/Oct 17, 2026.*1:30\s*AM UTC/));
    expect(details).not.toContain('invalid_zone');
    expect(details).not.toContain('Currency conversion');
  });
  it.each([
    ['CAD','仅限 CAD 交易'],
    ['EUR','此期间无 EUR 支出'],
  ])('localizes the %s source and shows the provisional basis once',(source,expected)=>{
    const language=vi.spyOn(mobileLanguage,'useMobileLanguage').mockReturnValue({language:'zh-Hans',status:'idle',t:translatorFor('mobile','zh-Hans')});
    try{
      const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:true,source},currencies:['CAD','EUR']});
      const visible=tree.root.findAllByType('Text').map((node:any)=>node.children.join(''));
      expect(visible).toContain(expected);
      expect(visible.filter((value:string)=>value.includes('包含暂定交易'))).toHaveLength(1);
      expect(visible.join(' ')).not.toMatch(/transactions only|Includes provisional activity|spending in this period/);
      act(()=>tree.unmount());
    }finally{language.mockRestore();}
  });
  it('keeps currencies separate and exposes the selected provisional spending lens',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready({...report,includeProvisional:true}),snapshot:null,lens:{window:'Month',include:true,source:null},currencies:['CAD','CNY']});
    expect(tree.root.findByProps({accessibilityLabel:'CAD 12.50'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'CNY 20.00'})).toBeTruthy();
    expect(text(tree)).toContain('Includes provisional activity');
    press(tree,'Report details');
    expect(text(tree)).toContain('All source currencies');
    expect(text(tree)).toContain('Confirmed CAD 10.00');
    expect(text(tree)).toContain('Provisional CAD 2.50');
  });
  it('keeps report filters available when a report cannot load',()=>{
    const onRetry=vi.fn();
    const tree=render(OverviewView,{...actions,onRetry,dark:false,state:{phase:'error',data:null,message:'Unavailable'},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Report filters')).toHaveLength(1);
    expect(text(tree)).toContain('Unavailable');
    press(tree,'Refresh report');
    expect(onRetry).toHaveBeenCalledOnce();
  });
  it.each([
    ['zh-Hans','已启用 0 个筛选条件','已启用 1 个筛选条件','账户：Everyday','来源：手动录入','商户名称未知','未分类','不可用'],
    ['zh-Hant','已啟用 0 個篩選條件','已啟用 1 個篩選條件','帳戶：Everyday','來源：手動錄入','商家名稱不明','未分類','無法使用'],
  ] as const)('counts filters and localizes spoken Activity metadata in %s',(locale,zero,one,...rest)=>{
    const [account,source,missingMerchant,missingCategory,unavailable]=rest;
    const language=vi.spyOn(mobileLanguage,'useMobileLanguage').mockReturnValue({language:locale,status:'idle',t:translatorFor('mobile',locale)});
    try{
      const items=[{...transaction,accountLabel:'Everyday',sourceLabel:'manual'},{...transaction,id:'missing',merchant:null,category:null,accountLabel:null,sourceLabel:null}];
      const props={...actions,dark:false,state:ready({items,nextCursor:null,limit:50}),filters:{},selected:null};
      const tree=render(ActivityView,props);
      expect(text(tree)).toContain(zero);
      const labels=tree.root.findAllByType('Pressable').map((node:any)=>node.props.accessibilityLabel).filter(Boolean);
      const actual=labels.find((label:string)=>label.includes('Cafe'));
      for(const fragment of ['Food','支出',account,source])expect(actual).toContain(fragment);
      const missing=labels.find((label:string)=>label.includes(missingMerchant));
      expect(missing).toContain(missingCategory);
      expect(missing.split(unavailable)).toHaveLength(3);
      act(()=>tree.update(React.createElement(ActivityView,{...props,filters:{currency:'CAD'}})));
      expect(text(tree)).toContain(one);
      act(()=>tree.unmount());
    }finally{language.mockRestore();}
  });
  it('shows a compact reporting-timezone date and one source currency per Activity row',()=>{
    const occurredAt='2026-10-17T02:05:01.234Z';
    const rows=[{...transaction,occurredAt},{...transaction,id:'exceptional',status:'needs_review',merchant:'Pending store'}];
    const view={...actions,dark:false,state:ready({items:rows,nextCursor:null,limit:50}),timeZone:'America/Toronto',filters:{},selected:null};
    const tree=render(ActivityView,view);
    const [row,exceptional]=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open activity:'));
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).not.toContain(transaction.status);
    expect(row.props.accessibilityLabel).toContain('Source:');
    const rowText=row.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ');
    expect(rowText).toContain(transaction.merchant);
    expect(rowText).toContain('-10.00 CAD');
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
    expect(labels.find((v:string)=>v.includes('12.50'))).toMatch(/^-CNY\s12\.50$/);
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
    expect(text(tree)).toMatch(/Checked.*Oct 17, 2026, \d/);expect(text(tree)).not.toContain('T12:00');expect(text(tree)).toContain('Expected yearly');expect(text(tree)).toContain('Actual posted cost');expect(tree.root.findAll((n:any)=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='Expected yearly')).toHaveLength(1);expect(text(tree)).toContain('Limited coverage');
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open recurring'))[0].props.onPress());expect(id).toBe('fixture_stream');
  });
});
