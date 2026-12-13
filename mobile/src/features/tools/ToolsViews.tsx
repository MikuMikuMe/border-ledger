import {LanguagePicker} from '../../i18n/LanguagePicker';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import React,{useEffect,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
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

function ToolSection({dark,title,children}: {dark:boolean;title:string;children:React.ReactNode}){
 return <View style={{paddingTop:16,borderTopWidth:1,borderColor:palette(dark).border,gap:12}}><Copy dark={dark} heading>{title}</Copy>{children}</View>;
}
function ToolLabel({dark,children}:{dark:boolean;children:React.ReactNode}){
 return <Text style={{fontFamily:'DMSans',fontSize:14,lineHeight:21,color:palette(dark).muted}}>{children}</Text>;
}

function Disclosure({dark,label,text,children}:{dark:boolean;label:string;text?:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useState(false);
 return <><Action dark={dark} variant="disclosure" label={label} text={text} expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>{expanded?children:null}</>;
}

function Check({dark,label,checked,onPress,disabled=false}:{dark:boolean;label:string;checked:boolean;onPress():void;disabled?:boolean}){
 const colors=palette(dark);
 return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{checked,disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:10,opacity:disabled?0.6:1}}><View accessibilityElementsHidden importantForAccessibility="no" style={{width:22,height:22,borderWidth:2,borderRadius:4,borderColor:colors.accent,backgroundColor:checked?colors.accent:'transparent',alignItems:'center',justifyContent:'center'}}>{checked?<View style={{width:11,height:6,borderLeftWidth:2,borderBottomWidth:2,borderColor:colors.onAccent,transform:[{rotate:'-45deg'}],marginTop:-2}}/>:null}</View><Text style={{color:colors.text,fontFamily:'DMSans',fontSize:15,flexShrink:1}}>{label}</Text></Pressable>;
}

function Field({dark,label,value,onChange}:{dark:boolean;label:string;value:string;onChange(v:string):void}){
 const colors=palette(dark);
 return <View style={{gap:6}}><Copy dark={dark}>{label}</Copy><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} autoCapitalize="none" style={{minHeight:48,padding:12,borderWidth:1,borderRadius:12,borderColor:colors.inputBorder,color:colors.text,fontFamily:'DMSans',fontSize:15}}/></View>;
}

function CaptureProfileCard({dark,controller,snapshot,state,profile,setConsent}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;profile:CaptureSnapshot['profiles'][number];setConsent(value:boolean):void}){
  const {t:translateUi}=useMobileLanguage();

 const disabled=blocked(controller)||!ready(state.phase);
 return <Card dark={dark} key={profile.sourceProfileId}><Copy dark={dark}>{profile.displayName} · {profile.instrumentLabel} {translateUi("· Account")} {profile.accountId}</Copy>{profile.currencies.map(currency=><Action dark={dark} key={currency} label={translateUi("Capture {value1}, {value2}", {value1: String(profile.displayName), value2: String(currency)})} radio selected={snapshot.selectedSourceProfileId===profile.sourceProfileId&&snapshot.selectedCurrency===currency} disabled={disabled} onPress={()=>{setConsent(false);void controller.selectSource(profile.sourceProfileId,currency);}}/>)}</Card>;
}

function CaptureProfiles({dark,controller,snapshot,state,setConsent}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;setConsent(value:boolean):void}){
  const {t:translateUi}=useMobileLanguage();

 if(!snapshot.profiles.length)return <Copy dark={dark}>{translateUi("You can still import statements from Files.")}</Copy>;
 return <>{snapshot.profiles.map(profile=><CaptureProfileCard dark={dark} controller={controller} snapshot={snapshot} state={state} profile={profile} setConsent={setConsent} key={profile.sourceProfileId}/>)}</>;
}

