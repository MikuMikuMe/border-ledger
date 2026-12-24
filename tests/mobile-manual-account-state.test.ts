import {createRequire} from 'node:module';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
const backHandlers=new Set<()=>boolean>();
const back=()=>act(()=>[...backHandlers].reverse().some(handler=>handler()));
const keyboard={isVisible:vi.fn(()=>false),dismiss:vi.fn()};
vi.mock('../mobile/node_modules/react-native-safe-area-context/lib/commonjs/index.js',()=>({SafeAreaView:'SafeAreaView',useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  useWindowDimensions:()=>({width:360,fontScale:2}),Keyboard:keyboard,Alert:{alert:(...args:unknown[])=>native.alert(...args)},
  BackHandler:{addEventListener:(_:string,handler:()=>boolean)=>{backHandlers.add(handler);return {remove:()=>backHandlers.delete(handler)};}},
  StatusBar:{currentHeight:27},Image:'Image',FlatList:({data,renderItem,initialNumToRender,...props}:any)=>React.createElement('FlatList',{...props,data,initialNumToRender},data.slice(0,initialNumToRender).map((item:any)=>renderItem({item}))),NativeModules:{NativeReceiptScanner:{scan:()=>native.scan()}},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const native=vi.hoisted(()=>({alert:vi.fn(),write:vi.fn(async()=>({status:'completed',operationId:'op'})),matches:[] as unknown[],operations:[] as unknown[],settings:vi.fn(async()=>{throw new Error('unavailable');}),scan:vi.fn<()=>Promise<string|null>>(async()=> 'COFFEE SHOP\n2026-11-20\nTOTAL $12.50')}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{readCategories:async()=>JSON.stringify({categories:[{name:"Food",archived:false}]}),readManualMatches:async()=>JSON.stringify({matches:native.matches}),startManualWrite:native.write,onChanged:()=>({remove(){}})}}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{readOperations:async()=>native.operations,queryOperation:async({operationId}:{operationId:string})=>(native.operations as {operationId:string}[]).find(row=>row.operationId===operationId)??null}}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:native.settings}}));
