import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
const Keyboard=vi.hoisted(()=>({isVisible:vi.fn(()=>false),dismiss:vi.fn()}));
const focusAndroidView=vi.hoisted(()=>vi.fn());
vi.mock('../mobile/node_modules/react-native/index.js',()=>({Keyboard,Image:'Image',Platform:{OS:'android'},useWindowDimensions:()=>({fontScale:2,width:360}),FlatList:({data,renderItem,initialNumToRender,...props}:any)=>React.createElement('FlatList',{...props,data,initialNumToRender},data.slice(0,initialNumToRender).map((item:any)=>renderItem({item}))),NativeModules:{NativeAccessibilityFocus:{focus:focusAndroidView}},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:any)=>node?.handle??null,StyleSheet:{create:(v:unknown)=>v}}));
const api=vi.hoisted(()=>({readCategories:vi.fn(async()=>JSON.stringify({categories:[{name:'Food',archived:false}]})),createCategory:vi.fn(async()=> '{}'),categoryAction:vi.fn(async(action:string)=>action==='preview'?JSON.stringify({from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'v1'}):'{}')}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:api}));
const {CategoryPicker}=await import('../mobile/src/features/finance/CategoryPicker');
const {ManualEntryForm}=await import('../mobile/src/features/finance/ManualEntryForm');
const {ActivityDetail}=await import('../mobile/src/features/finance/FinanceViews');
const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
describe('mobile category picker',()=>{
 it('uses tinted local images without per-glyph GPU views',async()=>{
  const category={name:'Skin Care',categoryId:'skin',archived:false};
  const service={...api,readCategories:async()=>JSON.stringify({categories:[category]})};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{dark:false,value:category.name,disabled:false,onChange:vi.fn()})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Change category icon'}).props.onPress());
  // Form arrows and the back arrow are interface icons, not category icons.
  const images=tree.root.findAllByType('Image').filter((node:any)=>![18,24].includes(node.props.style.width));
  expect(tree.root.findAllByType('Canvas')).toHaveLength(0);
  const {symbols}=await import('../shared/category-symbols');
  expect(images).toHaveLength(symbols.length+2);
  expect(images.every((node:any)=>node.props.accessible===false&&node.props.style.width===22)).toBe(true);
  expect(images[0].props.style.tintColor).toBe('#00654E');
  expect(images[1].props.source).toBe(images[0].props.source);
  act(()=>tree.unmount());
 });
 it('keeps the amount separate and uses native heading metrics at 200 percent',async()=>{
  const readCategories=async()=>JSON.stringify({categories:[{name:'护肤',categoryId:'skin',archived:false}]});
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:{...api,readCategories}},
   React.createElement(CategoryPicker,{dark:true,value:'护肤',merchant:'Sephora',amountLabel:'−30.00 CAD',disabled:false,onChange:vi.fn()})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Change category icon'}).props.onPress());
  const label=(name:string)=>tree.root.findAllByType('Text').find((node:any)=>node.props.children===name);
  expect(label('−30.00 CAD').props.style.width).toBe('100%');
  expect(label('Category icon').props.style.lineHeight).toBeUndefined();
  expect(label('Suggested').props.style.lineHeight).toBeUndefined();
  expect(tree.root.findByProps({accessibilityLabel:'Back'})).toBeTruthy();
  const modal=tree.root.findByType('Modal');
  expect(modal.findByProps({accessibilityLabel:'Done'})).toBeTruthy();
  // Done is a full-width 56dp primary in the sticky footer, not a corner text link.
  const doneStyle=modal.findByProps({accessibilityLabel:'Done'}).props.style;
  expect(doneStyle.width).toBe('100%');
  expect(doneStyle.minHeight).toBe(56);
  expect(modal.findAllByType('ScrollView')).toHaveLength(1);
  const catalog=modal.findByType('ScrollView');
  expect(catalog.findByProps({accessibilityLabel:'Search icons'})).toBeTruthy();
  expect(catalog.findAllByProps({accessibilityLabel:'Done'})).toHaveLength(0);
  act(()=>tree.unmount());
 });
 it('restores the icon trigger after touch Done and cancels return on immediate reopen',async()=>{
  const readCategories=async()=>JSON.stringify({categories:[{name:'Skin Care',categoryId:'skin',archived:false}]});
  const service={...api,readCategories,categoryAction:vi.fn()};
  const setNativeProps=vi.fn();
  focusAndroidView.mockClear();
  const createNodeMock=({props}:any)=>props.accessibilityLabel==='Change category icon'?{handle:77,setNativeProps}:null;
  let tree:any;
  vi.useFakeTimers();
  try{
   await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
    React.createElement(CategoryPicker,{dark:false,value:'Skin Care',disabled:false,onChange:vi.fn()})),{createNodeMock});});
   const button=(accessibilityLabel:string)=>tree.root.findByProps({accessibilityLabel});
   act(()=>button('Change category icon').props.onPress());
   act(()=>button('Droplet').props.onPress());
   await act(async()=>button('Done').props.onPress());
   act(()=>vi.advanceTimersByTime(400));
   // Touch return must not force touch-mode focus (stuck ripple); the native
   // module receives the trigger node (plain requestFocus refused in touch
   // mode, accepted for keyboard; accessibility focus always runs).
   expect(focusAndroidView).toHaveBeenCalledWith(77);
   expect(setNativeProps).not.toHaveBeenCalled();
   act(()=>button('Change category icon').props.onFocus());
   const {outlineOffset,outlineWidth}=button('Change category icon').props.style;
   expect(outlineOffset+outlineWidth).toBeLessThanOrEqual(0);
   act(()=>button('Change category icon').props.onPress());
   act(()=>button('Back').props.onPress());
   act(()=>button('Change category icon').props.onPress());
   act(()=>vi.advanceTimersByTime(400));
   expect(focusAndroidView).toHaveBeenCalledWith(77);
   expect(setNativeProps).not.toHaveBeenCalled();
   expect(button('Change category icon').props.accessibilityState.expanded).toBe(true);
  }finally{act(()=>tree?.unmount());vi.useRealTimers();}
 });
 it('dismisses the icon search keyboard before abandoning the preview',async()=>{
  const readCategories=async()=>JSON.stringify({categories:[{name:'Skin Care',categoryId:'skin',archived:false}]});
  const service={...api,readCategories,categoryAction:vi.fn()};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{dark:false,value:'Skin Care',disabled:false,onChange:vi.fn()})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Change category icon'}).props.onPress());
  expect(tree.root.findAllByType('Modal')).toHaveLength(1);
  act(()=>tree.root.findByProps({accessibilityLabel:'Search icons'}).props.onChangeText('Heart'));
  Keyboard.isVisible.mockReturnValueOnce(true);
  act(()=>tree.root.findByType('Modal').props.onRequestClose());
  expect(Keyboard.dismiss).toHaveBeenCalledOnce();
  expect(tree.root.findByProps({accessibilityLabel:'Search icons'}).props.value).toBe('Heart');
  act(()=>tree.root.findByType('Modal').props.onRequestClose());
  expect(tree.root.findAllByType('Modal')).toHaveLength(0);
  expect(service.categoryAction).not.toHaveBeenCalled();
  act(()=>tree.unmount());
 });
 it('opens the icon chooser as a step inside the host modal and Back returns to the editor step',async()=>{
  const readCategories=async()=>JSON.stringify({categories:[{name:'Food',categoryId:'food',archived:false},{name:'Skin Care',categoryId:'skin',archived:false}]});
  const service={...api,readCategories,categoryAction:vi.fn(async()=>'{}')};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(ActivityDetail,{dark:false,selected:{id:'tx',occurredAt:'2026-10-10',currency:'CAD',signedMinorUnits:'-1200',merchant:'Coffee',accountLabel:null,status:'confirmed',sourceLabel:null,category:'Food',note:null,kind:'expense',revision:3,accountId:null},draft:{category:'Food',note:'Keep this note'},mutation:{blocked:false,status:'ready'},onDraft:vi.fn(),onSave:vi.fn(),onClose:vi.fn()})));});
  const button=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  const all=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label});
  act(()=>button('Choose category').props.onPress());
  expect(tree.root.findAllByType('Modal')).toHaveLength(1);
  act(()=>button('Change category icon').props.onPress());
  expect(tree.root.findAllByType('Modal')).toHaveLength(1);
  expect(tree.root.findByProps({accessibilityLabel:'Search icons'})).toBeTruthy();
  act(()=>all('Back').find((n:any)=>n.type==='Pressable').props.onPress());
  expect(tree.root.findAllByType('Modal')).toHaveLength(1);
  expect(tree.root.findAllByProps({accessibilityLabel:'Search icons'})).toHaveLength(0);
  expect(tree.root.findByProps({accessibilityLabel:'Note'})).toBeTruthy();
  act(()=>tree.unmount());
 });
 it('selects an existing category and explicitly creates a new one',async()=>{
  const onChange=vi.fn();let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryPicker,{dark:false,value:'',disabled:false,onChange})));});
  expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityLabel==='Choose category')[0].props.accessibilityValue).toEqual({text:'No category selected'});
  const selector=tree.root.findByProps({accessibilityLabel:'Choose category'});
  expect(selector.findAllByType('Image').length).toBeGreaterThan(0);expect(tree.root.findAllByProps({accessibilityLabel:'Manage categories'})).toHaveLength(0);
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
  expect(onChange).toHaveBeenCalledWith('Food');
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Coffee'));
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Create “Coffee”'}).props.onPress());
  expect(api.createCategory).toHaveBeenCalledWith('Coffee');expect(onChange).toHaveBeenCalledWith('Coffee');act(()=>tree.unmount());
 });
});