function CaptureSetupActions({dark,controller,snapshot,state,consent,setConsent,operationId}:{dark:boolean;controller:ToolsController;snapshot:CaptureSnapshot;state:CaptureState;consent:boolean;setConsent(value:boolean):void;operationId():string}){
  const {t:translateUi}=useMobileLanguage();

 const isBlocked=blocked(controller),notReady=!ready(state.phase),hasSource=Boolean(snapshot.selectedSourceProfileId);
 return <>
  <Copy dark={dark} heading>{translateUi("Notification access")}</Copy>
  <Copy dark={dark}>{snapshot.notificationAccess==='Granted'?translateUi("Notification access granted."):translateUi("Allow Border Ledger to read bank notifications in Android settings.")}</Copy>
  <Action dark={dark} label={translateUi("Open notification access settings")} onPress={()=>{void controller.notificationSettings();}}/>
  {snapshot.appNotificationPermission==='Blocked'?<Copy dark={dark}>{translateUi("App notifications are blocked.")}</Copy>:null}
  <Action dark={dark} label={translateUi("Open Border Ledger notification settings")} onPress={()=>{void controller.notificationSettings(true);}}/>
  <Copy dark={dark} heading>{translateUi("Verify the source")}</Copy>
  <Copy dark={dark}>{systemMessage(translateUi,sourceTestCopy[snapshot.sourceTest]??sourceTestCopy.NotRun)}</Copy>
  <Action dark={dark} label={translateUi("Test selected source")} disabled={!hasSource||isBlocked||notReady} onPress={()=>{setConsent(false);void controller.requestTest();}}/>
  <CaptureAuthorization dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>
 </>;
}

function CaptureAuthorization({dark,controller,snapshot,state,consent,setConsent,operationId}:CaptureDetailsProps){
  const {t:translateUi}=useMobileLanguage();

 const isBlocked=blocked(controller);
 const source=snapshot.profiles.find(profile=>profile.sourceProfileId===snapshot.selectedSourceProfileId);
 return <>
  <Copy dark={dark} heading>{translateUi("Capture authorization")}</Copy>
  <Copy dark={dark}>{source&&snapshot.selectedCurrency?translateUi("Allow capture from {value1} in {value2}. Capture authorization is separate from sign-in.", {value1: String(source.displayName), value2: String(snapshot.selectedCurrency)}):translateUi("Choose a source and currency before authorizing capture.")}</Copy>
  <Check dark={dark} label={translateUi("Consent to this capture scope")} checked={consent} disabled={isBlocked} onPress={()=>setConsent(!consent)}/>
  <Action dark={dark} label={translateUi("Authorize capture")} disabled={isBlocked||!ready(state.phase)||!canAuthorize(snapshot,consent)} onPress={()=>{void controller.authorize(operationId(),consent);setConsent(false);}}/>
  {snapshot.credentialExpiresAt?<ToolLabel dark={dark}>{translateUi("Capture expires")} {snapshot.credentialExpiresAt}</ToolLabel>:null}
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
  const {t:translateUi}=useMobileLanguage();

 if(!health)return null;
 return <Card dark={dark}><Copy dark={dark} heading>{translateUi("Background capture health")}</Copy><Copy dark={dark}>{translateUi("Listener")} {health.listenerConnected?'connected':'disconnected'} {translateUi("· Permission")} {health.listenerPermission}</Copy><Copy dark={dark}>{translateUi("First unlock")} {health.firstUnlock} {translateUi("· Storage")} {health.storage} {translateUi("· Source")} {health.source}</Copy><Copy dark={dark}>{translateUi("Intake")} {health.intake} {translateUi("· Upload")} {health.upload} {translateUi("· Pending")} {health.pendingCount}/{health.pendingLimit} {translateUi("· Stored intake")} {health.storedIntakeCount}</Copy><Copy dark={dark}>{translateUi("Retry")} {health.uploadRetryAttempt}/{health.uploadRetryMaxAttempts} {translateUi("· Next")} {health.uploadRetryAt??'none'}</Copy><Copy dark={dark}>{translateUi("Last upload")} {health.lastSuccessfulUploadAt??'none'} {translateUi("· Last cache")} {health.lastCacheSnapshotAt??'none'} {translateUi("· Renewal")} {health.pairingRenewalRequired?'required':translateUi("not required")}</Copy></Card>;
}

function CaptureDetails({dark,controller,snapshot,state,consent,setConsent,operationId}:CaptureDetailsProps){
  const {t:translateUi}=useMobileLanguage();

 return <>
  <Copy dark={dark}>{systemMessage(translateUi,captureHealthCopy[snapshot.health]??"Check notification capture settings.")}</Copy>
  <Copy dark={dark} heading>{translateUi("Approved source")}</Copy>
  <CaptureProfiles dark={dark} controller={controller} snapshot={snapshot} state={state} setConsent={setConsent}/>
  <CaptureSetupActions dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>
 </>;
}

