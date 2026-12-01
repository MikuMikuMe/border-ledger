import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useEffect,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {Action,Card,Copy,DetailModal,Status} from '../finance/FinanceViews';
import {formatMoney,reportingCurrencies} from '../finance/model';
import {ToolsController,canAuthorize,canCommit} from './ToolsController';
import type {CaptureSnapshot,Device,FileSnapshot,ReportingUpdate,RuntimeHealth} from './contracts';

type Props={dark:boolean;controller:ToolsController;operationId():string;onCapture?():void};
type CaptureState=ReturnType<ToolsController['capture']['current']>;
type RowsState=ReturnType<ToolsController['rows']['current']>;
type AccountState=ReturnType<ToolsController['accounts']['current']>;
type CaptureDetailsProps={dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;consent:boolean;setConsent(value:boolean):void;operationId():string};
type PreviewProps={dark:boolean;controller:ToolsController;snapshot:FileSnapshot;rows:RowsState;ready:boolean;draftReady:boolean;operationId():string;onReview():void};

const stack={gap:12,marginTop:18};
const choices={flexDirection:'row' as const,flexWrap:'wrap' as const,gap:8};
const blocked=(controller:ToolsController)=>controller.mutation.current().blocked||controller.mutation.current().status==='revision_conflict';
const ready=(phase:string)=>phase==='ready';

const toolColors=(dark:boolean)=>dark?{text:'#EEF1E8',muted:'#B1BDB5',surface:'#1D2925',border:'#43534B',accent:'#83C9B1',ripple:'#FFFFFF33'}:{text:'#18201F',muted:'#4F5C56',surface:'#FBF9F4',border:'#D2CCC0',accent:'#1B6B5B',ripple:'#1B6B5B33'};
function ToolSection({dark,title,children}: {dark:boolean;title:string;children:React.ReactNode}){
 const p=toolColors(dark);
 return <View style={{padding:16,borderWidth:1,borderRadius:14,borderColor:p.border,backgroundColor:p.surface,gap:12}}><Text accessibilityRole="header" style={{fontFamily:'DMSans',fontSize:19,lineHeight:26,fontWeight:'600',color:p.text}}>{title}</Text>{children}</View>;
}
function ToolLabel({dark,children}:{dark:boolean;children:React.ReactNode}){
 return <Text style={{fontFamily:'DMSans',fontSize:14,lineHeight:21,color:toolColors(dark).muted}}>{children}</Text>;
}

function Disclosure({dark,label,text,children}:{dark:boolean;label:string;text?:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useState(false);
 return <><Action dark={dark} variant="disclosure" label={label} text={text} expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>{expanded?children:null}</>;
}

function Check({dark,label,checked,onPress,disabled=false}:{dark:boolean;label:string;checked:boolean;onPress():void;disabled?:boolean}){
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked,disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:dark?'#FFFFFF33':'#1B6B5B33'}} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10,opacity:disabled?0.6:1}}><View accessibilityElementsHidden importantForAccessibility="no" style={{width:22,height:22,borderWidth:2,borderRadius:4,borderColor:dark?'#83C9B1':'#1B6B5B',backgroundColor:checked?(dark?'#83C9B1':'#1B6B5B'):'transparent',alignItems:'center',justifyContent:'center'}}>{checked?<View style={{width:11,height:6,borderLeftWidth:2,borderBottomWidth:2,borderColor:dark?'#101715':'#FFFFFF',transform:[{rotate:'-45deg'}],marginTop:-2}}/>:null}</View><Text style={{color:dark?'#EEF1E8':'#18201F',fontFamily:'DMSans',fontSize:15,flexShrink:1}}>{label}</Text></Pressable>;
}

function Field({dark,label,value,onChange}:{dark:boolean;label:string;value:string;onChange(v:string):void}){
 return <View style={{gap:6}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} autoCapitalize="none" style={{minHeight:48,padding:12,borderWidth:1,borderRadius:12,borderColor:dark?'#43534B':'#D2CCC0',color:dark?'#EEF1E8':'#18201F',fontFamily:'DMSans',fontSize:15}}/></View>;
}

