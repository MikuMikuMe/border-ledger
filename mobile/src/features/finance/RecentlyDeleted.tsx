import React,{useEffect,useMemo,useReducer,useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {formatMoney,Resource} from './model';
import type {FinanceController} from './FinanceController';

type Deleted={id:string;merchant:string;date:string;amountMinor:number;currency:string;accountName:string;deletedAt:string;revision:number};
function validDeleted(value:unknown):value is Deleted {
 if(!value||typeof value!=='object')return false;
 if(Array.isArray(value))return false;
 const row=value as Record<string,unknown>;
 if(!['id','merchant','date','currency','accountName','deletedAt'].every(key=>typeof row[key]==='string'))return false;
 return Number.isSafeInteger(row.amountMinor)&&Number.isSafeInteger(row.revision)&&(row.revision as number)>=0;
}

async function readDeletedTransactions():Promise<Deleted[]> {
 const {items}=JSON.parse(await NativeLedger.readDeletedTransactions());
 if(!Array.isArray(items)||!items.every(validDeleted))throw new Error('Invalid deleted transactions response.');
 return items;
}
type Props={dark:boolean;controller:FinanceController;operationId:()=>string};
export function RecentlyDeleted({dark,controller,operationId}:Props) {
 const [panel,setPanel]=useState<'options'|'deleted'|null>(null);
 const trigger=useRef<React.ComponentRef<typeof View>>(null);
 const {remember}=useAccessibilityReturnFocus(panel!==null);
 const p=palette(dark);
 return <>
  <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel="More options" accessibilityState={{expanded:panel!==null}} onPress={()=>{remember(trigger);setPanel('options');}} android_ripple={{color:p.ripple}} style={styles.trigger}>
   <Text style={[styles.dots,{color:p.accent}]}>⋮</Text>
  </Pressable>
  {panel&&<DetailModal dark={dark} title={panel==='options'?'Activity options':'Recently deleted'} onClose={()=>setPanel(null)} dismissOutside compactClose>
   {panel==='options'
    ? <Action dark={dark} label="Recently deleted" onPress={()=>setPanel('deleted')}/>
    : <DeletedTransactionList dark={dark} controller={controller} operationId={operationId}/>}
  </DetailModal>}
 </>;
}

function DeletedTransactionList({dark,controller,operationId}:Props) {
 const [,render]=useReducer(count=>count+1,0);
 const list=useMemo(()=>new Resource<Deleted[]>(render),[]);
 useEffect(()=>{
  void list.load(readDeletedTransactions,false);
  return ()=>list.dispose();
 },[list]);
 const load=()=>list.load(readDeletedTransactions,false);
 const restore=async(item:Deleted)=>{
  const id=operationId(),body={transactionId:item.id,requestId:id,expectedRevision:item.revision};
  await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'restore',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
  if(controller.mutation.current().status==='completed')await Promise.all([controller.reload(),load()]);
 };
 const {phase,data:items,message}=list.current();
 const mutation=controller.mutation.current();
 const error=phase==='error'?'Could not load deleted transactions.':message;
 const loading=phase==='loading';
 return <View style={styles.list}>
  <Copy dark={dark}>Transactions can be restored for 365 days.</Copy>
  <View accessibilityLiveRegion="polite">
   {error?<Copy dark={dark} error>{error}</Copy>:null}
   {loading?<Copy dark={dark}>Loading deleted transactions…</Copy>:null}
   {items?.length===0?<Copy dark={dark}>No recently deleted transactions.</Copy>:null}
  </View>
  {items?.map(item=>{
   const amount=formatMoney(String(item.amountMinor),item.currency,'code');
   return <View key={item.id} style={styles.row}>
    <Copy dark={dark}>{item.merchant} · {item.date} · {item.accountName} · {amount} · Deleted {item.deletedAt.slice(0,10)}</Copy>
    <Action dark={dark} label={`Restore ${item.merchant}, ${item.date}, ${item.accountName}, ${amount}`} text="Restore" disabled={mutation.blocked} onPress={()=>{void restore(item);}}/>
   </View>;
  })}
  <MutationStatus dark={dark} mutation={mutation}/>
  <Action dark={dark} label="Refresh deleted transactions" disabled={loading||mutation.status==='saving'} onPress={()=>{void load();}}/>
 </View>;
}

const styles=StyleSheet.create({
 trigger:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:8},
 dots:{fontSize:24,lineHeight:30},
 list:{gap:12},
 row:{gap:6},
});