export function CaptureView({dark,controller,operationId}:Props){
  const {t:translateUi}=useMobileLanguage();

 const [consent,setConsent]=useState(false),state=controller.capture.current(),snapshot=state.data,health=controller.health.current().data;
 useEffect(()=>setConsent(false),[snapshot?.selectedSourceProfileId,snapshot?.selectedCurrency,snapshot?.sourceTest,snapshot?.sourceConfigRevision]);
 return <View style={stack}>
  {snapshot?<CaptureDetails dark={dark} controller={controller} snapshot={snapshot} state={state} consent={consent} setConsent={setConsent} operationId={operationId}/>:null}
  <Status dark={dark} state={state} label={translateUi("capture")} onRetry={()=>{setConsent(false);void controller.loadCapture(true);}}/>
  <Disclosure dark={dark} label={translateUi("Diagnostics")}>
   {snapshot?<ToolLabel dark={dark}>{translateUi("Capture:")} {snapshot.health} {translateUi("· API:")} {snapshot.apiHealth} {translateUi("· Source setup:")} {snapshot.sourceSetupStatus} {translateUi("· Source test:")} {snapshot.sourceTest}</ToolLabel>:null}
   {snapshot?<ToolLabel dark={dark}>{translateUi("Listener access:")} {snapshot.notificationAccess} {translateUi("· App notifications:")} {snapshot.appNotificationPermission}</ToolLabel>:null}
   <CaptureHealthCard dark={dark} health={health}/>
   <Status dark={dark} state={controller.health.current()} label={translateUi("capture health")} onRetry={()=>{void controller.loadHealth();}}/>
  </Disclosure>
 </View>;
}

function DeviceMappings({dark,device}:{dark:boolean;device:Device}){
  const {t:translateUi}=useMobileLanguage();

 return <>{device.sourceMappings.map((mapping,index)=><View key={`${mapping.sourceProfileId}-${index}`}><Copy dark={dark}>{translateUi("Source profile:")} {mapping.sourceProfileId} {translateUi("· Account:")} {mapping.accountId}</Copy><Copy dark={dark}>{translateUi("Currencies:")} {mapping.allowedCurrencies.join(', ')} {translateUi("· Instrument:")} {mapping.instrumentHint?`${mapping.instrumentHint.kind}: ${mapping.instrumentHint.value}`:translateUi("not specified")}</Copy></View>)}</>;
}

function DeviceDetails({dark,device}:{dark:boolean;device:Device}){
  const {t:translateUi}=useMobileLanguage();

 return <Disclosure dark={dark} label={translateUi("Device details: {value1}", {value1: String(device.name)})} text={translateUi("Device details")}>
  <ToolLabel dark={dark}>{translateUi("Revision")} {device.revision} {translateUi("· Capture expires")} {device.credentialExpiresAt??translateUi("not authorized")}</ToolLabel>
  {device.revokedAt?<ToolLabel dark={dark}>{translateUi("Revoked")} {device.revokedAt}</ToolLabel>:null}
  {device.sourceMappings.length?<Copy dark={dark} heading>{translateUi("Source scope")}</Copy>:null}
  <DeviceMappings dark={dark} device={device}/>
 </Disclosure>;
}

function DeviceActions({dark,device,disabled,onCapture,onRevoke}:{dark:boolean;device:Device;disabled:boolean;onCapture?():void;onRevoke(id:string):void}){
  const {t:translateUi}=useMobileLanguage();

 if(device.revokedAt)return null;
 const hasSource=device.sourceMappings.length>0;
 return <>
  {!hasSource?<ToolLabel dark={dark}>{translateUi("Import-only. Notification capture is unavailable for this device.")}</ToolLabel>:null}
  {hasSource&&device.status==='paired'&&onCapture?<Action dark={dark} label={translateUi("Open secure capture setup for {value1}", {value1: String(device.name)})} onPress={onCapture}/>:null}
  <Action dark={dark} label={translateUi("Revoke {value1}", {value1: String(device.name)})} disabled={disabled} onPress={()=>onRevoke(device.id)}/>
 </>;
}

function DeviceCard({dark,controller,device,interactive,onCapture,onRevoke}:{dark:boolean;controller:ToolsController;device:Device;interactive:boolean;onCapture?():void;onRevoke(id:string):void}){
  const {t:translateUi}=useMobileLanguage();

 const status=device.status==='paired'?translateUi('Paired'):device.status;
 return <ToolSection dark={dark} title={device.name}>
  <ToolLabel dark={dark}>{device.platform==='android'?'Android':device.platform} · {device.revokedAt?translateUi("Revoked"):status}</ToolLabel>
  <DeviceActions dark={dark} device={device} disabled={blocked(controller)||!interactive} onCapture={onCapture} onRevoke={onRevoke}/>
  <DeviceDetails dark={dark} device={device}/>
 </ToolSection>;
}