function CaptureProfileCard({dark,controller,snapshot,state,profile,setConsent}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;profile:CaptureSnapshot['profiles'][number];setConsent(value:boolean):void}){
 const disabled=blocked(controller)||!ready(state.phase);
 return <Card dark={dark} key={profile.sourceProfileId}><Copy dark={dark}>{profile.displayName} · {profile.instrumentLabel} · Account {profile.accountId}</Copy>{profile.currencies.map(currency=><Action dark={dark} key={currency} label={`Capture ${profile.displayName}, ${currency}`} radio selected={snapshot.selectedSourceProfileId===profile.sourceProfileId&&snapshot.selectedCurrency===currency} disabled={disabled} onPress={()=>{setConsent(false);void controller.selectSource(profile.sourceProfileId,currency);}}/>)}</Card>;
}

function CaptureProfiles({dark,controller,snapshot,state,setConsent}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;setConsent(value:boolean):void}){
 if(!snapshot.profiles.length)return <Copy dark={dark}>You can still import statements from Files.</Copy>;
 return <>{snapshot.profiles.map(profile=><CaptureProfileCard dark={dark} controller={controller} snapshot={snapshot} state={state} profile={profile} setConsent={setConsent} key={profile.sourceProfileId}/>)}</>;
}

function CaptureSetupActions({dark,controller,snapshot,state,consent,setConsent,operationId}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;consent:boolean;setConsent(value:boolean):void;operationId():string}){
 const isBlocked=blocked(controller),notReady=!ready(state.phase),hasSource=Boolean(snapshot.selectedSourceProfileId);
 return <>
  <Copy dark={dark} heading>Notification access</Copy>
  <Copy dark={dark}>{snapshot.notificationAccess==='Granted'?'Notification access granted.':'Allow Border Ledger to read bank notifications in Android settings.'}</Copy>
  <Action dark={dark} label="Open notification access settings" onPress={()=>{void controller.notificationSettings();}}/>
  {snapshot.appNotificationPermission==='Blocked'?<Copy dark={dark}>App notifications are blocked.</Copy>:null}
  <Action dark={dark} label="Open Border Ledger notification settings" onPress={()=>{void controller.notificationSettings(true);}}/>
  <Copy dark={dark} heading>Verify the source</Copy>
  <Copy dark={dark}>{sourceTestCopy[snapshot.sourceTest]??sourceTestCopy.NotRun}</Copy>
  <Action dark={dark} label="Test selected source" disabled={!hasSource||isBlocked||notReady} onPress={()=>{setConsent(false);void controller.requestTest();}}/>
  <CaptureAuthorization dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>
 </>;
}

function CaptureAuthorization({dark,controller,snapshot,state,consent,setConsent,operationId}:CaptureDetailsProps){
 const isBlocked=blocked(controller);
 const source=snapshot.profiles.find(profile=>profile.sourceProfileId===snapshot.selectedSourceProfileId);
 return <>
  <Copy dark={dark} heading>Capture authorization</Copy>
  <Copy dark={dark}>{source&&snapshot.selectedCurrency?`Allow capture from ${source.displayName} in ${snapshot.selectedCurrency}. Capture authorization is separate from sign-in.`:'Choose a source and currency before authorizing capture.'}</Copy>
  <Check dark={dark} label="Consent to this capture scope" checked={consent} disabled={isBlocked} onPress={()=>setConsent(!consent)}/>
  <Action dark={dark} label="Authorize capture" disabled={isBlocked||!ready(state.phase)||!canAuthorize(snapshot,consent)} onPress={()=>{void controller.authorize(operationId(),consent);setConsent(false);}}/>
  {snapshot.credentialExpiresAt?<ToolLabel dark={dark}>Capture expires {snapshot.credentialExpiresAt}</ToolLabel>:null}
 </>;
}

const sourceTestCopy:Record<string,string>={
 NotRun:'Test with a real notification from the selected bank source.',
 Awaiting:'Waiting for a matching bank notification.',
 SyntheticOnly:'Send or wait for a real notification from the bank.',
 Passed:'Source test passed.',
 Failed:'The last notification did not match. Test the selected source again.',
 Unsupported:'This source cannot be verified for capture.',
 Unavailable:'The source test is unavailable. Try again later.',
};

