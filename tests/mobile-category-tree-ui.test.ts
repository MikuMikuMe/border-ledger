import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const alert=vi.hoisted(()=>vi.fn<(title:string,message:string,choices:{text:string;onPress?():void}[])=>void>());
const nativeFocus=vi.hoisted(()=>vi.fn());

// CategoryOrganizer loads the optional native module with require, outside Vitest's ESM mocks.
const gesturePath=require.resolve('react-native-gesture-handler');
const previousGesture=require.cache[gesturePath];
require.cache[gesturePath]={exports:{
  GestureDetector:'GestureDetector',
  GestureHandlerRootView:'GestureHandlerRootView',
  usePanGesture:(config:unknown)=>config,
}} as NodeModule;
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Platform:{OS:'android'},Alert:{alert},Image:'Image',
  FlatList:({data,renderItem,initialNumToRender,...props}:any)=>React.createElement('FlatList',{...props,data,initialNumToRender},data.slice(0,initialNumToRender).map((item:any)=>renderItem({item}))),NativeModules:{NativeAccessibilityFocus:{focus:nativeFocus}},
  Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:(node:any)=>node?.tag??null,
  StyleSheet:{create:(v:unknown)=>v,absoluteFill:{},hairlineWidth:1},
}));

const api=vi.hoisted(()=>({
  readCategories:vi.fn(async()=>JSON.stringify({treeVersion:'tree-1',categories:[
    {name:'Food',archived:false,parent:null,position:0},
    {name:'Restaurants',archived:false,parent:'Food',position:0},
    {name:'Old',archived:true,restorable:true},
  ]})),
  createCategory:vi.fn(async()=>JSON.stringify({ok:true})),
  categoryAction:vi.fn(async(action:string,body:string)=>JSON.stringify(action==='preview'?{from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'v1'}:{ok:true})),
  readReport:vi.fn(),readTransactions:vi.fn(),
}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:api}));

const {dragZone,gripRowAt}=await import('../mobile/src/features/finance/CategoryOrganizer');
if(previousGesture)require.cache[gesturePath]=previousGesture;
else delete require.cache[gesturePath];
const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const {CategoryManager}=await import('../mobile/src/features/finance/CategoryManager');
const {CategoryPicker}=await import('../mobile/src/features/finance/CategoryPicker');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);

describe('grip-only drag gate (pure logic; gestures are not simulated here)',()=>{
  const layout:any={frames:new Map([['Food',{top:0,bottom:68}],['Travel',{top:68,bottom:136}]]),grips:new Map([['Food',{left:300,right:348,top:10,bottom:58}],['Travel',{left:300,right:348,top:10,bottom:58}]]),names:new Set(['Food','Travel']),offset:0,height:600,width:360,contentHeight:600};
  it('activates only inside a measured grip rect and returns that grip row',()=>{
    expect(gripRowAt(layout,320,30)).toBe('Food');
    expect(gripRowAt(layout,320,100)).toBe('Travel');
    expect(gripRowAt(layout,348,58)).toBe('Food');
  });
  it('rejects row-body, icon, header and unmeasured touches (fail-closed)',()=>{
    expect(gripRowAt(layout,100,30)).toBeNull();
    expect(gripRowAt(layout,320,70)).toBeNull();
    expect(gripRowAt(layout,320,-1)).toBeNull();
    expect(gripRowAt({...layout,grips:new Map()},320,30)).toBeNull();
    expect(gripRowAt({...layout,names:new Set(['Travel'])},320,30)).toBeNull();
  });
  it('keeps dragZone edges unchanged',()=>{
    expect(dragZone(0,100)).toBe('before');
    expect(dragZone(50,100)).toBe('inside');
    expect(dragZone(100,100)).toBe('after');
  });
});