export function DevicesView({dark,controller,operationId,onCapture}:Props){
  const {t:translateUi}=useMobileLanguage();

 const state=controller.devices.current(),[revoke,setRevoke]=useState<string|null>(null),device=state.data?.find(value=>value.id===revoke),close=()=>setRevoke(null);
 return <View style={stack}><Status dark={dark} state={state} label={translateUi("devices")} onRetry={()=>{void controller.loadDevices();}}/>{state.data?.length===0?<Copy dark={dark}>{translateUi("No paired devices are available.")}</Copy>:null}{state.data?.map(value=><DeviceCard dark={dark} controller={controller} device={value} interactive={ready(state.phase)} onCapture={onCapture} onRevoke={setRevoke} key={value.id}/>)}{device&&state.phase!=='locked'?<DetailModal dark={dark} title={translateUi("Confirm device revocation")} onClose={close}><Copy dark={dark}>{translateUi("Revoke capture access for")} {device.name}{translateUi("? Existing ledger records remain available.")}</Copy><Action dark={dark} label={translateUi("Confirm revoke {value1}", {value1: String(device.name)})} disabled={blocked(controller)} onPress={()=>{void controller.revoke(operationId(),device.id,true);close();}}/><Action dark={dark} label={translateUi("Keep device")} onPress={close}/></DetailModal>:null}</View>;
}

function WeekStartChoices({dark,weekStart,onChange}:{dark:boolean;weekStart:number;onChange(day:number):void}){
  const {t:translateUi}=useMobileLanguage();

 return <View style={choices}>{[{day:0,label:translateUi('Sunday')},{day:1,label:translateUi('Monday')}].map(choice=><Action dark={dark} key={choice.day} label={translateUi("Week starts: {value1}", {value1: String(choice.label)})} text={choice.label} radio selected={weekStart===choice.day} onPress={()=>onChange(choice.day)}/>)}</View>;
}

function CurrencyChooser({dark,draft,setDraft,search,setSearch,onClose}:{dark:boolean;draft:ReportingUpdate;setDraft(value:ReportingUpdate):void;search:string;setSearch(value:string):void;onClose():void}){
  const {t:translateUi}=useMobileLanguage();

 const query=search.trim().toUpperCase(),currencies=[null,...reportingCurrencies.filter(currency=>currency.includes(query))];
 return <DetailModal dark={dark} title={translateUi("Total spending currency")} onClose={onClose} dismissOutside compactClose><Field dark={dark} label={translateUi("Search ISO currency")} value={search} onChange={setSearch}/>{currencies.map(currency=><Action dark={dark} key={currency??'source'} label={translateUi("Reporting currency: {value1}", {value1: currency??translateUi('Source currencies')})} text={currency??translateUi("Source currencies")} radio selected={draft.preferredCurrency===currency} onPress={()=>{setDraft({...draft,preferredCurrency:currency});onClose();}}/>)}</DetailModal>;
}

type DevicePreferenceProps={dark:boolean;controller:ToolsController;display:ReturnType<ToolsController['display']['current']>};

function AppearanceChoices({dark,controller,display}:DevicePreferenceProps){
  const {t:translateUi}=useMobileLanguage();

 const value=display.data;if(!value)return null;
 return <View style={choices}>{(['System','Light','Dark'] as const).map(appearanceMode=><Action dark={dark} key={appearanceMode} label={translateUi("Appearance: {value1}", {value1: translateUi(appearanceMode)})} text={translateUi(appearanceMode)} radio selected={value.appearanceMode===appearanceMode} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,appearanceMode});}}/>)}</View>;
}

