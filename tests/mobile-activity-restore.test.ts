import {activityCopy} from '../shared/activity-copy';
import {afterEach,expect,it,vi} from 'vitest';
import {createRequire} from 'node:module';
import {march,purchase,report} from './fixtures/pulse-chart';
import type {ReportScope} from '../shared/report-evidence';
import type {EvidenceScope} from '../shared/pulse-navigation';

const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
vi.mock('../mobile/node_modules/react-native/index.js',()=>({
  NativeModules:{},Pressable:'Pressable',Text:'Text',View:'View',StyleSheet:{create:(v:unknown)=>v},
}));
const api=vi.hoisted(()=>({readReportEvidence:vi.fn(),readDeletedTransactions:vi.fn(),startManualWrite:vi.fn()}));
vi.mock('../mobile/src/native/specs/NativeLedger',()=>({default:api}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{queryOperation:vi.fn()}}));
vi.mock('../mobile/src/features/finance/ManualTransactions',()=>({ManualTransactions:()=>null}));
vi.mock('../mobile/src/features/finance/TransactionEditor',()=>({TransactionEditor:()=>null}));
vi.mock('../mobile/src/features/finance/CategoryPicker',()=>({useCategoryList:()=>({categories:[]})}));
vi.mock('../mobile/src/features/finance/FinanceViews',()=>({
  Action:'Action',Copy:'Copy',DetailModal:'DetailModal',MutationStatus:'MutationStatus',
  ActivityView:({actions}:any)=>actions,
}));
const {ActivityOutlet}=await import('../mobile/src/screens/ActivityOutlet');
const {TransactionEditor}=await import('../mobile/src/features/finance/TransactionEditor');
const {ActivityView}=await import('../mobile/src/features/finance/FinanceViews');
const {MutationGate}=await import('../mobile/src/features/finance/model');
const {askCopy}=await import('../shared/i18n/ask');
const original=purchase('tx',7362,{merchant:'Juniper Bakery',revision:0});
const restored={...original,revision:2};
const outside={...restored,id:'outside',date:march.to,requestedDate:march.to};
const transaction={...restored,revision:restored.annotationRevision,editRevision:2,
  occurredAt:original.date+'T12:00:00Z',sourceAmountMinor:'-7362',signedMinorUnits:'7362'};
