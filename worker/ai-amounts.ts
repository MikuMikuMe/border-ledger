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
// An amount as somebody wrote it.
type Written=string;
const digits=(text:Written)=>text.replace(/\D/g,'').replace(/^0+(?=\d)/,'');
// “1,234.56”, “1.234,56” and “1 234,56” are the same amount. “1,234,567” and “1.234.567” have no decimals.
const thousands=/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/;
function plainNumber(value:Written){
  if(!/[.,]\d{1,3}$/.test(value)||thousands.test(value))return digits(value);
  const last=Math.max(value.lastIndexOf('.'),value.lastIndexOf(',')),tail=value.slice(last+1);
  const cents=tail.replace(/0+$/,'');
  return digits(value.slice(0,last))+(cents?'.'+cents:'');
}
const year=/^(?:19|20)\d\d$/;
// Words that say a number counts things, not money.
const countable=/^(?:days?|weeks?|months?|years?|times?|hours?|minutes?|seconds?|items?|things?|purchases?|payments?|transactions?|bills?|coffees?|cups?|people|persons?|children|kids?|adults?|jours?|semaines?|mois|ans|ann[ée]es?|heures?|minutes?|secondes?|articles?|achats?|paiements?|transactions?|ca[ff]és?|tasses?|personnes?|enfants?|adultes?|fois|factures?|d[ií]as?|semanas?|mes(?:es)?|a[ñn]os?|veces|horas?|minutos?|segundos?|art[íi]culos?|compras?|pagos?|transaccion(?:e?s)?|transacci[oó]n(?:es)?|facturas?|caf[eé]s?|tazas?|personas?|ni[ñn]os?|adultos?|小時|小时|分鐘|分钟|星期|個月|个月|週間|ヶ月|ヵ月|ケ月|カ月|か月|個|次|天|年|月|張|张|份|台|件|人|日|週|周|杯|本|回|時間|分|秒|枚|瓶|条|條|碗|冊|册|岁|歳|歲|页|頁|个)(?=$|[^\p{L}])/iu;
// A counter may be followed by the counted thing, as in 个面包, 3 张票, 3 台电脑 or 3 時間前にコーヒーを買った.
const attachedCount=/^(?:个|個|次|份|杯|本|回|件|瓶|条|條|碗|冊|册|页|頁|張|张|枚|台|天|年|日(?:間|间|前|後|后|目|ぶり|おき|以内)|週|周|星期|月|個月|个月|時間|週間|ヶ月|ヵ月|ケ月|カ月|か月|小時|小时|(?:分|秒)(?:鐘|钟|間|间|前|後|后|ぶり|おき|以内)|歲|岁|歳|人|名|位)/u;
// Currency names that start with a counter letter (台币, 人民币, 日圆): never a count.
const currencyWord=/^(?:台币|台幣|台元|人民币|人民幣|人民元|日币|日幣|人币|人幣|日元|日圆|日圓|円|元|块|塊|刀|币|幣)/u;
// Nouns that start with a counter letter (日本, 本人, 月給, 年収, 月底, 台北): never a count.
const counterNoun=/^(?:日本|本人|月給|月给|年収|年收|月薪|年度|年底|年薪|月內|月内|月底|名古屋|台北|台股|台風|台风|人數|人数|日記|日记)/u;
function countLabel(word:string){
  const scripts=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
  if(scripts.test(word)){
    if(currencyWord.test(word)||counterNoun.test(word))return false;
    return attachedCount.test(word)||countable.test(word);
  }
  return countable.test(word);
}
const followingText=/^[ \u00a0\u202f]*([\p{L}\p{M}]+)/u;
function followingWord(text:string,match:RegExpMatchArray){
  const at=match.index??0;
  return text.slice(at+match[0].length).match(followingText)?.[1]??'';
}
type Found={value:Written;small:Written;money:boolean;labelled:boolean};
type WrittenNumber={before:string|undefined;number:Written;after:string|undefined};
function readsMoney({before,number,after}:WrittenNumber,value:Written){
  return Boolean(before||after)||/[.,]\d{2,3}$/.test(number)||Number(value)>=1000&&!year.test(value);
}
function numberLabel(text:string,match:RegExpMatchArray,value:Written){
  const at=match.index??0,tagged=text.slice(Math.max(0,at-2),at).includes('#');
  const following=followingWord(text,match);
  return {tagged,labelled:tagged||year.test(value)||countLabel(following)};
}
function oneNumber(text:string,match:RegExpMatchArray):Found{
  const [,before,number,after]=match;
  const value=plainNumber(number);
  // “1.234” is 1234 to some people. In a currency with three decimals it is a little more than 1. Either may be meant.
  const small=/^\d{1,3}[.,]\d{3}$/.test(number)?number.replace(',','.'):value;
  const {tagged,labelled}=numberLabel(text,match,value);
  const money=!tagged&&readsMoney({before,number,after},value);
  return {value,small,money,labelled};
}
function numbers(text:string):Found[]{
  return [...text.matchAll(amounts)].map(match=>oneNumber(text,match));
}
const thousandths=(value:Written)=>Math.round(Math.abs(Number(value))*1000);
// An amount counts as known when it was sent or typed, or is the sum or difference of two such amounts.
// A typed number that may be a count, such as "3 days", only counts as itself.
export function unknownAmounts(answer:string,prompt:string,typed=''){
  const amountsIn=(text:string)=>numbers(text).filter(({money})=>money);
  const said=amountsIn(answer);
  if(!said.length)return [];
  const given=[...prompt.matchAll(/"-?\d+(?:\.\d+)?"/g)].map(match=>match[0].slice(1,-1));
  const sent=[...new Set([...given,...amountsIn(typed).map(({value})=>value)].map(thousandths))];
  // A bare typed number may still be the amount the person meant. A year, a shop number or a count is not.
  const near=new Set([...sent,...numbers(typed).filter(({labelled})=>!labelled).map(({value})=>thousandths(value))]);
  for(const a of sent)for(const b of sent){near.add(a+b);near.add(Math.abs(a-b));}
  return [...new Set(said.filter(({value,small})=>!near.has(thousandths(value))&&!near.has(thousandths(small))).map(({value})=>value))];
}
