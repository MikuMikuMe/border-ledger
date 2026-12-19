import {accountBalance,accountCopy,accountTime} from '../../../../shared/i18n/pulse-accounts';
import {formatMoney} from '../finance/model';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useState} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {Action,Copy,DetailModal,LedgerRow,MutationStatus,Status} from '../finance/FinanceViews';
import {useAccessibilityReturnFocus,type FocusTarget} from '../finance/accessibilityFocus';
import type {LoadState} from '../finance/model';
import type {MutationState} from '../finance/contracts';
import type {Account,AccountsData,Connection,LinkSnapshot,LunchFlowBinding,LunchFlowSelection} from './contracts';
import type {LunchFlowActions} from './LunchFlowControls';
import {LunchFlowSection} from './LunchFlowAccounts';
import {ConnectionCard} from './ConnectionCard';

type Base={dark:boolean;mutation:MutationState;onRetry():void;onLoadMore():void};
type FocusRecorder=(ref:FocusTarget)=>void;
const styles=StyleSheet.create({section:{marginTop:16,gap:12},choice:{minHeight:48,padding:12,borderWidth:1,borderRadius:12}});

const outcomeMessages:Record<string,string>={
  canceled:'Connection canceled. No account was added.',
  failed:'Bank authorization failed. Refresh the native operation status before trying again.',
  reconciliation_required:'The bank connection is being reconciled. Keep this app open or return later; do not start another connection yet.',
  unsupported:'Bank authorization is unavailable on this device.',
};
const stateMessages:Record<string,string>={
  pending:'Choose accounts. This review expires in 15 minutes; the server verifies the selected IDs.',
  connected:'Bank connected. Only selected accounts are active; refresh is requested separately.',
  loading:'Preparing secure bank authorization…',
  linking:'Complete authorization with your bank…',
};
function linkMessage(link:LinkSnapshot|undefined){
  if(!link)return '';
  return outcomeMessages[link.outcomeCode??'']??stateMessages[link.state]??'';
}

function ConnectionCards({dark,data,disabled,onConnect,onDisconnect,onActivate}:{dark:boolean;data:AccountsData;disabled:boolean;onConnect(reconnect:string|null):void;onDisconnect(connection:Connection):void;onActivate:FocusRecorder}){
  const {t:translateUi}=useMobileLanguage();

  if(!data.connections.length)return <Copy dark={dark}>{translateUi("No active bank connections are available.")}</Copy>;
  return <>{data.connections.map(connection=><ConnectionCard key={connection.connectionId} dark={dark} connection={connection} disabled={disabled} onConnect={onConnect} onDisconnect={onDisconnect} onActivate={onActivate}/>)}</>;
}

function accountStatus(status:Account['status']){
  if(status==='import_only')return 'Statement imports';
  if(status==='connected')return 'Connected';
  return 'Connection needs attention';
}

function AccountCards({dark,data,onSelect,onActivate}:{dark:boolean;data:AccountsData;onSelect(account:Account):void;onActivate:FocusRecorder}){
  const {t,language}=useMobileLanguage();
  if(!data.page.accounts.length)return <Copy dark={dark}>{t('No selected accounts are available.')}</Copy>;
  return <>{data.page.accounts.map(account=>{
    const balance=accountBalance(account,language);
    const last=accountTime(account.lastSyncedAt,language);
    const details=[
      [account.institution,account.kind,account.mask?'••'+account.mask:t('mask unavailable')].filter(Boolean).join(' · '),
      balance?.label??accountCopy(language,'unavailable'),
    ];
    if(account.status)details.push(t(accountStatus(account.status)));
    if(last)details.push(t('Last synced {value1}',{value1:last}));
    else if(account.status==='connected')details.push(t('No successful sync yet'));
    return <LedgerRow key={account.providerAccountId} dark={dark} label={t('Open account {value1}',{value1:account.name})}
      title={account.name} amount={balance?formatMoney(balance.minor,account.currency,'code',language):account.currency}
      details={details} onActivate={onActivate} onPress={()=>onSelect(account)}/>;
  })}</>;
}

