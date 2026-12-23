import {createRequire} from 'node:module';
import {describe,it,expect,onTestFinished,vi} from 'vitest';
const require=createRequire(new URL('../mobile/package.json',import.meta.url));
const React=require('react');const {create,act}=require('react-test-renderer');
vi.mock('../mobile/node_modules/react-native/index.js',()=>({useWindowDimensions:()=>({width:360,fontScale:1}),Text:'Text',RefreshControl:'RefreshControl',View:'View',Pressable:'Pressable',TextInput:'TextInput',ActivityIndicator:'ActivityIndicator',Modal:'Modal',KeyboardAvoidingView:'KeyboardAvoidingView',ScrollView:'ScrollView',AccessibilityInfo:{setAccessibilityFocus:()=>{}},findNodeHandle:()=>null,StyleSheet:{create:(v:unknown)=>v}}));
const modulePath='../mobile/src/features/tools/ToolsViews';
const {CaptureView,DevicesView,SettingsView,FilesView,ToolsMutationStatus}=await import(modulePath);
const refreshModule='../mobile/src/components/ui/RouteRefresh';
const {RouteRefreshFrame}=await import(refreshModule);
import {ToolsController} from '../mobile/src/features/tools/ToolsController';
import {files,fixture} from '../mobile/src/dev/toolsFixtures';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
const text=(tree:any)=>tree.root.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join('\n');
const button=(tree:any,label:string)=>tree.root.findAll((n:any)=>n.type==='Pressable'&&(n.props.accessibilityLabel===label||n.props.accessibilityLabel?.startsWith(label+' · ')))[0];
const press=(tree:any,label:string)=>act(async()=>button(tree,label).props.onPress());
async function switchFileMode(tree:any,mode:'Import'|'Export'){
 await press(tree,mode);
 expect(button(tree,mode).props.accessibilityState.checked).toBe(true);
 return text(tree);
}
async function render(component:any){const f=fixture(),controller=new ToolsController(f.ports);onTestFinished(()=>controller.dispose());await controller.start();let tree:any;await act(async()=>{tree=create(React.createElement(component,{dark:true,controller,operationId:()=> 'view-op',onCapture:()=>{}}));});return {tree,controller,...f};}
function framedToolsScreen(Screen:typeof DevicesView){
 return function FramedScreen(props:Parameters<typeof DevicesView>[0]){
 return React.createElement(RouteRefreshFrame,{dark:false,scrollRef:{current:null},header:(actions:unknown)=>actions},
  React.createElement(Screen,props));
 };
}
describe('remaining native screen accessibility',()=>{
 it('shows the staged destination and blocks approval if that account disappears',async()=>{
  const {tree,controller,writes}=await render(FilesView);
  expect(text(tree)).toContain('Everyday');
  await controller.accounts.load(async()=>[{id:'other',displayName:'Everyday',currencies:['CAD']}]);
  await act(async()=>tree.update(React.createElement(FilesView,{dark:true,controller,operationId:()=> 'changed'})));
  expect(button(tree,'Review commit of 1 selected rows').props.disabled).toBe(true);
  expect(text(tree)).toContain('This account is unavailable');
  await controller.commitImport('stale');
  expect(writes).toEqual([]);
 });
 it('keeps filtered Save separate from Share and never silently falls back to all currencies',async()=>{
  const {tree,controller,writes}=await render(FilesView);
  await switchFileMode(tree,'Export');
  await press(tree,'CAD');
  await press(tree,'Save ledger CSV');
  expect(writes).toEqual([['export_picker','view-op',{selection:'current_filter',currency:'CAD',startDate:null,endDate:null,share:false}]]);
  await controller.accounts.load(async()=>[]);
  await act(async()=>tree.update(React.createElement(FilesView,{dark:true,controller,operationId:()=> 'changed'})));
  expect(button(tree,'Save ledger CSV').props.disabled).toBe(true);
  expect(writes).toHaveLength(1);
 });
 it('refreshes paired devices through the shell without revoking access',async()=>{
  const {tree,ports,writes}=await render(framedToolsScreen(DevicesView));
  const readDevices=vi.spyOn(ports.capture,'readDevices');
  const refresh=tree.root.findByType('ScrollView').props.refreshControl;
  expect(button(tree,'More options')).toBeTruthy();
  await act(async()=>refresh.props.onRefresh());
  expect(readDevices).toHaveBeenCalledTimes(1);
  expect(writes).toEqual([]);
 });
 it.each([
  [FilesView,['documents','import accounts','import rows']],
  [DevicesView,['devices']],
  [CaptureView,['capture','capture health']],
  [SettingsView,['device preferences','currency and dates']],
 ] as const)('uses the route refresh for covered ready resources',async(Screen,resources)=>{
  for(const framed of [false,true]){
   const {tree}=await render(framed?framedToolsScreen(Screen):Screen);
   if(Screen===CaptureView)await press(tree,'Diagnostics');
   expect(Boolean(button(tree,'More options'))).toBe(framed);
   for(const resource of resources)expect(Boolean(button(tree,'Refresh '+resource))).toBe(!framed);
  }
 });
 it('retains inline retry for a failed account read inside the refresh frame',async()=>{
  const Screen=framedToolsScreen(FilesView);
  const {tree,controller,ports}=await render(Screen);
  ports.ledger.refreshSnapshot=vi.fn(async()=>{throw Error('offline');});
  await controller.loadAccounts(true);
  await act(async()=>tree.update(React.createElement(Screen,{dark:true,controller,operationId:()=> 'retry'})));
  await press(tree,'Refresh import accounts');
  expect(ports.ledger.refreshSnapshot).toHaveBeenCalledTimes(2);
 });
 it('opens separate listener and Border Ledger app-notification settings actions',async()=>{const {tree,controller,ports}=await render(CaptureView);const targets:string[]=[];ports.capture.openNotificationSettings=async()=>{targets.push('listener');};Object.assign(ports.capture,{openAppNotificationSettings:async()=>{targets.push('app');}});expect(!!button(tree,'Open Border Ledger notification settings')).toBe(true);await act(async()=>button(tree,'Open notification access settings').props.onPress());await act(async()=>button(tree,'Open Border Ledger notification settings').props.onPress());expect(targets).toEqual(['listener','app']);});
 it('explains the native 500-row commit limit and disables an oversized confirmation',async()=>{const {tree,controller}=await render(FilesView);await controller.files.load(async()=>({...controller.files.current().data!,rowCount:501,selectedRowCount:501}));await act(async()=>tree.update(React.createElement(FilesView,{dark:false,controller,operationId:()=> 'none'})));expect(button(tree,'Review commit of 501 selected rows').props.disabled).toBe(true);expect(text(tree)).toContain('Select no more than 500 rows');});
 it('explains an empty owner ledger account snapshot and disables document picking',async()=>{const {tree,controller}=await render(FilesView);await controller.accounts.load(async()=>[]);await act(async()=>tree.update(React.createElement(FilesView,{dark:false,controller,operationId:()=> 'none'})));expect(text(tree)).toContain('No owner ledger accounts are available');expect(button(tree,'Choose CSV statement').props.disabled).toBe(true);});
 it.each(['idle','error'])('keeps import row problems outside the %s export panel',async exportState=>{
  const {tree,controller}=await render(FilesView);
  const rowLabel='Select import row 1';
  expect(button(tree,'Import').props.accessibilityState.checked).toBe(true);
  await press(tree,rowLabel);
  const rowIssue='Row 2: amount is required.';
  const exportIssue='export_destination_unavailable';
  const exportFailed=exportState==='error';
  const errors=exportFailed?[rowIssue,exportIssue]:[rowIssue];
  await controller.files.load(async()=>({...controller.files.current().data!,importState:'error',exportState,errors}));
  const exportPanel=await switchFileMode(tree,'Export');
  expect(exportPanel.includes(exportIssue)).toBe(exportFailed);
  expect(exportPanel).not.toContain(rowIssue);
  expect(exportPanel).not.toContain('Coffee');
  expect(button(tree,'Save ledger CSV').props.disabled).toBe(false);
  const importPanel=await switchFileMode(tree,'Import');
  expect(importPanel).toContain(rowIssue);
  expect(importPanel).not.toContain(exportIssue);
  expect(button(tree,rowLabel).props.accessibilityState.checked).toBe(false);
 });
 it('labels a retained receipt as the last file receipt without promising share delivery',async()=>{const {tree,controller}=await render(FilesView);await controller.files.load(async()=>({...controller.files.current().data!,exportReceiptId:'prior-receipt'}));await act(async()=>tree.update(React.createElement(FilesView,{dark:false,controller,operationId:()=> 'none'})));expect(text(tree)).toContain('Last confirmed export receipt prior-receipt');expect(text(tree)).not.toContain('Android completed the file handoff');});
 it('keeps the registered currency chooser out of the main settings scroll and saves an explicit choice',async()=>{const {tree,controller,writes}=await render(SettingsView);await act(async()=>button(tree,'Currency and dates').props.onPress());expect(button(tree,'Currency: JPY')).toBeUndefined();await act(async()=>button(tree,'Choose currency').props.onPress());await act(async()=>button(tree,'Currency: JPY').props.onPress());expect(button(tree,'Currency: JPY')).toBeUndefined();await act(async()=>button(tree,'Save changes').props.onPress());expect(writes).toEqual([['reporting_preferences','view-op',7,{reportingTimezone:'America/Toronto',weekStart:1,preferredCurrency:'JPY'}]]);});
 it('distinguishes the reporting currency selector from the save action',async()=>{const {tree,controller}=await render(SettingsView);await act(async()=>button(tree,'Currency and dates').props.onPress());const chooser=button(tree,'Choose currency'),save=button(tree,'Save changes');expect(chooser.findByProps({testID:'disclosure-indicator'})).toBeTruthy();expect(chooser.props.style.backgroundColor).not.toBe(save.props.style.backgroundColor);});
 it('shows a distinct checkbox indicator and checked state for capture consent',async()=>{const {tree,controller}=await render(CaptureView);const consent=button(tree,'Consent to this capture scope');expect(consent.findAllByType('View').length).toBeGreaterThan(0);expect(consent.props.accessibilityState.checked).toBe(false);await act(async()=>consent.props.onPress());expect(button(tree,'Consent to this capture scope').props.accessibilityState.checked).toBe(true);});
 it('keeps capture consent unchecked and source validation visible before authorization',async()=>{const {tree,controller}=await render(CaptureView);expect(button(tree,'Authorize capture').props.disabled).toBe(true);expect(text(tree)).toContain('Source test passed');expect(text(tree)).toContain('App notifications are blocked');const consent=button(tree,'Consent to this capture scope');expect(consent.props.accessibilityRole).toBe('checkbox');expect(consent.props.accessibilityState.checked).toBe(false);await act(async()=>consent.props.onPress());expect(button(tree,'Authorize capture').props.disabled).toBe(false);});
 it('discloses capture diagnostics beneath the visible setup',async()=>{
  const {tree,controller}=await render(CaptureView);
  expect(button(tree,'Diagnostics').props.accessibilityState.expanded).toBe(false);
  expect(text(tree)).not.toContain('ConsentRequired');
  await press(tree,'Diagnostics');
  expect(button(tree,'Diagnostics').props.accessibilityState.expanded).toBe(true);
  expect(text(tree)).toContain('ConsentRequired');
 });
 it('keeps device metadata in details',async()=>{
  const {tree}=await render(DevicesView);
  expect(text(tree)).not.toContain('Revision 2');
  await press(tree,'Device details: My phone');
  expect(text(tree)).toContain('Revision 2');
 });
 it.each([
  ['Keep device',[]],
  ['Confirm revoke My phone',[['revoke_device','view-op','device']]],
 ] as const)('requires an explicit revocation decision: %s',async(choice,expectedWrites)=>{
  const {tree,writes}=await render(DevicesView);
  await press(tree,'Revoke My phone');
  expect(text(tree)).toContain('Confirm device revocation');
  expect(text(tree)).toContain('Existing ledger records remain available');
  await press(tree,choice);
  expect(button(tree,'Confirm revoke My phone')).toBeUndefined();
  expect(writes).toEqual(expectedWrites);
 });
 it('keeps each import preview record and its selection in one accessible row',async()=>{const {tree,controller}=await render(FilesView);const row=button(tree,'Select import row 1');expect(row.props.accessibilityRole).toBe('checkbox');expect(row.props.android_ripple?.color).toBeTruthy();expect(row.props.accessibilityLabel).toContain('Coffee');expect(row.props.accessibilityLabel).toContain('Food');const content=row.findAll((n:any)=>n.type==='Text').map((n:any)=>n.children.join('')).join(' ');expect(content.replaceAll(',','')).toContain('90071992547409.93');expect(content).toContain('Selected');expect(content).toContain('Food · Expense · Posted');});
 it('shows exact import money, explicit duplicate review and only receipts as confirmation',async()=>{const {tree,controller}=await render(FilesView);expect(text(tree).replaceAll(',','')).toContain('90071992547409.93');expect(text(tree)).toContain('Nothing has been committed');expect(button(tree,'Select import row 1').props.accessibilityRole).toBe('checkbox');expect(text(tree)).not.toContain('Export confirmed');});
 it('leads with appearance and reporting and omits the raw reporting revision',async()=>{const {tree,controller}=await render(SettingsView);expect(tree.root.findAll((n:any)=>n.type==='View').flatMap((n:any)=>n.children.filter((child:any)=>typeof child==='string'))).toEqual([]);const copy=text(tree);expect(copy).toMatch(/^Appearance\n/);expect(copy).toContain('Currency and dates');expect(copy).not.toContain('Revision 7');expect(button(tree,'Appearance: System')).toBeUndefined();await act(async()=>button(tree,'Appearance').props.onPress());expect(button(tree,'Appearance: System').props.accessibilityState.selected).toBe(true);expect(button(tree,'Reduce motion').props.accessibilityRole).toBe('checkbox');for(const n of tree.root.findAll((n:any)=>n.type==='Pressable')){const style=typeof n.props.style==='function'?Object.assign({},...n.props.style({pressed:false})):n.props.style;expect(style.minHeight).toBeGreaterThanOrEqual(48);}expect(tree.root.findAll((n:any)=>n.type==='Text'&&n.props.numberOfLines)).toHaveLength(0);expect(tree.root.findAll((n:any)=>n.type==='TextInput').every((n:any)=>n.props.accessibilityLabel)).toBe(true);});
 it('does not label a completed preview operation as saved ledger records',async()=>{const {tree,controller}=await render(ToolsMutationStatus);await controller.commitImport('completed-preview');await act(async()=>tree.update(React.createElement(ToolsMutationStatus,{dark:false,controller})));expect(text(tree)).not.toContain('Saved.');expect(text(tree)).toContain('Check the import or export result');});
 it.each(['deadline','replacement'] as const)('closes the open confirmation on preview %s',async cause=>{
  vi.useFakeTimers({now:Date.parse(files.expiresAt)-1});
  onTestFinished(()=>{vi.useRealTimers();});
  const {tree,controller,writes}=await render(FilesView);
  const choose=()=>button(tree,'Choose CSV statement');
  await press(tree,'Import account: Everyday, CAD');
  expect(choose().props.disabled).toBe(true);
  await press(tree,'Review commit of 1 selected rows');
  const confirm=button(tree,'Confirm import commit');
  expect(confirm.props.disabled).toBe(false);
  const submit=confirm.props.onPress;
  if(cause==='replacement'){
   await controller.files.load(async()=>({...controller.files.current().data!,previewId:'different-preview',revision:4}));
   await act(async()=>tree.update(React.createElement(FilesView,{dark:false,controller,operationId:()=> 'changed'})));
   expect(button(tree,'Confirm import commit')).toBeUndefined();
   await act(async()=>submit());
   expect(writes).toEqual([]);
   return;
  }
  await act(async()=>{vi.advanceTimersByTime(1);});
  expect(text(tree)).toContain('This preview expired.');
  const invalidActions=['Confirm import commit','Review commit of 1 selected rows','Select import row 1','Cancel staged import'];
  expect(invalidActions.filter(label=>button(tree,label))).toEqual([]);
  await act(async()=>submit());
  await controller.cancelImport('stale-cancel');
  expect(writes).toHaveLength(0);
  expect(choose().props.disabled).toBe(false);
  await act(async()=>choose().props.onPress());
  expect(writes).toEqual([['import_picker','view-op','account']]);
 });
});