const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const categoryServices={readCategories:async()=>JSON.stringify({categories:[{name:'Food',archived:false}]}),categoryAction:async(action:string)=>JSON.stringify(action==='preview'?{from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'v1'}:{ok:true})};
const {EntryLayer}=await import('../mobile/src/components/ui/DetailModal');
vi.mock('../mobile/node_modules/@shopify/react-native-skia/lib/module/index.js',()=>({Canvas:'Canvas',Path:'Path'}));
const {ShellNavigation}=await import('../mobile/src/screens/ShellNavigation');
const {ManualTransactions}=await import('../mobile/src/features/finance/ManualTransactions');
import type {AddRequest} from '../mobile/src/features/finance/ManualTransactions';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
const account={id:'boc',displayName:'Bank of China',institution:null,instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null};
const snapshot=(accounts:any[])=>({accounts,transactions:[]});
const makeController=(state:any,mutation={blocked:false,status:'completed'})=>({snapshot:{current:()=>state},mutation:{current:()=>mutation,submit:async(_:string,write:()=>Promise<unknown>)=>write()},reload:vi.fn(),recover:vi.fn()});
const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
beforeEach(()=>{keyboard.dismiss.mockClear();native.alert.mockClear();native.scan.mockReset().mockResolvedValue('COFFEE SHOP\n2026-11-20\nTOTAL $12.50');native.write.mockReset().mockResolvedValue({status:'completed',operationId:'op'});});
async function render(state:any,onCategoryCleanup?:()=>Promise<boolean>,mode:AddRequest['mode']='manual',mutation?:{blocked:boolean;status:string}){
  const controller=makeController(state,mutation),onAccounts=vi.fn();
  let tree:any,request:AddRequest|null=null;
  const element=()=>React.createElement(EntryLayer,null,React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
    React.createElement(ManualTransactions,{dark:false,controller,operationId:()=> 'op',addRequest:request,onCategoryCleanup})));
  const update=()=>tree.update(element());
  const open=(next:AddRequest['mode'])=>{
    request={mode:next,onAccounts,onClose:()=>{request=null;update();}};
    update();
  };
  const focus=vi.fn();
  const createNodeMock=({props}:any)=>props.accessibilityLabel==='Amount'?{focus}:null;
  await act(async()=>{tree=create(element(),{createNodeMock});});
  await act(async()=>{open(mode);});
  await settle();
  return {tree,controller,update,open,onAccounts,focus};
}
describe('manual transaction account states',()=>{
  it.each(['overview','activity'])('opens Add in the focused %s window and protects edits on Back',async(initialDestination)=>{
    const state={phase:'ready',data:snapshot([account]),message:null},controller=makeController(state);
    const renderPage=(_:unknown,__:unknown,addRequest:AddRequest|null)=>React.createElement(ManualTransactions,{dark:false,controller,operationId:()=> 'op',addRequest});
    const focus=vi.fn();
    let tree:any;
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
      React.createElement(ShellNavigation,{dark:false,initialDestination,renderPage})),
      {createNodeMock:({props}:any)=>props.accessibilityLabel==='Amount'?{focus}:null});});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    const hiddenNavigation=()=>tree.root.findAllByProps({importantForAccessibility:'no-hide-descendants'})
      .some((node:any)=>node.findAllByProps({accessibilityRole:'tablist'}).length);
    try{
      await act(async()=>field('Add transaction').props.onPress());
      expect(tree.root.findAllByType('Modal')).toHaveLength(0);
      expect(hiddenNavigation()).toBe(true);
      act(()=>field('Amount').props.onLayout());
      act(()=>field('Amount').props.onLayout());
      expect(focus).toHaveBeenCalledOnce();
      act(()=>field('Amount').props.onChangeText('8.91'));
      back();
      expect(native.alert.mock.lastCall?.slice(0,2)).toEqual(['Discard transaction?','Your unsaved changes will be lost.']);
      act(()=>native.alert.mock.lastCall?.[2][1].onPress());
      expect(tree.root.findAllByProps({accessibilityLabel:'Amount'})).toHaveLength(0);
      expect(hiddenNavigation()).toBe(false);
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('keeps the date in view when the amount fits above the keyboard',async()=>{
    const scrollTo=vi.fn(),focus=vi.fn();
    let tree:any;
    const createNodeMock=({type,props}:any)=>type==='ScrollView'?{scrollTo}:props.accessibilityLabel==='Amount'?{focus}:null;
    await act(async()=>{tree=create(React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
      React.createElement(ManualTransactions,{dark:false,controller:makeController({phase:'ready',data:snapshot([account])}),operationId:()=> 'op',addRequest:{mode:'manual',onAccounts:vi.fn(),onClose:vi.fn()}})),{createNodeMock});});
    const amount=()=>tree.root.findByProps({accessibilityLabel:'Amount'}),scroll=()=>tree.root.findByType('ScrollView');
    const viewport=(height:number)=>act(()=>scroll().props.onLayout({nativeEvent:{layout:{height}}}));
    try{
      act(()=>amount().props.onLayout({nativeEvent:{layout:{y:56,height:84}}}));
      act(()=>amount().props.onFocus());
      viewport(100);
      expect(scrollTo).not.toHaveBeenCalled();
      viewport(270);
      expect(scrollTo).toHaveBeenCalledWith({y:0,animated:false});
      scrollTo.mockClear();
      act(()=>scroll().props.onScrollBeginDrag());
      viewport(600);
      expect(scrollTo).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('keeps an editor viewport during rotation without refocusing Amount after keyboard dismissal',async()=>{
    const {tree,focus}=await render({phase:'ready',data:snapshot([account])});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      const amount=field('Amount'),description=field('Merchant');
      act(()=>amount.props.onLayout());
      act(()=>amount.props.onChangeText('42'));
      act(()=>description.props.onChangeText('Coffee'));
      keyboard.isVisible.mockReturnValueOnce(true);
      back();
      expect(keyboard.dismiss).toHaveBeenCalledOnce();
      act(()=>amount.props.onLayout());
      expect(focus).toHaveBeenCalledOnce();
      expect(field('Amount')).toBe(amount);
      expect(field('Merchant')).toBe(description);
      expect(amount.props.value).toBe('42');
      expect(description.props.value).toBe('Coffee');
      const scroll=tree.root.findByType('ScrollView');
      expect(Object.assign({},...scroll.props.style).minHeight).toBeGreaterThanOrEqual(48);
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('previews a description in the same window and returns to the draft without saving',async()=>{
    const {tree}=await render({phase:'ready',data:{...snapshot([{...account,currencies:['CAD']}]),timeZone:'America/Toronto'}});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      expect(tree.root.findAllByProps({accessibilityLabel:'Describe purchase'})).toHaveLength(1);
      act(()=>field('Describe purchase').props.onPress());
      expect(tree.root.findAllByType('Modal')).toHaveLength(0);
      act(()=>field('Purchase description').props.onChangeText('Lunch at Metro yesterday CAD 23.50'));
      back();
      expect(field('Amount').props.value).toBe('');
      act(()=>field('Describe purchase').props.onPress());
      act(()=>field('Purchase description').props.onChangeText('Lunch at Metro yesterday CAD 23.50'));
      act(()=>field('Use details').props.onPress());
      expect(field('Amount').props.value).toBe('23.50');
      expect(field('Merchant').props.value).toBe('Metro');
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('returns from a search to an intact draft with Save outside the scrolling fields',async()=>{
    const {tree,focus}=await render({phase:'ready',data:snapshot([account]),message:null});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      act(()=>field('Amount').props.onLayout());
      act(()=>field('Amount').props.onChangeText('8.91'));
      act(()=>field('Choose category').props.onPress());
      expect(tree.root.findAllByProps({accessibilityLabel:'Amount'})).toHaveLength(0);
      expect(tree.root.findAllByType('Modal')).toHaveLength(0);
      expect(tree.root.findAllByType('ScrollView').some((scroll:any)=>scroll.findAllByType('FlatList').length)).toBe(false);
      keyboard.isVisible.mockReturnValueOnce(true);
      back();
      expect(keyboard.dismiss).toHaveBeenCalledOnce();
      expect(field('Search or add a category')).toBeTruthy();
      back();
      expect(field('Amount').props.value).toBe('8.91');
      act(()=>field('Amount').props.onLayout());
      expect(focus).toHaveBeenCalledOnce();
      const inset=tree.root.findByType('SafeAreaView');
      expect(inset.props.edges).toContain('bottom');
      expect(inset.findAllByType('KeyboardAvoidingView')).toHaveLength(1);
      expect(inset.findByProps({accessibilityLabel:'Save transaction'})).toBeTruthy();
      expect(tree.root.findAllByType('ScrollView').some((scroll:any)=>scroll.findAllByProps({accessibilityLabel:'Save transaction'}).length)).toBe(false);
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('keeps letters out of Amount and opens the picker from the whole category row',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      act(()=>field('Amount').props.onChangeText('30Skin Care.00'));
      expect(field('Amount').props.value).toBe('30.00');
      act(()=>field('Amount').props.onChangeText('1,234.56'));
      expect(field('Amount').props.value).toBe('1234.56');
      const category=tree.root.findAllByType('Pressable').find((node:any)=>node.props.accessibilityLabel==='Choose category');
      expect(category.props.accessibilityRole).toBe('button');
      expect(category.props.style.minHeight).toBeGreaterThanOrEqual(64);
      expect(category.props.accessibilityValue.text).toBe('No category selected');
      const labelText=category.findAllByType('Text').map((node:any)=>node.children.join('')).join(' ');
      expect(labelText).toContain('Category');
      expect(labelText).toContain('Uncategorized');
      act(()=>category.props.onPress());
      expect(field('Search or add a category')).toBeTruthy();
      expect(tree.root.findAllByProps({accessibilityLabel:'Amount'})).toHaveLength(0);
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('reuses the loaded category tree and search keys across typing, selection and reopen',async()=>{
    const categories=['Food','Groceries','Rent',...Array.from({length:97},(_,i)=>'Category '+i)]
      .map((name,position)=>({name,position,archived:false,parent:name==='Groceries'?'Food':null}));
    const read=vi.spyOn(categoryServices,'readCategories').mockResolvedValue(JSON.stringify({categories}));
    const {tree,focus}=await render({phase:'ready',data:snapshot([account])});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    const rows=vi.spyOn(await import('../src/domain/category-tree'),'categoryRows');
    const normalize=vi.spyOn(String.prototype,'normalize');
    const icons=vi.spyOn(await import('../shared/category-symbols'),'resolveIcon');
    try{
      act(()=>field('Amount').props.onLayout());
      act(()=>field('Amount').props.onChangeText('8.91'));
      act(()=>field('Choose category').props.onPress());
      const search=field('Search or add a category');
      icons.mockClear();
      act(()=>search.props.onChangeText('r'));
      expect(field('Food / Groceries').props.disabled).toBe(false);
      act(()=>search.props.onChangeText('ＲＥＮＴ'));
      expect(tree.root.findAllByProps({accessibilityLabel:'Create “ＲＥＮＴ”'})).toHaveLength(0);
      expect(icons.mock.calls.map(([category])=>category.name)).not.toContain('Rent');
      icons.mockClear();
      act(()=>field('Rent').props.onPress());
      expect(icons.mock.calls.map(([category])=>category.name)).toEqual(['Rent']);
      expect(field('Amount').props.value).toBe('8.91');
      expect(field('Choose category').props.accessibilityValue.text).toBe('Rent');
      act(()=>field('Choose category').props.onPress());
      expect(field('Search or add a category').props.value).toBe('');
      expect(field('Rent').props.accessibilityState.checked).toBe(true);
      expect(focus).toHaveBeenCalledOnce();
      expect(read).toHaveBeenCalledOnce();
      const folded=normalize.mock.contexts.filter(value=>String(value)==='Category 96');
      expect({rebuilds:rows.mock.calls.length,refolded:folded.length}).toEqual({rebuilds:0,refolded:0});
    }finally{rows.mockRestore();normalize.mockRestore();icons.mockRestore();read.mockRestore();act(()=>tree.unmount());}
  });
  it('fits the category title and localized hint without changing the Return action',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    try{
      act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
      const search=tree.root.findByProps({accessibilityLabel:'Search or add a category'});
      expect(search.props).toMatchObject({placeholder:'Search or add a category',multiline:true,submitBehavior:'submit'});
      const heading=tree.root.findByProps({accessibilityRole:'header'});
      expect(Object.assign({},...heading.props.style.flat()).lineHeight).toBeUndefined();
    }finally{act(()=>tree.unmount());}
  });
  it('insets the full-height form and lets the amount row start a local scan without losing a typed amount',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    const body=tree.root.findByProps({accessibilityViewIsModal:true});
    expect(body.props.style.flat(2)).toContainEqual({paddingTop:27});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    const fields=body.findAll((node:any)=>node.type==='TextInput'||node.type==='Pressable').map((node:any)=>node.props.accessibilityLabel);
    expect(fields.indexOf('Amount')).toBeLessThan(fields.indexOf('Scan receipt'));
    act(()=>field('Amount').props.onChangeText('19.50'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Receipt options'})).toHaveLength(1);
    await act(async()=>{field('Scan receipt').props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(native.scan).toHaveBeenCalledOnce();expect(native.write).not.toHaveBeenCalled();
    expect(field('Amount').props.value).toBe('19.50');
    act(()=>tree.unmount());
  });
  it('opens the form with accounts without visiting Accounts',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'})).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Add an account before');
    act(()=>tree.unmount());
  });
  it('retires Undo only for the changed payment and preserves the last posting choice',async()=>{
    const {ManualConfirmation,useManualConfirmation,useRetireSavedPayment}=await import('../mobile/src/features/finance/ManualConfirmation');
    const last={accountId:'everyday',currency:'CAD'};
    let current:ReturnType<typeof useManualConfirmation>;
    let retire:(id:string)=>void;
    function Banner(){current=useManualConfirmation();return null;}
    function Activity(){retire=useRetireSavedPayment();return null;}
    let tree:any;
    act(()=>{tree=create(React.createElement(ManualConfirmation,null,React.createElement(Banner),React.createElement(Activity)));});
    act(()=>current[1]({last,status:'saved',transactionId:'new'}));
    act(()=>retire('older'));
    expect(current![0]).toEqual({last,status:'saved',transactionId:'new'});
    act(()=>retire('new'));
    expect(current![0]).toEqual({last});
    act(()=>tree.unmount());
  });
  it('saves once when a manual transaction receives two quick Save taps',async()=>{
    native.write.mockClear();const {tree,controller,update}=await render({phase:'ready',data:snapshot([account]),message:null});
    const {MutationGate}=await import('../mobile/src/features/finance/model');
    const gate=new MutationGate(update);Object.assign(controller,{mutation:gate});
    await act(async()=>gate.recover(async()=>[]));
    for(const [label,value] of [['Merchant','Coffee'],['Amount','12.34']]){
      act(()=>tree.root.findByProps({accessibilityLabel:label}).props.onChangeText(value));
    }
    act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
    const save=tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress;
    await act(async()=>{save();save();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(native.write).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Transaction saved.');act(()=>tree.unmount());
  });
  it('prefills a receipt draft and requires currency confirmation before saving',async()=>{
    native.write.mockClear();const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.value).toBe('COFFEE SHOP');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel==='Type').props.onPress());
    expect(tree.root.findByProps({accessibilityLabel:'Date (YYYY-MM-DD)'}).props.value).toBe('2026-11-20');
    expect(tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.disabled).toBe(true);
    act(()=>tree.root.findByProps({accessibilityLabel:'Yes, this receipt is in CNY'}).props.onPress());
    expect(native.write).not.toHaveBeenCalled();act(()=>tree.unmount());
  });
  it('keeps the account currency for an unsupported receipt currency until the user chooses and confirms',async()=>{
    native.scan.mockResolvedValueOnce('SHOP\n2026-11-20\nTOTAL EUR 12.50');
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    expect(field('CNY, Currency')).toBeTruthy();
    expect(field('Yes, this receipt is in CNY')).toBeTruthy();
    act(()=>field('CNY, Currency').props.onPress());act(()=>field('More currencies').props.onPress());
    act(()=>field('Search currencies').props.onChangeText('EUR'));act(()=>field('EUR').props.onPress());
    expect(field('EUR, Currency')).toBeTruthy();
    act(()=>field('Yes, this receipt is in EUR').props.onPress());
    expect(tree.root.findAllByProps({accessibilityLabel:'Yes, this receipt is in EUR'})).toHaveLength(0);
    expect(native.write).not.toHaveBeenCalled();act(()=>tree.unmount());
  });
  it('finishes local scanning while optional AI settings remain unavailable',async()=>{
    native.settings.mockImplementationOnce(()=>new Promise(()=>{}));
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');
    expect(tree.root.findByProps({accessibilityLabel:'Scan again'}).props.disabled).toBe(false);act(()=>tree.unmount());
  });
  it('preserves edits after local OCR while applying untouched AI suggestions',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    act(()=>tree.root.findByProps({accessibilityLabel:'Merchant'}).props.onChangeText('My edit'));
    const {ReceiptScan}=await import('../mobile/src/features/finance/ReceiptScan');
    act(()=>tree.root.findByType(ReceiptScan).props.onResult({merchant:'AI Shop',date:'2026-11-20',amount:'13.50',currency:null},false));
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.value).toBe('My edit');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('13.50');act(()=>tree.unmount());
  });
  it('fills an AI category in the draft without saving it',async()=>{
    native.write.mockClear();const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    const {ReceiptScan}=await import('../mobile/src/features/finance/ReceiptScan');
    act(()=>tree.root.findByType(ReceiptScan).props.onResult({merchant:'Metro',date:'2026-11-20',amount:'12.50',currency:null,category:'Food'},false));
    expect(tree.root.findByProps({accessibilityLabel:'Choose category'}).props.accessibilityValue.text).toBe('Food');
    expect(native.write).not.toHaveBeenCalled();act(()=>tree.unmount());
  });
  it('preserves edits made while the scanner is open',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    let complete!:(value:string)=>void;native.scan.mockImplementationOnce(()=>new Promise<string>(resolve=>{complete=resolve;}));
    act(()=>tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Merchant'}).props.onChangeText('My own description'));
    await act(async()=>{complete('SHOP\n2026-11-20\nTOTAL 12.50');await new Promise(resolve=>setTimeout(resolve,0));});
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.value).toBe('My own description');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');act(()=>tree.unmount());
  });
  it('drops a scanner result when a new manual form session starts',async()=>{
    const {tree,open}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    let complete!:(value:string)=>void;native.scan.mockImplementationOnce(()=>new Promise<string>(resolve=>{complete=resolve;}));
    act(()=>tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress());
    act(()=>tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.endsWith(', Choose date')).props.onPress());
    const calendar={accessibilityLabel:'Dismiss Choose date'};
    expect(tree.root.findAllByProps(calendar)).toHaveLength(1);
    await act(async()=>{open('manual');});
    expect(tree.root.findAllByProps(calendar)).toHaveLength(0);
    await act(async()=>{complete('OLD RECEIPT\n2026-11-20\nTOTAL 12.50');await new Promise(resolve=>setTimeout(resolve,0));});
    expect(tree.root.findAllByType('Text').map((item:any)=>item.children.join('')).join(' ')).not.toContain('OLD RECEIPT');
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.value).toBe('');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('');
    act(()=>tree.unmount());
  });
  it('opens the form when accounts finish loading after the menu was selected',async()=>{
    const state:any={phase:'loading',data:null,message:null};
    const {tree,update}=await render(state);
    state.phase='ready';state.data=snapshot([account]);
    await act(async()=>{update();});
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'})).toBeTruthy();act(()=>tree.unmount());
  });
  it.each(['loading','offline','error'])('does not call %s state an empty account list',async phase=>{
    const {tree,controller}=await render({phase,data:null,message:null});
    expect(JSON.stringify(tree.toJSON())).not.toContain('Add an account before');
    if(phase!=='loading'){
      const retry=tree.root.findByProps({accessibilityLabel:'Refresh accounts'});
      act(()=>retry.props.onPress());expect(controller.reload).toHaveBeenCalled();
    }
    act(()=>tree.unmount());
  });
  it('waits for accounts and blocks a new local scan during operation recovery',async()=>{
    const state={phase:'loading',data:null as any,message:null},mutation={blocked:true,status:'reconciliation_required'};
    const {tree,update}=await render(state,undefined,'scan',mutation);
    expect(native.scan).not.toHaveBeenCalled();
    state.phase='ready';state.data=snapshot([account]);await act(async()=>{update();});
    expect(tree.root.findByProps({accessibilityLabel:'Check pending changes'})).toBeTruthy();
    expect(native.scan).not.toHaveBeenCalled();
    mutation.blocked=false;mutation.status='ready';await act(async()=>{update();});await settle();
    expect(native.scan).toHaveBeenCalledOnce();
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');
    act(()=>tree.unmount());
  });
  it('requires a fresh tap after the active scanner loses its ledger session',async()=>{
    let complete!:(value:string)=>void;
    native.scan.mockImplementationOnce(()=>new Promise<string>(resolve=>{complete=resolve;}));
    const state={phase:'ready',data:snapshot([account]) as any,message:null};
    const {tree,update}=await render(state,undefined,'scan');
    expect(native.scan).toHaveBeenCalledOnce();
    state.phase='locked';state.data=null;
    await act(async()=>{update();});
    await act(async()=>{complete('STALE RECEIPT\nTOTAL 12.50');});
    state.phase='ready';state.data=snapshot([account]);
    await act(async()=>{update();});await settle();
    expect(native.scan).toHaveBeenCalledOnce();
    expect(tree.root.findAllByProps({accessibilityLabel:'Amount'})).toHaveLength(0);
    expect(native.write).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('offers account setup without scanning when accounts have no currencies',async()=>{
    const {tree,onAccounts}=await render({phase:'ready',data:snapshot([{...account,currencies:[]}]),message:null},undefined,'scan');
    expect(native.scan).not.toHaveBeenCalled();
    act(()=>tree.root.findByProps({accessibilityLabel:'Open Accounts'}).props.onPress());
    expect(onAccounts).toHaveBeenCalledOnce();
    act(()=>tree.unmount());
  });
  it('shows an offline scan result beside Amount and clears it on cancellation without overwriting edits',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      act(()=>field('Amount').props.onChangeText('30'));
      act(()=>field('Merchant').props.onChangeText('Sephora'));
      let cancel!:()=>void;
      native.scan.mockRejectedValueOnce(Object.assign(Error('offline'),{code:'scanner_offline'}))
        .mockImplementationOnce(()=>new Promise(resolve=>{cancel=()=>resolve(null);}));
      await act(async()=>field('Scan receipt').props.onPress());
      const content=()=>JSON.stringify(tree.toJSON());
      const message='Connect to the internet to set up receipt scanning';
      expect(content().split(message)).toHaveLength(2);
      expect(content().indexOf(message)).toBeLessThan(content().indexOf('Describe purchase'));
      await act(async()=>field('Scan receipt').props.onPress());
      expect(native.scan).toHaveBeenCalledTimes(2);
      expect(content()).not.toContain(message);
      const reading=tree.root.findAllByProps({accessibilityLiveRegion:'polite'}).filter((node:any)=>node.findAllByProps({children:'Reading receipt…'}).length);
      expect(reading).toHaveLength(1);
      await act(async()=>cancel());
      expect(content()).not.toContain('Reading receipt…');
      expect(field('Amount').props.value).toBe('30');
      expect(field('Merchant').props.value).toBe('Sephora');
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('returns focus to the existing amount on an explicit manual receipt fallback',async()=>{
    const {tree,focus}=await render({phase:'ready',data:snapshot([account]),message:null});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      act(()=>field('Amount').props.onLayout());
      expect(focus).toHaveBeenCalledOnce();
      native.scan.mockRejectedValueOnce(Error('offline'));
      await act(async()=>field('Scan receipt').props.onPress());
      expect(focus).toHaveBeenCalledOnce();
      act(()=>field('Enter manually').props.onPress());
      expect(focus).toHaveBeenCalledTimes(2);
      act(()=>field('Amount').props.onLayout());
      expect(focus).toHaveBeenCalledTimes(2);
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('leaves a usable unsaved form on Enter manually after a successful scan',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
    try{
      await act(async()=>field('Scan receipt').props.onPress());
      expect(field('Amount').props.value).toBe('12.50');
      act(()=>field('Enter manually').props.onPress());
      expect(tree.root.findAllByProps({accessibilityLabel:'Enter manually'})).toHaveLength(0);
      expect(field('Merchant').props.value).toBe('COFFEE SHOP');
      act(()=>field('Amount').props.onChangeText('13.75'));
      expect(field('Amount').props.value).toBe('13.75');
      expect(native.write).not.toHaveBeenCalled();
    }finally{act(()=>tree.unmount());}
  });
  it('keeps edited receipt fields and currency confirmation when a rescan is canceled',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    act(()=>tree.root.findByProps({accessibilityLabel:'Merchant'}).props.onChangeText('My edited merchant'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Amount'}).props.onChangeText('14.25'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Yes, this receipt is in CNY'}).props.onPress());
    native.scan.mockResolvedValueOnce(null);
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress();});
    expect(tree.root.findByProps({accessibilityLabel:'Merchant'}).props.value).toBe('My edited merchant');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('14.25');
    expect(tree.root.findAllByProps({accessibilityLabel:'Yes, this receipt is in CNY'})).toHaveLength(0);
    expect(native.write).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('dismisses the account loading dialog outside',async()=>{
    const {tree}=await render({phase:'loading',data:null,message:null});
    const dismiss={accessibilityLabel:'Dismiss Add transaction'};
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);
    act(()=>tree.root.findByProps(dismiss).props.onPress());
    expect(tree.root.findAllByProps(dismiss)).toHaveLength(0);act(()=>tree.unmount());
  });
  it('keeps duplicate review and submitted-change recovery visible',async()=>{
    native.matches=[{manualId:'manual',bankId:'bank',accountId:'boc',manualDate:'2026-11-08',bankDate:'2026-11-08',manualMerchant:'Coffee',bankMerchant:'Coffee',amountMinor:100,currency:'CNY',category:'Food',note:null,decision:'open',revision:1}];
    native.operations=[{operationId:'pending',kind:'manual_create',status:'reconciliation_required'}];
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    expect(tree.root.findByProps({accessibilityLabel:'Confirm duplicate'})).toBeTruthy();
    expect(tree.root.findByProps({accessibilityLabel:'Retry submitted manual change'})).toBeTruthy();
    act(()=>tree.unmount());native.matches=[];native.operations=[];
  });
  it('shows the empty account message only after a successful empty read',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([]),message:null});
    expect(JSON.stringify(tree.toJSON())).toContain('Add an account before');act(()=>tree.unmount());
  });
});