const captureHealthCopy:Record<string,string>={
 OwnerSessionRequired:'Sign in to set up notification capture.',
 SourceSelectionRequired:'Choose a source and currency to get started.',
 NotificationAccessRequired:'Allow notification access to continue.',
 SourceTestRequired:'Verify the selected source to continue.',
 ConsentRequired:'Review the capture scope and authorize it below.',
 Issuing:'Authorizing capture…',
 Ready:'Notification capture is active.',
 ImportOnly:'Notification capture is unavailable for this source.',
 Paused:'Notification capture is paused.',
 NeedsRenewal:'Renew capture authorization to resume.',
 ApiUnavailable:'Capture is temporarily unavailable. Refresh to try again.',
 Error:'Capture could not be set up. Refresh to try again.',
};

function CaptureHealthCard({dark,health}:{dark:boolean;health:RuntimeHealth|null}){
 if(!health)return null;
 return <Card dark={dark}><Copy dark={dark} heading>Background capture health</Copy><Copy dark={dark}>Listener {health.listenerConnected?'connected':'disconnected'} · Permission {health.listenerPermission}</Copy><Copy dark={dark}>First unlock {health.firstUnlock} · Storage {health.storage} · Source {health.source}</Copy><Copy dark={dark}>Intake {health.intake} · Upload {health.upload} · Pending {health.pendingCount}/{health.pendingLimit} · Stored intake {health.storedIntakeCount}</Copy><Copy dark={dark}>Retry {health.uploadRetryAttempt}/{health.uploadRetryMaxAttempts} · Next {health.uploadRetryAt??'none'}</Copy><Copy dark={dark}>Last upload {health.lastSuccessfulUploadAt??'none'} · Last cache {health.lastCacheSnapshotAt??'none'} · Renewal {health.pairingRenewalRequired?'required':'not required'}</Copy></Card>;
}

function CaptureDetails({dark,controller,snapshot,state,consent,setConsent,operationId}:CaptureDetailsProps){
 return <>
  <Copy dark={dark}>{captureHealthCopy[snapshot.health]??'Check notification capture settings.'}</Copy>
  <Copy dark={dark} heading>Approved source</Copy>
  <CaptureProfiles dark={dark} controller={controller} snapshot={snapshot} state={state} setConsent={setConsent}/>
  <CaptureSetupActions dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>
 </>;
}

export function CaptureView({dark,controller,operationId}:Props){
 const [consent,setConsent]=useState(false),state=controller.capture.current(),snapshot=state.data,health=controller.health.current().data;
 useEffect(()=>setConsent(false),[snapshot?.selectedSourceProfileId,snapshot?.selectedCurrency,snapshot?.sourceTest,snapshot?.sourceConfigRevision]);
 return <View style={stack}>
  {snapshot?<CaptureDetails dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>:null}
  <Status dark={dark} state={state} label="capture" onRetry={()=>{setConsent(false);void controller.loadCapture(true);}}/>
  <Disclosure dark={dark} label="Diagnostics">
   {snapshot?<ToolLabel dark={dark}>Capture: {snapshot.health} · API: {snapshot.apiHealth} · Source setup: {snapshot.sourceSetupStatus} · Source test: {snapshot.sourceTest}</ToolLabel>:null}
   {snapshot?<ToolLabel dark={dark}>Listener access: {snapshot.notificationAccess} · App notifications: {snapshot.appNotificationPermission}</ToolLabel>:null}
   <CaptureHealthCard dark={dark} health={health}/>
   <Status dark={dark} state={controller.health.current()} label="capture health" onRetry={()=>{void controller.loadHealth();}}/>
  </Disclosure>
 </View>;
}

function DeviceMappings({dark,device}:{dark:boolean;device:Device}){
 return <>{device.sourceMappings.map((mapping,index)=><View key={`${mapping.sourceProfileId}-${index}`}><Copy dark={dark}>Source profile: {mapping.sourceProfileId} · Account: {mapping.accountId}</Copy><Copy dark={dark}>Currencies: {mapping.allowedCurrencies.join(', ')} · Instrument: {mapping.instrumentHint?`${mapping.instrumentHint.kind}: ${mapping.instrumentHint.value}`:'not specified'}</Copy></View>)}</>;
}