function DevicePreferenceChoices({dark,controller,display}:DevicePreferenceProps){
  const {t:translateUi}=useMobileLanguage();

 const value=display.data;if(!value)return null;
 return <ToolSection dark={dark} title={translateUi("Other device preferences")}>
  <ToolLabel dark={dark}>{translateUi("Default filter")}</ToolLabel>
  <View style={choices}>{(['All','NeedsReview','Provisional'] as const).map(filter=><Action dark={dark} key={filter} label={translateUi("Device filter: {value1}", {value1: translateUi(filter==='NeedsReview'?'Needs review':filter)})} text={filter==='NeedsReview'?translateUi("Needs review"):translateUi(filter)} radio selected={value.filter===filter} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,filter});}}/>)}</View>
  <Check dark={dark} label={translateUi("Reduce motion")} checked={value.reducedMotion} disabled={!ready(display.phase)} onPress={()=>{void controller.updateDisplay({...value,reducedMotion:!value.reducedMotion});}}/>
 </ToolSection>;
}

export function SettingsView({dark,controller,operationId}:Props){
  const {t:translateUi}=useMobileLanguage();

 const state=controller.reporting.current(),reporting=state.data,display=controller.display.current();
 const [draft,setDraft]=useState<ReportingUpdate>({reportingTimezone:'',weekStart:1,preferredCurrency:null}),[chooseCurrency,setChooseCurrency]=useState(false),[search,setSearch]=useState('');
 useEffect(()=>{if(reporting)setDraft({reportingTimezone:reporting.reportingTimezone,weekStart:reporting.weekStart,preferredCurrency:reporting.preferredCurrency});},[reporting?.revision]);
 const {remember:rememberCurrency}=useAccessibilityReturnFocus(chooseCurrency);
 const openCurrency=()=>{setSearch('');setChooseCurrency(true);};
 return <View style={stack}>
  <ToolSection dark={dark} title={translateUi("Appearance")}>
   <ToolLabel dark={dark}>{translateUi("Applies only to this device.")}</ToolLabel>
   <AppearanceChoices dark={dark} controller={controller} display={display}/>
   <Status dark={dark} state={display} label={translateUi("device preferences")} onRetry={()=>{void controller.loadDisplay();}}/>
  </ToolSection>
  <LanguagePicker dark={dark}/>
  <ToolSection dark={dark} title={translateUi("Ledger reporting")}>
   {reporting?<>
    <ToolLabel dark={dark}>{translateUi("Applies across devices. Report grouping changes while transaction times stay the same.")}</ToolLabel>
    <Field dark={dark} label={translateUi("Reporting timezone")} value={draft.reportingTimezone} onChange={reportingTimezone=>setDraft({...draft,reportingTimezone})}/>
    <ToolLabel dark={dark}>{translateUi("Week starts on")}</ToolLabel>
    <WeekStartChoices dark={dark} weekStart={draft.weekStart} onChange={weekStart=>setDraft({...draft,weekStart})}/>
    <ToolLabel dark={dark}>{translateUi("Preferred currency for Overview and AI analysis")}</ToolLabel>
    <Action dark={dark} variant="selector" label={translateUi("Choose reporting currency")} text={draft.preferredCurrency??translateUi("Source currencies (no conversion)")} onActivate={rememberCurrency} onPress={openCurrency}/>
    <Action dark={dark} variant="primary" label={translateUi("Save reporting preferences")} disabled={blocked(controller)||!ready(state.phase)||!draft.reportingTimezone.trim()} onPress={()=>{void controller.saveReporting(operationId(),draft);}}/>
   </>:null}
   <Status dark={dark} state={state} label={translateUi("reporting preferences")} onRetry={()=>{void controller.loadReporting(true);}}/>
  </ToolSection>
  <DevicePreferenceChoices dark={dark} controller={controller} display={display}/>
  {chooseCurrency&&reporting?<CurrencyChooser dark={dark} draft={draft} setDraft={setDraft} search={search} setSearch={setSearch} onClose={()=>setChooseCurrency(false)}/>:null}
 </View>;
}

function AccountPicker({dark,accounts,account,setAccount}:{dark:boolean;accounts:AccountState;account:string;setAccount(value:string):void}){
  const {t:translateUi}=useMobileLanguage();

 return <>{accounts.data?.map(value=><Action dark={dark} key={value.id} label={translateUi("Import account: {value1}, {value2}", {value1: String(value.displayName), value2: String(value.currencies.join(', '))})} radio selected={account===value.id} onPress={()=>setAccount(value.id)}/>)}</>;
}