it('offers an explicit local merchant match, saves and undoes exactly the returned revision-zero payment',async()=>{
  const data={accounts:[account],transactions:[{merchant:'Sephora',category:'Food',occurredAt:'2026-12-15'}]};
  native.write.mockResolvedValueOnce({status:'completed',resultId:'saved-payment',operationId:'op'} as never);
  const {tree}=await render({phase:'ready',data,message:null});
  const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
    act(()=>field('Amount').props.onChangeText('30'));
    act(()=>field('Merchant').props.onChangeText('Seph'));
    act(()=>field('Sephora').props.onPress());
    expect(field('Merchant').props.value).toBe('Sephora');
    act(()=>field('Food').props.onPress());
    expect(native.write).not.toHaveBeenCalled();
    await act(async()=>field('Save transaction').props.onPress());
    await act(async()=>field('Undo').props.onPress());
    expect(native.write).toHaveBeenCalledTimes(2);
    expect(native.write).toHaveBeenLastCalledWith('op','delete',expect.stringContaining('"transactionId":"saved-payment"'));
    expect(native.write).toHaveBeenLastCalledWith('op','delete',expect.stringContaining('"expectedRevision":0'));
    expect(tree.root.findAllByProps({accessibilityLabel:'Undo'})).toHaveLength(0);
    const {confirmation}=tree.root.find((node:any)=>node.props.save?.confirmation).props.save;
    expect(confirmation).toMatchObject({status:'undone',transactionId:'saved-payment'});
  }finally{act(()=>tree.unmount());}
});
it('leaves bottom sheet titles room for descenders at enlarged font sizes',async()=>{
  const {DetailModal}=await import('../mobile/src/components/ui/DetailModal');
  let tree:any;
  act(()=>{tree=create(React.createElement(DetailModal,{title:'Find suggestions',dark:false,sheet:true,onClose:vi.fn()},null));});
  try{
    const title=tree.root.findByProps({accessibilityRole:'header'});
    expect(Object.assign({},...title.props.style.flat()).lineHeight).toBeUndefined();
  }finally{act(()=>tree.unmount());}
});
it('uses the tabular Pulse amount face and a compact full-screen dismiss control',async()=>{
  const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
  try{
    const amount=tree.root.findByProps({accessibilityLabel:'Amount'});
    expect(Object.assign({},...[amount.props.style].flat(5))).toMatchObject({fontFamily:'Manrope-670',fontVariant:['tabular-nums']});
    const title=tree.root.findByProps({accessibilityRole:'header'});
    const titleStyle=Object.assign({},...title.props.style.flat());
    expect(titleStyle.fontFamily).toBe('Manrope-700');
    expect(titleStyle.lineHeight).toBeUndefined();
    expect(Object.assign({},...[title.parent.props.style].flat())).toMatchObject({paddingHorizontal:8,gap:8});
    const close=tree.root.findByProps({accessibilityLabel:'Close'});
    expect(close.findAllByType('Text').map((item:any)=>item.children.join(''))).not.toContain('Close');
  }finally{act(()=>tree.unmount());}
});