function PendingAccountChooser({dark,link,disabled,selected,setSelected,onSelect,onCancel}:{dark:boolean;link:LinkSnapshot;disabled:boolean;selected:string[];setSelected:React.Dispatch<React.SetStateAction<string[]>>;onSelect(ids:string[]):void;onCancel():void}){
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Choose accounts")}</Copy>{link.accounts.map(account=>{const checked=selected.includes(account.providerAccountId);return <Pressable key={account.providerAccountId} accessibilityRole="checkbox" accessibilityLabel={translateUi("Select account {value1}, {value2}, ending {value3}", {value1: String(account.name), value2: String(account.currency), value3: String(account.mask??'unavailable')})} accessibilityState={{checked,disabled}} disabled={disabled} onPress={()=>setSelected(ids=>checked?ids.filter(id=>id!==account.providerAccountId):[...ids,account.providerAccountId])} style={[styles.choice,{borderColor:palette(dark).inputBorder,backgroundColor:checked?palette(dark).selected:undefined}]}><Copy dark={dark}>{account.name} · {account.kind} · {account.currency} · {account.mask?`••${account.mask}`:translateUi("mask unavailable")} · {checked?translateUi("Selected"):translateUi("Select")}</Copy></Pressable>;})}<Action dark={dark} label={translateUi("Confirm selected accounts")} disabled={disabled||!selected.length} onPress={()=>onSelect(selected)}/><Action dark={dark} label={translateUi("Cancel pending connection")} disabled={disabled} onPress={onCancel}/></>;
}

function AccountModals({dark,state,account,disconnect,disabled,onCloseAccount,onConfirmDisconnect,onCloseDisconnect}:{dark:boolean;state:LoadState<AccountsData>;account:Account|null;disconnect:Connection|null;disabled:boolean;onCloseAccount():void;onConfirmDisconnect():void;onCloseDisconnect():void}){
  const {t:translateUi,language}=useMobileLanguage();
  return <>{account&&state.phase!=='locked'?<DetailModal dark={dark} title={translateUi("Account detail")} onClose={onCloseAccount} dismissOutside compactClose closeLabel={translateUi("Close account detail")}><Copy dark={dark} heading>{account.name}</Copy>{account.institution?<Copy dark={dark}>{account.institution}</Copy>:null}<Copy dark={dark}>{translateUi("Currency:")} {account.currency}</Copy><Copy dark={dark}>{translateUi("Kind:")} {account.kind} {translateUi("· Subtype:")} {account.subtype??'unavailable'}</Copy><Copy dark={dark}>{translateUi("Mask:")} {account.mask?`••${account.mask}`:'unavailable'}</Copy><Copy dark={dark}>{translateUi("Provider account:")} {account.providerAccountId}</Copy></DetailModal>:null}{disconnect&&state.phase!=='locked'?<DetailModal dark={dark} title={translateUi("Confirm disconnect")} onClose={onCloseDisconnect}><Copy dark={dark}>{translateUi("Disconnect")} {disconnect.institution??translateUi("this bank")}{translateUi("? The provider connection will be removed. Cleanup may remain pending.")}</Copy><Copy dark={dark}>{accountCopy(language,'retained')}</Copy><Action dark={dark} variant="danger" label={translateUi("Confirm disconnect")} disabled={disabled} onPress={onConfirmDisconnect}/><Action dark={dark} label={translateUi("Keep connection")} onPress={onCloseDisconnect}/></DetailModal>:null}</>;
}

function AccountPagination({dark,data,state,onLoadMore}:{dark:boolean;data:AccountsData;state:LoadState<AccountsData>;onLoadMore():void}){
  const {t:translateUi}=useMobileLanguage();

  return data.page.nextCursor?<Action dark={dark} label={translateUi("Load more accounts")} disabled={state.phase==='loading'} onPress={onLoadMore}/>:null;
}

function ConnectionFlow({dark,link,disabled,selected,setSelected,onSelect,onCancel,onConnect}:{dark:boolean;link:LinkSnapshot|undefined;disabled:boolean;selected:string[];setSelected:React.Dispatch<React.SetStateAction<string[]>>;onSelect(ids:string[]):void;onCancel():void;onConnect(reconnect:string|null):void}){
  const {t:translateUi}=useMobileLanguage();

  if(link?.state==='pending'&&link)return <PendingAccountChooser dark={dark} link={link} disabled={disabled} selected={selected} setSelected={setSelected} onSelect={onSelect} onCancel={onCancel}/>;
  return <Action dark={dark} label={translateUi("Start bank connection")} disabled={disabled||link?.state==='loading'||link?.state==='linking'} onPress={()=>onConnect(null)}/>;
}

