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
  const [expanded,setExpanded]=useState(false);
  const name=connection.institution??'Bank connection',notice=connectionNotice(connection);
  return <Card dark={dark}>
    <Copy dark={dark} heading>{name}</Copy>
    <Copy dark={dark}>{connection.lastSyncedAt?`Last synced ${connection.lastSyncedAt.slice(0,10)}`:'No successful sync yet'}</Copy>
    {notice?<Copy dark={dark} error={Boolean(connection.lastError)||connection.state==='failed'}>{notice}</Copy>:null}
    {connection.cleanupState==='pending'?<Copy dark={dark}>Provider cleanup is pending.</Copy>:null}
    {connection.cleanupState==='failed'?<Copy dark={dark} error>Provider cleanup needs attention.</Copy>:null}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
      <Action dark={dark} label={`Reconnect ${connection.institution??'bank'}`} text="Reconnect" disabled={disabled} onPress={()=>onConnect(connection.connectionId)}/>
      <Action dark={dark} label={`Disconnect ${connection.institution??'bank'}`} text="Disconnect" disabled={disabled} onActivate={onActivate} onPress={()=>onDisconnect(connection)}/>
    </View>
    <Action dark={dark} label={`Connection details for ${name}`} text="Connection details" variant="disclosure" expanded={expanded} onPress={()=>setExpanded(value=>!value)}/>
    {expanded?<View style={{gap:6}}>
      <Copy dark={dark}>{connection.state} · Last sync {connection.lastSyncedAt??'not synced yet'}</Copy>
      <Copy dark={dark}>Expires {connection.expiresAt??'unavailable'} · Cleanup: {connection.cleanupState??'none'}</Copy>
      {connection.lastError?<Copy dark={dark}>Provider status: {connection.lastError}</Copy>:null}
    </View>:null}
  </Card>;
}
