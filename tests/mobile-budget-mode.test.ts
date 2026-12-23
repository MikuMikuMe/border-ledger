import {createRequire} from 'node:module';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react'),{create,act}=require('react-test-renderer');
const bridge=vi.hoisted(()=>({readSettings:vi.fn(),readView:vi.fn(),readModeView:vi.fn(),startWrite:vi.fn(),readCopyPreview:vi.fn(),readRolloverPreview:vi.fn()}));
vi.mock('../mobile/node_modules/react-native/index.js',()=>({AppState:{addEventListener:()=>({remove(){}})}}));
vi.mock('../mobile/src/native/specs/NativeBudget',()=>({default:bridge}));
vi.mock('../mobile/src/native/specs/NativeSession',()=>({default:{readOperations:async()=>[],queryOperation:async()=>null}}));
vi.mock('../mobile/src/native/specs/NativePreferences',()=>({default:{readReporting:async()=>({reportingTimezone:'America/Toronto'})}}));
const {useMobileBudget}=await import('../mobile/src/features/budget/useMobileBudget');
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const tracking={mode:'tracking',settings:{currency:'CAD',preferredMode:'tracking',revision:4,startMonth:'2026-10'},summary:{month:'2026-10',plannedIncomeMinor:0,plannedExpenseMinor:0,plannedSavingsMinor:0,actualIncomeMinor:0,actualExpenseMinor:0,actualSavingsMinor:0,categories:[]},plans:[],activity:[],currentMonth:'2026-10',asOf:'now'};
beforeEach(()=>vi.resetAllMocks());
async function rolloverHost(){
 bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));bridge.readModeView.mockResolvedValue(JSON.stringify(tracking));
 bridge.readRolloverPreview.mockResolvedValue(JSON.stringify({category:'Food',effectiveMonth:'2026-10',revision:4,policy:'reset',changes:[]}));
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});await act(async()=>state.previewRollover('Food','2026-10','reset'));
 return {get state(){return state;},tree};
}
it('keeps the confirmation visible while the submitted write is pending',async()=>{
 let finish!:(value:any)=>void;bridge.startWrite.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
 const host=await rolloverHost();act(()=>host.state.write('rollover',()=>({category:'Food'})));
 expect(host.state.mutation.status).toBe('saving');expect(host.state.rolloverPreview?.category).toBe('Food');
 await act(async()=>finish({status:'completed'}));expect(host.state.rolloverPreview).toBeNull();act(()=>host.tree.unmount());
});
it('keeps an uncertain confirmation blocked until operation recovery clears it',async()=>{
 bridge.startWrite.mockRejectedValue(new Error('offline'));
 const host=await rolloverHost();await act(async()=>host.state.write('rollover',()=>({category:'Food'})));
 expect(host.state.mutation.blocked).toBe(true);expect(host.state.rolloverPreview?.category).toBe('Food');
 await act(async()=>host.state.recover());expect(host.state.rolloverPreview).toBeNull();expect(host.state.mutation.blocked).toBe(false);act(()=>host.tree.unmount());
});
it('opens saved tracking mode with an explicit mode read',async()=>{
 bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));bridge.readModeView.mockResolvedValue(JSON.stringify(tracking));
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});
 expect(state.mode).toBe('tracking');expect(state.view?.mode).toBe('tracking');expect(bridge.readView).not.toHaveBeenCalled();
 expect(bridge.readModeView.mock.calls[0][0]).toEqual({month:state.month,mode:'tracking'});
 act(()=>tree.unmount());
});
it('moves between adjacent budget months without typing',async()=>{
 bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));bridge.readModeView.mockResolvedValue(JSON.stringify(tracking));
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});
 act(()=>{state.setDraftMonth('2026-01');});act(()=>state.selectMonth());
 await act(async()=>state.shiftMonth(-1));expect(state.month).toBe('2025-12');expect(state.draftMonth).toBe('2025-12');act(()=>tree.unmount());
});
it('keeps a pending same-month load recoverable when Show month is pressed',async()=>{
 let finish!:(value:string)=>void;const pending=new Promise<string>(resolve=>{finish=resolve;});
 bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));bridge.readModeView.mockReturnValue(pending);
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});
 act(()=>state.selectMonth());await act(async()=>finish(JSON.stringify(tracking)));
 expect(state.loading).toBe(false);expect(state.view?.mode).toBe('tracking');act(()=>tree.unmount());
});
it.each([{unavailable:false,expected:null},{unavailable:true,expected:'Could not load your budget. Refresh and try again.'}])('recovers a corrected current-month validation error while retaining network state: $unavailable',async({unavailable,expected})=>{
 if(unavailable)bridge.readSettings.mockRejectedValue(new Error('offline'));
 else bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));
 bridge.readModeView.mockResolvedValue(JSON.stringify(tracking));
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});
 act(()=>state.setDraftMonth('2026-99'));act(()=>state.selectMonth());
 expect(state.error).toBe('Enter a valid month, for example 2026-10.');
 act(()=>state.setDraftMonth(state.month));act(()=>state.selectMonth());
 expect(state.error).toBe(expected);act(()=>tree.unmount());
});
const rentSeed={transactions:[{id:'rent-1',occurredAt:'2026-12-01T16:00:00.000Z',category:'Rent',currency:'CAD',status:'confirmed',signedMinorUnits:'240000',kind:'expense'}]};
const rentComplete=(operationId:string,kind:string)=>({operationId,kind,status:'completed',updatedAt:'now',resultId:null});
async function loadRentBudget(){const {rentBudget}=await import('../mobile/qa/budget-pulse.js' as string);return rentBudget(rentSeed as any,rentComplete as any);}
describe('QA Rent fixture',()=>{
 it('decodes the 500-payment Android fixture after saving Tracking',async()=>{
  const {seedLedger}=await import('../mobile/qa/seed.mjs' as string);
  const {rentBudget}=await import('../mobile/qa/budget-pulse.js' as string);
  const {decodeBudgetView}=await import('../mobile/src/features/budget/decodeBudget');
  const budget=rentBudget(seedLedger(500,'2026-12-20'),rentComplete);
  await budget.startWrite('switch','mode',JSON.stringify({mode:'tracking',expectedRevision:1}));
  const view=decodeBudgetView(await budget.readModeView({month:'2026-12'}));
  expect(view).toMatchObject({mode:'tracking',settings:{revision:2,startMonth:'2026-12'},summary:{actualExpenseMinor:401550}});
 });
 it('returns the preserved envelope amounts and honours the requested mode',async()=>{
  const budget=await loadRentBudget();
  const envelope=JSON.parse(await budget.readModeView({month:'2026-12',mode:'envelope'}));
  expect(envelope.mode).toBe('envelope');expect(envelope.settings).toMatchObject({currency:'CAD',revision:1,preferredMode:'envelope'});
  expect(envelope.summary).toMatchObject({month:'2026-12',cashMinor:350000,unassignedMinor:110000,categories:[{category:'Rent',assignedMinor:240000,activityMinor:-240000,availableMinor:0}]});
  expect(envelope.activity).toMatchObject([{id:'rent-1',sourceMinor:-240000,activityMinor:-240000}]);
  const tracking=JSON.parse(await budget.readModeView({month:'2026-12',mode:'tracking'}));
  expect(tracking.mode).toBe('tracking');expect(tracking.plans).toEqual([]);
  expect(tracking.summary).toMatchObject({plannedExpenseMinor:0,actualExpenseMinor:240000,categories:[{category:'Rent',plannedMinor:0,actualMinor:240000,varianceMinor:-240000}]});
  expect(tracking.activity[0]).toMatchObject({kind:'expense',activityMinor:-240000});
 });
 it('opens an empty Rent fixture in the requested month',async()=>{
  const {rentBudget}=await import('../mobile/qa/budget-pulse.js' as string);
  const budget=rentBudget({transactions:[]},rentComplete);
  expect(JSON.parse(await budget.readModeView({month:'2026-11'}))).toMatchObject({startMonth:'2026-11',activity:[],summary:{cashMinor:350000,unassignedMinor:110000}});
 });
 it('rejects a stale mode write without changing settings',async()=>{
  const budget=await loadRentBudget();
  const write=await budget.startWrite('op-1','mode',JSON.stringify({mode:'tracking',expectedRevision:99}));
  expect(write.status).toBe('revision_conflict');
  expect(JSON.parse(await budget.readSettings()).settings).toMatchObject({revision:1,preferredMode:'envelope'});
 });
 it('accepts the current revision, refreshes tracking totals and then switches back',async()=>{
  const budget=await loadRentBudget();
  expect((await budget.startWrite('op-1','mode',JSON.stringify({mode:'tracking',expectedRevision:1}))).status).toBe('completed');
  const settings=JSON.parse(await budget.readSettings()).settings;
  expect(settings).toMatchObject({revision:2,preferredMode:'tracking'});
  const tracking=JSON.parse(await budget.readModeView({month:'2026-12',mode:settings.preferredMode}));
  expect(tracking.summary.actualExpenseMinor).toBe(240000);expect(tracking.settings.revision).toBe(2);
  expect((await budget.startWrite('op-2','mode',JSON.stringify({mode:'envelope',expectedRevision:settings.revision}))).status).toBe('completed');
  const envelope=JSON.parse(await budget.readModeView({month:'2026-12',mode:'envelope'}));
  expect(envelope.summary.categories[0]).toMatchObject({assignedMinor:240000,activityMinor:-240000,availableMinor:0});
 });
});
it('ignores an older tracking response after the saved mode changes',async()=>{
 let finish!:(value:string)=>void;const stale=new Promise<string>(resolve=>{finish=resolve;});
 const envelope={mode:'envelope',settings:{...tracking.settings,preferredMode:'envelope',revision:5},summary:{month:'2026-10',cashMinor:0,unassignedMinor:0,categories:[]},balances:[],activity:[],startMonth:'2026-10',currentMonth:'2026-10',asOf:'now'};
 bridge.readSettings.mockResolvedValue(JSON.stringify({settings:tracking.settings}));bridge.readModeView.mockResolvedValueOnce(JSON.stringify(tracking)).mockReturnValueOnce(stale).mockResolvedValue(JSON.stringify(envelope));
 bridge.startWrite.mockImplementation(async()=>{bridge.readSettings.mockResolvedValue(JSON.stringify({settings:envelope.settings}));return {status:'completed'};});
 let state:any,tree:any;function Host(){state=useMobileBudget();return null;}
 await act(async()=>{tree=create(React.createElement(Host));});
 await act(async()=>{void state.load();});await act(async()=>state.selectMode('envelope'));
 expect(state.mode).toBe('envelope');await act(async()=>finish(JSON.stringify(tracking)));
 expect(state.mode).toBe('envelope');expect(state.view?.mode).toBe('envelope');act(()=>tree.unmount());
});
