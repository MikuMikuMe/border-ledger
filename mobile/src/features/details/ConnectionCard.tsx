import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useState} from 'react';
import {View} from 'react-native';
import {Action,Card,Copy} from '../finance/FinanceViews';
import type {FocusTarget} from '../finance/accessibilityFocus';
import type {Connection} from './contracts';

function connectionNotice(connection:Connection) {
  if(connection.lastError==='ITEM_LOGIN_REQUIRED')return 'Reconnect to resume bank sync.';
  if(connection.lastError||connection.state==='failed')return 'Bank sync needs attention.';
  switch(connection.state){
    case 'syncing': return 'Bank sync in progress.';
    case 'disconnecting': return 'Bank disconnection in progress.';
    case 'disconnected': return 'Bank disconnected.';
    case 'connected': return null;
    default: return 'Check connection details for the current bank status.';
  }
}

export function ConnectionCard({dark,connection,disabled,onConnect,onDisconnect,onActivate}:{dark:boolean;connection:Connection;disabled:boolean;onConnect(reconnect:string|null):void;onDisconnect(connection:Connection):void;onActivate(ref:FocusTarget):void}){
  const {t:translateUi}=useMobileLanguage();

  const [expanded,setExpanded]=useState(false);
  const name=connection.institution??'Bank connection',notice=connectionNotice(connection);
  return <Card dark={dark}>
    <Copy dark={dark} heading>{name}</Copy>
    <Copy dark={dark}>{connection.lastSyncedAt?translateUi("Last synced {value1}", {value1: String(connection.lastSyncedAt.slice(0,10))}):translateUi("No successful sync yet")}</Copy>
    {notice?<Copy dark={dark} error={Boolean(connection.lastError)||connection.state==='failed'}>{notice}</Copy>:null}
    {connection.cleanupState==='pending'?<Copy dark={dark}>{translateUi("Provider cleanup is pending.")}</Copy>:null}
    {connection.cleanupState==='failed'?<Copy dark={dark} error>{translateUi("Provider cleanup needs attention.")}</Copy>:null}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
      <Action dark={dark} label={translateUi("Reconnect {value1}", {value1: String(connection.institution??'bank')})} text={translateUi("Reconnect")} disabled={disabled} onPress={()=>onConnect(connection.connectionId)}/>
      <Action dark={dark} label={translateUi("Disconnect {value1}", {value1: String(connection.institution??'bank')})} text={translateUi("Disconnect")} disabled={disabled} onActivate={onActivate} onPress={()=>onDisconnect(connection)}/>
    </View>
    <Action dark={dark} label={translateUi("Connection details for {value1}", {value1: String(name)})} text={translateUi("Connection details")} variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={{gap:6}}>
      <Copy dark={dark}>{connection.state} {translateUi("· Last sync")} {connection.lastSyncedAt??translateUi("not synced yet")}</Copy>
      <Copy dark={dark}>{translateUi("Expires")} {connection.expiresAt??'unavailable'} {translateUi("· Cleanup:")} {connection.cleanupState??'none'}</Copy>
      {connection.lastError?<Copy dark={dark}>{translateUi("Provider status:")} {connection.lastError}</Copy>:null}
    </View>:null}
  </Card>;
}