function AccountsDataSection({lunchFlowActions,dark,state,data,link,disabled,lunchFlowDisabled,selected,setSelected,onLoadMore,onConnect,onSelect,onCancel,onSync,onDisconnect,onDisconnectActivate,onOpenAccount,onAccountActivate,onLunchFlowSelection,onLunchFlowSync}:{lunchFlowActions:LunchFlowActions;dark:boolean;state:LoadState<AccountsData>;data:AccountsData;link:LinkSnapshot|undefined;disabled:boolean;lunchFlowDisabled:boolean;selected:string[];setSelected:React.Dispatch<React.SetStateAction<string[]>>;onLoadMore():void;onConnect(reconnect:string|null):void;onSelect(ids:string[]):void;onCancel():void;onSync():void;onDisconnect(connection:Connection):void;onDisconnectActivate:FocusRecorder;onOpenAccount(account:Account):void;onAccountActivate:FocusRecorder;onLunchFlowSelection(selections:LunchFlowSelection[]):void;onLunchFlowSync():void}){
  const {t:translateUi}=useMobileLanguage();

  const connectionDisabled=disabled||link?.state==='pending'||link?.state==='loading'||link?.state==='linking';
  return <>
    <AccountCards dark={dark} data={data} onSelect={onOpenAccount} onActivate={onAccountActivate}/>
    <AccountPagination dark={dark} data={data} state={state} onLoadMore={onLoadMore}/>
    <Copy dark={dark} heading>{translateUi("Bank connections")}</Copy>
    <ConnectionCards dark={dark} data={data} disabled={connectionDisabled} onConnect={onConnect} onDisconnect={onDisconnect} onActivate={onDisconnectActivate}/>
    <Action dark={dark} label={translateUi("Request bank sync")} disabled={connectionDisabled} onPress={onSync}/>
    <Copy dark={dark}>{translateUi("Sync requests can queue. Last sync updates after the bank reports success.")}</Copy>
    <ConnectionFlow dark={dark} link={link} disabled={disabled} selected={selected} setSelected={setSelected} onSelect={onSelect} onCancel={onCancel} onConnect={onConnect}/>
    <LunchFlowSection dark={dark} value={data.lunchFlow} connection={data.lunchFlowConnection} actions={lunchFlowActions} disabled={lunchFlowDisabled} onSave={onLunchFlowSelection} onSync={onLunchFlowSync}/>
  </>;
}

function AccountsBody({lunchFlowActions,dark,state,data,link,disabled,lunchFlowDisabled,selected,setSelected,message,onRetry,onCancelConnect,onLoadMore,onConnect,onSelect,onCancel,onSync,onDisconnect,onDisconnectActivate,onOpenAccount,onAccountActivate,onLunchFlowSelection,onLunchFlowSync}:{lunchFlowActions:LunchFlowActions;dark:boolean;state:LoadState<AccountsData>;data:AccountsData|null;link:LinkSnapshot|undefined;disabled:boolean;lunchFlowDisabled:boolean;selected:string[];setSelected:React.Dispatch<React.SetStateAction<string[]>>;message:string;onRetry():void;onCancelConnect():void;onLoadMore():void;onConnect(reconnect:string|null):void;onSelect(ids:string[]):void;onCancel():void;onSync():void;onDisconnect(connection:Connection):void;onDisconnectActivate:FocusRecorder;onOpenAccount(account:Account):void;onAccountActivate:FocusRecorder;onLunchFlowSelection(selections:LunchFlowSelection[]):void;onLunchFlowSync():void}){
  const {t:translateUi}=useMobileLanguage();

  const canCancel=link?.state==='linking'&&!!link.canCancel;
  return <><Status dark={dark} state={state} onRetry={onRetry} label={translateUi("bank status")} showReadyRefresh={false}/>{message?<View accessibilityLiveRegion="polite"><Copy dark={dark}>{systemMessage(translateUi,message)}</Copy></View>:null}{canCancel?<View><Copy dark={dark}>{translateUi("Authorization has not opened yet. You can safely cancel this handoff.")}</Copy><Action dark={dark} label={translateUi("Cancel bank authorization")} disabled={state.phase!=='ready'} onPress={onCancelConnect}/></View>:null}{data?<AccountsDataSection lunchFlowActions={lunchFlowActions} dark={dark} state={state} data={data} link={link} disabled={disabled} lunchFlowDisabled={lunchFlowDisabled} selected={selected} setSelected={setSelected} onLoadMore={onLoadMore} onConnect={onConnect} onSelect={onSelect} onCancel={onCancel} onSync={onSync} onDisconnect={onDisconnect} onDisconnectActivate={onDisconnectActivate} onOpenAccount={onOpenAccount} onAccountActivate={onAccountActivate} onLunchFlowSelection={onLunchFlowSelection} onLunchFlowSync={onLunchFlowSync}/>:null}</>;
}

