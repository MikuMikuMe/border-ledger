import React,{useState} from 'react';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {blocked,ready,stack,ToolSection,ToolLabel,useToolsRefresh,type Props} from './ToolControls';
import {View} from 'react-native';
import {Action,Copy,DetailModal,Status} from '../finance/FinanceViews';
import {type ToolsController} from './ToolsController';
import type {Device} from './contracts';

export {FilesView} from './FilesView';
export {SettingsView} from './SettingsView';

export {CaptureView} from './CaptureView';

function Disclosure({dark,label,text,children}:{dark:boolean;label:string;text?:string;children:React.ReactNode}){
 const [expanded,setExpanded]=useState(false);
 return <><Action dark={dark} variant="disclosure" label={label} text={text} expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>{expanded?children:null}</>;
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
  <Action dark={dark} variant="danger" label={translateUi("Revoke {value1}", {value1: String(device.name)})} disabled={disabled} onPress={()=>onRevoke(device.id)}/>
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

function RevokeDeviceModal({dark,device,controller,operationId,onClose}:{dark:boolean;device:Device;controller:ToolsController;operationId:Props['operationId'];onClose():void}){
  const {t:translateUi}=useMobileLanguage();
  return <DetailModal dark={dark} title={translateUi("Confirm device revocation")} onClose={onClose}>
    <Copy dark={dark}>{translateUi("Revoke capture access for")} {device.name}{translateUi("? Existing ledger records remain available.")}</Copy>
    <Action dark={dark} variant="danger" label={translateUi("Confirm revoke {value1}", {value1: String(device.name)})} disabled={blocked(controller)} onPress={()=>{void controller.revoke(operationId(),device.id,true);onClose();}}/>
    <Action dark={dark} label={translateUi("Keep device")} onPress={onClose}/>
  </DetailModal>;
}

export function DevicesView({dark,controller,operationId,onCapture}:Props){
  const {t:translateUi}=useMobileLanguage();

 const state=controller.devices.current(),[revoke,setRevoke]=useState<string|null>(null),device=state.data?.find(value=>value.id===revoke),close=()=>setRevoke(null);
 const showReadyRefresh=!useToolsRefresh(controller,Boolean(revoke),()=>controller.loadDevices());
 const showRevoke=Boolean(device&&state.phase!=='locked');
 return <View style={stack}>
  <Status dark={dark} state={state} label={translateUi("devices")} showReadyRefresh={showReadyRefresh} onRetry={()=>{void controller.loadDevices();}}/>
  {state.data?.length===0?<Copy dark={dark}>{translateUi("No paired devices are available.")}</Copy>:null}
  {state.data?.map(value=><DeviceCard dark={dark} controller={controller} device={value} interactive={ready(state.phase)} onCapture={onCapture} onRevoke={setRevoke} key={value.id}/>)}
  {showRevoke&&device?<RevokeDeviceModal dark={dark} device={device} controller={controller} operationId={operationId} onClose={close}/>:null}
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