it('tracks the current grip across row movement, collapse and child-first layout',async()=>{
  const categories=[{name:'Food',archived:false},{name:'Restaurants',parent:'Food',archived:false}];
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{dark:false,categories,onChanged:vi.fn()})));});
  const press=(label:string)=>act(()=>tree.root.findByProps({accessibilityLabel:label}).props.onPress());
  const scroll=()=>tree.root.findByProps({accessibilityLabel:'Category organizer'}).findByType('ScrollView');
  const row=(y:number)=>scroll().children.at(-1).props.onLayout({nativeEvent:{layout:{y,height:68}}});
  const grip=()=>tree.root.findByProps({accessibilityLabel:'Move Restaurants'}).props.onLayout({nativeEvent:{layout:{x:300,y:10,width:48,height:48}}});
  const draggingAt=(y:number)=>{
    const pan=tree.root.findByType('GestureDetector').props.gesture;
    act(()=>{pan.onBegin({x:320,y});pan.onActivate();});
    const dragging=!scroll().props.scrollEnabled;
    act(()=>pan.onFinalize());
    return dragging;
  };
  try{
    press('Expand Food');
    scroll().props.onScroll({nativeEvent:{contentOffset:{y:20}}});
    grip();
    expect.soft(draggingAt(70)).toBe(false);
    row(80);
    expect.soft(draggingAt(70)).toBe(true);
    row(160);
    expect.soft(draggingAt(70)).toBe(false);
    expect.soft(draggingAt(150)).toBe(true);
    press('Collapse Food');
    press('Expand Food');
    expect.soft(draggingAt(150)).toBe(false);
    row(160);
    expect.soft(draggingAt(150)).toBe(false);
    grip();
    expect.soft(draggingAt(150)).toBe(true);
  }finally{act(()=>tree.unmount());}
});
describe('mobile category tree manager',()=>{
  it('names the expand action in Japanese and Spanish',async()=>{
    const {translatorFor}=await import('../shared/i18n');
    expect(translatorFor('mobile','ja')('Expand {value1}',{value1:'Food'})).toBe('Food を展開する');
    expect(translatorFor('mobile','es')('Collapse {value1}',{value1:'Food'})).toBe('Contraer Food');
    const language=await import('../mobile/src/i18n/mobile-language');
    const locale=vi.spyOn(language,'useMobileLanguage').mockReturnValue({language:'ja',status:'idle',t:translatorFor('mobile','ja')});
    try{
      let tree:any;
      await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{
        dark:false,categories:[
          {name:'Food',archived:false,parent:null,position:0},
          {name:'Restaurants',archived:false,parent:'Food',position:0},
        ],treeVersion:'tree-1',onChanged:vi.fn(),
      })));});
      expect(tree.root.findByProps({accessibilityLabel:'Food を展開する'})).toBeTruthy();
      expect(tree.root.findAllByProps({accessibilityLabel:'Expand Food'})).toHaveLength(0);
      act(()=>tree.unmount());
    }finally{locale.mockRestore();}
  });
  it('renders indented expandable rows and creates a subcategory with the tree version',async()=>{
    let tree:any;
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{
      dark:false,categories:[
        {name:'Food',archived:false,parent:null,position:0},
        {name:'Restaurants',archived:false,parent:'Food',position:0},
      ],treeVersion:'tree-1',onChanged:vi.fn(),
    })));});
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Restaurants'})).toHaveLength(0);
    act(()=>tree.root.findByProps({accessibilityLabel:'Expand Food'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Manage Restaurants'}).props.style).toEqual(expect.objectContaining({paddingLeft:30}));
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage Food'}).props.onPress());
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Restaurants'})).toHaveLength(0);
    act(()=>tree.root.findByProps({accessibilityLabel:'More actions for Food'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Add subcategory under Food'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'New category name'}).props.onChangeText('Coffee'));
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Create subcategory'}).props.onPress());
    expect(api.categoryAction).toHaveBeenCalledWith('create',JSON.stringify({name:'Coffee',parent:'Food',treeVersion:'tree-1'}));
    act(()=>tree.unmount());
  });

  it('moves a category through the full breadcrumb destination menu',async()=>{
    let tree:any;
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{
      dark:false,categories:[
        {name:'Food',archived:false,parent:null,position:0},
        {name:'Restaurants',archived:false,parent:'Food',position:0},
        {name:'Travel',archived:false,parent:null,position:1},
      ],treeVersion:'tree-1',onChanged:vi.fn(),
    })));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage Travel'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Move Travel'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Move Travel to Food'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Move Travel before Food'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Food / Restaurants');
    act(()=>tree.root.findByProps({accessibilityLabel:'Move Travel to Food'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Move Travel inside Food'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Move Travel before Food'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Move Travel after Food'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'Move Travel inside Food'}).props.onPress());
    expect(api.categoryAction).toHaveBeenCalledWith('move',JSON.stringify({name:'Travel',parent:'Food',before:null,treeVersion:'tree-1'}));
    act(()=>tree.unmount());
  });

  it('searches ancestor paths and reorders siblings through drag affordance and accessible actions',async()=>{
    let tree:any;
    const categories=['Food','Travel','Restaurants'].map((name,i)=>({name,archived:false,parent:i===2?'Food':null,position:i}));
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{dark:false,categories,treeVersion:'tree-2',onChanged:vi.fn()})));});
    act(()=>tree.root.findByProps({accessibilityLabel:'Search categories'}).props.onChangeText('Restaurants'));
    expect(tree.root.findByProps({accessibilityLabel:'Manage Food'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Expand Food'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Collapse Food'})).toHaveLength(0);
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage Restaurants'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Move Restaurants'})).toBeTruthy();
    act(()=>tree.root.findByProps({accessibilityLabel:'Back'}).props.onPress());
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Travel'})).toHaveLength(0);
    act(()=>tree.root.findByProps({accessibilityLabel:'Search categories'}).props.onChangeText(''));
    expect(tree.root.findByProps({accessibilityLabel:'Expand Food'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Restaurants'})).toHaveLength(0);
    expect(tree.root.findAllByProps({accessibilityLabel:'Reorder categories'})).toHaveLength(0);
    expect(tree.root.findByProps({accessibilityLabel:'Category organizer'}).props.style).toMatchObject({flex:1});
    expect(JSON.stringify(tree.toJSON())).toContain('Hold a handle to drag. Tap to move.');
    expect(tree.root.findByProps({accessibilityLabel:'New category'}).findByType('Text').children.join('')).toBe('New');
    expect(tree.root.findAllByProps({accessibilityLabel:'Top level drop target'})).toHaveLength(0);
    expect(tree.root.findByProps({accessibilityLabel:'Manage Travel'}).props.accessibilityHint).toBe('Hold the grip and drag to reorder');
    expect(tree.root.findAllByProps({accessibilityLabel:'Move Travel up'})).toHaveLength(0);
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Manage Travel'}).props.onAccessibilityAction({nativeEvent:{actionName:'moveUp'}}));
    expect(api.categoryAction).toHaveBeenCalledWith('move',JSON.stringify({name:'Travel',parent:null,before:'Food',treeVersion:'tree-2'}));
    act(()=>tree.unmount());
  });
  it('reloads a conflict without losing the query or allowing a descendant destination',async()=>{
    const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
    const categories=[{name:'Food',archived:false},{name:'Restaurants',parent:'Food',archived:false},{name:'Travel',archived:false}];
    const readCategories=vi.fn().mockResolvedValueOnce(JSON.stringify({treeVersion:'old',categories})).mockResolvedValue(JSON.stringify({treeVersion:'latest',categories}));
    const categoryAction=vi.fn().mockRejectedValueOnce(Object.assign(new Error('Refresh before saving.'),{code:'revision_conflict'})).mockResolvedValue('{}');
    let tree:any;await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{...api,readCategories,categoryAction}}));});
    const press=(label:string)=>tree.root.findByProps({accessibilityLabel:label}).props.onPress();
    act(()=>tree.root.findByProps({accessibilityLabel:'Search categories'}).props.onChangeText('Food'));
    act(()=>press('Manage Food'));act(()=>press('Move Food'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Move Food to Food / Restaurants'})).toHaveLength(0);
    await act(async()=>press('Move Food to Travel'));
    await act(async()=>press('Move Food inside Travel'));
    expect(JSON.stringify(tree.toJSON())).toContain('Categories changed elsewhere');
    expect(readCategories).toHaveBeenCalledTimes(2);
    await act(async()=>press('Move Food inside Travel'));
    expect(categoryAction).toHaveBeenLastCalledWith('move',JSON.stringify({name:'Food',parent:'Travel',before:null,treeVersion:'latest'}));
    expect(tree.root.findByProps({accessibilityLabel:'Search categories'}).props.value).toBe('Food');
    act(()=>tree.unmount());
  });

  it('discards a late category snapshot that arrives after a newer refresh',async()=>{
    const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
    const snapshot=(name:string)=>JSON.stringify({treeVersion:name,categories:[{name,archived:false}]});
    let delayed!:(value:string)=>void;
    const readCategories=vi.fn().mockResolvedValueOnce(snapshot('Initial')).mockImplementationOnce(()=>new Promise(resolve=>{delayed=resolve;})).mockResolvedValueOnce(snapshot('Latest'));
    let tree:any;await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{...api,readCategories}}));});
    const refresh=()=>tree.root.findByType(CategoryManager).props.onChanged();
    act(()=>refresh());await act(async()=>refresh());await act(async()=>delayed(snapshot('Stale')));
    expect(tree.root.findByProps({accessibilityLabel:'Manage Latest'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Stale'})).toHaveLength(0);
    act(()=>tree.unmount());
  });
  it('confirms the branch count before removal and restores only its recoverable root',async()=>{
    const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
    let archived=false;const readCategories=vi.fn(async()=>JSON.stringify({treeVersion:archived?'removed':'active',categories:[{name:'Food',archived,restorable:true},{name:'Groceries',parent:'Food',archived,restorable:false}]}));
    const categoryAction=vi.fn(async(action:string)=>{archived=action==='remove';return '{}';});
    let tree:any;await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{...api,readCategories,categoryAction}}));});
    const press=(label:string)=>tree.root.findByProps({accessibilityLabel:label}).props.onPress();
    act(()=>press('Manage Food'));act(()=>press('More actions for Food'));act(()=>press('Remove Food'));
    const [title,message,choices]=alert.mock.lastCall!;
    expect(title).toContain('Food and its subcategories');expect(message).toContain('1 subcategory');
    expect(categoryAction).not.toHaveBeenCalled();
    await act(async()=>choices!.find(choice=>choice.text==='Remove')!.onPress!());
    expect(categoryAction).toHaveBeenCalledWith('remove',JSON.stringify({name:'Food',treeVersion:'active'}));
    expect(tree.root.findAllByProps({accessibilityLabel:'Restore Food'})).toHaveLength(0);
    act(()=>press('Removed categories (1)'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Restore Food'})).toHaveLength(0);
    act(()=>press('Actions for Food'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Delete permanently…'})).toHaveLength(0);
    expect(tree.root.findByType('Modal').findByProps({accessibilityLabel:'Restore Food'})).toBeTruthy();
    expect(tree.root.findAllByProps({accessibilityLabel:'Restore Groceries'})).toHaveLength(0);
    await act(async()=>press('Restore Food'));
    expect(categoryAction).toHaveBeenCalledWith('restore',JSON.stringify({name:'Food',treeVersion:'removed'}));
    expect(tree.root.findByProps({accessibilityLabel:'Manage Food'})).toBeTruthy();
    act(()=>tree.unmount());
  });
  it('keeps an old selected category and searches by breadcrumb path',async()=>{
    let tree:any;const onChange=vi.fn();
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryPicker,{dark:false,value:'Old',disabled:false,onChange})));});
    expect(JSON.stringify(tree.toJSON())).toContain('Old');
    act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Restaurants'));
    expect(JSON.stringify(tree.toJSON())).toContain('Food / Restaurants');
    expect(onChange).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
});