function DeviceDetails({dark,device}:{dark:boolean;device:Device}){
 return <Disclosure dark={dark} label={`Device details: ${device.name}`} text="Device details">
  <ToolLabel dark={dark}>Revision {device.revision} · Capture expires {device.credentialExpiresAt??'not authorized'}</ToolLabel>
  {device.revokedAt?<ToolLabel dark={dark}>Revoked {device.revokedAt}</ToolLabel>:null}
  {device.sourceMappings.length?<Copy dark={dark} heading>Source scope</Copy>:null}
  <DeviceMappings dark={dark} device={device}/>
 </Disclosure>;
}

function DeviceActions({dark,device,disabled,onCapture,onRevoke}:{dark:boolean;device:Device;disabled:boolean;onCapture?():void;onRevoke(id:string):void}){
 if(device.revokedAt)return null;
 const hasSource=device.sourceMappings.length>0;
 return <>
  {!hasSource?<ToolLabel dark={dark}>Import-only. Notification capture is unavailable for this device.</ToolLabel>:null}
  {hasSource&&device.status==='paired'&&onCapture?<Action dark={dark} label={`Open secure capture setup for ${device.name}`} onPress={onCapture}/>:null}
  <Action dark={dark} label={`Revoke ${device.name}`} disabled={disabled} onPress={()=>onRevoke(device.id)}/>
 </>;
}

function DeviceCard({dark,controller,device,interactive,onCapture,onRevoke}:{dark:boolean;controller:ToolsController;device:Device;interactive:boolean;onCapture?():void;onRevoke(id:string):void}){
 const status=device.status==='paired'?'Paired':device.status;
 return <ToolSection dark={dark} title={device.name}>
  <ToolLabel dark={dark}>{device.platform==='android'?'Android':device.platform} · {device.revokedAt?'Revoked':status}</ToolLabel>
  <DeviceActions dark={dark} device={device} disabled={blocked(controller)||!interactive} onCapture={onCapture} onRevoke={onRevoke}/>
  <DeviceDetails dark={dark} device={device}/>
 </ToolSection>;
}

export function DevicesView({dark,controller,operationId,onCapture}:Props){
 const state=controller.devices.current(),[revoke,setRevoke]=useState<string|null>(null),device=state.data?.find(value=>value.id===revoke),close=()=>setRevoke(null);
 return <View style={stack}><Status dark={dark} state={state} label="devices" onRetry={()=>{void controller.loadDevices();}}/>{state.data?.length===0?<Copy dark={dark}>No paired devices are available.</Copy>:null}{state.data?.map(value=><DeviceCard dark={dark} controller={controller} device={value} interactive={ready(state.phase)} onCapture={onCapture} onRevoke={setRevoke} key={value.id}/>)}{device&&state.phase!=='locked'?<DetailModal dark={dark} title="Confirm device revocation" onClose={close}><Copy dark={dark}>Revoke capture access for {device.name}? Existing ledger records remain available.</Copy><Action dark={dark} label={`Confirm revoke ${device.name}`} disabled={blocked(controller)} onPress={()=>{void controller.revoke(operationId(),device.id,true);close();}}/><Action dark={dark} label="Keep device" onPress={close}/></DetailModal>:null}</View>;
}

function WeekStartChoices({dark,weekStart,onChange}:{dark:boolean;weekStart:number;onChange(day:number):void}){
 return <View style={choices}>{[{day:0,label:'Sunday'},{day:1,label:'Monday'}].map(choice=><Action dark={dark} key={choice.day} label={`Week starts: ${choice.label}`} text={choice.label} radio selected={weekStart===choice.day} onPress={()=>onChange(choice.day)}/>)}</View>;
}

function CurrencyChooser({dark,draft,setDraft,search,setSearch,onClose}:{dark:boolean;draft:ReportingUpdate;setDraft(value:ReportingUpdate):void;search:string;setSearch(value:string):void;onClose():void}){
 const query=search.trim().toUpperCase(),currencies=[null,...reportingCurrencies.filter(currency=>currency.includes(query))];
 return <DetailModal dark={dark} title="Total spending currency" onClose={onClose} dismissOutside compactClose><Field dark={dark} label="Search ISO currency" value={search} onChange={setSearch}/>{currencies.map(currency=><Action dark={dark} key={currency??'source'} label={`Reporting currency: ${currency??'Source currencies'}`} radio selected={draft.preferredCurrency===currency} onPress={()=>{setDraft({...draft,preferredCurrency:currency});onClose();}}/>)}</DetailModal>;
}

