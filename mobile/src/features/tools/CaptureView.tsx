import React,{useState} from 'react';
import {View,Text} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {systemMessage} from '../../i18n/system-message';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy,Status} from '../finance/FinanceViews';
import {blocked,ready,Check,ToolSection,useToolsRefresh,type Props} from './ToolControls';
import {canAuthorize,hasProfileCurrency} from './ToolsController';
import type {CaptureSnapshot,RuntimeHealth} from './contracts';
import {captureCopy} from './captureCopy';

type Setup=Props&{snapshot:CaptureSnapshot};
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
 SignInAgain:'Capture was not authorized. Sign out, then sign in again.',
 ApiUnavailable:'Capture is temporarily unavailable. Refresh to try again.',
 Error:'Capture could not be set up. Refresh to try again.',
};


function StatusSummary({dark,controller,snapshot}:Setup){
 const {t,language}=useMobileLanguage(),copy=captureCopy(language),colors=palette(dark);
 const health=controller.health.current().data;
 const connected=controller.listenerAvailable()&&snapshot.notificationAccess==='Granted';
 const status=summaryStatus(snapshot,health,!!connected);
 return <View accessibilityLiveRegion="polite" style={{backgroundColor:colors.selection,borderRadius:20,padding:16,gap:8}}>
  <Text style={{...pulseText.body,color:connected?colors.accent:colors.attention}}>
   {copy(!health?'unknown':connected?'connected':'disconnected')}
  </Text>
  <Text accessibilityRole="header" style={{...pulseText.section,color:colors.ink}}>
   {systemMessage(t,captureHealthCopy[status]??"Check notification capture settings.")}
  </Text>
  {health&&<QueueStatus dark={dark} health={health}/>}
 </View>;
}

function QueueStatus({dark,health}:{dark:boolean;health:RuntimeHealth}){
 const copy=captureCopy(useMobileLanguage().language);
 return <>
  <Copy dark={dark} muted>{copy('pending')} · {health.pendingCount}</Copy>
  {health.intake==='PAUSED_PENDING_CAP'&&<Copy dark={dark}>{copy('queueFull')}</Copy>}
  {health.upload==='RETRY_PENDING'&&<Copy dark={dark}>{copy('retry')}</Copy>}
  {health.upload==='RETRY_EXHAUSTED'&&<Copy dark={dark}>{copy('interrupted')}</Copy>}
 </>;
}

function summaryStatus(snapshot:CaptureSnapshot,health:RuntimeHealth|null,connected:boolean){
 if(snapshot.notificationAccess==='Missing')return 'NotificationAccessRequired';
 if(snapshot.health==='SignInAgain')return snapshot.health;
 if(health?.pairingRenewalRequired||snapshot.apiHealth==='Revoked')return 'NeedsRenewal';
 if(snapshot.health==='Ready'&&!connected)return 'Paused';
 return snapshot.health;
}

function SourceCurrencyButton({dark,controller,snapshot,profile,currency,disabled}:Setup&{profile:CaptureSnapshot['profiles'][number];currency:string;disabled:boolean}){
 const {t}=useMobileLanguage();
 const {sourceProfileId:id,displayName,accountId}=profile;
 const unique=hasProfileCurrency(snapshot,id,currency);
 const selected=unique&&id===snapshot.selectedSourceProfileId&&currency===snapshot.selectedCurrency;
 return <Action dark={dark} radio text={currency} selected={selected}
  label={t("Capture {value1}, {value2}",{value1:displayName,value2:currency})+' · '+accountId}
  disabled={disabled||!unique} onPress={()=>{if(!selected)void controller.selectSource(id,currency);}}/>;
}

function SourceGroup({profile,disabled,...props}:Setup&{profile:CaptureSnapshot['profiles'][number];disabled:boolean}){
 const {dark}=props,{t}=useMobileLanguage();
 return <View style={{gap:8}}>
  <Copy dark={dark}>{profile.displayName}</Copy>
  <Copy muted dark={dark}>{profile.instrumentLabel} {t("· Account")} {profile.accountId}</Copy>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
   {profile.currencies.map(currency=><SourceCurrencyButton key={currency} {...props} profile={profile} currency={currency} disabled={disabled}/>)}
  </View>
 </View>;
}

