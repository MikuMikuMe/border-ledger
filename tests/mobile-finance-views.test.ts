import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const confirmDiscard=vi.hoisted(()=>vi.fn());
const focusModalHeading=vi.hoisted(()=>vi.fn());
const focusAndroidView=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({NativeModules:{NativeAccessibilityFocus:{focus:focusAndroidView}},Platform:{OS:'android'},Alert:{alert:confirmDiscard},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:focusModalHeading},findNodeHandle:(node:{handle:number}|null)=>node?.handle??null,StyleSheet:{create:(v:unknown)=>v}}));
// Runtime import keeps RN ambient declarations out of the independent React 18 web typecheck.
const viewModule='../mobile/src/features/finance/FinanceViews';
const {OverviewView,ActivityView,RecurringView,Action}=await import(viewModule);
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
describe('native financial view fixtures and accessibility',()=>{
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
    act(()=>tree.unmount());
  });
  it('selects a leap day in the manual draft by jumping to a year and month',()=>{
    const draft={accountId:'account',date:'2026-10-01',merchant:'Coffee',amount:'1.00',currency:'CAD',kind:'expense',direction:'out',category:'Food',note:''};
    const onDraft=vi.fn(),onSave=vi.fn();
    const tree=render(ManualEntryForm,{dark:true,accounts:[],draft,onDraft,mutation:{blocked:false,status:'ready'},onSave,onClose:()=>{}});
    press(tree,'Choose date');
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
    const choice=tree.root.findByProps({accessibilityLabel:'CAD'}),more=tree.root.findByProps({accessibilityLabel:'More currencies'});
    expect(choice.props.accessibilityRole).toBe('radio');expect(choice.findByProps({testID:'selection-indicator'})).toBeTruthy();
    expect(more.props.accessibilityRole).toBe('button');expect(more.props.accessibilityState.expanded).toBe(false);expect(more.props.style.borderWidth).toBe(0);
    act(()=>more.props.onPress());expect(tree.root.findByProps({accessibilityLabel:'Hide currencies'}).props.accessibilityState.expanded).toBe(true);
    act(()=>tree.unmount());
  });

  it('shows category and note as read-only when the full editor is available',()=>{
    const selected={...transaction,editRevision:0,sourceAmountMinor:'-1234',accountId:'acct',category:'Food',note:'Dinner'};
    const tree=render(ActivityView,{...actions,dark:false,state:ready({items:[selected],nextCursor:null,limit:50}),filters:{},selected,draft:{category:'Food',note:'Dinner'},mutation:{blocked:false,status:'ready'},onEdit:()=>{},onDelete:()=>{}});
    expect(tree.root.findByProps({accessibilityLabel:'Edit transaction'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Save annotation'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Note'})).toHaveLength(0);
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
    act(()=>tree.root.findByProps({accessibilityLabel:'Into account'}).props.onPress());
    expect(draft.direction).toBe('in');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    expect(tree.root.findByProps({accessibilityLabel:'Into account'}).props.accessibilityState.selected).toBe(true);
    act(()=>tree.update(React.createElement(ManualEntryForm,{...props(),mutation:{blocked:true,status:'reconciliation_required'}})));
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.editable).toBe(false);
    expect(tree.root.findByProps({accessibilityLabel:'Close'}).props.accessibilityState.disabled).toBe(false);
  });
  it('confirms before dismissing a changed manual transaction',()=>{
    confirmDiscard.mockClear();const onClose=vi.fn();
    const initial={accountId:'account',date:'2026-11-07',merchant:'',amount:'',currency:'CAD',kind:'expense',direction:'out',category:'',note:''};
    const account={id:'account',displayName:'Chequing',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null};
    const props={dark:false,accounts:[account],draft:initial,onDraft:()=>{},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose};
    const tree=render(ManualEntryForm,props);
    act(()=>tree.update(React.createElement(ManualEntryForm,{...props,draft:{...initial,merchant:'Coffee'}})));
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Add transaction'}).props.onPress());
    expect(confirmDiscard).toHaveBeenCalled();expect(onClose).not.toHaveBeenCalled();
  });
  it('offers quick currencies and searches additional supported currencies',()=>{
    let draft={accountId:'account',date:'2026-11-07',merchant:'Coffee',amount:'12',currency:'CNY',kind:'expense',direction:'out',category:'Food',note:''};
    const account={id:'account',displayName:'BOC',institution:'Bank',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null};
    const props=()=>({dark:false,accounts:[account],draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:()=>{},onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    expect(tree.root.findByProps({accessibilityLabel:'USD'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'More currencies'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Search currencies'}).props.onChangeText('euro'));
    act(()=>tree.root.findByProps({accessibilityLabel:'EUR'}).props.onPress());
    expect(draft.currency).toBe('EUR');
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    expect(tree.root.findByProps({accessibilityLabel:'EUR'}).props.accessibilityState.selected).toBe(true);
  });
  it('keeps the selection on picker cancellation and defaults when changing accounts',()=>{
    let draft={accountId:'boc',date:'2026-11-07',merchant:'Coffee',amount:'1.01',currency:'CNY',kind:'expense',direction:'out',category:'Food',note:''};
    const accounts=[{id:'boc',displayName:'BOC',institution:'Bank',instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null},{id:'rbc',displayName:'RBC',institution:'Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null}];
    const save=vi.fn(),props=()=>({dark:false,accounts,draft,onDraft:(value:typeof draft)=>{draft=value;},mutation:{blocked:false,status:'ready'},onSave:save,onClose:()=>{}});
    const tree=render(ManualEntryForm,props());
    act(()=>tree.root.findByProps({accessibilityLabel:'More currencies'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Hide currencies'}).props.onPress());
    expect(draft.currency).toBe('CNY');
    act(()=>tree.root.findByProps({accessibilityLabel:'JPY'}).props.onPress());
    act(()=>tree.update(React.createElement(ManualEntryForm,props())));
    act(()=>tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress());
    expect(save).not.toHaveBeenCalled();
    act(()=>tree.root.findByProps({accessibilityLabel:'Bank RBC'}).props.onPress());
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
  it('keeps independent Activity facets available across selection, loading and reset',()=>{
    const cny={...transaction,id:'cny',currency:'CNY',category:'Travel',status:'provisional',sourceLabel:'capture'};
    const facetRows=[transaction,cny];let filters:any={};
    const props=(state:unknown)=>({...actions,dark:false,state,filters,facetRows,selected:null,onFilter:(value:unknown)=>{filters=value;}});
    const tree=render(ActivityView,props(ready({items:facetRows,nextCursor:null,limit:50})));
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Activity filters')[0].props.onPress());
    const labels=()=>tree.root.findAll((n:any)=>n.type==='Pressable').map((n:any)=>n.props.accessibilityLabel);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Currency: CAD')[0].props.onPress());
    act(()=>tree.update(React.createElement(ActivityView,props({phase:'loading',data:null,message:null}))));
    expect(labels()).toEqual(expect.arrayContaining(['Currency: CAD','Currency: CNY','Category: Travel','State: provisional','Source: capture']));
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
    expect(tree.root.findAll((n:any)=>n.props.accessible&&n.props.accessibilityLabel?.includes('confirmed')).length).toBe(0);
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Daily breakdown')[0].props.onPress());
    expect(tree.root.findAll((n:any)=>n.props.accessible&&n.props.accessibilityLabel?.includes('confirmed')).length).toBeGreaterThan(0);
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
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Refresh report')).toHaveLength(1);
    const help=tree.root.findByProps({accessibilityLabel:'Report details'});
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
  it('shows a chart readout only after a day is selected',()=>{
    const tree=render(OverviewView,{...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).not.toContain('Highest day');
    expect(text(tree)).not.toContain('Selected day');
    const peak=tree.root.findByProps({accessibilityLabel:'Oct 17, 2026, CAD, 12.00, highest spending day'});
    expect(peak.props.accessibilityState.selected).toBe(false);
    const day=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026'))[0];
    expect(day.props.accessibilityRole).toBe('button');act(()=>day.props.onPress());
    expect(text(tree)).toContain('Selected day');expect(day.props.accessibilityState.selected).toBe(true);
    act(()=>peak.props.onPress());
    expect(day.props.accessibilityState.selected).toBe(false);
    expect(text(tree)).toContain('Highest day');
  });
  it('repositions the same peak when the reporting window changes',()=>{
    const scrollTo=vi.fn();const props={...actions,dark:false,state:ready(report),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']};
    let tree:any;act(()=>{tree=create(React.createElement(OverviewView,props),{createNodeMock:(node:any)=>node.type==='ScrollView'?{scrollTo}:null});});
    expect(scrollTo).toHaveBeenLastCalledWith({x:672,animated:false});
    act(()=>tree.update(React.createElement(OverviewView,{...props,state:ready({...report,from:'2026-10-15'})})));
    expect(scrollTo).toHaveBeenLastCalledWith({x:0,animated:false});
  });
  it('keeps an unavailable comparison in details and displays a signed refund only on selection',()=>{
    const negative={...report,from:'2026-10-16',to:'2026-10-16',dailyTotals:[report.dailyTotals[1]]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(negative),previous:{phase:'offline',data:null,message:'Offline'},snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(text(tree)).not.toContain('First day');expect(text(tree)).not.toContain('Previous period unavailable');
    const bar=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026, CAD'))[0];
    expect(bar.props.accessibilityState.selected).toBe(false);
    act(()=>bar.props.onPress());
    expect(text(tree)).toContain('Selected day');
    expect(text(tree)).toContain('-2.00');
    press(tree,'Report details');
    expect(text(tree)).toContain('Previous period unavailable');
  });
  it('does not invent zero days when conversion is incomplete',()=>{
    const partial={...report,reportingCurrency:'CAD',convertedTotals:{confirmedMinorUnits:'100',provisionalMinorUnits:'0',confirmedCount:1,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'100',provisionalMinorUnits:'0'}]};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD']});
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 16, 2026, CAD'))).toHaveLength(0);
    expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes('Oct 17, 2026, CAD'))).toHaveLength(1);
  });
  it('marks partial spending beside the total and explains missing rates in details',()=>{
    const partial={...report,reportingCurrency:'CAD',currencyTotals:[...report.currencyTotals,{...report.currencyTotals[0],currency:'USD'}],convertedTotals:{confirmedMinorUnits:'1500',provisionalMinorUnits:'0',confirmedCount:3,provisionalCount:0},convertedDailyTotals:[{date:'2026-10-17',confirmedMinorUnits:'1500',provisionalMinorUnits:'0'}],fx:{...report.fx,unavailableSourceCurrencies:['USD']}};
    const tree=render(OverviewView,{...actions,dark:false,state:ready(partial),snapshot:null,lens:{window:'Month',include:false,source:null},currencies:['CAD','CNY']});
    expect(text(tree)).toContain('Partial conversion');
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
  it('shows a compact reporting-timezone date and one source currency per Activity row',()=>{
    const occurredAt='2026-10-17T02:05:01.234Z';
    const rows=[{...transaction,occurredAt},{...transaction,id:'exceptional',status:'needs_review',merchant:'Pending store'}];
    const view={...actions,dark:false,state:ready({items:rows,nextCursor:null,limit:50}),timeZone:'America/Toronto',filters:{},selected:null};
    const tree=render(ActivityView,view);
    const [row,exceptional]=tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open activity:'));
    expect(row.props.accessibilityRole).toBe('button');
    expect(row.props.accessibilityLabel).toContain(transaction.status);
    expect(row.props.accessibilityLabel).toContain('Source:');
    const rowText=row.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ');
    expect(rowText).toContain(transaction.merchant);
    expect(rowText).toMatch(/CAD\s10\.00/);
    expect(rowText.match(/CAD/g)).toHaveLength(1);
    expect(row.props.accessibilityLabel).toContain('Oct 16, 2026');
    expect(rowText).not.toContain('Oct 16, 2026');
    expect(rowText).not.toContain(occurredAt);
    expect(rowText).not.toContain('confirmed');
    expect(exceptional.props.accessibilityLabel).toContain('needs review');
    const detail=render(ActivityView,{...view,selected:rows[0]});
    expect(JSON.stringify(detail.toJSON())).toContain(occurredAt);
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
    expect(labels.filter((v:string)=>v.endsWith(' CNY'))).toHaveLength(2);
    expect(labels.filter((v:string)=>v.endsWith(' JPY'))).toHaveLength(1);
    expect(labels.filter((v:string)=>v.endsWith(' CAD'))).toHaveLength(0);
    expect(labels).toContain('No non-zero totals.');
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
    const tree=render(RecurringView,{...actions,onOpen:(value:string)=>{id=value;},dark:false,state:ready({page:{items:[stream],nextCursor:'next',limit:50,state:'ready',coverageWarnings:['Limited coverage'],checkedAt:'2026-10-17',sourceUpdatedAt:null,lastError:null},summary:{monthlyByCurrency:money,yearlyByCurrency:[{currency:'CAD',amountMinor:'12000'}],subscriptionByCurrency:money,actualCostByCurrency:[{currency:'CAD',amountMinor:'800'}],upcoming:[{stream,nextExpectedAmountMinor:'1000'}],latestPaymentChanges:[stream],streamCount:1,state:'ready',coverageWarnings:[],checkedAt:'2026-10-17',sourceUpdatedAt:null,lastError:null}}),filters:{},currencies:['CAD']});
    expect(text(tree)).toContain('Expected yearly');expect(text(tree)).toContain('Actual posted cost');expect(tree.root.findAll((n:any)=>n.type==='Text'&&n.props.accessibilityRole==='header'&&n.children.join('')==='Expected yearly')).toHaveLength(1);expect(text(tree)).toContain('Limited coverage');
    act(()=>tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Open recurring'))[0].props.onPress());expect(id).toBe('fixture_stream');
  });
});