type DevicePreferenceProps={dark:boolean;controller:ToolsController;display:ReturnType<ToolsController['display']['current']>};

function AppearanceChoices({dark,controller,display}:DevicePreferenceProps){
 const value=display.data;if(!value)return null;
 return <View style={choices}>{['System','Light','Dark'].map(appearanceMode=><Action dark={dark} key={appearanceMode} label={`Appearance: ${appearanceMode}`} text={appearanceMode} radio selected={value.appearanceMode===appearanceMode} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,appearanceMode});}}/>)}</View>;
}

function DevicePreferenceChoices({dark,controller,display}:DevicePreferenceProps){
 const value=display.data;if(!value)return null;
 return <ToolSection dark={dark} title="Other device preferences">
  <ToolLabel dark={dark}>Default filter</ToolLabel>
  <View style={choices}>{['All','NeedsReview','Provisional'].map(filter=><Action dark={dark} key={filter} label={`Device filter: ${filter}`} text={filter==='NeedsReview'?'Needs review':filter} radio selected={value.filter===filter} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,filter});}}/>)}</View>
  <Check dark={dark} label="Reduce motion" checked={value.reducedMotion} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,reducedMotion:!value.reducedMotion});}}/>
 </ToolSection>;
}

export function SettingsView({dark,controller,operationId}:Props){
 const state=controller.reporting.current(),reporting=state.data,display=controller.display.current();
 const [draft,setDraft]=useState<ReportingUpdate>({reportingTimezone:'',weekStart:1,preferredCurrency:null}),[chooseCurrency,setChooseCurrency]=useState(false),[search,setSearch]=useState('');
 useEffect(()=>{if(reporting)setDraft({reportingTimezone:reporting.reportingTimezone,weekStart:reporting.weekStart,preferredCurrency:reporting.preferredCurrency});},[reporting?.revision]);
 const {remember:rememberCurrency}=useAccessibilityReturnFocus(chooseCurrency);
 const openCurrency=()=>{setSearch('');setChooseCurrency(true);};
 return <View style={stack}>
  <ToolSection dark={dark} title="Appearance">
   <ToolLabel dark={dark}>Applies only to this device.</ToolLabel>
   <AppearanceChoices dark={dark} controller={controller} display={display}/>
   <Status dark={dark} state={display} label="device preferences" onRetry={()=>{void controller.loadDisplay();}}/>
  </ToolSection>
  <ToolSection dark={dark} title="Ledger reporting">
   {reporting?<>
    <ToolLabel dark={dark}>Applies across devices. Report grouping changes while transaction times stay the same.</ToolLabel>
    <Field dark={dark} label="Reporting timezone" value={draft.reportingTimezone} onChange={reportingTimezone=>setDraft({...draft,reportingTimezone})}/>
    <ToolLabel dark={dark}>Week starts on</ToolLabel>
    <WeekStartChoices dark={dark} weekStart={draft.weekStart} onChange={weekStart=>setDraft({...draft,weekStart})}/>
    <ToolLabel dark={dark}>Preferred currency for Overview and AI analysis</ToolLabel>
    <Action dark={dark} variant="selector" label="Choose reporting currency" text={draft.preferredCurrency??'Source currencies (no conversion)'} onActivate={rememberCurrency} onPress={openCurrency}/>
    <Action dark={dark} variant="primary" label="Save reporting preferences" disabled={blocked(controller)||!ready(state.phase)||!draft.reportingTimezone.trim()} onPress={()=>{void controller.saveReporting(operationId(),draft);}}/>
   </>:null}
   <Status dark={dark} state={state} label="reporting preferences" onRetry={()=>{void controller.loadReporting(true);}}/>
  </ToolSection>
  <DevicePreferenceChoices dark={dark} controller={controller} display={display}/>
  {chooseCurrency&&reporting?<CurrencyChooser dark={dark} draft={draft} setDraft={setDraft} search={search} setSearch={setSearch} onClose={()=>setChooseCurrency(false)}/>:null}
 </View>;
}

