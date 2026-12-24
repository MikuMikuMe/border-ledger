import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Image:'Image',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const modulePath='../mobile/src/features/finance/PlanView';
const {PlanView}=await import(modulePath);
const {PlanEditor}=await import('../mobile/src/features/finance/PlanEditor');
const {RecurringView}=await import('../mobile/src/features/finance/RecurringView');
const {RecurringDetailView}=await import('../mobile/src/features/details/RecurringDetailView');
import {detail} from './fixtures/mobile-details';
function renderText(component:unknown,data:unknown){
  let tree:any;
  act(()=>{tree=create(React.createElement(component,{dark:false,state:{phase:'ready',data},filters:{},currencies:[],mutation:{status:'ready',blocked:false}}));});
  return tree.root.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ').replace(/\s+/g,' ');
}
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
describe('Android recurring plans',()=>{
  it('keeps validation feedback in the visible editor with the rejected value',()=>{
    let tree:any;
    const draft={accountId:'a',merchant:'Transit',amount:'0',currency:'CAD',direction:'expense',frequency:'monthly',startDate:'2026-10-10',endDate:null};
    const feedback=React.createElement('Text',{accessibilityRole:'alert'},'Enter a valid amount greater than zero.');
    act(()=>{tree=create(React.createElement(PlanEditor,{dark:false,draft,accounts:[],editing:true,busy:false,feedback}));});
    const modal=tree.root.findByType('Modal');
    expect(modal.findByProps({accessibilityLabel:'Amount',value:'0'})).toBeTruthy();
    expect(modal.findAllByProps({accessibilityRole:'alert'})).toHaveLength(1);
  });
  it('shows the two dated charges with the signed difference and no speculative cause',()=>{
    const latest={...detail.history[0],amountMinor:'-1500'};
    const previous={...latest,providerTransactionId:'previous',amountMinor:'-1200',date:'2026-09-16'};
    const text=renderText(RecurringDetailView,{...detail,history:[latest,previous]});
    expect(text).toContain('+CAD 3.00');
    expect(text).toContain('Sep 16, 2026');
    expect(text).toContain('Oct 16, 2026');
    expect(text).toContain('Tax');
  });
  it('keeps the sign attached to the next payment after separating the ISO code',()=>{
    const summary={monthlyByCurrency:[],yearlyByCurrency:[],subscriptionByCurrency:[],actualCostByCurrency:[],
      upcoming:[{stream:detail.stream,nextExpectedAmountMinor:'-1500'}],latestPaymentChanges:[],state:'ready'};
    const text=renderText(RecurringView,{page:{items:[],state:'ready'},summary});
    expect(text).toContain('-15.00 CAD');
  });

  it('preserves observed zero, partial and unavailable estimate lanes separately',()=>{
    const totals=[{currency:'CAD',amountMinor:'0'},{currency:'CNY',amountMinor:'0'},{currency:'JPY',amountMinor:'0'}];
    const summary={monthlyByCurrency:totals,yearlyByCurrency:totals,subscriptionByCurrency:[],actualCostByCurrency:[],
      upcoming:[],latestPaymentChanges:[],observedMonthlyEstimateCurrencies:['CAD','JPY'],missingMonthlyEstimateCurrencies:['CAD','CNY'],state:'ready'};
    const text=renderText(RecurringView,{page:{items:[],state:'ready'},summary});
    expect(text).toContain('CAD 0.00 · partial estimate');
    expect(text).toContain('CNY · estimate unavailable');
    expect(text).not.toContain('CNY 0.00');
    expect(text).toContain('JPY 0');
  });

  it('keeps a matched posting in history while leading with the next unfilled date',()=>{
    const plan={id:'p',currency:'CAD',merchant:'Transit',direction:'expense',amountMinor:'1500',frequency:'monthly',enabled:true};
    const occurrences=[{planId:'p',date:'2026-10-10',status:'matched',candidateDetails:[{id:'t',merchant:'Transit',date:'2026-10-10',amountMinor:'-1500',currency:'CAD',status:'confirmed'}]},{planId:'p',date:'2026-11-10',status:'expected'}];
    let tree:any;
    act(()=>{tree=create(React.createElement(PlanView,{dark:true,today:'2026-10-10',plans:[plan],occurrences,busy:false}));});
    const output=JSON.stringify(tree.toJSON());
    expect(output).toContain('Matched');
    expect(output).toMatch(/15\.00"/);
    expect(output).not.toMatch(/· "\]/);
    expect(output.indexOf('Nov 10, 2026')).toBeLessThan(output.indexOf('Oct 10, 2026'));
  });

  it('shows the source currency and uncertainty without calling it missed',()=>{
    let tree:any;act(()=>{tree=create(React.createElement(PlanView,{dark:false,plans:[{id:'p',accountId:'a',currency:'CAD',merchant:'Transit',direction:'expense',amountMinor:'1250',frequency:'monthly',startDate:'2026-01-10',endDate:null,enabled:true,revision:0}],occurrences:[{planId:'p',date:'2026-10-10',status:'not_assessable',candidateIds:[]}],onAdd:()=>{},onEdit:()=>{},onToggle:()=>{},onRefresh:()=>{},busy:false}));});
    const output=JSON.stringify(tree.toJSON());expect(output).toContain('Transit');expect(output).toContain('CAD');expect(output).toContain('Unable to assess');expect(output).not.toContain('Possibly missing');
  });
  it('exposes accessible edit and pause actions for a plan',()=>{
    const onEdit=vi.fn(),onToggle=vi.fn();let tree:any;
    const plan={id:'p',accountId:'a',currency:'CAD',merchant:'Transit',direction:'expense',amountMinor:'1250',frequency:'monthly',startDate:'2026-01-10',endDate:null,enabled:true,revision:0};
    act(()=>{tree=create(React.createElement(PlanView,{dark:false,plans:[plan],occurrences:[],onAdd:()=>{},onEdit,onToggle,onRefresh:()=>{},busy:false}));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Edit Transit'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Pause Transit'}).props.onPress());
    expect(onEdit).toHaveBeenCalledWith(plan);expect(onToggle).toHaveBeenCalledWith(plan);
  });

});
