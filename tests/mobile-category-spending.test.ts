import {renderNativeList} from './helpers/render-native-list';
import {createRequire} from 'node:module';import {describe,it,expect,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));const React=require('react');const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({FlatList:renderNativeList,Image:'Image',NativeModules:{},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const native=vi.hoisted(()=>({readCategories:vi.fn(async()=>JSON.stringify({categories:[{name:'Food',archived:false,categoryId:'food',icon:{choice:'manual',fallbackKey:'pump',revision:1}}]})),readReport:vi.fn(async()=>({currencyTotals:[{currency:'CAD',confirmedMinorUnits:'1200',provisionalMinorUnits:'0'}],reportingCurrency:null,convertedTotals:null,fx:{complete:true},dailyTotals:[{date:'2026-10-10',currency:'CAD',confirmedMinorUnits:'1200',provisionalMinorUnits:'3900'}]})),readTransactions:vi.fn(async()=>({items:[{id:'tx',occurredAt:'2026-10-10',merchant:'Coffee',signedMinorUnits:'-1200',currency:'CAD',kind:'expense',status:'confirmed'}],nextCursor:null,limit:50}))}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:native}));
const {CategorySpending}=await import('../mobile/src/features/finance/CategorySpending');const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const {ReportActivityRow}=await import('../mobile/src/features/finance/DayActivity');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
describe('mobile category spending',()=>{it('uses the selected report period and opens matching activity',async()=>{
 const onOpen=vi.fn();let tree:any;await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:native},React.createElement(CategorySpending,{dark:false,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,currency:null,reportingCurrency:null,onOpen})));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Choose spending category'}).props.onPress());
 const search=(text:string)=>act(()=>tree.root.findByProps({accessibilityLabel:'Search spending categories'}).props.onChangeText(text));
 search('zz');expect(JSON.stringify(tree.toJSON())).toContain('No matching categories.');
 search('fo');expect(JSON.stringify(tree.toJSON())).not.toContain('No matching categories.');
 await act(async()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
 expect(tree.root.findAllByType('Image').length).toBeGreaterThan(0);expect(native.readReport).toHaveBeenCalledWith(expect.objectContaining({category:'Food',startDate:'2026-10-01',endDate:'2026-10-31'}));
 const daily=tree.root.findByProps({accessibilityLabel:'Daily totals by currency'});
 expect(daily.props.accessibilityState.expanded).toBe(false);
 act(()=>daily.props.onPress());
 expect(tree.root.findByProps({accessibilityLabel:'Daily totals by currency'}).props.accessibilityState.expanded).toBe(true);
 expect(JSON.stringify(tree.toJSON())).not.toContain('51.00');
 expect(tree.root.findAllByProps({accessibilityLabel:'View category activity'})).toHaveLength(0);
 expect(native.readTransactions).toHaveBeenCalledWith(expect.objectContaining({category:'Food',from:'2026-10-01',to:'2026-10-31'}));expect(JSON.stringify(tree.toJSON())).toContain('Coffee');const row=tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity: Coffee'));expect(row.props.accessibilityLabel).not.toMatch(/confirmed/i);act(()=>row.props.onPress());expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({id:'tx'}));act(()=>tree.unmount());
});
it.each([
 ['expense','confirmed',false,''],
 ['refund','confirmed',false,''],
 ['transfer','confirmed',true,'Transfers are excluded from spending.'],
 ['income','confirmed',false,'Income is excluded from spending.'],
 ['expense','needs_review',true,'Excluded from spending until reviewed.'],
 ['fee','provisional',false,'Provisional spending is turned off.'],
 ['fee','provisional',true,'Provisional'],
])('explains the actual %s / %s row with provisional spending set to %s',(kind,status,include,expected)=>{
 const props={item:{merchant:'Cafe',currency:'CAD',signedMinorUnits:'1200',occurredAt:'2026-10-10',kind,status},dark:false,includeProvisional:include,onOpen:vi.fn()};
 let tree:any;act(()=>{tree=create(React.createElement(ReportActivityRow,props));});
 try{
  const row=tree.root.findByType('Pressable'),visible=row.findAllByType('Text').map((node:any)=>node.children.join(''));
  expect(visible.slice(2)).toEqual(expected?[expected]:[]);
  expect(row.props.accessibilityLabel.replace(/\s/g,' ')).toBe(['Open activity: Cafe',(kind==='expense'||kind==='fee'?'−':'+')+'CAD 12.00',expected].filter(Boolean).join(' · '));
 }finally{act(()=>tree.unmount());}
});
it('dates a category row in the budget time zone and names its kind',()=>{
 const props={item:{merchant:'Cafe',currency:'CAD',signedMinorUnits:'1200',occurredAt:'2026-10-11T02:30:00Z',kind:'expense',status:'confirmed'},dateZone:'America/Toronto',dark:false,includeProvisional:true,onOpen:vi.fn()};
 let tree:any;act(()=>{tree=create(React.createElement(ReportActivityRow,props));});
 try{
  const visible=tree.root.findAllByType('Text').map((node:any)=>node.children.join('')).join(' ').replace(/\s/g,' ');
  expect(visible).toContain('Oct 10, 2026, 10:30 PM EDT');
  expect(visible).toContain('Expense');
  expect(visible).not.toContain('UTC');
 }finally{act(()=>tree.unmount());}
});
it.each([0,1])('shows only covered spending for incomplete FX (covered records: %s)',async(covered)=>{
 const service={...native,readReport:vi.fn(async()=>({
  currencyTotals:[{currency:'CNY',confirmedMinorUnits:'1200',provisionalMinorUnits:'0'}],
  reportingCurrency:'CAD',
  convertedTotals:{confirmedMinorUnits:covered?'1500':'0',provisionalMinorUnits:covered?'200':'0',confirmedCount:covered,provisionalCount:covered},
  fx:{complete:false,unavailableSourceCurrencies:['CNY']},
 }))};
 const props={dark:false,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:true,currency:null,reportingCurrency:'CAD'};
 let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategorySpending,props)));});
 try{
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose spending category'}).props.onPress());
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
  expect(service.readReport).toHaveBeenCalledWith(expect.objectContaining({reportingCurrency:'CAD'}));
  const visible=tree.root.findAllByType('Text').map((node:any)=>node.children.join('')).join(' ');
  expect(visible).toContain(covered?'Partial conversion: CAD':'Converted total unavailable');
  expect(visible).toContain('Excluded entries without rates in CNY.');
  expect(visible).toContain('12.00');
  expect(visible).not.toContain('$0.00');
  if(covered)expect(visible).toContain('17.00');
 } finally {
  act(()=>tree.unmount());
 }
});
it('revalidates a selected category and its posted records together without selecting it again',async()=>{
 const service={...native,readReport:vi.fn(native.readReport),readTransactions:vi.fn(native.readTransactions)};
 const props={dark:false,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,currency:null,reportingCurrency:null};
 const view=(revision:number)=>React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategorySpending,{...props,refreshVersion:revision}));
 let tree:any;await act(async()=>{tree=create(view(1));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Choose spending category'}).props.onPress());
 await act(async()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
 service.readTransactions.mockResolvedValueOnce({items:[],nextCursor:null,limit:50});
 await act(async()=>tree.update(view(2)));
 expect(service.readReport).toHaveBeenCalledTimes(2);expect(service.readTransactions).toHaveBeenCalledTimes(2);
 expect(tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Open activity: Coffee'))).toHaveLength(0);
 act(()=>tree.unmount());
});
it('refreshes categories after an activity edit',async()=>{
 native.readCategories.mockResolvedValueOnce(JSON.stringify({categories:[{name:'Food',archived:false}]})).mockResolvedValueOnce(JSON.stringify({categories:[{name:'Travel',archived:false}]}));
 const props={dark:false,from:'2026-10-01',to:'2026-10-31',timeZone:'America/Toronto',includeProvisional:false,currency:null,reportingCurrency:null,refreshVersion:0};let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:native},React.createElement(CategorySpending,props)));});
 await act(async()=>{tree.update(React.createElement(CategoryServicesContext.Provider,{value:native},React.createElement(CategorySpending,{...props,refreshVersion:1})));});
 act(()=>tree.root.findByProps({accessibilityLabel:'Choose spending category'}).props.onPress());
 expect(tree.root.findByProps({accessibilityLabel:'Travel'})).toBeTruthy();act(()=>tree.unmount());
});});
