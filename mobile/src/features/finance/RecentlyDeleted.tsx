import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useMemo,useReducer,useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {dayLabel,Resource,reloading,signedAmount,usable} from './model';
import type {FinanceController} from './FinanceController';
import {useRetireSavedPayment} from './ManualConfirmation';

import type {Operation} from './contracts';

type Theme={dark:boolean};
function completedRestore(result:Operation|null|undefined,id:string){
 return result?.operationId===id && result.kind==='manual_restore' && result.status==='completed';
}

type Deleted={id:string;merchant:string;date:string;amountMinor:number;currency:string;accountName:string;deletedAt:string;revision:number};
function recordOf(value:unknown):Record<string,unknown>|null {
 if(!value||typeof value!=='object')return null;
 if(Array.isArray(value))return null;
 return value as Record<string,unknown>;
}
function validDeleted(value:unknown):value is Deleted {
 const row=recordOf(value);
 if(!row)return false;
 if(!['id','merchant','date','currency','accountName','deletedAt'].every(key=>typeof row[key]==='string'))return false;
 return Number.isSafeInteger(row.amountMinor)&&Number.isSafeInteger(row.revision)&&(row.revision as number)>=0;
}

async function readDeletedTransactions():Promise<Deleted[]> {
 const {items}=JSON.parse(await NativeLedger.readDeletedTransactions());
 if(!Array.isArray(items)||!items.every(validDeleted))throw new Error('Invalid deleted transactions response.');
 return items;
}
type Props={dark:boolean;controller:FinanceController;operationId:()=>string;onRestored?():void};
export function RecentlyDeleted({dark,controller,operationId,onRestored}:Props) {
  const {t:translateUi}=useMobileLanguage();

 const [panel,setPanel]=useState<'options'|'deleted'|null>(null);
 const trigger=useRef<React.ComponentRef<typeof View>>(null);
 const {remember}=useAccessibilityReturnFocus(panel!==null);
 const p=palette(dark);
 return <>
  <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={translateUi("More options")} accessibilityState={{expanded:panel!==null}} onPress={()=>{remember(trigger);setPanel('options');}} android_ripple={{color:p.ripple,borderless:true,radius:24}} style={styles.trigger}>
   <Text style={[styles.dots,{color:p.accent}]}>⋮</Text>
  </Pressable>
  {panel&&<DetailModal dark={dark} title={panel==='options'?translateUi("Activity options"):translateUi("Recently deleted")} onClose={()=>setPanel(null)} dismissOutside compactClose>
   {panel==='options'
    ? <><Action dark={dark} label={translateUi("Refresh")} onPress={()=>{setPanel(null);void controller.reload();}}/><Action dark={dark} label={translateUi("Recently deleted")} onPress={()=>setPanel('deleted')}/></>
    : <DeletedTransactionList dark={dark} controller={controller} operationId={operationId} onRestored={onRestored}/>}
  </DetailModal>}
 </>;
}

function DeletedRow({dark,item,blocked,onRestore}:Theme&{item:Deleted;blocked:boolean;onRestore(item:Deleted):void}) {
 const {t:translateUi,language}=useMobileLanguage();
 const amount=signedAmount(String(item.amountMinor),item.currency,language);
 const restoreLabel=translateUi("Restore {value1}, {value2}, {value3}, {value4}", {value1: String(item.merchant), value2: dayLabel(item.date,language), value3: String(item.accountName), value4: String(amount)});
 return <View style={styles.row}>
  <Copy dark={dark}>{item.merchant} · {dayLabel(item.date,language)} · {item.accountName} · {amount} {translateUi("· Deleted")} {dayLabel(item.deletedAt,language)}</Copy>
  <Action dark={dark} label={restoreLabel} text={translateUi("Restore")} disabled={blocked} onPress={()=>onRestore(item)}/>
 </View>;
}

function RecoveryFeedback({dark,error,loading,empty}:{dark:boolean;error?:string|null;loading:boolean;empty:boolean}) {
 const {t:translateUi}=useMobileLanguage();
 return <View accessibilityLiveRegion="polite">
  {error?<Copy dark={dark} error>{error}</Copy>:null}
  {loading?<Copy dark={dark}>{translateUi("Loading deleted transactions…")}</Copy>:null}
  {empty?<Copy dark={dark}>{translateUi("No recently deleted transactions.")}</Copy>:null}
 </View>;
}

function DeletedTransactionList({dark,controller,operationId,onRestored}:Props) {
  const {t:translateUi}=useMobileLanguage();

 const retireSavedPayment=useRetireSavedPayment();
 const [,render]=useReducer(count=>count+1,0);
 const list=useMemo(()=>new Resource<Deleted[]>(render),[]);
 useEffect(()=>{
  void list.load(readDeletedTransactions,false);
  return ()=>list.dispose();
 },[list]);
 // A reload keeps the rows already on screen; only a first load has nothing to show.
 const load=()=>list.load(readDeletedTransactions);
 const restore=async(item:Deleted)=>{
  const id=operationId(),body={transactionId:item.id,requestId:id,expectedRevision:item.revision};
  const result=await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'restore',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
  if(!completedRestore(result,id))return;
  retireSavedPayment(item.id);
  await Promise.all([controller.reload(),load()]);
  onRestored?.();
 };
 const state=list.current(),{phase,data:items,message}=state;
 const mutation=controller.mutation.current();
 // A failed reload keeps the rows; its message shows above them without moving them.
 const error=phase==='error'?'Could not load deleted transactions.':message;
 const loading=phase==='loading'&&!reloading(state);
 return <View style={styles.list}>
  <Copy dark={dark}>{translateUi("Transactions can be restored for 365 days.")}</Copy>
  <RecoveryFeedback dark={dark} error={error} loading={loading} empty={items?.length===0}/>
  {items?.map(item=><DeletedRow key={item.id} dark={dark} item={item} blocked={mutation.blocked} onRestore={restore}/>)}


  {mutation.status!=='completed'&&<MutationStatus dark={dark} mutation={mutation}/>}
  <Action dark={dark} label={translateUi("Refresh deleted transactions")} disabled={!usable(state)||mutation.status==='saving'} onPress={()=>{void load();}}/>
 </View>;
}

const styles=StyleSheet.create({
 trigger:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:8},
 dots:{fontSize:24,lineHeight:30},
 list:{gap:12},
 row:{gap:6},
});
