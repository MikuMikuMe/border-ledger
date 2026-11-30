import {createRequire} from 'node:module';
import {describe,expect,it,vi} from 'vitest';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');

vi.mock('../mobile/node_modules/react-native-gesture-handler/lib/module/index.js',()=>({
  GestureDetector:'GestureDetector',
  GestureHandlerRootView:'GestureHandlerRootView',
  usePanGesture:()=>({}),
}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  Alert:{alert:vi.fn()},
  NativeModules:{},
  Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ScrollView:'ScrollView',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',
  AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,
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

const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const {CategoryManager}=await import('../mobile/src/features/finance/CategoryManager');
const {CategoryPicker}=await import('../mobile/src/features/finance/CategoryPicker');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);

describe('mobile category tree manager',()=>{
  it('renders indented expandable rows and creates a subcategory with the tree version',async()=>{
    let tree:any;
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryManager,{
      dark:false,categories:[
        {name:'Food',archived:false,parent:null,position:0},
        {name:'Restaurants',archived:false,parent:'Food',position:0},
      ],treeVersion:'tree-1',onChanged:vi.fn(),
    })));});
    expect(tree.root.findAllByProps({accessibilityLabel:'Manage Restaurants'})).toHaveLength(0);
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage Food'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Manage Restaurants'}).props.style).toEqual(expect.objectContaining({paddingLeft:36}));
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
    act(()=>tree.root.findByProps({accessibilityLabel:'More actions for Travel'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Move Travel'}).props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Move Travel to Food'})).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('Food / Restaurants');
    act(()=>tree.root.findByProps({accessibilityLabel:'Move Travel to Food'}).props.onPress());
    expect(api.categoryAction).toHaveBeenCalledWith('move',JSON.stringify({name:'Travel',parent:'Food',before:null,treeVersion:'tree-1'}));
    act(()=>tree.unmount());
  });

  it('manages the new category using the version returned after quick creation',async()=>{
    let tree:any;const onChange=vi.fn();
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:api},React.createElement(CategoryPicker,{dark:false,value:'',disabled:false,onChange})));});
    try {
      api.readCategories.mockResolvedValueOnce(JSON.stringify({treeVersion:'tree-2',categories:[{name:'Coffee',archived:false,parent:null}]}));
      act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
      act(()=>tree.root.findByProps({accessibilityLabel:'Search or add a category'}).props.onChangeText('Coffee'));
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Create category'}).props.onPress());
      expect(onChange).toHaveBeenCalledWith('Coffee');
      act(()=>tree.root.findByProps({accessibilityLabel:'Manage categories'}).props.onPress());
      act(()=>tree.root.findByProps({accessibilityLabel:'More actions for Coffee'}).props.onPress());
      act(()=>tree.root.findByProps({accessibilityLabel:'Add subcategory under Coffee'}).props.onPress());
      act(()=>tree.root.findByProps({accessibilityLabel:'New category name'}).props.onChangeText('Beans'));
      await act(async()=>tree.root.findByProps({accessibilityLabel:'Create subcategory'}).props.onPress());
      expect(api.categoryAction).toHaveBeenCalledWith('create',JSON.stringify({name:'Beans',parent:'Coffee',treeVersion:'tree-2'}));
    } finally {
      api.readCategories.mockReset();
      act(()=>tree.unmount());
    }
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
