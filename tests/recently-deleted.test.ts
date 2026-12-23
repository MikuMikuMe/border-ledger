import {describe,it,expect,vi} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({NativeModules:{},Text:'Text',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const api=vi.hoisted(()=>({read:vi.fn(async()=>JSON.stringify({items:[{id:'tx',merchant:'Shop',date:'2026-10-25',accountName:'Bank',amountMinor:-1234,currency:'CAD',deletedAt:'2026-11-01',revision:2}]})),write:vi.fn(async(operationId:string)=>({operationId,kind:'manual_restore',status:'completed'}))}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:{readDeletedTransactions:api.read,startManualWrite:api.write}}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{queryOperation:vi.fn()}}));
const {RecentlyDeleted}=await import('../mobile/src/features/finance/RecentlyDeleted');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
function openRecovery(tree:any) {
 act(()=>tree.root.findByProps({accessibilityLabel:'More options'}).props.onPress());
 return act(async()=>{tree.root.findByProps({accessibilityLabel:'Recently deleted'}).props.onPress();});
}
describe('recently deleted',()=>{
 it('loads and restores a transaction through the operation journal',async()=>{
  const controller={mutation:{current:()=>({blocked:false,status:'completed'}),submit:async(_:string,write:()=>Promise<unknown>)=>write()},reload:vi.fn()};let tree:any;
  await act(async()=>{tree=create(React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'}));});
  await openRecovery(tree);
  const text=JSON.stringify(tree.toJSON());expect(text).toContain('Oct 25, 2026');expect(text).toContain('Bank');expect(text).toContain('Oct 25, 2026');expect(text).toContain('Nov 1, 2026');
  expect(text).not.toContain('Saved. Refresh to read the current server revision.');
  await act(async()=>{tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Restore Shop,'))[0].props.onPress();await Promise.resolve();});
  const [id,action,body]=api.write.mock.calls[0] as unknown as [string,string,string];
  expect(id).toBe('operation_12345678');expect(action).toBe('restore');expect(JSON.parse(body)).toMatchObject({transactionId:'tx',expectedRevision:2,requestId:id});
  expect(controller.reload).toHaveBeenCalled();expect(api.read).toHaveBeenCalledTimes(2);act(()=>tree.unmount());
 });
 it('keeps reconciliation visible and blocks a second restore while the outcome is unknown',async()=>{
  const controller={mutation:{current:()=>({blocked:true,status:'reconciliation_required'})}};let tree:any;
  await act(async()=>{tree=create(React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'}));});
  await openRecovery(tree);
  expect(JSON.stringify(tree.toJSON())).toContain('The submitted operation needs reconciliation.');
  const restore=tree.root.find((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Restore Shop,'));
  expect(restore.props.disabled).toBe(true);
  act(()=>tree.unmount());
 });
 it('shows an error instead of crashing on a malformed recovery response',async()=>{
  api.read.mockResolvedValueOnce(JSON.stringify({items:[{id:'tx',merchant:'Shop',deletedAt:null,amountMinor:'not-a-number'}]}));
  const controller={mutation:{current:()=>({blocked:false,status:'ready'})}};let tree:any;
  await act(async()=>{tree=create(React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'}));});
  await openRecovery(tree);
  expect(JSON.stringify(tree.toJSON())).toContain('Could not load deleted transactions.');act(()=>tree.unmount());
 });
 it.each([
  {outcome:'completed',restored:'tx',cleared:true},
  {outcome:'rejected',restored:'tx',cleared:false},
  {outcome:'completed',restored:'another',cleared:false},
 ])('clears the removal message only after that payment is restored ($outcome, $restored)',async({outcome,restored,cleared})=>{
  const {ManualConfirmation,useManualConfirmation}=await import('../mobile/src/features/finance/ManualConfirmation');
  const last={accountId:'everyday',currency:'CAD'};
  let confirmation:any;
  function Banner(){confirmation=useManualConfirmation();return null;}
  const controller={mutation:{current:()=>({blocked:false,status:outcome}),submit:async(operationId:string)=>({operationId,kind:'manual_restore',status:outcome})},reload:vi.fn()};let tree:any;
  await act(async()=>{tree=create(React.createElement(ManualConfirmation,null,React.createElement(Banner),React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'})));});
  const removed={last,status:'undone',transactionId:restored};
  act(()=>confirmation[1](removed));
  await openRecovery(tree);
  await act(async()=>{tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Restore Shop,'))[0].props.onPress();});
  expect(confirmation[0]).toEqual(cleared?{last}:removed);
  act(()=>tree.unmount());
 });
 it('shows an empty recovery list after the last record is restored',async()=>{
  api.read.mockResolvedValueOnce(await api.read()).mockResolvedValueOnce(JSON.stringify({items:[]}));
  const controller={mutation:{current:()=>({blocked:false,status:'completed'}),submit:async(_:string,write:()=>Promise<unknown>)=>write()},reload:vi.fn()};let tree:any;
  await act(async()=>{tree=create(React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'}));});
  await openRecovery(tree);
  await act(async()=>{tree.root.findAll((node:any)=>node.type==='Pressable'&&node.props.accessibilityLabel?.startsWith('Restore Shop,'))[0].props.onPress();});
  expect(JSON.stringify(tree.toJSON())).toContain('No recently deleted transactions.');
  act(()=>tree.unmount());
 });

 it('clears previously displayed transaction details when owner authorization expires',async()=>{
  const controller={mutation:{current:()=>({blocked:false,status:'ready'})}};let tree:any;
  await act(async()=>{tree=create(React.createElement(RecentlyDeleted,{dark:false,controller,operationId:()=> 'operation_12345678'}));});
  await openRecovery(tree);
  const details=()=>JSON.stringify(tree.toJSON());
  expect(details()).toContain('Shop');
  expect(details()).toContain('Bank');
  expect(details()).toContain('12.34');
  api.read.mockRejectedValueOnce({code:'unauthorized'});
  await act(async()=>{tree.root.findByProps({accessibilityLabel:'Refresh deleted transactions'}).props.onPress();});
  expect(details()).not.toMatch(/Shop|Bank|12\.34/);
  expect(details()).toContain('Renew your owner session to continue.');
  act(()=>tree.unmount());
 });

});
