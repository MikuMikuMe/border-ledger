import {parseReceipt,type ReceiptSuggestion} from './receipt';
import type {ReceiptReading} from '../../shared/receipt-items';
import {cleanText,itemKinds,oneOf,foodGroups,type ReadItem} from '../../shared/receipt-items';

export function localReceipt(text:string) {
  const suggestion=parseReceipt(text);
  if(![suggestion.merchant,suggestion.date,suggestion.amount].some(Boolean))throw new Error('No receipt details');
  return suggestion;
}

function dayIsReal(day:string){
  const date=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(date.valueOf()))return false;
  return date.toISOString().slice(0,10)===day;
}
function validDay(day:string|null) {
  if(day===null)return true;
  if(typeof day!=='string')return false;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  return dayIsReal(day);
}
function validField(value:string|null,limit:number) {
  if(value===null)return true;
  if(typeof value!=='string')return false;
  if(!value.trim())return false;
  return value.length<=limit;
}
function validCurrency(currency:ReceiptSuggestion['currency']){ return currency===null||currency==='CAD'||currency==='USD'; }
function validAmount(amount:ReceiptSuggestion['amount']){
  if(amount===null)return true;
  return typeof amount==='string'&&/^\d{1,7}\.\d{2}$/.test(amount);
}
function validSuggestion({merchant,amount,date,currency,category}:ReceiptSuggestion) {
  if(!validField(merchant,160))return false;
  if(!validDay(date))return false;
  if(!validField(category??null,160))return false;
  if(!validCurrency(currency))return false;
  return validAmount(amount);
}

function deletionValue(result:Review){
  const deletion=result.deletionRequested??null;
  if(deletion!==null&&typeof deletion!=='boolean')throw new Error('Invalid deletion status');
  return deletion;
}
function suggestionIsValid(result:Review){
  return typeof result.amountConflict==='boolean'&&validSuggestion(result.suggestion);
}
type Review={suggestion:ReceiptSuggestion;amountConflict:boolean;deletionRequested?:boolean|null;receipt?:unknown};
function checkReviewed(result:Review) {
  if(!suggestionIsValid(result))throw new Error('Invalid receipt result');
  return deletionValue(result);
}
function reviewedSuggestion(result:Review,reading:ReceiptReading|null) {
  const deletionRequested=checkReviewed(result);
  const {suggestion,amountConflict}=result;
  return {suggestion:amountConflict?{...suggestion,amount:null}:suggestion,amountConflict,deletionRequested,...reading?{receipt:reading}:{}};
}
export function receiptReview(result:Review) {
  return reviewedSuggestion(result,validReading(result.receipt));
}
type ItemRecord=Record<string,unknown>;
function isRecord(value:unknown):value is ItemRecord{
  return Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
}
function itemRecord(value:unknown):ItemRecord|null {
  return isRecord(value)?value:null;
}
function amountPatternText(value:unknown):string|null {
  return typeof value==='string'&&/^-?\d{1,7}(?:\.\d{1,3})?$/.test(value)?value:null;
}
function itemAmount(item:ItemRecord):string|null { return amountPatternText(item.amount); }
function numberInRange(value:unknown,min:number,max:number):number|null {
  return typeof value==='number'&&value>=min&&value<=max?value:null;
}
function itemQuantity(item:ItemRecord):number|null {
  const quantity=numberInRange(item.quantity,0.000001,100000);
  return quantity!==null&&quantity>0?quantity:null;
}
function itemKindGroup(item:ItemRecord) {
  const kind=oneOf(itemKinds,item.kind)??'other';
  if(kind!=='food'&&kind!=='drink')return {kind,foodGroup:null};
  return {kind,foodGroup:oneOf(foodGroups,item.foodGroup)};
}
const nameSources:ReadonlySet<string>=new Set(['known','ai','search','person']);
function itemSource(item:ItemRecord):ReadItem['nameSource'] {
  return nameSources.has(String(item.nameSource))?item.nameSource as ReadItem['nameSource']:'printed';
}
function itemUnit(quantity:number|null,item:ItemRecord){
  if(quantity===null)return null;
  return oneOf(['each','kg','g','lb','oz','l','ml'] as const,item.unit);
}
function validItem(value:unknown):ReadItem|null {
  const item=itemRecord(value);
  if(!item)return null;
  const printed=cleanText(item.printed,160),name=cleanText(item.name,160);
  if(!printed||!name)return null;
  const quantity=itemQuantity(item);
  return {printed,name,...itemKindGroup(item),quantity,unit:itemUnit(quantity,item),amount:itemAmount(item),nameSource:itemSource(item),sure:item.sure===true};
}
function readingText(value:unknown,pattern:RegExp):string|null {
  return typeof value==='string'&&pattern.test(value)?value:null;
}
function readingItems(value:unknown):ReadItem[]|null {
  if(!Array.isArray(value))return null;
  return value.map(validItem).filter((item):item is ReadItem=>item!==null).slice(0,120);
}
function shopLabel(value:unknown):string|null {
  const text=typeof value==='string'?value.trim():'';
  return text?text.slice(0,160):null;
}
function validReading(value:unknown):ReceiptReading|null {
  const reading=isRecord(value)?value:null;
  if(!reading)return null;
  const items=readingItems(reading.items);
  if(!items)return null;
  return {
    shop:shopLabel(reading.shop),
    currency:readingText(reading.currency,/^[A-Z]{3}$/),
    total:readingText(reading.total,/^\d{1,7}(?:\.\d{1,3})?$/),
    items,incomplete:reading.incomplete===true,
  };
}
