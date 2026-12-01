import {formatMoney} from '../src/domain/format';

export type MerchantTotal = {merchant:string; amountMinor:number; payments:number};
export type MerchantPatterns = 'local'|'share';
export type MerchantHighlights = {
  currency:string;
  topSpending:MerchantTotal[];
  mostFrequent:MerchantTotal;
  frequentDining:MerchantTotal|null;
};

const payCount=(count:number)=>count===1?'1 payment':count+' payments';

function sameMerchantTotal(left:MerchantTotal,right:MerchantTotal) {
  return left.merchant.normalize('NFKC').toLowerCase()===right.merchant.normalize('NFKC').toLowerCase()
    && left.amountMinor===right.amountMinor && left.payments===right.payments;
}

export function merchantHighlightRows(group:MerchantHighlights) {
  const rows=group.topSpending.map(total=>({total,labels:[] as string[],ranked:true}));
  const addHighlight=(total:MerchantTotal,label:string)=>{
    const row=rows.find(item=>sameMerchantTotal(item.total,total));
    if(row)row.labels.push(label);
    else rows.push({total,labels:[label],ranked:false});
  };
  addHighlight(group.mostFrequent,'Most payments');
  if(group.frequentDining)addHighlight(group.frequentDining,'Most dining payments');
  return rows.map(({total,labels,ranked})=>{
    const money=formatMoney(total.amountMinor,group.currency,{currencyDisplay:'narrowSymbol'});
    const payments=payCount(total.payments);
    return {label:labels.length>1?'Most paid overall and in dining':labels.join(''),name:total.merchant,value:ranked?money:payments,context:ranked?payments:money};
  });
}
