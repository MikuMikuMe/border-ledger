import {getCurrencyMeta,parseMoneyMinor} from '../src/domain/currencies';
import {cleanText,itemKey,itemKinds,itemUnits,kindAndGroup,maxReceiptItems,oneOf,type FoodGroup,type ItemKind,type ItemUnit,type NameSource} from '../shared/receipt-items';
import {decimalText,thousandths} from './receipt-lines';

type Body=Record<string,unknown>;
export type ItemInput={printed:string;key:string;name:string;kind:ItemKind;foodGroup:FoodGroup|null;quantity:number|null;unit:ItemUnit|null;amount:string|null;nameSource:NameSource;sure:boolean};
export type ReceiptInput={requestId:string;replaces:string|null;shop:string;currency:string|null;items:ItemInput[]};

function check(valid:unknown,message:string):asserts valid {
  if(!valid)throw new RangeError(message);
}
const isRecord=(value:unknown):value is Body=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isText=(value:unknown,pattern:RegExp):value is string=>typeof value==='string'&&pattern.test(value);
export function bodyRecord(value:unknown,message='Invalid receipt'):Body {
  check(isRecord(value),message);
  return value;
}
export function requestIdOf(value:unknown) {
  check(isText(value,/^[A-Za-z0-9_-]{16,128}$/),'Invalid request ID.');
  return value;
}
export function paymentIdOf(value:unknown) {
  check(isText(value,/^[^]{1,160}$/),'Invalid transaction ID.');
  return value;
}
const usableQuantity=(value:unknown):value is number=>typeof value==='number'&&value>0&&value<=100000;
const azureUnits:Record<string,ItemUnit>={kilogram:'kg',kilograms:'kg',pound:'lb',pounds:'lb',ounce:'oz',ounces:'oz',gram:'g',grams:'g',litre:'l',liter:'l',litres:'l',liters:'l',millilitre:'ml',milliliter:'ml',millilitres:'ml',milliliters:'ml',each:'each',ea:'each',pc:'each'};
function quantityOf({quantity=null,unit}:Body) {
  if(quantity===null)return {quantity,unit:null};
  check(usableQuantity(quantity),'Invalid item quantity.');
  const mapped=oneOf(itemUnits,unit)??(typeof unit==='string'&&Object.hasOwn(azureUnits,unit.toLowerCase())?azureUnits[unit.toLowerCase()]:null);
  // An unknown unit word stays unknown; never guess "each" for a weighed line.
  return {quantity,unit:mapped};
}
function amountOf({amount=null}:Body) {
  if(amount===null)return null;
  check(isText(amount,/^-?\d{1,7}(?:\.\d{1,3})?$/),'Invalid item amount.');
  return amount;
}
// What the ledger or the AI knows about a name is decided here again. Only the person's own words are taken from the app.
function nameOf({name,nameSource,sure}:Body,printed:string):Pick<ItemInput,'name'|'nameSource'|'sure'> {
  const typed=nameSource==='person'?cleanText(name,160):'';
  if(typed)return {name:typed,nameSource:'person',sure:true};
  return {name:printed,nameSource:'printed',sure:nameSource==='printed'&&sure===true};
}
function itemInput(value:unknown):ItemInput {
  const item=bodyRecord(value,'Invalid receipt item.'),printed=cleanText(item.printed,160);
  check(printed,'Invalid receipt item.');
  return {printed,key:itemKey(printed),...nameOf(item,printed),...kindAndGroup(item.kind,item.foodGroup),...quantityOf(item),amount:amountOf(item)};
}
function currencyOf({currency=null}:Body) {
  if(currency===null)return null;
  check(typeof currency==='string'&&getCurrencyMeta(currency),'Unknown currency.');
  return currency as string;
}
function itemsOf({items}:Body,replaces:string|null) {
  check(Array.isArray(items)&&items.length<=maxReceiptItems,'Invalid receipt items.');
  // An empty receipt only makes sense to take one away.
  check((items as unknown[]).length||replaces,'Invalid receipt items.');
  return (items as unknown[]).map(itemInput);
}
export function receiptInput(body:Body):ReceiptInput {
  const {replaces:old=null}=body,replaces=old===null?null:requestIdOf(old);
  return {requestId:requestIdOf(body.requestId),replaces,shop:cleanText(body.shop,160),currency:currencyOf(body),items:itemsOf(body,replaces)};
}
/** What a correction does not say stays as it was. */
export function correctedKind(value:Body,item:Pick<ItemInput,'kind'|'foodGroup'>) {
  const {kind=item.kind,foodGroup=item.foodGroup}=value;
  check(oneOf(itemKinds,kind),'Invalid product kind.');
  return kindAndGroup(kind,foodGroup);
}
/** An amount that this currency cannot have, such as 1.50 yen, is left out instead of guessed. */
export function minorAmount(amount:string|null,currency:string):number|null {
  const digits=getCurrencyMeta(currency)?.minorUnitDigits??2,value=amount===null?null:thousandths(amount,currency);
  if(value===null||value%(10**(3-digits)))return null;
  return parseMoneyMinor(decimalText(value,digits),currency);
}
