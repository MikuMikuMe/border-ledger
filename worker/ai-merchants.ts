import type {MerchantHighlights,MerchantTotal} from '../shared/merchant-patterns';
import {merchantKey,resolveMerchantName} from './merchant-aliases';

type MerchantEntry = {merchant:string;currency:string;category:string;kind:string;amountMinor:number};
const diningCategories=new Set(['dining','dining out','eating out','restaurant','restaurants','fast food','cafes','cafés','coffee shops']);
const purchaseKinds=new Set(['expense','refund']);

function addMerchantPayment(total:MerchantTotal,entry:MerchantEntry,merchant:string) {
  const refund=entry.kind==='refund';
  const amountMinor=total.amountMinor+Math.abs(entry.amountMinor)*(refund?-1:1);
  if(!Number.isSafeInteger(amountMinor))throw new RangeError('Analysis amount exceeds safe range');
  return {merchant:total.payments>0?total.merchant:merchant,amountMinor,payments:total.payments+Number(!refund)};
}

function merchantTotals(entries:readonly MerchantEntry[],aliases:ReadonlyMap<string,string>) {
  const currencies=new Map<string,Map<string,MerchantTotal>>();
  for(const entry of entries) {
    if(!purchaseKinds.has(entry.kind))continue;
    const merchant=resolveMerchantName(entry.merchant,aliases);
    if(!merchant)continue;
    const key=merchantKey(merchant);
    const merchants=currencies.get(entry.currency)??new Map<string,MerchantTotal>();
    const total=merchants.get(key)??{merchant,amountMinor:0,payments:0};
    merchants.set(key,addMerchantPayment(total,entry,merchant));
    currencies.set(entry.currency,merchants);
  }
  return currencies;
}

function byFrequency(group:MerchantTotal[]) {
  return [...group].sort((a,b)=>b.payments-a.payments || b.amountMinor-a.amountMinor || a.merchant.localeCompare(b.merchant))[0];
}

function purchases(group:Map<string,MerchantTotal>|undefined) {
  return [...(group?.values()??[])].filter(total=>total.payments>0);
}

export function summarizeMerchants(entries:readonly MerchantEntry[],aliases:ReadonlyMap<string,string>=new Map()):MerchantHighlights[] {
  const totals=merchantTotals(entries,aliases);
  const dining=merchantTotals(entries.filter(row=>diningCategories.has(row.category.trim().toLowerCase())),aliases);
  const result:MerchantHighlights[]=[];
  for(const currency of [...totals.keys()].sort()) {
    const group=purchases(totals.get(currency));
    const mostFrequent=byFrequency(group);
    if(!mostFrequent)continue;
    const topSpending=group.filter(row=>row.amountMinor>0)
      .sort((a,b)=>b.amountMinor-a.amountMinor || a.merchant.localeCompare(b.merchant)).slice(0,3);
    result.push({currency,topSpending,mostFrequent,frequentDining:byFrequency(purchases(dining.get(currency)))??null});
  }
  return result;
}
