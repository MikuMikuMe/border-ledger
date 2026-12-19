import {accountTime} from '../../../../shared/i18n/pulse-accounts';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Copy} from '../finance/FinanceViews';
import type {FocusTarget} from '../finance/accessibilityFocus';
import type {Connection} from './contracts';

function connectionNotice(connection:Connection) {
  if(connection.state==='disconnecting')return 'Bank disconnection in progress.';
  if(connection.lastError==='ITEM_LOGIN_REQUIRED')return 'Reconnect to resume bank sync.';
  if(connection.lastError||connection.state==='failed')return 'Bank sync needs attention.';
  switch(connection.state){
    case 'syncing': return 'Bank sync in progress.';
    case 'disconnected': return 'Bank disconnected.';
    case 'connected': return 'Connected';
    default: return 'Check connection details for the current bank status.';
  }
}

function connectionFailed(connection:Connection) {
  return Boolean(connection.lastError)||connection.state==='failed';
}

function connectionNeedsReconnect(connection:Connection) {
  return connectionFailed(connection)||connection.state==='disconnected';
}

export function ConnectionCard({dark,connection,disabled,onConnect,onDisconnect,onActivate}:{dark:boolean;connection:Connection;disabled:boolean;onConnect(reconnect:string|null):void;onDisconnect(connection:Connection):void;onActivate(ref:FocusTarget):void}){
  const {t:translateUi,language}=useMobileLanguage();
  const last=accountTime(connection.lastSyncedAt,language);

  const [expanded,setExpanded]=useState(false);
  const name=connection.institution??translateUi('Bank'),notice=connectionNotice(connection);
  const needsReconnect=connectionNeedsReconnect(connection);
  const reconnect=connection.state==='disconnecting'?null:<Action dark={dark} label={translateUi("Reconnect {value1}", {value1: name})} text={translateUi("Reconnect")} disabled={disabled} onPress={()=>onConnect(connection.connectionId)}/>;
  return <View style={{gap:8,paddingVertical:12}}>
    <Copy dark={dark} heading>{name}</Copy>
    <Copy dark={dark} error={connectionFailed(connection)}>{translateUi(notice)}</Copy>
    <Copy dark={dark}>{last?translateUi("Last synced {value1}", {value1:last}):translateUi("No successful sync yet")}</Copy>
    {connection.cleanupState==='pending'?<Copy dark={dark}>{translateUi("Provider cleanup is pending.")}</Copy>:null}
    {connection.cleanupState==='failed'?<Copy dark={dark} error>{translateUi("Provider cleanup needs attention.")}</Copy>:null}
    {needsReconnect && reconnect}
    <Action dark={dark} label={translateUi("Connection details for {value1}", {value1: String(name)})} text={translateUi("Connection details")} variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={{gap:6}}>
      <Copy dark={dark}>{connection.state} {translateUi("· Last sync")} {connection.lastSyncedAt??translateUi("not synced yet")}</Copy>
      <Copy dark={dark}>{translateUi("Expires")} {connection.expiresAt??'unavailable'} {translateUi("· Cleanup:")} {connection.cleanupState??'none'}</Copy>
      {connection.lastError?<Copy dark={dark}>{translateUi("Provider status:")} {connection.lastError}</Copy>:null}
      {!needsReconnect && reconnect}
      <Action dark={dark} variant="danger" label={translateUi("Disconnect {value1}", {value1: name})} text={translateUi("Disconnect")} disabled={disabled} onActivate={onActivate} onPress={()=>onDisconnect(connection)}/>
    </View>:null}
  </View>;
}