it('asks in one sentence in Japanese and Spanish',async()=>{
  const {translatorFor}=await import('../shared/i18n');
  const mobileLanguage=await import('../mobile/src/i18n/mobile-language');
  const sentence=(locale:'ja'|'es')=>translatorFor('mobile',locale)(locale==='ja'?'Add {value1} selected row to your ledger?':'Add {value1} selected rows to your ledger?', {value1:'1'});
  expect(sentence('ja')).toBe('選択した 1 行を帳簿に追加しますか？');
  expect(sentence('es')).toBe('¿Añadir las 1 filas seleccionadas a tu libro de contabilidad?');
  const language=vi.spyOn(mobileLanguage,'useMobileLanguage').mockReturnValue({language:'ja',status:'idle',t:translatorFor('mobile','ja')});
  onTestFinished(()=>language.mockRestore());
  const {tree}=await render(FilesView);
  await press(tree,'選択した1行の確定内容を確認');
  expect(text(tree)).toContain('選択した 1 行を帳簿に追加しますか？');
  expect(text(tree)).not.toContain('1 selected');
});
it('keeps settings and file transfer entry points stable for the tools router',async()=>{
  const settingsPath='../mobile/src/features/tools/SettingsView';
  const filesPath='../mobile/src/features/tools/FilesView';
  expect((await import(settingsPath)).SettingsView).toBe(SettingsView);
  expect((await import(filesPath)).FilesView).toBe(FilesView);
});
