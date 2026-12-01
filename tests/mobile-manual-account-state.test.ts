import {createRequire} from 'node:module';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');
const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({NativeModules:{NativeReceiptScanner:{scan:()=>native.scan()}},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const native=vi.hoisted(()=>({write:vi.fn(async()=>({status:'completed'})),matches:[] as unknown[],operations:[] as unknown[],settings:vi.fn(async()=>{throw new Error('unavailable');}),scan:vi.fn<()=>Promise<string|null>>(async()=> 'COFFEE SHOP\n2026-11-20\nTOTAL $12.50')}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{readCategories:async()=>JSON.stringify({categories:[{name:"Food",archived:false}]}),readManualMatches:async()=>JSON.stringify({matches:native.matches}),startManualWrite:native.write,onChanged:()=>({remove(){}})}}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{readOperations:async()=>native.operations}}));
vi.mock('../mobile/src/native/specs/NativeAnalysis',()=>({default:{execute:native.settings}}));
const {CategoryServicesContext}=await import('../mobile/src/features/finance/categoryServices');
const categoryServices={readCategories:async()=>JSON.stringify({categories:[{name:'Food',archived:false}]}),categoryAction:async(action:string)=>JSON.stringify(action==='preview'?{from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'v1'}:{ok:true})};
const {ManualTransactions}=await import('../mobile/src/features/finance/ManualTransactions');
import type {AddRequest} from '../mobile/src/features/finance/ManualTransactions';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
const account={id:'boc',displayName:'Bank of China',institution:null,instrument:null,currencies:['CNY'],lastSuccessfulSyncAt:null};
const snapshot=(accounts:any[])=>({accounts,transactions:[]});
const makeController=(state:any,mutation={blocked:false,status:'completed'})=>({snapshot:{current:()=>state},mutation:{current:()=>mutation,submit:async(_:string,write:()=>Promise<unknown>)=>{await write();}},reload:vi.fn(),recover:vi.fn()});
const settle=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
beforeEach(()=>{native.scan.mockReset().mockResolvedValue('COFFEE SHOP\n2026-11-20\nTOTAL $12.50');native.write.mockClear();});
async function render(state:any,onCategoryCleanup?:()=>Promise<boolean>,mode:AddRequest['mode']='manual',mutation?:{blocked:boolean;status:string}){
  const controller=makeController(state,mutation),onAccounts=vi.fn();
  let tree:any,request:AddRequest|null=null;
  const element=()=>React.createElement(CategoryServicesContext.Provider,{value:categoryServices},React.createElement(ManualTransactions,{dark:false,controller,operationId:()=> 'op',addRequest:request,onCategoryCleanup}));
  const update=()=>tree.update(element());
  const open=(next:AddRequest['mode'])=>{
    request={mode:next,onAccounts,onClose:()=>{request=null;update();}};
    update();
  };
  await act(async()=>{tree=create(element());});
  await act(async()=>{open(mode);});
  await settle();
  return {tree,controller,update,open,onAccounts};
}
describe('manual transaction account states',()=>{
  it('refreshes Activity after category cleanup even when the entry is canceled',async()=>{
    native.write.mockClear();const onCategoryCleanup=vi.fn(async()=>true),{tree}=await render({phase:'ready',data:snapshot([account]),message:null},onCategoryCleanup);
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage categories'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Manage Food'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Rename or merge into'}).props.onChangeText('Dining'));
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Preview changes'}).props.onPress());
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Confirm changes'}).props.onPress());
    expect(onCategoryCleanup).toHaveBeenCalledWith({from:'Food',to:'Dining'});
    act(()=>tree.root.findByProps({accessibilityLabel:'Cancel'}).props.onPress());
    expect(native.write).not.toHaveBeenCalled();act(()=>tree.unmount());
  });

  it('opens the form with accounts without visiting Accounts',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    expect(tree.root.findByProps({accessibilityLabel:'Description'})).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Add an account before');
    act(()=>tree.unmount());
  });
  it('saves a manually entered transaction and reports success',async()=>{
    native.write.mockClear();const {tree}=await render({phase:'ready',data:snapshot([account]),message:null});
    for(const [label,value] of [['Description','Coffee'],['Amount','12.34']]){
      act(()=>tree.root.findByProps({accessibilityLabel:label}).props.onChangeText(value));
    }
    act(()=>tree.root.findByProps({accessibilityLabel:'Choose category'}).props.onPress());
    act(()=>tree.root.findByProps({accessibilityLabel:'Food'}).props.onPress());
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.onPress();await new Promise(resolve=>setTimeout(resolve,0));});
    expect(native.write).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Transaction saved.');act(()=>tree.unmount());
  });
  it('prefills a receipt draft and requires currency confirmation before saving',async()=>{
    native.write.mockClear();const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.value).toBe('COFFEE SHOP');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');
    expect(tree.root.findByProps({accessibilityLabel:'Date (YYYY-MM-DD)'}).props.value).toBe('2026-11-20');
    expect(tree.root.findByProps({accessibilityLabel:'Save transaction'}).props.disabled).toBe(true);
    act(()=>tree.root.findByProps({accessibilityLabel:'Confirm receipt currency'}).props.onPress());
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
    act(()=>tree.root.findByProps({accessibilityLabel:'Description'}).props.onChangeText('My edit'));
    const {ReceiptScan}=await import('../mobile/src/features/finance/ReceiptScan');
    act(()=>tree.root.findByType(ReceiptScan).props.onResult({merchant:'AI Shop',date:'2026-11-20',amount:'13.50',currency:null},false));
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.value).toBe('My edit');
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
    act(()=>tree.root.findByProps({accessibilityLabel:'Description'}).props.onChangeText('My own description'));
    await act(async()=>{complete('SHOP\n2026-11-20\nTOTAL 12.50');await new Promise(resolve=>setTimeout(resolve,0));});
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.value).toBe('My own description');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('12.50');act(()=>tree.unmount());
  });
  it('drops a scanner result when a new manual form session starts',async()=>{
    const {tree,open}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    let complete!:(value:string)=>void;native.scan.mockImplementationOnce(()=>new Promise<string>(resolve=>{complete=resolve;}));
    act(()=>tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress());
    await act(async()=>{open('manual');});
    await act(async()=>{complete('OLD RECEIPT\n2026-11-20\nTOTAL 12.50');await new Promise(resolve=>setTimeout(resolve,0));});
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.value).toBe('');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('');
    act(()=>tree.unmount());
  });
  it('opens the form when accounts finish loading after the menu was selected',async()=>{
    const state:any={phase:'loading',data:null,message:null};
    const {tree,update}=await render(state);
    state.phase='ready';state.data=snapshot([account]);
    await act(async()=>{update();});
    expect(tree.root.findByProps({accessibilityLabel:'Description'})).toBeTruthy();act(()=>tree.unmount());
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
  it('keeps edited receipt fields and currency confirmation when a rescan is canceled',async()=>{
    const {tree}=await render({phase:'ready',data:snapshot([account]),message:null},undefined,'scan');
    act(()=>tree.root.findByProps({accessibilityLabel:'Description'}).props.onChangeText('My edited merchant'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Amount'}).props.onChangeText('14.25'));
    act(()=>tree.root.findByProps({accessibilityLabel:'Confirm receipt currency'}).props.onPress());
    native.scan.mockResolvedValueOnce(null);
    await act(async()=>{tree.root.findByProps({accessibilityLabel:'Scan again'}).props.onPress();});
    expect(tree.root.findByProps({accessibilityLabel:'Description'}).props.value).toBe('My edited merchant');
    expect(tree.root.findByProps({accessibilityLabel:'Amount'}).props.value).toBe('14.25');
    expect(tree.root.findAllByProps({accessibilityLabel:'Confirm receipt currency'})).toHaveLength(0);
    expect(native.write).not.toHaveBeenCalled();
    act(()=>tree.unmount());
  });
  it('dismisses the account loading dialog outside',async()=>{
    const {tree}=await render({phase:'loading',data:null,message:null});
    act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss Add transaction'}).props.onPress());
    expect(tree.root.findAllByType('Modal')).toHaveLength(0);act(()=>tree.unmount());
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