describe('transaction category selection',()=>{
 it('keeps a partial match before explicit creation and only submits the displayed match',async()=>{
  const service={...api,createCategory:vi.fn()},onChange=vi.fn();
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{dark:false,value:'',disabled:false,onChange})));});
  try{
   const field=()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props;
   const submit=(text:string)=>act(()=>field().onSubmitEditing({nativeEvent:{text}}));
   act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
   submit('');
   act(()=>field().onChangeText('Coffee'));
   submit('Coffee');
   act(()=>field().onChangeText('Foo'));
   submit('Coffee');
   expect(onChange).not.toHaveBeenCalled();
   const labels=tree.root.findAllByType('Pressable').map((n:any)=>n.props.accessibilityLabel);
   expect(labels.slice(0,2)).toEqual(['Food','Create “Foo”']);
   submit('Foo');
   expect(onChange.mock.calls).toEqual([['Food']]);
   expect(service.createCategory).not.toHaveBeenCalled();
   expect(tree.root.findAllByProps({accessibilityLabel:'Search or add a category'})).toHaveLength(0);
  }finally{act(()=>tree.unmount());}
 });
 it('shows no-match copy, keeps search focus on Enter, and returns focus to the category trigger',async()=>{
  focusAndroidView.mockClear();
  const service={...api,createCategory:vi.fn()},onChange=vi.fn();
  let tree:any;
  const setNativeProps=vi.fn();
  const createNodeMock=({props}:any)=>props.accessibilityLabel==='Choose category'?{handle:77,setNativeProps}:null;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{dark:false,value:'',disabled:false,onChange})),{createNodeMock});});
  vi.useFakeTimers();
  try{
   const field=()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props;
   const submit=(text:string)=>act(()=>field().onSubmitEditing({nativeEvent:{text}}));
   act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
   expect(field().submitBehavior).toBe('submit');
   act(()=>field().onChangeText('Skin Care'));
   const texts=tree.root.findAllByType('Text').map((n:any)=>n.children.join(''));
   expect(texts).toContain('No matching categories.');
   expect(texts.indexOf('Create “Skin Care”')).toBeGreaterThan(texts.indexOf('No matching categories.'));
   submit('Skin Care');
   expect(onChange).not.toHaveBeenCalled();expect(service.createCategory).not.toHaveBeenCalled();
   expect(field().value).toBe('Skin Care');
   act(()=>field().onChangeText('Foo'));
   submit('Foo');
   expect(onChange.mock.calls).toEqual([['Food']]);
   act(()=>vi.advanceTimersByTime(400));
   expect(focusAndroidView).toHaveBeenCalledWith(77);
  }finally{act(()=>tree.unmount());vi.useRealTimers();}
 });
 it('returns focus to the visible category trigger after controlled ManualEntryForm picker selection',async()=>{
  focusAndroidView.mockClear();
  const service={...api,createCategory:vi.fn(async()=>'{}')};
  let current={accountId:'a1',date:'2026-11-07',merchant:'Sephora',amount:'30',currency:'CAD',kind:'expense',direction:'out',category:'',note:''};
  const account={id:'a1',displayName:'Everyday',institution:'Example Bank',instrument:null,currencies:['CAD'],lastSuccessfulSyncAt:null};
  const setNativeProps=vi.fn();
  const createNodeMock=({props}:any)=>props.accessibilityLabel==='Choose category'?{handle:88,setNativeProps}:null;
  let tree:any;
  const element=()=>React.createElement(ManualEntryForm,{dark:false,accounts:[account],draft:current,onDraft:(v:any)=>{current=v;},mutation:{blocked:false,status:'ready'},onSave:vi.fn(),onClose:vi.fn()});
  vi.useFakeTimers();
  try{
   await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},element()),{createNodeMock});});
   await act(async()=>{});
   const choose=()=>tree.root.findAllByProps({accessibilityLabel:'Choose category'}).find((n:any)=>n.type==='Pressable');
   act(()=>choose().props.onPress());
   const field=()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'});
   act(()=>field().props.onChangeText('Foo'));
   act(()=>field().props.onSubmitEditing({nativeEvent:{text:'Foo'}}));
   expect(current.category).toBe('Food');
   act(()=>tree.update(React.createElement(CategoryServicesContext.Provider,{value:service},element())));
   act(()=>vi.advanceTimersByTime(400));
   expect(setNativeProps).not.toHaveBeenCalled();
   expect(focusAndroidView).toHaveBeenCalledWith(88);
   expect(choose().props.accessibilityValue.text).toBe('Food');
  }finally{act(()=>tree?.unmount());vi.useRealTimers();}
 });
 it('keeps a first keystroke delivered as soon as the search field mounts',async()=>{
  let tree:any;
  const field=()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'});
  function FirstKey(){
   React.useLayoutEffect(()=>{field().props.onChangeText('r');},[]);
   return null;
  }
  const service={...api,readCategories:async()=>JSON.stringify({categories:[{name:'Food',archived:false},{name:'Rent',archived:false}]})};
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{open:true,dark:false,value:'',disabled:false,onChange:vi.fn()}),React.createElement(FirstKey)));});
  try{
   expect(field().props.value).toBe('r');
   expect(tree.root.findAllByProps({accessibilityLabel:'Food'})).toHaveLength(0);
   expect(tree.root.findByProps({accessibilityLabel:'Rent'}).props.disabled).toBe(false);
  }finally{act(()=>tree.unmount());}
 });
 it('updates the visible path and inherited icon after a conflicting create reloads the tree',async()=>{
  const snapshot=(parent:string)=>JSON.stringify({categories:[{name:parent,archived:false},{name:'Weekly',parent,categoryId:'weekly',archived:false}]});
  const readCategories=vi.fn().mockResolvedValueOnce(snapshot('Food')).mockResolvedValueOnce(snapshot('Travel'));
  const service={...api,readCategories,createCategory:vi.fn().mockRejectedValue(new Error('conflict'))};
  const onChange=vi.fn();
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},
   React.createElement(CategoryPicker,{dark:false,open:true,value:'Weekly',disabled:false,onChange})));});
  const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
   act(()=>field('Search or add a category').props.onChangeText('Wee'));
   expect(field('Food / Weekly').props.accessibilityState.checked).toBe(true);
   const icon=tree.root.findByType('Image').props.source;
   await act(async()=>field('Create “Wee”').props.onPress());
   expect(tree.root.findAllByProps({accessibilityLabel:'Food / Weekly'})).toHaveLength(0);
   expect(field('Travel / Weekly').props.accessibilityState.checked).toBe(true);
   expect(tree.root.findByType('Image').props.source).not.toBe(icon);
   expect(field('Search or add a category').props.value).toBe('Wee');
   expect(onChange).not.toHaveBeenCalled();
  }finally{act(()=>tree.unmount());}
 });
 it('bounds 240 categories to 50 rows in one windowed list and selects a late breadcrumb from search with the keyboard open',async()=>{
  const categories=Array.from({length:240},(_,i)=>({name:'Category '+String(i).padStart(3,'0'),archived:false}));
  const service={...api,readCategories:vi.fn(async()=>JSON.stringify({categories}))},onChange=vi.fn();
  let tree:any;await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryPicker,{dark:false,value:'',disabled:false,onChange})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  const list=tree.root.findByType('FlatList');
  expect(list.props.data).toHaveLength(50);expect(list.props.initialNumToRender).toBe(6);
  expect(tree.root.findAllByType('Text').map((n:any)=>n.children.join(''))).toContain('Showing 50 of 240');
  expect(list.props.keyboardShouldPersistTaps).toBe('handled');
  expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&n.props.accessibilityRole==='radio')).toHaveLength(6);
  act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Category 239'));
  act(()=>tree.root.findByProps({accessibilityLabel:'Category 239'}).props.onPress());
  expect(onChange).toHaveBeenCalledWith('Category 239');expect(service.readCategories).toHaveBeenCalledOnce();
  act(()=>tree.unmount());
 });
 it('bounds the 500-category search list to 50 rows, keeps the selected row and shows the total',async()=>{
  const categories=Array.from({length:500},(_,i)=>({name:'Category '+String(i).padStart(3,'0'),archived:false}));
  const service={...api,readCategories:vi.fn(async()=>JSON.stringify({categories}))},onChange=vi.fn();
  let tree:any;await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryPicker,{dark:false,value:'Category 499',disabled:false,onChange})));});
  try{
   act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
   const list=()=>tree.root.findByType('FlatList');
   expect(list().props.data).toHaveLength(50);
   expect(list().props.data.map((r:any)=>r.category.name)).toContain('Category 499');
   expect(tree.root.findAllByType('Text').map((n:any)=>n.children.join(''))).toContain('Showing 50 of 500');
   act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Category 499'));
   expect(list().props.data).toHaveLength(1);
   act(()=>tree.root.findByProps({accessibilityLabel:'Category 499'}).props.onPress());
   expect(onChange).toHaveBeenCalledWith('Category 499');
  }finally{act(()=>tree.unmount());}
 });
 it('retains a removed value, ranks active merchant matches ahead of recent use and excludes archived history',async()=>{
  const history=[['Food',' Metro ','2026-01-01'],['Rent','Landlord','2026-09-01'],['Old','Metro','2026-12-01']].map(([category,merchant,occurredAt])=>({category,merchant,occurredAt}));
  const service={...api,readCategories:vi.fn(async()=>JSON.stringify({categories:[{name:'Old',archived:true},{name:'Rent',archived:false},{name:'Food',archived:false}]}))};
  const onChange=vi.fn();let tree:any;
  const element=(value:string)=>React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryPicker,{dark:false,value,merchant:'METRO',history,disabled:false,onChange}));
  await act(async()=>{tree=create(element(''));});
  expect(tree.root.findAll((n:any)=>n.type==='Pressable'&&['Food','Rent'].includes(n.props.accessibilityLabel)).map((n:any)=>n.props.accessibilityLabel)).toEqual(['Food','Rent']);
  act(()=>tree.update(element('Old')));
  expect(tree.root.findByProps({accessibilityLabel:'Choose category'}).props.accessibilityValue.text).toBe('Old (removed)');
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText(' food '));
  expect(tree.root.findAllByProps({accessibilityLabel:'Create “food”'})).toHaveLength(0);
  expect(service.readCategories).toHaveBeenCalledOnce();expect(onChange).not.toHaveBeenCalled();
  act(()=>tree.unmount());
 });
 it.each([
  {scenario:'a concurrent active duplicate',cached:[],fresh:[{name:'OLD',archived:false}],message:'Category already exists'},
  {scenario:'a concurrent archived duplicate',cached:[],fresh:[{name:'Old',archived:true}],message:'Category already exists'},
  {scenario:'an unavailable reread',cached:[{name:'Old',archived:true}],fresh:null,message:'Could not create category. Refresh and try again.'},
 ])('keeps search and selection after $scenario and ignores repeated create taps',async({cached,fresh,message})=>{
  let reject!:(error:Error)=>void;
  const readCategories=vi.fn(async()=>JSON.stringify({categories:cached})).mockResolvedValueOnce(JSON.stringify({categories:cached}));
  if(fresh)readCategories.mockResolvedValueOnce(JSON.stringify({categories:fresh}));
  else readCategories.mockRejectedValueOnce(new Error('reread unavailable'));
  const service={...api,createCategory:vi.fn(()=>new Promise((_,fail)=>{reject=fail;})),readCategories};
  const onChange=vi.fn();let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryPicker,{dark:false,value:'Retained',disabled:false,onChange})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Old'));
  const submitCreation=tree.root.findByProps({accessibilityLabel:'Create “Old”'}).props.onPress;
  act(()=>{submitCreation();submitCreation();});expect(service.createCategory).toHaveBeenCalledOnce();
  await act(async()=>{reject(new Error('request rejected'));});
  expect(readCategories).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByType('Text').map((node:any)=>node.children.join(''))).toContain(message);
  expect(tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.value).toBe('Old');
  expect(onChange).not.toHaveBeenCalled();act(()=>tree.unmount());
 });
 it('does not publish a delayed create error in a reopened picker',async()=>{
  let resolveRead!:(value:string)=>void;
  const empty=JSON.stringify({categories:[]});
  const readCategories=vi.fn(async()=>empty).mockResolvedValueOnce(empty)
   .mockImplementationOnce(()=>new Promise(resolve=>{resolveRead=resolve;}));
  const service={...api,createCategory:vi.fn().mockRejectedValue(new Error('already exists')),readCategories};
  const element=(open:boolean)=>React.createElement(CategoryServicesContext.Provider,{value:service},React.createElement(CategoryPicker,{dark:false,open,value:'',disabled:false,onChange:vi.fn()}));
  let tree:any;
  await act(async()=>{tree=create(element(true));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Old'));
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Create “Old”'}).props.onPress());
  expect(readCategories).toHaveBeenCalledTimes(2);
  act(()=>tree.update(element(false)));
  act(()=>tree.update(element(true)));
  await act(async()=>resolveRead(JSON.stringify({categories:[{name:'Old',archived:false}]})));
  expect(JSON.stringify(tree.toJSON())).not.toContain('Category already exists');
  expect(tree.root.findByProps({accessibilityLabel:'Old'})).toBeTruthy();
  act(()=>tree.unmount());
 });
 it('keeps management outside an open activity annotation',async()=>{
  const selected={id:'tx',occurredAt:'2026-10-10',currency:'CAD',signedMinorUnits:'-1200',merchant:'Coffee',accountLabel:null,status:'confirmed',sourceLabel:null,category:'Food',note:null,kind:'expense',revision:3,accountId:null};
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(ActivityDetail,{dark:false,selected,draft:{category:'Food',note:'Keep this note'},mutation:{blocked:false,status:'ready'},onDraft:vi.fn(),onSave:vi.fn(),onClose:vi.fn()})));});
  act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
  expect(tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.autoFocus).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel:'Manage categories'})).toHaveLength(0);
  act(()=>tree.unmount());
 });
});