function AccountPicker({dark,accounts,account,setAccount}:{dark:boolean;accounts:AccountState;account:string;setAccount(value:string):void}){
 return <>{accounts.data?.map(value=><Action dark={dark} key={value.id} label={`Import account: ${value.displayName}, ${value.currencies.join(', ')}`} radio selected={account===value.id} onPress={()=>setAccount(value.id)}/>)}</>;
}

function FileAccounts({dark,controller,accounts,account,setAccount}:{dark:boolean;controller:ToolsController;accounts:AccountState;account:string;setAccount(value:string):void}){
 return <><Status dark={dark} state={accounts} label="import accounts" onRetry={()=>{void controller.loadAccounts(true);}}/><AccountPicker dark={dark} accounts={accounts} account={account} setAccount={setAccount}/>{accounts.data?.length===0?<Copy dark={dark}>No owner ledger accounts are available. Refresh the owner snapshot before choosing a statement.</Copy>:null}</>;
}

function ChooseStatement({dark,controller,accounts,account,snapshot,canUse,operationId}:{dark:boolean;controller:ToolsController;accounts:AccountState;account:string;snapshot:FileSnapshot|null;canUse:boolean;operationId():string}){
 const disabled=!canUse||!accounts.data?.some(value=>value.id===account)||Boolean(snapshot?.previewId);
 return <Action dark={dark} label="Choose CSV statement" disabled={disabled} onPress={()=>{void controller.pickImport(operationId(),account);}}/>;
}

function ImportRows({dark,controller,rows,draftReady}:{dark:boolean;controller:ToolsController;rows:RowsState;draftReady:boolean}){
 const data=rows.data;if(!data)return null;
 return <>{data.items.map(row=>{const disabled=!draftReady||!ready(rows.phase),p=toolColors(dark);return <Pressable key={row.rowId} accessibilityRole="checkbox" accessibilityLabel={`Select import row ${row.rowIndex} · ${row.merchant} · ${formatMoney(row.amountMinor,row.currency)} · ${row.currency} · ${row.date} · ${row.category} · ${row.kind} · ${row.status} · Account ${row.accountId}`} accessibilityState={{checked:row.selected,disabled}} disabled={disabled} onPress={()=>{void controller.selectRow(row.rowId,!row.selected);}} android_ripple={{color:p.ripple}} style={{minHeight:64,paddingVertical:14,borderBottomWidth:1,borderColor:p.border,gap:4,opacity:disabled?0.6:1}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'baseline',gap:12}}><Text style={{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600',color:p.text,flexShrink:1}}>{row.merchant}</Text><Text style={{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600',fontVariant:['tabular-nums'],color:p.text,flexShrink:1,textAlign:'right'}}>{formatMoney(row.amountMinor,row.currency)}</Text></View><ToolLabel dark={dark}>{row.date} · {row.currency} · {row.category} · {row.kind} · {row.status} · Account {row.accountId}</ToolLabel><Text style={{fontFamily:'DMSans',fontSize:13,lineHeight:20,color:p.accent}}>{row.selected?'Selected':'Not selected'}</Text></Pressable>;})}{data.items.length<data.total?<Action dark={dark} label="Load more import rows" disabled={rows.phase==='loading'} onPress={()=>{void controller.loadRows(true);}}/>:null}</>;
}

function DuplicateCards({dark,controller,snapshot,draftReady,operationId}:{dark:boolean;controller:ToolsController;snapshot:FileSnapshot;draftReady:boolean;operationId():string}){
 return <>{snapshot.duplicates.map(duplicate=><Card dark={dark} key={duplicate.id}><Copy dark={dark} heading>Duplicate comparison</Copy><Copy dark={dark}>Uploaded {duplicate.statementTransactionId} ↔ Existing {duplicate.candidateTransactionId}</Copy><Copy dark={dark}>Score {duplicate.score}/100 · {duplicate.status} · {duplicate.reasonCodes.join(', ')}</Copy>{['resolve','keep_separate'].map(decision=><Action dark={dark} key={decision} label={`${decision==='resolve'?'Resolve':'Keep separate'} duplicate ${duplicate.id}`} disabled={!draftReady||duplicate.status!=='open'} onPress={()=>{void controller.duplicate(operationId(),duplicate.id,decision);}}/>)}</Card>)}</>;
}

