import {createRequire} from 'node:module';
import {describe,it,expect,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{act,create}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({AppState:{addEventListener:()=>({remove(){}})},TurboModuleRegistry:{getEnforcing:()=>({})},Text:'Text',Image:'Image',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',BackHandler:{addEventListener:()=>({remove(){}})},AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
// Real QA services: Ledger/Budget/Recurring/Preferences wired by initialize(pilotSeed).
// Native specs delegate to the QA ports exactly as the device bridge would.
vi.mock('../mobile/src/native/specs/NativeLedger',async()=>{const s=await import('../mobile/qa/services.js');return{default:s.Ledger};});
vi.mock('../mobile/src/native/specs/NativeBudget',async()=>{const s=await vi.importActual<{Budget:unknown}>('../mobile/qa/services.js');return{get default(){return s.Budget;}};});
vi.mock('../mobile/src/native/specs/NativeRecurring',async()=>{const s=await vi.importActual<{Recurring:unknown}>('../mobile/qa/services.js');return{get default(){return s.Recurring;}};});
vi.mock('../mobile/src/native/specs/NativePreferences',async()=>{const s=await vi.importActual<{Preferences:unknown}>('../mobile/qa/services.js');return{get default(){return s.Preferences;}};});
vi.mock('../mobile/src/native/specs/NativeSession',async()=>({default:(await vi.importActual<{Session:unknown}>('../mobile/qa/services.js')).Session}));
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const {pilotSeed}=await vi.importActual<{pilotSeed(day:string):{id:string}}>('../mobile/qa/budget-pulse.js');
const {initialize}=await import('../mobile/qa/services.js');
const {BudgetRoute}=await import('../mobile/src/features/budget/BudgetRoute');
function texts(tree:any){
  function read(node:any):string{
    if(typeof node==='string')return node;
    return node.children?.map(read).join(node.type==='Text'?'':' ')??'';
  }
  return read(tree.toJSON());
}

describe('Android budget synthetic QA guide path via shared narrative API',()=>{
  it('reaches pilot values through the real GuideSource without bypassing validation',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-12-20T16:00:00Z'));
    const seed=pilotSeed('2026-12-20');
    initialize(seed);
    const home={visible:true,identity:{userId:'ux-user',ledgerId:'ux-ledger'},ask:vi.fn()};
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:{}}));});
    try{
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Edit envelope Entertainment'}).props.onPress());
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Check the numbers'}).props.onPress());
      const joined=texts(tree);
      // Plate-shaped narrative from verified guide numbers (500 planned - 350 spent = 150 left).
      expect(joined).toContain('How much can I spend on Entertainment this month?');
      expect(joined).toContain('50.00 CAD');             // last-week (13th..19th) included amount
      expect(joined).toContain('is included in the 350.00 CAD you have spent in Entertainment this month.');
      expect(joined).toContain('You have 150.00 CAD left in Entertainment this month.');
      expect(joined).toContain('Setting aside 20.00 CAD for Cinema pass due');
      expect(joined).toContain('would leave 130.00 CAD in Entertainment this month.');
      expect(joined).toContain('View the basis for these numbers');
      // Checked facts collapsed until disclosure; earlier local helpers are gone.
      expect(joined).not.toContain('Envelope with carryover');
      expect(joined).not.toContain('Included in this month’s payments');
      expect(joined).not.toContain('If you set that aside');
      // Scenario reserve arithmetic stays verified: 150 - 20 = 130.
      const find=()=>tree.root.findAllByType('Pressable').find((n:any)=>n.props.accessibilityLabel?.includes('Cinema pass'));
      await act(async()=>find().props.onPress());
      const after=texts(tree);
      expect(after).toContain('If you set aside 20.00 CAD for Cinema pass due');
      expect(after).toContain('you will have 130.00 CAD left in Entertainment this month.');
      expect(after).toContain('Your plan and payments stay unchanged.');
      // Basis disclosure still exposes the checked facts verbatim.
      await act(async()=>tree.root.findByProps({accessibilityLabel:'View the basis for these numbers'}).props.onPress());
      expect(texts(tree)).toContain('Envelope with carryover');
      expect(texts(tree)).toContain('America/Toronto');
    }finally{vi.useRealTimers();act(()=>tree.unmount());}
  });
  it('fails closed when the fixture month drifts (checkedDates still enforced)',async()=>{
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date('2026-12-20T16:00:00Z'));
    const seed=pilotSeed('2026-12-20');
    initialize(seed);
    const home={visible:true,identity:{userId:'ux-user',ledgerId:'ux-ledger'},ask:vi.fn()};
    let tree:any;
    await act(async()=>{tree=create(React.createElement(BudgetRoute,{dark:false,home,entry:{}}));});
    try{
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Edit envelope Entertainment'}).props.onPress());
      initialize(pilotSeed('2026-11-20'));
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Check the numbers'}).props.onPress());
      expect(texts(tree)).toContain('Reopen this month to check the latest plan and payments.');
      expect(texts(tree)).not.toContain('130.00 CAD');
    }finally{vi.useRealTimers();act(()=>tree.unmount());}
  });
});