it.each(['completed','rejected'])('retains a draft after a lost response and resumes only the pending operation until %s',async status=>{
  native.write.mockRejectedValueOnce(Error('offline'));
  const {default:ledger}=await import('../mobile/src/native/specs/NativeLedger');
  const resume=vi.fn(async()=>({status,operationId:'op',kind:'manual_create',resultId:'actual-id'}));
  Object.assign(ledger,{resumeManualWrite:resume});
  const {tree,controller,update}=await render({phase:'ready',data:snapshot([account]),message:null});
  const {MutationGate}=await import('../mobile/src/features/finance/model');
  const gate=new MutationGate(update);Object.assign(controller,{mutation:gate,recover:()=>gate.recover(async()=>[])});
  const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
    await act(async()=>gate.recover(async()=>[]));
    act(()=>field('Amount').props.onChangeText('30'));
    act(()=>field('Merchant').props.onChangeText('Sephora'));
    act(()=>field('Choose category').props.onPress());
    act(()=>field('Food').props.onPress());
    await act(async()=>field('Save transaction').props.onPress());
    expect(field('Amount').props.value).toBe('30');
    const retry=field('Retry submitted manual change').props.onPress;
    await act(async()=>{retry();retry();});
    expect(resume).toHaveBeenCalledExactlyOnceWith('op');
    expect(native.write).toHaveBeenCalledOnce();
    if(status==='completed'){
      expect(field('Undo')).toBeTruthy();
      expect(tree.root.findAllByProps({accessibilityLabel:'Amount'})).toHaveLength(0);
    }else{
      expect(field('Save transaction').props.disabled).toBe(false);
      expect(field('Amount').props.value).toBe('30');
      expect(tree.root.findAllByProps({accessibilityLabel:'Undo'})).toHaveLength(0);
    }
  }finally{act(()=>tree.unmount());}
});

