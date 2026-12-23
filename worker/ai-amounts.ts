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
const amounts=new RegExp(`((?:\\b[A-Z]{3}|[$€£¥])${space}?)?(\\d{1,3}(?:${space}\\d{3})+(?:[.,]\\d{1,3})?(?!\\d)|\\d[\\d.,]*\\d|\\d)(${space}?(?:[A-Z]{3}\\b|[$€£¥元円]))?`,'g');
const digits=(text:string)=>text.replace(/\D/g,'').replace(/^0+(?=\d)/,'');
// “1,234,567” and “1.234.567” are thousands groups, not one and a bit.
function groupedThousands(value:string){
  const separators=value.match(/[.,]/g);
  if(!separators)return false;
  const parts=value.split(/[.,]/);
  return separators.every(item=>item===separators[0])&&/^\d{1,3}$/.test(parts[0])&&parts.slice(1).every(part=>/^\d{3}$/.test(part))
    &&(separators.length>1||separators[0]===',');
}
// “1,234.56”, “1.234,56” and “1 234,56” are the same amount; some currencies have three decimals.
function plainNumber(value:string){
  const whole=digits(value),last=Math.max(value.lastIndexOf('.'),value.lastIndexOf(',')),tail=value.slice(last+1);
  if(last<0||tail.length>3||tail.length===0)return whole;
  if(tail.length===3&&groupedThousands(value))return whole;
  const cents=tail.replace(/0+$/,'');
  return digits(value.slice(0,last))+(cents?'.'+cents:'');
}
function numbers(text:string){
  return [...text.matchAll(amounts)].map(([,before,number,after])=>{
    const value=plainNumber(number);
    return {value,money:Boolean(before||after)||/[.,]\d{2,3}$/.test(number)||Number(value)>=1000&&!/^20\d\d$/.test(value)};
  });
}
const thousandths=(value:string)=>Math.round(Math.abs(Number(value))*1000);
// An amount counts as known when it was sent or typed, or is the sum or difference of two such amounts.
// A typed number that may be a count, such as "3 days", only counts as itself.
export function unknownAmounts(answer:string,prompt:string,typed=''){
  const amountsIn=(text:string)=>numbers(text).filter(({money})=>money).map(({value})=>value);
  const said=amountsIn(answer);
  if(!said.length)return [];
  const given=[...prompt.matchAll(/"-?\d+(?:\.\d+)?"/g)].map(match=>match[0].slice(1,-1));
  const sent=[...new Set([...given,...amountsIn(typed)].map(thousandths))];
  const near=new Set([...sent,...numbers(typed).map(({value})=>thousandths(value))]);
  for(const a of sent)for(const b of sent){near.add(a+b);near.add(Math.abs(a-b));}
  return [...new Set(said)].filter(value=>!near.has(thousandths(value)));
}