const selection={...march,filters:{category:'Travel',currency:null}};
const evidence={selection,day:original.date,returnKey:'overview'};
const fresh={...selection,revision:'after-restore'};
const wire=(scope:ReportScope,row=restored)=>JSON.stringify({report:report(scope,[row,outside])});
let tree:any;
const copies=()=>tree.root.findAllByType('Copy').flatMap((node:any)=>node.children);
afterEach(()=>{act(()=>tree?.unmount());vi.resetAllMocks();});
async function setup(scope:EvidenceScope=evidence,refresh:Record<string,unknown>={}){
  api.readReportEvidence.mockResolvedValueOnce(wire(selection,original)).mockResolvedValue(wire(fresh));
  api.readDeletedTransactions.mockResolvedValueOnce(JSON.stringify({items:[{id:'tx',merchant:original.merchant,
    accountName:'Bank',amountMinor:-7362,currency:'CAD',date:original.date,deletedAt:march.to,revision:1}]}))
    .mockResolvedValue(JSON.stringify({items:[]}));
  api.startManualWrite.mockImplementation(async operationId=>({operationId,kind:'manual_restore',status:'completed'}));
  const mutation=new MutationGate();
  await mutation.recover(async()=>[]);
  const items:typeof transaction[]=[];
  const reload=vi.fn(async()=>{items.push(transaction,{...transaction,id:'outside',occurredAt:march.to+'T12:00:00Z'});});
  const annotate=vi.fn(async()=>{await mutation.submit('edit',async()=>({operationId:'edit',kind:'annotate',status:'completed'}) as never,vi.fn());await reload();});
  const controller={...refresh,mutation,reload,annotate,activityFilters:{query:'Juniper'},activityFacetRows:items,
    activity:{current:():any=>({phase:'ready',data:{items}})},report:{current:()=>({})},snapshot:{current:()=>({})}};
  const onAsk=vi.fn(),setSelected=vi.fn(),setDraft=vi.fn();
  const render=(userId:string,evidence=scope,selected:unknown=null)=>React.createElement(ActivityOutlet,{controller,evidence,onAsk,setSelected,setDraft,
    dark:false,selected,draft:{category:'Travel',note:''},identity:{userId,ledgerId:march.ledgerId}});
  await act(async()=>{tree=create(render(march.ownerId));});
  const view=()=>tree.root.findByType(ActivityView).props;
  const press=(label:string)=>act(async()=>tree.root.find((node:any)=>node.props.label?.startsWith(label)||node.props.accessibilityLabel===label).props.onPress());
  await press('More options');
  await press('Recently deleted');
  return {view,restore:()=>press('Restore Juniper'),reload,controller,onAsk,render,setSelected,setDraft};
}
it.each(['march','after-restore'])('refreshes Activity without re-entry and asks with report pin %s',async revision=>{
  const {view,restore,reload,onAsk}=await setup();
  const renewed={...fresh,revision};
  api.readReportEvidence.mockResolvedValueOnce(wire(renewed));
  expect(view().evidenceById.get('tx')).toEqual(original);
  expect(view().state.data.items).toEqual([]);
  await restore();
  expect(api.startManualWrite).toHaveBeenCalledOnce();
  expect(reload).toHaveBeenCalledOnce();
  expect(api.readReportEvidence).toHaveBeenCalledTimes(2);
  expect(api.readReportEvidence.mock.calls[1]).toEqual(api.readReportEvidence.mock.calls[0]);
  expect(view().filters.query).toBe('Juniper');
  expect(view().state.data.items).toEqual([transaction]);
  expect(view().facetRows).toEqual([transaction]);
  expect(view().evidenceById.get('tx')).toEqual(restored);
  tree.root.findByProps({label:'Ask your ledger'}).props.onPress();
  expect(onAsk).toHaveBeenCalledWith(renewed,undefined);
});
it.each(['wrong-id','wrong-kind','revision_conflict'])('does not renew a scope for %s',async(reason)=>{
  const {restore,reload}=await setup();
  api.startManualWrite.mockImplementationOnce(async id=>({operationId:reason==='wrong-id'?'foreign':id,
    kind:reason==='wrong-kind'?'manual_delete':'manual_restore',status:reason==='revision_conflict'?reason:'completed'}));
  await restore();
  expect(reload).not.toHaveBeenCalled();
  expect(api.readReportEvidence).toHaveBeenCalledOnce();
});
// What differs for each reason: the page that opened Activity, or the report that comes back.
const closedCases:Record<string,{scope?:EvidenceScope;changed?:Partial<ReportScope>}>={
  account:{changed:{accountIds:['other']}},
  owner:{changed:{ownerId:'other'}},
  ledger:{changed:{ledgerId:'other'}},
  filters:{changed:{filters:{currency:'CNY',category:null}}},
  analysis:{scope:{returnKey:'analysis'}},
  budget:{scope:{budgetRevision:1}},
};
it.each(['account','owner','ledger','filters','analysis','budget','failure'])('keeps invalid or pinned evidence closed on %s',async(reason)=>{
  const {scope,changed}=closedCases[reason]??{};
  const {view,restore,reload}=await setup({...evidence,...scope});
  if(reason==='failure')api.readReportEvidence.mockRejectedValueOnce(Error('offline'));
  else api.readReportEvidence.mockResolvedValueOnce(wire({...fresh,...changed}));
  await restore();
  expect(api.readReportEvidence).toHaveBeenCalledTimes(2);
  expect(view().state.data).toBeNull();
  expect(tree.root.findAllByProps({label:'Ask your ledger'})).toHaveLength(0);
  // Only a selection that really changed may say so.
  const {stale,notLoaded}={stale:activityCopy('en')('stale'),notLoaded:activityCopy('en')('notLoaded')};
  expect([copies().includes(stale),copies().includes(notLoaded)]).toEqual(reason==='failure'?[false,true]:[true,false]);
  if(reason!=='failure')return;
  const before=reload.mock.calls.length;
  api.readReportEvidence.mockResolvedValueOnce(wire(fresh));
  await act(async()=>tree.root.findByProps({label:'Retry'}).props.onPress());
  expect(copies()).not.toContain(notLoaded);
  expect(view().state.data.items).toEqual([transaction]);
  expect(reload).toHaveBeenCalledTimes(before);
});
it('recovers the day and the list with one Retry when both were lost',async()=>{
  const {view,reload,controller,render}=await setup();
  controller.activity.current=()=>({phase:'offline',data:null,message:'Unavailable offline.'});
  api.readReportEvidence.mockRejectedValueOnce(Error('offline'));
  await act(async()=>tree.update(render(march.ownerId,{...evidence})));
  expect(view().state).toEqual({phase:'ready',data:null,message:null});
  await act(async()=>tree.root.findByProps({label:'Retry'}).props.onPress());
  expect(reload).toHaveBeenCalledOnce();
  expect(view().state.phase).toBe('offline');
});
it('rejects an old payment revision even when the new report itself is valid',async()=>{
  const {view,restore}=await setup();
  api.readReportEvidence.mockResolvedValueOnce(wire(fresh,original));
  await restore();
  expect(view().evidenceById.get('tx')).toEqual(original);
  expect(view().state.data.items).toEqual([]);
  expect(view().facetRows).toEqual([]);
});
// The first report still holds the payment as it was before the edit.
const opened={...transaction,editRevision:0};
it.each(['quick note','full editor'])('keeps an edited payment in a list opened from Overview: %s',async(way)=>{
  const {view,reload,render}=await setup();
  await act(async()=>tree.update(render(march.ownerId,evidence,opened)));
  if(way==='quick note')await act(async()=>view().onSave());
  else{
    act(()=>view().onEdit());
    await act(async()=>{tree.root.findByType(TransactionEditor).props.onSaved();await reload();});
  }
  expect(api.readReportEvidence).toHaveBeenCalledTimes(2);
  expect(view().state.data.items).toEqual([transaction]);
});
it('leaves a list with a fixed report as it is after an edit',async()=>{
  const {view,render}=await setup({...evidence,budgetRevision:1});
  await act(async()=>tree.update(render(march.ownerId,{...evidence,budgetRevision:1},opened)));
  const reads=api.readReportEvidence.mock.calls.length;
  await act(async()=>view().onSave());
  expect(api.readReportEvidence).toHaveBeenCalledTimes(reads);
});
it('discards a late refresh after owner change',async()=>{
  const {view,restore,render}=await setup();
  const dates=askCopy('en').scope(evidence);
  expect(dates).toContain('Travel · ');
  expect(copies()).toContain(dates);
  let finish!:(value:string)=>void;
  api.readReportEvidence.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await restore();
  expect(tree.root.findAllByProps({label:'Ask your ledger'})).toHaveLength(0);
  await act(async()=>tree.update(render('other')));
  expect(copies()).not.toContain(dates);
  await act(async()=>finish(wire(fresh)));
  expect(view().state.data).toBeNull();
  expect(tree.root.findAllByProps({label:'Ask your ledger'})).toHaveLength(0);
});
it('leaves plain Activity unscoped',async()=>{
  const {restore,reload}=await setup({});
  await restore();
  expect(reload).toHaveBeenCalledOnce();
  expect(api.readReportEvidence).not.toHaveBeenCalled();
  expect(copies().join(' ')).not.toMatch(/202\d$/);
});
const paid={...transaction,accountId:original.accountId,editRevision:original.revision};
function pendingRefresh(){
  const calls:{resolve(row:unknown):void;reject(error:Error):void}[]=[];
  const refreshTransaction=vi.fn((_id:string)=>new Promise((resolve,reject)=>{calls.push({resolve,reject});}));
  return {calls,refreshTransaction,revalidate:vi.fn()};
}
it('selects a refreshed payment only for the account still shown',async()=>{
  const refresh=pendingRefresh();
  const {controller,render,setSelected,setDraft}=await setup({...evidence,paymentId:'tx'},refresh);
  expect(refresh.refreshTransaction).toHaveBeenLastCalledWith('tx');
  const show=async(accountId:string)=>{
    Object.assign(controller.activityFilters,{accountId});
    await act(async()=>tree.update(render(march.ownerId)));
    return refresh.calls.at(-1)!;
  };
  const first=refresh.calls.at(-1)!;
  const other=await show('other');
  await act(async()=>{first.resolve(paid);other.resolve(paid);});
  expect(setSelected).not.toHaveBeenCalled();
  const shown=await show(original.accountId);
  await act(async()=>shown.resolve(paid));
  expect(setSelected).toHaveBeenCalledExactlyOnceWith(paid);
  expect(setDraft).toHaveBeenCalledExactlyOnceWith({category:paid.category??'',note:''});
});
it.each(['answer','failure'])('ignores a late payment refresh %s after the owner changes',async kind=>{
  const refresh=pendingRefresh();
  const {render,setSelected}=await setup({...evidence,paymentId:'tx'},refresh);
  const late=refresh.calls.at(-1)!;
  await act(async()=>tree.update(render('other')));
  await act(async()=>{if(kind==='answer')late.resolve(paid);else late.reject(Error('offline'));});
  expect(setSelected).not.toHaveBeenCalled();
  expect(refresh.revalidate).not.toHaveBeenCalled();
});
it('revalidates when the current payment refresh fails',async()=>{
  const refresh=pendingRefresh();
  const {setSelected}=await setup({...evidence,paymentId:'tx'},refresh);
  await act(async()=>refresh.calls.at(-1)!.reject(Error('offline')));
  expect(refresh.revalidate).toHaveBeenCalledOnce();
  expect(setSelected).not.toHaveBeenCalled();
});