it.each([true,false])('keeps an unresolved save in sight after closing and never lets it claim the next draft (overview: %s)',async overview=>{
  native.write.mockRejectedValueOnce(Error('offline'));
  const {default:ledger}=await import('../mobile/src/native/specs/NativeLedger');
  const settled={status:'completed',operationId:'op',kind:'manual_create',resultId:'first'};
  const listeners=new Set<()=>void>();
  Object.assign(ledger,{resumeManualWrite:vi.fn(async()=>settled),onChanged:(listener:()=>void)=>{listeners.add(listener);return {remove:()=>listeners.delete(listener)};}});
  const {MutationGate}=await import('../mobile/src/features/finance/model');
  let tree:any,request:AddRequest|null=null;
  const controller:any=makeController({phase:'ready',data:snapshot([account]),message:null});
  const element=()=>React.createElement(EntryLayer,null,React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
    React.createElement(ManualTransactions,{dark:false,controller,overview,operationId:()=>'op',addRequest:request})));
  const gate=new MutationGate(()=>tree?.update(element()));
  Object.assign(controller,{mutation:gate,recover:()=>gate.recover(async()=>native.operations as never)});
  const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label}),shown=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}).length>0;
  const open=()=>act(async()=>{request={mode:'manual',onAccounts:vi.fn(),onClose:()=>{request=null;tree.update(element());}};tree.update(element());});
  const fill=(amount:string)=>{
    act(()=>field('Amount').props.onChangeText(amount));
    act(()=>field('Merchant').props.onChangeText('Sephora'));
    act(()=>field('Choose category').props.onPress());
    act(()=>field('Food').props.onPress());
  };
  try{
    await act(async()=>{tree=create(element());await gate.recover(async()=>[]);});
    await open();fill('30');
    native.operations=[{operationId:'op',kind:'manual_create',status:'reconciliation_required'}];
    await act(async()=>field('Save transaction').props.onPress());
    act(()=>field('Close').props.onPress());
    expect(native.alert.mock.lastCall?.slice(0,2)).toEqual(['Close','This payment is kept. You can send it again.']);
    act(()=>native.alert.mock.lastCall?.[2][1].onPress());
    expect(shown('Amount')).toBe(false);
    expect(shown('Retry submitted manual change')).toBe(true);
    // A background check settles it, and the user starts another payment.
    native.operations=[settled];
    await act(async()=>{await controller.recover();for(const changed of listeners)changed();});
    await open();
    expect(shown('Retry submitted manual change')).toBe(false);
    fill('45');
    await act(async()=>field('Save transaction').props.onPress());
    expect(native.write).toHaveBeenCalledTimes(2);
    expect(JSON.parse((native.write.mock.lastCall as unknown as string[])[2]).amount).toBe('45');
  }finally{native.operations=[];act(()=>tree.unmount());}
});