function Sources(props:Setup){
 const {dark,controller,snapshot}=props,{t}=useMobileLanguage();
 const disabled=blocked(controller)||!ready(controller.capture.current().phase);
 return <>
  <Copy dark={dark} heading>{t("Approved source")}</Copy>
  {!snapshot.profiles.length&&<Copy dark={dark}>{t("You can still import statements from Files.")}</Copy>}
  {snapshot.profiles.map(profile=><SourceGroup key={JSON.stringify([profile.sourceProfileId,profile.accountId,profile.instrumentLabel])} {...props} profile={profile} disabled={disabled}/>)}
 </>;
}

function Listener({dark,controller,snapshot}:Setup){
 const {t}=useMobileLanguage();
 const granted=snapshot.notificationAccess==='Granted';
 return <Action dark={dark} label={t("Open notification access settings")} variant={granted?'disclosure':'primary'}
  onPress={()=>void controller.notificationSettings()}/>;
}

function Verification({dark,controller,snapshot,setConsent}:Setup & {setConsent:(value:boolean)=>void}){
 const {t}=useMobileLanguage();
 const enabled=controller.listenerAvailable()&&snapshot.notificationAccess==='Granted'&&!!snapshot.selectedCurrency;
 const waiting=snapshot.sourceTest==='Awaiting';
 return <>
  <Copy dark={dark} heading>{t("Verify the source")}</Copy>
  <Copy dark={dark}>{systemMessage(t,sourceTestCopy[snapshot.sourceTest]??sourceTestCopy.NotRun)}</Copy>
  <Action dark={dark} label={t("Test selected source")} variant={snapshot.sourceTest==='Passed'?'disclosure':'primary'}
   disabled={blocked(controller)||!ready(controller.capture.current().phase)||!enabled||waiting}
   onPress={()=>{setConsent(false);void controller.requestTest();}}/>
 </>;
}

function authorizationMessage({source,currency,t}:{source?:CaptureSnapshot['profiles'][number];currency:string|null|undefined;t:ReturnType<typeof useMobileLanguage>['t']}){
 return source&&currency?t("Allow capture from {value1} in {value2}. Capture authorization is separate from sign-in.",
  {value1:source.displayName+' · '+source.accountId,value2:currency}):t("Choose a source and currency before authorizing capture.");
}

function Authorization(props:Setup){
 const {dark,controller,snapshot,operationId}=props;
 const {t,language}=useMobileLanguage(),copy=captureCopy(language);
 const [consent,setConsent]=useState(false);
 const enabled=controller.listenerAvailable()&&ready(controller.capture.current().phase)&&!blocked(controller)&&canAuthorize(snapshot,true);
 const source=snapshot.profiles.find(p=>p.sourceProfileId===snapshot.selectedSourceProfileId&&p.currencies.includes(snapshot.selectedCurrency??''));
 return <>
  <Verification {...props} setConsent={setConsent}/>
  <Copy dark={dark} heading>{t("Capture authorization")}</Copy>
  <Copy dark={dark}>{authorizationMessage({source,currency:snapshot.selectedCurrency,t})}</Copy>
  <Copy dark={dark} muted>{copy('writeOnly')}</Copy>
  <Check dark={dark} label={t("Consent to this capture scope")} checked={consent} disabled={!enabled} onPress={()=>setConsent(!consent)}/>
  <Action dark={dark} label={t("Authorize capture")} variant="primary" disabled={!enabled||!consent}
   onPress={()=>{void controller.authorize(operationId(),consent);setConsent(false);}}/>
  {snapshot.credentialExpiresAt&&<Copy dark={dark} muted>{t("Capture expires")} {snapshot.credentialExpiresAt}</Copy>}
 </>;
}

function Delivery({dark,controller,snapshot}:Setup){
 const {t,language}=useMobileLanguage(),copy=captureCopy(language);
 return <ToolSection dark={dark} title={copy('delivery')}>
  {snapshot.appNotificationPermission==='Blocked'&&<Copy dark={dark}>{t("App notifications are blocked.")}</Copy>}
  <Copy dark={dark} muted>{copy('separate')}</Copy>
  <Action dark={dark} variant="disclosure" label={t("Open Border Ledger notification settings")} onPress={()=>void controller.notificationSettings(true)}/>
 </ToolSection>;
}