function ImportPreview({dark,controller,snapshot,rows,ready:canUse,draftReady,operationId,onReview}:PreviewProps){
 if(!snapshot.previewId)return null;
 const tooMany=snapshot.selectedRowCount>500;
 const hasOpenDuplicates=snapshot.duplicates.some(duplicate=>duplicate.status==='open');
 return <>
  <Copy dark={dark} heading>Import preview</Copy>
  <Copy dark={dark}>{snapshot.rowCount} {snapshot.rowCount===1?'row':'rows'} · {snapshot.selectedRowCount} selected</Copy>
  {snapshot.expiresAt?<ToolLabel dark={dark}>Expires {snapshot.expiresAt}</ToolLabel>:null}
  {tooMany?<Copy dark={dark} error>Select no more than 500 rows before committing. Deselect rows in the preview to continue.</Copy>:null}
  <Copy dark={dark}>Nothing has been committed yet.</Copy>
  {hasOpenDuplicates?<Copy dark={dark}>Review each possible duplicate before importing.</Copy>:null}
  <Status dark={dark} state={rows} label="import rows" onRetry={()=>{void controller.loadRows();}}/>
  <ImportRows dark={dark} controller={controller} rows={rows} draftReady={draftReady}/>
  <DuplicateCards dark={dark} controller={controller} snapshot={snapshot} draftReady={draftReady} operationId={operationId}/>
  <Action dark={dark} label={`Review commit of ${snapshot.selectedRowCount} selected rows`} text={`Review ${snapshot.selectedRowCount} selected ${snapshot.selectedRowCount===1?'row':'rows'}`} disabled={!canUse||!canCommit(snapshot)} onPress={onReview}/>
  <Action dark={dark} label="Cancel staged import" disabled={!canUse||!['ready','error'].includes(snapshot.importState)} onPress={()=>{void controller.cancelImport(operationId());}}/>
 </>;
}

function FileReceipts({dark,snapshot}:{dark:boolean;snapshot:FileSnapshot}){
 return <>{snapshot.importReceiptId?<Copy dark={dark}>Last confirmed import receipt {snapshot.importReceiptId}.</Copy>:null}{snapshot.exportReceiptId?<Copy dark={dark}>Last confirmed export receipt {snapshot.exportReceiptId}. Sharing delivery is not confirmed by this file receipt.</Copy>:null}</>;
}

function ExportSection({dark,controller,operationId,canUse}:{dark:boolean;controller:ToolsController;operationId():string;canUse:boolean}){
 return <ToolSection dark={dark} title="Export ledger"><Copy dark={dark}>Save a CSV of the entire ledger.</Copy><Action dark={dark} label="Save ledger CSV" disabled={!canUse} onPress={()=>{void controller.exportFile(operationId(),false);}}/><Action dark={dark} label="Save and share ledger CSV" disabled={!canUse} onPress={()=>{void controller.exportFile(operationId(),true);}}/></ToolSection>;
}

function FileIssues({dark,snapshot,importing}:{dark:boolean;snapshot:FileSnapshot;importing:boolean}){
 const state=importing?snapshot.importState:snapshot.exportState;
 const exportFailed=snapshot.exportState==='error';
 // The native snapshot appends an export failure after all import issues.
 const importIssues=exportFailed?snapshot.errors.slice(0,-1):snapshot.errors;
 const exportIssues=exportFailed?snapshot.errors.slice(-1):[];
 const message=importing
  ? (snapshot.previewId?'Review the issue below or cancel the staged import to start again.':'Check the file or choose another CSV statement.')
  : 'Try saving the ledger CSV again.';
 return <>
  {state==='error'?<Copy dark={dark} error>{message}</Copy>:null}
  {(importing?importIssues:exportIssues).map((error,index)=><Copy dark={dark} error key={`${error}-${index}`}>{error}</Copy>)}
 </>;
}

function FileReadback({importing,...preview}:PreviewProps&{importing:boolean}){
 const {dark,snapshot}=preview;
 return <>
  <FileIssues dark={dark} snapshot={snapshot} importing={importing}/>
  {importing?<ImportPreview {...preview}/>:null}
  <FileReceipts dark={dark} snapshot={snapshot}/>
 </>;
}

