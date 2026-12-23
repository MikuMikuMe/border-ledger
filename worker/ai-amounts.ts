import {decimalAmount} from '../src/components/budget-display';

const plain=new Set(['total','delta','planned','remaining']);

// A model repeats cents as whole money. Every amount leaves as the decimal a person would write.
export function readableAmounts(value:unknown,currency:string|null=null,reporting=currency):unknown{
  if(Array.isArray(value))return value.map(item=>readableAmounts(item,currency,reporting));
  if(!value||typeof value!=='object')return value;
  const own='currency' in value&&typeof value.currency==='string'?value.currency:currency;
  return Object.fromEntries(Object.entries(value).map(([key,item])=>{
    const name=key.replace(/Minor(?:Units)?$/,'');
    const unit=key.startsWith('converted')?reporting:own;
    const amount=name!==key||plain.has(key);
    return amount&&unit&&typeof item==='number'?[name,decimalAmount(item,unit)]:[key,readableAmounts(item,own,reporting)];
  }));
}
export const amountRule='Amounts are exact decimals in their stated currency. Repeat them as written, with the currency.';