it('wraps suggested categories at 200 percent with long translated labels',async()=>{
 const names=['Health and personal care purchases','食品与日常生活用品','Abonnements et divertissements'];
 const history=names.map(category=>({category,merchant:'Shop',occurredAt:'2026-11-20'}));
 const readCategories=async()=>JSON.stringify({categories:names.map(name=>({name,archived:false}))});
 const onChange=vi.fn();
 let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:{...api,readCategories}},
   React.createElement(CategoryPicker,{dark:true,value:'',merchant:'Shop',history,disabled:false,onChange})));});
 try{
   const pills=tree.root.findAll((node:any)=>node.type==='Pressable'&&names.includes(node.props.accessibilityLabel));
   expect(pills.map((node:any)=>node.props.accessibilityLabel)).toEqual(names);
   const style=(node:any)=>Object.assign({},...[node.props.style].flat(5));
   const group=tree.root.findAll((node:any)=>node.type==='View'&&style(node).flexWrap==='wrap'&&node.children.length===3);
   expect(group).toHaveLength(1);
   expect(pills.every((node:any)=>style(node).minHeight>=48&&!node.findByType('Text').props.numberOfLines)).toBe(true);
   act(()=>pills[2].props.onPress());
   expect(onChange).toHaveBeenCalledWith(names[2]);
 }finally{act(()=>tree.unmount());}
});
