import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useState} from 'react';
import {Action,Copy} from '../finance/FinanceViews';
import {canAuthorizeConnection,canRemoveConnection,connectionMessage,disconnectExplanation,connectionIntent,type LunchFlowConnection} from '../../../../contracts/lunchflow';
import type {LunchFlowBinding} from './contracts';
export type LunchFlowActions={message:string|null;authorize():void;cancel():void;disconnect(binding:LunchFlowBinding):void};
type Props={dark:boolean;value:LunchFlowConnection;disabled:boolean;actions:LunchFlowActions};
function ConnectionActions({dark,value,disabled,actions,confirm}:Props&{confirm(value:LunchFlowConnection):void}){
  const {t:translateUi}=useMobileLanguage();

  return <>
    {canAuthorizeConnection(value)?<Action dark={dark} label={value.reconnectRequired?translateUi("Reconnect Lunch Flow"):translateUi("Connect Lunch Flow")} disabled={disabled} onPress={actions.authorize}/>:null}
    {canRemoveConnection(value)?<Action dark={dark} label={value.retryable?translateUi("Retry Lunch Flow access removal"):translateUi("Disconnect Lunch Flow")} disabled={disabled} onPress={()=>confirm(value)}/>:null}
    {value.adapter==='platform'?<Action dark={dark} label={translateUi("Cancel Lunch Flow browser handoff")} disabled={disabled} onPress={actions.cancel}/>:null}
  </>;
}
function Confirmation({dark,value,disabled,actions,close}:Props&{close():void}){
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark}>{systemMessage(translateUi,disconnectExplanation(value))}</Copy><Action dark={dark} label={translateUi("Confirm Lunch Flow disconnect")} disabled={disabled} onPress={()=>{actions.disconnect(connectionIntent(value));close();}}/><Action dark={dark} label={translateUi("Keep Lunch Flow connection")} onPress={close}/></>;
}
export function LunchFlowControls({dark,value,disabled,actions}:Omit<Props,'value'>&{value:LunchFlowConnection|undefined}) {
  const {t:translateUi}=useMobileLanguage();

  const [confirmation,setConfirmation]=useState<LunchFlowConnection|null>(null);
  useEffect(()=>setConfirmation(null),[value?.connectionId,value?.generation]);
  if(!value)return <Copy dark={dark}>{translateUi("Check bank status to read your Lunch Flow connection.")}</Copy>;
  return <>
    <Copy dark={dark}>{systemMessage(translateUi,connectionMessage(value))}</Copy>
    {actions.message?<Copy dark={dark} error>{systemMessage(translateUi,actions.message)}</Copy>:null}
    <ConnectionActions dark={dark} value={value} disabled={disabled} actions={actions} confirm={setConfirmation}/>
    {confirmation?<Confirmation dark={dark} value={confirmation} disabled={disabled} actions={actions} close={()=>setConfirmation(null)}/>:null}
  </>;
}
