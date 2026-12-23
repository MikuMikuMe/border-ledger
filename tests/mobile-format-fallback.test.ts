import {createRequire} from 'node:module';
import {afterEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{act,create}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({NativeModules:{},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',Image:'Image',RefreshControl:'RefreshControl',Platform:{OS:'android'},StyleSheet:{create:(v:unknown)=>v,hairlineWidth:1},AccessibilityInfo:{setAccessibilityFocus:()=>{},announceForAccessibility:()=>{}},findNodeHandle:()=>null,useWindowDimensions:()=>({width:360,fontScale:1}),BackHandler:{addEventListener:()=>({remove(){}})}}));
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({Canvas:'Canvas',Path:'Path'}));
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
const {formatMoney,amountWithCode,signedAmount,dayLabel}=await import('../mobile/src/features/finance/model');
const {PlanView}=await import('../mobile/src/features/finance/PlanView');
let tree:any;
afterEach(()=>{if(tree)act(()=>tree.unmount());tree=undefined;});

describe('mobile amount and date fallbacks',()=>{
  it('shows a dash instead of a wrong amount, and a missing date as written',()=>{
    expect(formatMoney('12.5','CAD','code','en')).toBe('CAD\u00a0—');
    expect(amountWithCode('12.5','CAD','en')).toBe('—\u00a0CAD');
    expect(signedAmount('12.5','CAD','en')).toBe('CAD\u00a0—');
    expect(formatMoney('1234','XYZ','code','en')).toBe('XYZ\u00a0—');
    expect(dayLabel(null as never,'en')).toBe('');
    expect(dayLabel('not-a-date','en')).toBe('not-a-date');
  });
  it('draws the plans list with a bad date and an odd amount',()=>{
    const plan={id:'p',accountId:'a',currency:'XYZ',merchant:'Shop',direction:'expense',amountMinor:'12.5',frequency:'monthly',startDate:'bad',endDate:null,enabled:true,revision:0};
    const occurrences=[{planId:'p',date:'not-a-date',status:'ambiguous',candidateCount:1,candidateDetails:[{id:'c',date:'bad',merchant:'Shop',amountMinor:'12.5',currency:'XYZ',status:'review'}]}];
    act(()=>{tree=create(React.createElement(PlanView,{dark:false,busy:false,today:'bad',plans:[plan],occurrences,onRefresh:vi.fn(),onAdd:vi.fn(),onEdit:vi.fn(),onToggle:vi.fn()}));});
    const text=tree.root.findAllByType('Text').map((node:any)=>node.children.join('')).join(' ');
    expect(text).toContain('Shop');
    expect(text).toContain('XYZ\u00a0—');
  });
});
