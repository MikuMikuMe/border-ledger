import {parseReceipt,type ReceiptSuggestion} from './receipt';
import type {ReceiptReading} from '../../shared/receipt-items';
import {cleanText,itemKinds,oneOf,foodGroups,type ReadItem} from '../../shared/receipt-items';

export function localReceipt(text:string) {
  const suggestion=parseReceipt(text);
  if(![suggestion.merchant,suggestion.date,suggestion.amount].some(Boolean))throw new Error('No receipt details');
  return suggestion;
}

function validDay(day:string|null) {
  if(day===null)return true;
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const date=new Date(day+'T00:00:00Z');
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===day;
}

function validField(value:string|null,limit:number) {
  return value===null || (typeof value==='string' && !!value.trim() && value.length<=limit);
}

function validSuggestion({merchant,amount,date,currency,category}:ReceiptSuggestion) {
  return validField(merchant,160) && validDay(date) && validField(category??null,160)
    && [null,'CAD','USD'].includes(currency)
    && (amount===null || (typeof amount==='string' && /^\d{1,7}\.\d{2}$/.test(amount)));
}

type Review={suggestion:ReceiptSuggestion;amountConflict:boolean;deletionRequested?:boolean|null;receipt?:unknown};
function checkReviewed(result:Review) {
  const needsConfirmation=typeof result.amountConflict!=='boolean';
  if(needsConfirmation||!validSuggestion(result.suggestion))throw new Error('Invalid receipt result');
  const deletion=result.deletionRequested??null;
  if(deletion!==null&&typeof deletion!=='boolean')throw new Error('Invalid deletion status');
  return deletion;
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
function itemRecord(value:unknown):ItemRecord|null {
  return value&&typeof value==='object'&&!Array.isArray(value)?value as ItemRecord:null;
}
function itemAmount(item:ItemRecord):string|null {
  return typeof item.amount==='string'&&/^-?\d{1,7}(?:\.\d{1,3})?$/.test(item.amount)?item.amount:null;
}
function itemQuantity(item:ItemRecord):number|null {
  return typeof item.quantity==='number'&&item.quantity>0&&item.quantity<=100000?item.quantity:null;
}
function itemKindGroup(item:ItemRecord) {
  const kind=oneOf(itemKinds,item.kind)??'other';
  const group=kind==='food'||kind==='drink'?oneOf(foodGroups,item.foodGroup):null;
  return {kind,foodGroup:group};
}
function itemSource(item:ItemRecord):ReadItem['nameSource'] {
  return item.nameSource==='known'||item.nameSource==='ai'||item.nameSource==='search'||item.nameSource==='person'?item.nameSource:'printed';
}
function validItem(value:unknown):ReadItem|null {
  const item=itemRecord(value);
  if(!item)return null;
  const printed=cleanText(item.printed,160),name=cleanText(item.name,160);
  if(!printed||!name)return null;
  const quantity=itemQuantity(item);
  const unit=quantity===null?null:oneOf(['each','kg','g','lb','oz','l','ml'] as const,item.unit);
  return {printed,name,...itemKindGroup(item),quantity,unit,amount:itemAmount(item),nameSource:itemSource(item),sure:item.sure===true};
}
function readingText(value:unknown,pattern:RegExp):string|null {
  return typeof value==='string'&&pattern.test(value)?value:null;
}
function validReading(value:unknown):ReceiptReading|null {
  const reading=value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
  if(!reading)return null;
  if(!Array.isArray(reading.items))return null;
  const items=reading.items.map(validItem).filter((item):item is ReadItem=>item!==null).slice(0,120);
  const shopText=typeof reading.shop==='string'?reading.shop.trim():'';
  return {
    shop:shopText?shopText.slice(0,160):null,
    currency:readingText(reading.currency,/^[A-Z]{3}$/),
    total:readingText(reading.total,/^\d{1,7}(?:\.\d{1,3})?$/),
    items,incomplete:reading.incomplete===true,
  };
}
