import {Alert} from 'react-native';
import type {useMobileLanguage} from '../i18n/mobile-language';
import NativeLedger from '../native/specs/NativeLedger';
import NativeSession from '../native/specs/NativeSession';
import type {FinanceController as FinanceControllerInstance} from '../features/finance/FinanceController';
import type {Transaction} from '../features/finance/contracts';
import type {CategoryCleanup} from '../features/finance/CategoryPicker';

let operationSequence=0;
export const operationId=()=>`mobile_${Date.now().toString(36)}_${(++operationSequence).toString(36)}_${Math.random().toString(36).slice(2,14)}`;

export async function refreshCategoryActivity(controller:FinanceControllerInstance,cleanup:CategoryCleanup):Promise<boolean> {
 const filters=controller.activityFilters;
 if(filters.category===cleanup.from)await controller.filterActivity({...filters,category:cleanup.to});else await controller.loadActivity(false,true);
 return controller.activity.current().phase==='ready';
}

export async function refreshCategoryCleanedTransaction(controller:FinanceControllerInstance,transaction:Transaction,cleanup:CategoryCleanup):Promise<Transaction|null> {
 if(!await refreshCategoryActivity(controller,cleanup))return null;
 return controller.activity.current().data?.items.find(row=>row.id===transaction.id)??await controller.refreshTransaction(transaction.id);
}

export function confirmTransactionDeletion(translateUi:ReturnType<typeof useMobileLanguage>['t'],transaction:Transaction|null,controller:FinanceControllerInstance,onDone:()=>void) {
  if(!transaction || transaction.editRevision==null)return;
  Alert.alert(translateUi('Delete transaction?'), translateUi('It will be removed from your totals. You can restore it for 365 days.'),[
    {text:translateUi('Cancel'),style:'cancel'},
    {text:translateUi('Delete'),style:'destructive',onPress:()=>{void (async()=>{
      const id=operationId(),body={transactionId:transaction.id,requestId:id,expectedRevision:transaction.editRevision};
      await controller.mutation.submit(id,()=>NativeLedger.startManualWrite(id,'delete',JSON.stringify(body)),key=>NativeSession.queryOperation({operationId:key}));
      if(controller.mutation.current().status==='completed'){onDone();await controller.reload();}
    })();}},
  ]);
}