function CommitModal({dark,controller,snapshot,canUse,confirm,setConfirm,operationId}:{dark:boolean;controller:ToolsController;snapshot:FileSnapshot|null;canUse:boolean;confirm:boolean;setConfirm(value:boolean):void;operationId():string}){
 if(!confirm||!snapshot)return null;
 return <DetailModal dark={dark} title="Confirm selected import rows" onClose={()=>setConfirm(false)}><Copy dark={dark}>Add {snapshot.selectedRowCount} selected {snapshot.selectedRowCount===1?'row':'rows'} to your ledger? Wait for the import receipt before treating this as complete.</Copy><Action dark={dark} label="Confirm import commit" disabled={!canUse||!canCommit(snapshot)} onPress={()=>{setConfirm(false);void controller.commitImport(operationId());}}/><Action dark={dark} label="Back to import review" onPress={()=>setConfirm(false)}/></DetailModal>;
}

export function FilesView({dark,controller,operationId}:Props){
 const state=controller.files.current(),snapshot=state.data,rows=controller.rows.current(),accounts=controller.accounts.current(),[account,setAccount]=useState(''),[confirm,setConfirm]=useState(false),canUse=ready(state.phase)&&!blocked(controller),draftReady=canUse&&snapshot?.importState==='ready';
 const [importing,setImporting]=useState(true);
 useEffect(()=>setConfirm(false),[snapshot?.previewId,snapshot?.revision,snapshot?.selectedRowCount]);
 return <View style={stack}>
  <View accessibilityRole="radiogroup" style={choices}>
   <Action dark={dark} label="Import" radio selected={importing} onPress={()=>setImporting(true)}/>
   <Action dark={dark} label="Export" radio selected={!importing} onPress={()=>{setConfirm(false);setImporting(false);}}/>
  </View>
  {importing?<>
   <Copy dark={dark} heading>Import statement</Copy>
   <Copy dark={dark}>Choose a UTF-8 CSV up to 10 MiB. You’ll review the rows before importing.</Copy>
   <FileAccounts dark={dark} controller={controller} accounts={accounts} account={account} setAccount={setAccount}/>
   <ChooseStatement dark={dark} controller={controller} accounts={accounts} account={account} snapshot={snapshot} canUse={canUse} operationId={operationId}/>
  </>:<ExportSection dark={dark} controller={controller} operationId={operationId} canUse={canUse}/>}
  <Status dark={dark} state={state} label="documents" onRetry={()=>{void controller.loadFiles(true);}}/>
  {snapshot?<FileReadback dark={dark} controller={controller} snapshot={snapshot} rows={rows} ready={canUse} draftReady={draftReady} operationId={operationId} onReview={()=>setConfirm(true)} importing={importing}/>:null}
  <CommitModal dark={dark} controller={controller} snapshot={snapshot} canUse={canUse} confirm={confirm} setConfirm={setConfirm} operationId={operationId}/>
 </View>;
}

const mutationMessages:Record<string,string>={completed:'Native operation completed. Check the import or export receipt before treating ledger documents as confirmed.',failed_local:'The document was rejected before any backend request. Review the error or choose another document.',canceled:'Native operation canceled. No completion receipt was inferred.',revision_conflict:'This preference or preview changed elsewhere. Refresh before reviewing a new action.',rejected:'The server rejected this request. Refresh the data and review before trying again.',checking:'Checking native operation receipts…',saving:'Waiting for the native operation…',ready:'',reconciliation_required:'The submitted operation needs reconciliation.'};
const mutationMessage=(status:string)=>mutationMessages[status]??mutationMessages.reconciliation_required;

export function ToolsMutationStatus({dark,controller}:Pick<Props,'dark'|'controller'>){
 const mutation=controller.mutation.current(),message=mutationMessage(mutation.status),error=mutation.status==='rejected'||mutation.status==='reconciliation_required';
 if(!message&&!mutation.blocked)return null;
 return <View style={stack}><View accessibilityLiveRegion="polite"><Copy dark={dark} error={error}>{message}</Copy></View>{mutation.blocked?<><Copy dark={dark}>A submitted operation may still be unresolved. Refresh its native status before starting another write. A new snapshot alone cannot prove success. Drafts lost after process restart cannot be reconstructed safely.</Copy><Action dark={dark} label="Refresh submitted operation status" disabled={mutation.status==='saving'} onPress={()=>{void controller.recover();}}/></>:null}</View>;
}