it('moves a root beside a nested category using its stored name',async()=>{
  const categories=['Food','Travel','Restaurants'].map((name,i)=>({name,archived:false,parent:i===2?'Food':null,position:i}));
  const categoryAction=vi.fn().mockResolvedValue('{}');
  let tree:any;
  await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:{...api,categoryAction}},React.createElement(CategoryManager,{dark:false,categories,treeVersion:'tree-2',onChanged:vi.fn()})));});
  const press=(label:string)=>act(async()=>{tree.root.findByProps({accessibilityLabel:label}).props.onPress();});
  await press('Manage Travel');
  await press('Move Travel');
  await press('Move Travel to Food / Restaurants');
  await press('Move Travel before Food / Restaurants');
  expect(categoryAction).toHaveBeenCalledWith('move',JSON.stringify({name:'Travel',parent:'Food',before:'Restaurants',treeVersion:'tree-2'}));
  act(()=>tree.unmount());
});

// A merge of Food into Travel that the server keeps even when its reply is lost.
function mergeService(reply:string){
 const categories=[{name:'Food',archived:false},{name:'Travel',archived:false}];
 const impact={transactions:2,budget:{targets:1},conflicts:[],from:'Food',to:'Travel',version:'a'};
 let merged=false;
 const readCategories=vi.fn(async()=>JSON.stringify({categories,treeVersion:merged?'after':'before',...(merged&&{undoMergeId:'op'})}));
 const categoryAction=vi.fn(async(action:string)=>{
  if(action==='reverse')merged=false;
  if(action==='cleanup'){
   merged=true;
   if(reply==='is lost')throw Error('offline');
  }
  return JSON.stringify({
   preview:{...impact,survivor:categories[1]},cleanup:{operationId:'op'},
   'reversal-preview':{...impact,version:'b',operationId:'op',source:categories[0]},reverse:{ok:true},
  }[action]);
 });
 return {readCategories,categoryAction};
}
it.each(['arrives','is lost'])('reviews the original icon and impact before reversing a merge whose reply %s',async reply=>{
 const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
 const {readCategories,categoryAction}=mergeService(reply);
 let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{...api,readCategories,categoryAction}}));});
 const press=(label:string)=>act(async()=>tree.root.findByProps({accessibilityLabel:label}).props.onPress());
 try{
  await press('Manage Food');
  act(()=>tree.root.findByProps({accessibilityLabel:'Rename or merge into'}).props.onChangeText('Travel'));
  await press('Preview changes');await press('Confirm changes');
  if(reply==='is lost')await press('Back');
  await press('Undo merge');
  expect(categoryAction).toHaveBeenLastCalledWith('reversal-preview',JSON.stringify({operationId:'op'}));
  await press('Confirm changes');
  expect(categoryAction).toHaveBeenLastCalledWith('reverse',JSON.stringify({operationId:'op',version:'b'}));
  expect(tree.root.findAllByProps({accessibilityLabel:'Undo merge'})).toHaveLength(0);
 }finally{act(()=>tree.unmount());}
});
it('opens a named move from a single grip and shows the saved symbol on Android',async()=>{
 const categories=[{name:'Skin Care',categoryId:'skin',archived:false,icon:{choice:'manual',revision:4,fallbackKey:'pump'}},{name:'Travel',archived:false}];
 let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{dark:true,categories,treeVersion:'tree-3',onChanged:vi.fn()})));});
 try{
  expect(tree.root.findAllByType('Image').length).toBeGreaterThan(0);
  const list=tree.root.findByProps({accessibilityLabel:'Category organizer'});
  act(()=>tree.root.findByProps({accessibilityLabel:'Move Skin Care'}).props.onPress());
  expect(tree.root.findByProps({accessibilityLabel:'Category organizer'})).toBe(list);
  expect(tree.root.findByProps({accessibilityLabel:'Move Skin Care to Travel'})).toBeTruthy();
  expect(tree.root.findAllByProps({accessibilityLabel:'Move Skin Care to Skin Care'})).toHaveLength(0);
 }finally{act(()=>tree.unmount());}
});