function FileAccounts({dark,controller,accounts,account,setAccount}:{dark:boolean;controller:ToolsController;accounts:AccountState;account:string;setAccount(value:string):void}){
  const {t:translateUi}=useMobileLanguage();

 return <><Status dark={dark} state={accounts} label={translateUi("import accounts")} onRetry={()=>{void controller.loadAccounts(true);}}/><AccountPicker dark={dark} accounts={accounts} account={account} setAccount={setAccount}/>{accounts.data?.length===0?<Copy dark={dark}>{translateUi("No owner ledger accounts are available. Refresh the owner snapshot before choosing a statement.")}</Copy>:null}</>;
}

function ChooseStatement({dark,controller,accounts,account,snapshot,canUse,operationId}:{dark:boolean;controller:ToolsController;accounts:AccountState;account:string;snapshot:FileSnapshot|null;canUse:boolean;operationId():string}){
  const {t:translateUi}=useMobileLanguage();

 const disabled=!canUse||!accounts.data?.some(value=>value.id===account)||Boolean(snapshot?.previewId);
 return <Action dark={dark} label={translateUi("Choose CSV statement")} disabled={disabled} onPress={()=>{void controller.pickImport(operationId(),account);}}/>;
}

function ImportRows({dark,controller,rows,draftReady}:{dark:boolean;controller:ToolsController;rows:RowsState;draftReady:boolean}){
  const {t:translateUi}=useMobileLanguage();

 const {language}=useMobileLanguage();
 const data=rows.data;if(!data)return null;
 return <>{data.items.map(row=>{const disabled=!draftReady||!ready(rows.phase),p=palette(dark);return <Pressable key={row.rowId} accessibilityRole="checkbox" accessibilityLabel={translateUi("Select import row {value1} · {value2} · {value3} · {value4} · {value5} · {value6} · {value7} · {value8} · Account {value9}", {value1: String(row.rowIndex), value2: String(row.merchant), value3: String(formatMoney(row.amountMinor,row.currency,undefined,language)), value4: String(row.currency), value5: String(row.date), value6: String(row.category), value7: String(row.kind), value8: String(row.status), value9: String(row.accountId)})} accessibilityState={{checked:row.selected,disabled}} disabled={disabled} onPress={()=>{void controller.selectRow(row.rowId,!row.selected);}} android_ripple={{color:p.ripple}} style={{minHeight:64,paddingVertical:14,borderBottomWidth:1,borderColor:p.border,gap:4,opacity:disabled?0.6:1}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'baseline',gap:12}}><Text style={{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600',color:p.text,flexShrink:1}}>{row.merchant}</Text><Text style={{fontFamily:'DMSans',fontSize:16,lineHeight:24,fontWeight:'600',fontVariant:['tabular-nums'],color:p.text,flexShrink:1,textAlign:'right'}}>{formatMoney(row.amountMinor,row.currency,undefined,language)}</Text></View><ToolLabel dark={dark}>{row.date} · {row.currency} · {row.category} · {row.kind} · {row.status} {translateUi("· Account")} {row.accountId}</ToolLabel><Text style={{fontFamily:'DMSans',fontSize:13,lineHeight:20,color:p.accent}}>{row.selected?translateUi("Selected"):translateUi("Not selected")}</Text></Pressable>;})}{data.items.length<data.total?<Action dark={dark} label={translateUi("Load more import rows")} disabled={rows.phase==='loading'} onPress={()=>{void controller.loadRows(true);}}/>:null}</>;
}

function DuplicateCards({dark,controller,snapshot,draftReady,operationId}:{dark:boolean;controller:ToolsController;snapshot:FileSnapshot;draftReady:boolean;operationId():string}){
  const {t:translateUi}=useMobileLanguage();

 return <>{snapshot.duplicates.map(duplicate=><Card dark={dark} key={duplicate.id}><Copy dark={dark} heading>{translateUi("Duplicate comparison")}</Copy><Copy dark={dark}>{translateUi("Uploaded")} {duplicate.statementTransactionId} {translateUi("↔ Existing")} {duplicate.candidateTransactionId}</Copy><Copy dark={dark}>{translateUi("Score")} {duplicate.score}/100 · {duplicate.status} · {duplicate.reasonCodes.join(', ')}</Copy>{['resolve','keep_separate'].map(decision=><Action dark={dark} key={decision} label={translateUi("{value1} duplicate {value2}", {value1: translateUi(decision==='resolve'?'Resolve':'Keep separate'), value2: String(duplicate.id)})} disabled={!draftReady||duplicate.status!=='open'} onPress={()=>{void controller.duplicate(operationId(),duplicate.id,decision);}}/>)}</Card>)}</>;
}

function ImportPreview({dark,controller,snapshot,rows,ready:canUse,draftReady,operationId,onReview}:PreviewProps){
  const {t:translateUi}=useMobileLanguage();

 if(!snapshot.previewId)return null;
 const tooMany=snapshot.selectedRowCount>500;
 const hasOpenDuplicates=snapshot.duplicates.some(duplicate=>duplicate.status==='open');
 return <>
  <Copy dark={dark} heading>{translateUi("Import preview")}</Copy>
  <Copy dark={dark}>{snapshot.rowCount} {snapshot.rowCount===1?'row':'rows'} · {snapshot.selectedRowCount} {translateUi("selected")}</Copy>
  {snapshot.expiresAt?<ToolLabel dark={dark}>{translateUi("Expires")} {snapshot.expiresAt}</ToolLabel>:null}
  {tooMany?<Copy dark={dark} error>{translateUi("Select no more than 500 rows before committing. Deselect rows in the preview to continue.")}</Copy>:null}
  <Copy dark={dark}>{translateUi("Nothing has been committed yet.")}</Copy>
  {hasOpenDuplicates?<Copy dark={dark}>{translateUi("Review each possible duplicate before importing.")}</Copy>:null}
  <Status dark={dark} state={rows} label={translateUi("import rows")} onRetry={()=>{void controller.loadRows();}}/>
  <ImportRows dark={dark} controller={controller} rows={rows} draftReady={draftReady}/>
  <DuplicateCards dark={dark} controller={controller} snapshot={snapshot} draftReady={draftReady} operationId={operationId}/>
  <Action dark={dark} label={translateUi("Review commit of {value1} selected rows", {value1: String(snapshot.selectedRowCount)})} text={translateUi("Review {value1} selected {value2}", {value1: String(snapshot.selectedRowCount), value2: translateUi(snapshot.selectedRowCount===1?'row':'rows')})} disabled={!canUse||!canCommit(snapshot)} onPress={onReview}/>
  <Action dark={dark} label={translateUi("Cancel staged import")} disabled={!canUse||!['ready','error'].includes(snapshot.importState)} onPress={()=>{void controller.cancelImport(operationId());}}/>
 </>;
}

function FileReceipts({dark,snapshot}:{dark:boolean;snapshot:FileSnapshot}){
  const {t:translateUi}=useMobileLanguage();

 return <>{snapshot.importReceiptId?<Copy dark={dark}>{translateUi("Last confirmed import receipt")} {snapshot.importReceiptId}.</Copy>:null}{snapshot.exportReceiptId?<Copy dark={dark}>{translateUi("Last confirmed export receipt")} {snapshot.exportReceiptId}{translateUi(". Sharing delivery is not confirmed by this file receipt.")}</Copy>:null}</>;
}

function ExportSection({dark,controller,operationId,canUse}:{dark:boolean;controller:ToolsController;operationId():string;canUse:boolean}){
  const {t:translateUi}=useMobileLanguage();

 return <ToolSection dark={dark} title={translateUi("Export ledger")}><Copy dark={dark}>{translateUi("Save a CSV of the entire ledger.")}</Copy><Action dark={dark} label={translateUi("Save ledger CSV")} disabled={!canUse} onPress={()=>{void controller.exportFile(operationId(),false);}}/><Action dark={dark} label={translateUi("Save and share ledger CSV")} disabled={!canUse} onPress={()=>{void controller.exportFile(operationId(),true);}}/></ToolSection>;
}

function FileIssues({dark,snapshot,importing}:{dark:boolean;snapshot:FileSnapshot;importing:boolean}){
 const {t:translateUi}=useMobileLanguage();
 const state=importing?snapshot.importState:snapshot.exportState;
 const exportFailed=snapshot.exportState==='error';
 // The native snapshot appends an export failure after all import issues.
 const importIssues=exportFailed?snapshot.errors.slice(0,-1):snapshot.errors;
 const exportIssues=exportFailed?snapshot.errors.slice(-1):[];
 const message=importing
  ? (snapshot.previewId?'Review the issue below or cancel the staged import to start again.':'Check the file or choose another CSV statement.')
  : 'Try saving the ledger CSV again.';
 return <>
  {state==='error'?<Copy dark={dark} error>{systemMessage(translateUi,message)}</Copy>:null}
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
  const {t:translateUi}=useMobileLanguage();

 if(!confirm||!snapshot)return null;
 return <DetailModal dark={dark} title={translateUi("Confirm selected import rows")} onClose={()=>setConfirm(false)}><Copy dark={dark}>{translateUi("Add")} {snapshot.selectedRowCount} {translateUi("selected")} {snapshot.selectedRowCount===1?'row':'rows'} {translateUi("to your ledger?")}</Copy><Action dark={dark} label={translateUi("Confirm import commit")} variant="primary" disabled={!canUse||!canCommit(snapshot)} onPress={()=>{setConfirm(false);void controller.commitImport(operationId());}}/><Action dark={dark} label={translateUi("Back to import review")} onPress={()=>setConfirm(false)}/></DetailModal>;
}

export function FilesView({dark,controller,operationId}:Props){
  const {t:translateUi}=useMobileLanguage();

 const state=controller.files.current(),snapshot=state.data,rows=controller.rows.current(),accounts=controller.accounts.current(),[account,setAccount]=useState(''),[confirm,setConfirm]=useState(false),canUse=ready(state.phase)&&!blocked(controller),draftReady=canUse&&snapshot?.importState==='ready';
 const [importing,setImporting]=useState(true);
 useEffect(()=>setConfirm(false),[snapshot?.previewId,snapshot?.revision,snapshot?.selectedRowCount]);
 return <View style={stack}>
  <View accessibilityRole="radiogroup" style={choices}>
   <Action dark={dark} label={translateUi("Import")} radio selected={importing} onPress={()=>setImporting(true)}/>
   <Action dark={dark} label={translateUi("Export")} radio selected={!importing} onPress={()=>{setConfirm(false);setImporting(false);}}/>
  </View>
  {importing?<>
   <Copy dark={dark} heading>{translateUi("Import statement")}</Copy>
   <Copy dark={dark}>{translateUi("Choose a UTF-8 CSV up to 10 MiB. You’ll review the rows before importing.")}</Copy>
   <FileAccounts dark={dark} controller={controller} accounts={accounts} account={account} setAccount={setAccount}/>
   <ChooseStatement dark={dark} controller={controller} accounts={accounts} account={account} snapshot={snapshot} canUse={canUse} operationId={operationId}/>
  </>:<ExportSection dark={dark} controller={controller} operationId={operationId} canUse={canUse}/>}
  <Status dark={dark} state={state} label={translateUi("documents")} onRetry={()=>{void controller.loadFiles(true);}}/>
  {snapshot?<FileReadback dark={dark} controller={controller} snapshot={snapshot} rows={rows} ready={canUse} draftReady={draftReady} operationId={operationId} onReview={()=>setConfirm(true)} importing={importing}/>:null}
  <CommitModal dark={dark} controller={controller} snapshot={snapshot} canUse={canUse} confirm={confirm} setConfirm={setConfirm} operationId={operationId}/>
 </View>;
}

const mutationMessages:Record<string,string>={completed:'Native operation completed. Check the import or export receipt before treating ledger documents as confirmed.',failed_local:'The document was rejected before any backend request. Review the error or choose another document.',canceled:'Native operation canceled. No completion receipt was inferred.',revision_conflict:'This preference or preview changed elsewhere. Refresh before reviewing a new action.',rejected:'The server rejected this request. Refresh the data and review before trying again.',checking:'Checking native operation receipts…',saving:'Waiting for the native operation…',ready:'',reconciliation_required:'The submitted operation needs reconciliation.'};
const mutationMessage=(status:string)=>mutationMessages[status]??mutationMessages.reconciliation_required;

export function ToolsMutationStatus({dark,controller}:Pick<Props,'dark'|'controller'>){
  const {t:translateUi}=useMobileLanguage();

 const mutation=controller.mutation.current(),message=mutationMessage(mutation.status),error=mutation.status==='rejected'||mutation.status==='reconciliation_required';
 if(!message&&!mutation.blocked)return null;
 return <View style={stack}><View accessibilityLiveRegion="polite"><Copy dark={dark} error={error}>{systemMessage(translateUi,message)}</Copy></View>{mutation.blocked?<><Copy dark={dark}>{translateUi("A submitted operation may still be unresolved. Refresh its native status before starting another write. A new snapshot alone cannot prove success. Drafts lost after process restart cannot be reconstructed safely.")}</Copy><Action dark={dark} label={translateUi("Refresh submitted operation status")} disabled={mutation.status==='saving'} onPress={()=>{void controller.recover();}}/></>:null}</View>;
}