it.each(['open','reopened'])('closes the %s form when the journal says the save went through, so it cannot be sent twice',async form=>{
  native.write.mockRejectedValueOnce(Error('offline'));
  const {default:ledger}=await import('../mobile/src/native/specs/NativeLedger');
  const settled={status:'completed',operationId:'op',kind:'manual_create',resultId:'first'};
  // The retry works, but its answer is lost on the way back to the form.
  Object.assign(ledger,{resumeManualWrite:vi.fn(async()=>{native.operations=[settled];throw Error('native_unavailable');}),onChanged:()=>({remove(){}})});
  const {MutationGate}=await import('../mobile/src/features/finance/model');
  let tree:any,request:AddRequest|null=null;
  const controller:any=makeController({phase:'ready',data:snapshot([account]),message:null});
  const element=()=>React.createElement(EntryLayer,null,React.createElement(CategoryServicesContext.Provider,{value:categoryServices},
    React.createElement(ManualTransactions,{dark:false,controller,overview:true,operationId:()=>'op',addRequest:request})));
  const gate=new MutationGate(()=>tree?.update(element()));
  Object.assign(controller,{mutation:gate,recover:()=>gate.recover(async()=>native.operations as never)});
  const all=(label:string)=>tree.root.findAllByProps({accessibilityLabel:label}),press=(label:string)=>act(async()=>{await all(label)[0].props.onPress();});
  try{
    await act(async()=>{tree=create(element());await gate.recover(async()=>[]);});
    const close=()=>{request=null;tree.update(element());},open=()=>act(async()=>{request={mode:'manual',onAccounts:vi.fn(),onClose:close};tree.update(element());});
    await open();
    act(()=>all('Amount')[0].props.onChangeText('30'));act(()=>all('Merchant')[0].props.onChangeText('Sephora'));
    await press('Choose category');await press('Food');
    native.operations=[{operationId:'op',kind:'manual_create',status:'reconciliation_required'}];
    await press('Save transaction');
    if(form==='reopened'){await act(async()=>close());await open();expect(all('Amount')).toHaveLength(0);}
    // The button sends the payment again, so it must not be called a check.
    expect(all('Check pending changes')).toHaveLength(0);
    await act(async()=>{await all('Retry submitted manual change').at(-1).props.onPress();});
    await act(async()=>{await controller.recover();}); // The app comes back to the front.
    expect(all('Amount')).toHaveLength(0);
    expect(native.write).toHaveBeenCalledTimes(1);
  }finally{native.operations=[];act(()=>tree.unmount());}
});