it.each([true,false])('recovers focus on the current branch by ID after a stale reorder, source exists = %s',async survives=>{
 const {CategoriesScreen}=await import('../mobile/src/screens/CategoriesScreen');
 const food={name:'Food',archived:false,categoryId:'source'};
 const others=[{name:'Travel',archived:false},{name:'Paris',parent:'Travel',archived:false}];
 const latest=[{...food,categoryId:'replacement'},...others,...(survives?[{...food,name:'Dining',parent:'Paris'}]:[])];
 const readCategories=vi.fn().mockResolvedValueOnce(JSON.stringify({treeVersion:'old',categories:[food,...others]}))
  .mockResolvedValueOnce(JSON.stringify({treeVersion:'new',categories:latest}));
 const categoryAction=vi.fn().mockRejectedValue(new Error('Revision conflict'));
 const focused:string[]=[];
 nativeFocus.mockClear();
 const createNodeMock=({props}:any)=>({tag:props.accessibilityLabel,focus:()=>focused.push(props.accessibilityLabel),
  setNativeProps:(p:any)=>{focused.push('setNativeProps:'+JSON.stringify(p));}});
 let tree:any;
 await act(async()=>{tree=create(React.createElement(CategoriesScreen,{dark:false,service:{...api,readCategories,categoryAction}}),{createNodeMock});});
 try{
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Manage Food'}).props.onAccessibilityAction({nativeEvent:{actionName:'moveDown'}}));
  expect(categoryAction).toHaveBeenCalledTimes(1);
  expect(readCategories).toHaveBeenCalledTimes(2);
  // Focus return goes through the native module (plain requestFocus:
  // refused in touch mode, accepted for a hardware keyboard; accessibility
  // focus always runs for TalkBack). When the source survives, assert the
  // surviving label is the native target; when it does not, recovery goes to
  // the search field via its own .focus() (TextInput focus is not the stuck
  // ripple path), which the createNodeMock records. Either way,
  // hasTVPreferredFocus must never be set (that stuck the ripple).
  if(survives)expect(nativeFocus).toHaveBeenCalledWith('Manage Dining');
  else expect(focused).toContain('Search categories');
  expect(focused.filter((f:string)=>f.startsWith('setNativeProps'))).toEqual([]);
  if(survives)expect(tree.root.findByProps({accessibilityLabel:'Collapse Paris'})).toBeTruthy();
 }finally{act(()=>tree.unmount());}
});
