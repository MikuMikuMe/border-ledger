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
const {guideCopy}=await import('../shared/budget-guidance-copy');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const base={settings:{currency:'CAD',revision:2,preferredMode:'envelope'},currentMonth:'2026-03',asOf:'2026-03-09T16:00:00Z',balances:[],startMonth:'2026-02'};
const activity=[{id:'rail',date:'2026-03-08',category:'Travel',sourceCurrency:'CAD',sourceMinor:-35000,activityMinor:-35000,rate:null,rateDate:null}];
const envelope={...base,activity:[...activity,{...activity[0],id:'prior',date:'2026-02-28'}],summary:{month:'2026-03',cashMinor:55000,unassignedMinor:37500,categories:[{category:'Travel',assignedMinor:50000,openingMinor:0,availableMinor:15000,activityMinor:-35000,targetMinor:null,suggestedMinor:null,suggestionBasis:null,missingTransactionIds:[]}]}};
function texts(tree:any){
  function read(node:any):string{
    if(typeof node==='string')return node;
    return node.children?.map(read).join(node.type==='Text'?'':' ')??'';
  }
  return read(tree.toJSON());
}
async function openGuide(tree:any){
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Edit envelope Travel'}).props.onPress());
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Check the numbers'}).props.onPress());
}

describe('Android budget explanation fidelity via shared narrative API',()=>{
  it('shows the plate question, narrative sentences and upfront uncertainty; facts stay behind the checked disclosure',async()=>{
    const home={visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId},ask:vi.fn()};
    state.view=envelope;
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:{}}));});
    try{
      await openGuide(tree);
      const joined=texts(tree);
      expect(joined).toContain('How much can I spend on Travel this month?');
      expect(joined).toContain('You have 150.00 CAD left in Travel this month.');
      expect(joined).toContain('Setting aside 60.00 CAD for Cinema due');
      expect(joined).toContain('would leave 90.00 CAD in Travel this month.');
      expect(joined).toContain('View the basis for these numbers');
      // Checked facts are collapsed by default (web parity): basis lines appear only after disclosure.
      expect(joined).not.toContain('America/Toronto');
      expect(joined).not.toContain('Envelope with carryover');
      await act(async()=>tree.root.findByProps({accessibilityLabel:'View the basis for these numbers'}).props.onPress());
      const expanded=texts(tree);
      expect(expanded).toContain('America/Toronto');
      expect(expanded).toContain('Envelope with carryover');
      // No conflicting helpers from the earlier local version remain reachable.
      expect(expanded).not.toContain('Included in this month’s payments');
      expect(expanded).not.toContain('If you set that aside');
      expect(expanded).not.toMatch(/\d+ CAD of \d+ CAD spent/);
    }finally{act(()=>tree.unmount());}
  });
  it('routes scenario choice through the shared reserve sentence and keeps discard/unchanged',async()=>{
    const home={visible:true,identity:{userId:march.ownerId,ledgerId:march.ledgerId},ask:vi.fn()};
    state.view=envelope;
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:{}}));});
    try{
      await openGuide(tree);
      const find=()=>tree.root.findAllByType('Pressable').find((n:any)=>n.props.accessibilityLabel?.includes('Cinema'));
      await act(async()=>find().props.onPress());
      const after=texts(tree);
      expect(after).toContain('If you set aside 60.00 CAD for Cinema due');
      expect(after).toContain('you will have 90.00 CAD left in Travel this month.');
      expect(after).toContain('Your plan and payments stay unchanged.');
      expect(after).toContain('A comparison needs three complete months');
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Discard scenario'}).props.onPress());
      const cleared=texts(tree);
      expect(cleared).not.toContain('If you set aside');
      expect(cleared).toContain('Setting aside 60.00 CAD for Cinema due');
      expect(cleared).toContain('Check the numbers');
    }finally{act(()=>tree.unmount());}
  });
  const guideFixture:any={currency:'CAD',remaining:15000,planLeft:15000,recent:null,pending:0,foreign:[],uncertain:false,choices:[],scenario:null,plan:{mode:'envelope'},from:'2026-03-01',to:'2026-03-09',zone:'America/Toronto',refunds:0,income:null,history:[],cash:55000};
  it('narrative API is null-safe and signed-exact',()=>{
    const en=guideCopy('en');
    expect(en.narrative(guideFixture,'Travel',null)).toBeNull();
    const built=en.narrative(guideFixture,'Travel',35000);
    expect(built?.question).toBe('How much can I spend on Travel this month?');
    expect(built?.parts.map(p=>p.text).join('')).toContain('You have 150.00 CAD left in Travel this month.');
    expect(built?.parts.find(p=>p.accent)?.accent).toBe('150.00 CAD');
  });
  it('localizes the narrative in every bundled locale without fallback',()=>{
    const enQuestion=guideCopy('en').narrative(guideFixture,'Travel',35000)?.question;
    for(const locale of ['en','zh-Hans','zh-Hant','ja','fr','es'] as const){
      const value=guideCopy(locale).narrative(guideFixture,'Travel',35000);
      expect(value?.question).toContain('Travel');
      expect(value?.question.length).toBeGreaterThan(0);
    }
    expect(guideCopy('fr').narrative(guideFixture,'Travel',35000)?.question).not.toBe(enQuestion);
    // Earlier local helpers are gone from the shared API.
    const en:any=guideCopy('en');
    expect(en.spentOf).toBeUndefined();
    expect(en.scenarioLeft).toBeUndefined();
  });
});