function Diagnostics({dark,health:h}:{dark:boolean;health:RuntimeHealth}){
 const {t}=useMobileLanguage();
 return <>
  <Copy dark={dark} heading>{t("Background capture health")}</Copy>
  <Copy dark={dark}>{t("Listener access:")} {h.listenerPermission} {t("· App notifications:")} {h.appPostingNotificationPermission}</Copy>
  <Copy dark={dark}>{t("First unlock")} {h.firstUnlock} {t("· Storage")} {h.storage} {t("· Source")} {h.source}</Copy>
  <Copy dark={dark}>{t("Intake")} {h.intake} {t("· Upload")} {h.upload}</Copy>
  <Copy dark={dark}>{t("· Pending")} {h.pendingCount} {t("· Stored intake")} {h.storedIntakeCount}/{h.pendingLimit}</Copy>
  <Copy dark={dark}>{t("Retry")} {h.uploadRetryAttempt}/{h.uploadRetryMaxAttempts} {t("· Next")} {h.uploadRetryAt??'—'}</Copy>
  <Copy dark={dark}>{t("Last upload")} {h.lastSuccessfulUploadAt??'—'} {t("· Last cache")} {h.lastCacheSnapshotAt??'—'}</Copy>
  {h.pairingRenewalRequired&&<Copy dark={dark}>{t("Renew capture authorization to resume.")}</Copy>}
 </>;
}

function SetupSteps(props:Setup){
 const {snapshot,controller}=props;
 const scope=JSON.stringify([snapshot.selectedSourceProfileId,snapshot.selectedCurrency,snapshot.profiles,snapshot.sourceConfigRevision,
  snapshot.notificationAccess,snapshot.sourceTest,snapshot.apiHealth,controller.listenerAvailable(),snapshot.health]);
 return <>
  <StatusSummary {...props}/>
  <Listener {...props}/>
  <Sources {...props}/>
  {!!snapshot.profiles.length&&<Authorization {...props} key={scope}/>}
  <Delivery {...props}/>
 </>;
}

function DiagnosticsPanel({dark,controller,snapshot,health,showReadyRefresh}:{dark:boolean;controller:Props['controller'];snapshot:CaptureSnapshot|null;health:ReturnType<Props['controller']['health']['current']>;showReadyRefresh:boolean}){
 const {t}=useMobileLanguage();
 return <>
  {snapshot&&<Copy dark={dark} muted>{t("Capture:")} {snapshot.health} {t("· API:")} {snapshot.apiHealth} {t("· Source setup:")} {snapshot.sourceSetupStatus} {t("· Source test:")} {snapshot.sourceTest}</Copy>}
  {health.data&&<Diagnostics dark={dark} health={health.data}/>}
  <Status dark={dark} state={health} label={t("capture health")} showReadyRefresh={showReadyRefresh} onRetry={()=>void controller.loadHealth()}/>
 </>;
}

export function CaptureView(props:Props){
 const {dark,controller}=props,{t}=useMobileLanguage();
 const [expanded,setExpanded]=useState(false);
 const state=controller.capture.current(),snapshot=state.data,health=controller.health.current();
 const refresh=()=>Promise.all([controller.loadCapture(true),controller.loadHealth()]);
 const showReadyRefresh=!useToolsRefresh(controller,false,refresh);
 return <View style={{gap:12,marginTop:16}}>
  {snapshot&&<SetupSteps {...props} snapshot={snapshot}/>} 
  <Status dark={dark} state={state} label={t("capture")} showReadyRefresh={showReadyRefresh} onRetry={()=>void refresh()}/>
  <Action dark={dark} variant="disclosure" label={t("Diagnostics")} expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
  {expanded&&<DiagnosticsPanel dark={dark} controller={controller} snapshot={snapshot} health={health} showReadyRefresh={showReadyRefresh}/>}
 </View>;
}