function useAccountInteractions(state:LoadState<AccountsData>,onDisconnect:(id:string)=>void){
  const [selected,setSelected]=useState<string[]>([]),[account,setAccount]=useState<Account|null>(null),[disconnect,setDisconnect]=useState<Connection|null>(null);
  const pendingConnectionId=state.data?.link?.pendingConnectionId;
  useEffect(()=>{setSelected([]);},[pendingConnectionId]);
  useEffect(()=>{if(state.phase==='locked'){setAccount(null);setDisconnect(null);setSelected([]);}},[state.phase]);
  const currentAccount=state.data?.page.accounts.find(item=>item.providerAccountId===account?.providerAccountId)??null;
  const currentConnection=state.data?.connections.find(item=>item.connectionId===disconnect?.connectionId)??null;
  const confirmDisconnect=()=>{if(currentConnection){onDisconnect(currentConnection.connectionId);setDisconnect(null);}};
  return {selected,setSelected,account:currentAccount,setAccount,disconnect:currentConnection,setDisconnect,confirmDisconnect};
}

type AccountsProps=Base&{lunchFlowMessage?:string|null;onLunchFlowAuthorize?():void;onLunchFlowCancel?():void;onLunchFlowDisconnect?(binding:LunchFlowBinding):void;state:LoadState<AccountsData>;lunchFlowBusy?:boolean;onConnect(reconnect:string|null):void;onCancelConnect():void;onSelect(ids:string[]):void;onCancel():void;onSync():void;onDisconnect(id:string):void;onLunchFlowSelection?(selections:LunchFlowSelection[]):void;onLunchFlowSync?():void};

function accountLunchFlowOptions({lunchFlowMessage=null,onLunchFlowAuthorize=()=>{},onLunchFlowCancel=()=>{},onLunchFlowDisconnect=()=>{},lunchFlowBusy=false,onLunchFlowSelection=()=>{},onLunchFlowSync=()=>{}}:AccountsProps){
  return {
    actions:{message:lunchFlowMessage,authorize:onLunchFlowAuthorize,cancel:onLunchFlowCancel,disconnect:onLunchFlowDisconnect},
    busy:lunchFlowBusy,onSelection:onLunchFlowSelection,onSync:onLunchFlowSync,
  };
}

export function AccountsView(props:AccountsProps) {
  const {dark,state,mutation,onRetry,onLoadMore,onConnect,onCancelConnect,onSelect,onCancel,onSync,onDisconnect}=props;
  const lunchFlow=accountLunchFlowOptions(props);
  const data=state.data,link=data?.link;
  const {selected,setSelected,account,setAccount,disconnect,setDisconnect,confirmDisconnect}=useAccountInteractions(state,onDisconnect);
  const {remember:rememberAccount}=useAccessibilityReturnFocus(!!account&&state.phase!=='locked');
  const {remember:rememberDisconnect}=useAccessibilityReturnFocus(!!disconnect&&state.phase!=='locked');
  const disabled=state.phase!=='ready'||mutation.blocked||mutation.status==='revision_conflict'||link?.state==='reconciliation_required';
  const lunchFlowDisabled=disabled||lunchFlow.busy;
  const message=linkMessage(link);
  return <View style={styles.section}>
    <AccountsBody lunchFlowActions={lunchFlow.actions} dark={dark} state={state} data={data} link={link} disabled={disabled} lunchFlowDisabled={lunchFlowDisabled} selected={selected} setSelected={setSelected} message={message} onRetry={onRetry} onCancelConnect={onCancelConnect} onLoadMore={onLoadMore} onConnect={onConnect} onSelect={onSelect} onCancel={onCancel} onSync={onSync} onDisconnect={connection=>setDisconnect(connection)} onDisconnectActivate={rememberDisconnect} onOpenAccount={setAccount} onAccountActivate={rememberAccount} onLunchFlowSelection={lunchFlow.onSelection} onLunchFlowSync={lunchFlow.onSync}/>
    <MutationStatus dark={dark} mutation={mutation}/>
    <AccountModals dark={dark} state={state} account={account} disconnect={disconnect} disabled={disabled} onCloseAccount={()=>setAccount(null)} onConfirmDisconnect={confirmDisconnect} onCloseDisconnect={()=>setDisconnect(null)}/>
  </View>;
}
