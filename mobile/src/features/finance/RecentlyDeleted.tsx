import React,{useEffect,useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeSession from '../../native/specs/NativeSession';
import {Action,Copy,DetailModal,MutationStatus} from './FinanceViews';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {formatMoney} from './model';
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
 const [items,setItems]=useState<Deleted[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const load=async()=>{
  setLoading(true);
  setError('');
  try {
   setItems(await readDeletedTransactions());
  } catch {
   setError('Could not load deleted transactions.');
  } finally {
   setLoading(false);
  }
 };
 useEffect(()=>{void load();},[]);
 const restore=async(item:Deleted)=>{
  const id=operationId(),body={transactionId:item.id,requestId:id,expectedRevision:item.revision};
  await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'restore',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
  if(controller.mutation.current().status==='completed')await Promise.all([controller.reload(),load()]);
 };
 const mutation=controller.mutation.current();
 const canRestore=!mutation.blocked&&!loading&&!error;
 const isEmpty=!loading&&!error&&items.length===0;
 return <View style={styles.list}>
  <Copy dark={dark}>Transactions can be restored for 365 days.</Copy>
  <View accessibilityLiveRegion="polite">
   {error?<Copy dark={dark} error>{error}</Copy>:null}
   {loading?<Copy dark={dark}>Loading deleted transactions…</Copy>:null}
   {isEmpty?<Copy dark={dark}>No recently deleted transactions.</Copy>:null}
  </View>
  {items.map(item=>{
   const amount=formatMoney(String(item.amountMinor),item.currency,'code');
   return <View key={item.id} style={styles.row}>
    <Copy dark={dark}>{item.merchant} · {item.date} · {item.accountName} · {amount} · Deleted {item.deletedAt.slice(0,10)}</Copy>
    <Action dark={dark} label={`Restore ${item.merchant}, ${item.date}, ${item.accountName}, ${amount}`} text="Restore" disabled={!canRestore} onPress={()=>{void restore(item);}}/>
   </View>;
  })}
  <MutationStatus dark={dark} mutation={mutation}/>
  <Action dark={dark} label="Refresh deleted transactions" disabled={loading} onPress={()=>{void load();}}/>
 </View>;
}

const styles=StyleSheet.create({
 trigger:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:8},
 dots:{fontSize:24,lineHeight:30},
 list:{gap:12},
 row:{gap:6},
});
