import {decimalAmount} from '../src/components/budget-display';

const plain=new Set(['total','delta','planned','remaining']);

type Units={own:string|null;reporting:string|null};
function readableField(key:string,item:unknown,{own,reporting}:Units):[string,unknown]{
  const name=key.replace(/Minor(?:Units)?$/,'');
  const unit=key.startsWith('converted')?reporting:own;
  const amount=name!==key||plain.has(key);
  return amount&&unit&&typeof item==='number'?[name,decimalAmount(item,unit)]:[key,readableAmounts(item,own,reporting)];
}

// A model repeats cents as whole money. Every amount leaves as the decimal a person would write.
export function readableAmounts(value:unknown,currency:string|null=null,reporting=currency):unknown{
  if(Array.isArray(value))return value.map(item=>readableAmounts(item,currency,reporting));
  if(!value||typeof value!=='object')return value;
  const own='currency' in value&&typeof value.currency==='string'?value.currency:currency;
  return Object.fromEntries(Object.entries(value).map(([key,item])=>readableField(key,item,{own,reporting})));
}
export const amountRule='Amounts are exact decimals in their stated currency. Repeat them as written, with the currency.';

const space='[ \u00a0\u202f]';
const amounts=new RegExp(`((?:\\b[A-Z]{3}|[$€£¥])${space}?)?(\\d{1,3}(?:${space}\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d[\\d.,]*\\d|\\d)(${space}?(?:[A-Z]{3}\\b|[$€£¥元円]))?`,'g');
// “1,234.56”, “1.234,56” and “1 234,56” are the same amount.
function plainNumber(value:string){
  const [,whole,cents='']=/^(.*?)(?:[.,](\d{1,2}))?$/.exec(value)!;
  return whole.replace(/\D/g,'').replace(/^0+(?=\d)/,'')+(cents&&cents!=='00'?'.'+cents:'');
}
// An amount counts as known when it was sent, or is the sum or difference of two that were sent.
export function unknownAmounts(answer:string,prompt:string){
  const said=[...answer.matchAll(amounts)].flatMap(([,before,number,after])=>{
    const value=plainNumber(number);
    return before||after||/[.,]\d\d$/.test(number)||Number(value)>=1000&&!/^20\d\d$/.test(value)?[value]:[];
  });
  if(!said.length)return [];
  const sent=[...new Set([...prompt.matchAll(/"-?\d+(?:\.\d+)?"/g)].map(match=>Math.round(Math.abs(Number(match[0].slice(1,-1)))*100)))];
  const near=new Set(sent);
  for(const a of sent)for(const b of sent){near.add(a+b);near.add(Math.abs(a-b));}
  return [...new Set(said)].filter(value=>!near.has(Math.round(Number(value)*100)));
}