it('lets the removal message go after it could be read',async()=>{
  const {ManualConfirmation,useManualConfirmation}=await import('../mobile/src/features/finance/ManualConfirmation');
  let confirm:any;
  const Set=()=>{[,confirm]=useManualConfirmation();return null;};
  vi.useFakeTimers();
  let tree:any;
  try{
    await act(async()=>{tree=create(React.createElement(ManualConfirmation,null,React.createElement(Set),
      React.createElement(ManualTransactions,{dark:false,overview:true,controller:makeController({phase:'ready',data:snapshot([account])}) as never,operationId:()=>'op',addRequest:null})));});
    act(()=>confirm({status:'undone',last:{accountId:'boc',currency:'CNY'}}));
    const text=()=>JSON.stringify(tree.toJSON());
    expect(text()).toContain('Transaction removed.');
    act(()=>{vi.advanceTimersByTime(8000);});
    expect(text()).not.toContain('Transaction removed.');
  }finally{act(()=>tree.unmount());vi.useRealTimers();}
});

it('does not confirm or undo a response for a different operation',async()=>{
  native.write.mockResolvedValueOnce({status:'completed',operationId:'different',kind:'manual_create',resultId:'another-payment'} as never);
  const {tree,controller,update}=await render({phase:'ready',data:snapshot([account]),message:null});
  const {MutationGate}=await import('../mobile/src/features/finance/model');
  const gate=new MutationGate(update);Object.assign(controller,{mutation:gate});
  const field=(label:string)=>tree.root.findByProps({accessibilityLabel:label});
  try{
    await act(async()=>gate.recover(async()=>[]));
    act(()=>field('Amount').props.onChangeText('30'));
    act(()=>field('Merchant').props.onChangeText('Sephora'));
    act(()=>field('Choose category').props.onPress());
    act(()=>field('Food').props.onPress());
    await act(async()=>field('Save transaction').props.onPress());
    expect(tree.root.findAllByProps({accessibilityLabel:'Undo'})).toHaveLength(0);
    expect(field('Retry submitted manual change')).toBeTruthy();
    expect(native.write).toHaveBeenCalledOnce();
  }finally{act(()=>tree.unmount());}
});
