import {parseReceipt,type ReceiptSuggestion} from './receipt';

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

type Review={suggestion:ReceiptSuggestion;amountConflict:boolean;deletionRequested?:boolean|null};
export function receiptReview(result:Review) {
  const {suggestion,amountConflict,deletionRequested=null}=result;
  if(typeof amountConflict!=='boolean' || !validSuggestion(suggestion))throw new Error('Invalid receipt result');
  if(deletionRequested!==null && typeof deletionRequested!=='boolean')throw new Error('Invalid deletion status');
  return {suggestion:amountConflict?{...suggestion,amount:null}:suggestion,amountConflict,deletionRequested};
}
