import {cleanText,itemKey,itemUnits,kindAndGroup,maxReceiptItems,oneOf,type ItemUnit,type ReadItem} from '../shared/receipt-items';
import {getCurrencyMeta} from '../src/domain/currencies';

/** One printed line, from any reader. Nothing in it is trusted yet. */
export type RawLine={type?:unknown;text?:unknown;quantity?:unknown;unit?:unknown;each?:unknown;eachUnit?:unknown;amount?:unknown;kind?:unknown;group?:unknown;clear?:unknown;detail?:unknown;currency?:unknown};
type LineType='item'|'discount'|'void'|'total'|'ignored';
// Amounts are whole thousandths, so 0.545 kg at 4.39 is exact before it is rounded.
type Line={item:Omit<ReadItem,'amount'>;thousandths:number|null};
const largest=9_999_999_990;

// "1,234.50", "2,39", "¥1,580", "2.00-" and "(2.00)" are all printed somewhere.
export function thousandths(value:unknown,currency?:string):number|null {
  if(typeof value!=='string'&&typeof value!=='number')return null;
  const text=String(value).normalize('NFKC').replace(/[\s'’]|CAD|USD|CNY|JPY|RMB|CA|US|[$¥€£円元]/gi,'').replace(/[−–]/g,'-');
  const negative=/^-|-$|^\(.*\)$/.test(text);
  const match=/^(\d{1,9})(?:[.,](\d{1,3}))?$/.exec(plainDigits(text.replace(/[-()]/g,''),currency));
  if(!match)return null;
  const amount=Number(match[1])*1000+Number((match[2]??'').padEnd(3,'0'));
  if(amount>largest)return null;
  return negative?-amount:amount;
}
// A 3-decimal currency can print its third decimal after a comma ("1,234" in KWD is 1.234).
// A 2-decimal currency reads "1,234" as a thousand. Both keep a trailing .dd or ,dd as decimals.
function plainDigits(text:string,currency?:string) {
  const threeDecimal=currency!==undefined&&getCurrencyMeta(currency)?.minorUnitDigits===3;
  if(threeDecimal&&/^\d+[.,]\d{3}$/.test(text))return text.replace(',','.');
  if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,3})?$/.test(text))return text.replaceAll(',','');
  return /^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(text)?text.replaceAll('.',''):text;
}
export function decimalText(amount:number,digits:number) {
  const step=10**(3-digits),units=Math.round(Math.abs(amount)/step),text=String(units).padStart(digits+1,'0');
  const sign=amount<0&&units>0?'-':'';
  return sign+(digits?text.slice(0,-digits)+'.'+text.slice(-digits):text);
}
function decimalsOf(value:unknown,currency?:string) {
  const amount=thousandths(value,currency);
  if(amount===null)return 0;
  if(amount%10)return 3;
  return amount%1000||/[.,]\d\d\D*$/.test(String(value))?2:0;
}
/** Yen have no cents. One price with cents says the whole receipt has them. */
export const receiptDigits=(amounts:readonly unknown[],currency?:string)=>Math.max(0,...amounts.map(value=>decimalsOf(value,currency)));
export function currencyDigits(currency:unknown):number {
  return typeof currency==='string'?(getCurrencyMeta(currency)?.minorUnitDigits??0):0;
}

// A brand can start with such a word, as in "Tip Top bread" or "Total 0% yogurt". Only a line without other words counts.
const alone=(words:string)=>new RegExp('^(?:'+words+')[^\\p{L}]*(?:(?:[a-z]|点|點|件|円|元)[^\\p{L}]*)?$','iu');
const total=alone('sub ?-?total|(?:grand |net )?total|balance(?: due)?|amount (?:due|paid)|sous-?total|solde|montant|小計|小计|合計|合计|総計|總計|总计|應付|应付|實付|实付');
const notBought=alone('(?:sales )?tax|gst|hst|pst|qst|tps|tvq|tvh|tva|vat|tip|gratuity|service(?: charge)?|pourboire|frais de service|change|cash|visa|master ?card|debit|credit|interac|amex|points?|rewards?|loyalty|(?:bottle )?deposit|crv|eco ?fee|consigne|écofrais|消費税|内税|外税|税額|税额|税|サービス料|お預り|お預かり|お釣り?|ポイント|小费|小費|服务费|服務費|找零|找續|现金|現金|积分|積分|押金');
const discount=/\b(?:discount|coupon|savings?|saved|promo(?:tion)?|rebate|markdown|rabais|escompte|remise|économies?)\b|値引|割引|折扣|优惠|優惠|減價|减价|满减|滿減/iu;
const cancelled=/^\W*(?:void(?:ed)?|cancell?ed|annul(?:é|ée|ation)?)\b|取消|取り消し|作废|作廢|訂正/iu;
const types:Record<string,LineType>={item:'item',discount:'discount',void:'void',total:'total'};

const worded:[LineType,RegExp][]=[['total',total],['void',cancelled],['ignored',notBought]];
function wordsType(text:string,takesOff:boolean):LineType|null {
  const [type]=worded.find(([,words])=>words.test(text))??[null];
  return type??(takesOff&&discount.test(text)?'discount':null);
}
function lineType({type,amount}:RawLine,text:string,currency?:string):LineType {
  const takesOff=(thousandths(amount,currency)??0)<0,printed=wordsType(text,takesOff);
  if(printed)return printed;
  // A negative amount is never a bought item, whatever type the reader gave it.
  if(takesOff)return 'discount';
  if(typeof type==='string')return Object.hasOwn(types,type)?types[type]:'ignored';
  return 'item';
}

const unitNames:Record<string,ItemUnit>={ea:'each',pc:'each',pcs:'each',x:'each',lbs:'lb',kgs:'kg',gr:'g',litre:'l',liter:'l',
  kilogram:'kg',kilograms:'kg',pound:'lb',pounds:'lb',ounce:'oz',ounces:'oz',gram:'g',grams:'g',litres:'l',liters:'l',millilitre:'ml',milliliter:'ml',millilitres:'ml',milliliters:'ml',each:'each'};
function unitOf(value:unknown):ItemUnit|null {
  const text=cleanText(value,20).toLowerCase().replace(/[.\-_ ]/g,'');
  if(!text)return null;
  return oneOf(itemUnits,text)??(Object.hasOwn(unitNames,text)?unitNames[text]:null);
}
type Measure={quantity:number;unit:ItemUnit|null;each:number|null;eachUnit:ItemUnit|null;pack?:number};
// Not "6 x 355 ml", which is a size.
const measured=/(\d{1,5}(?:[.,]\d{1,3})?)\s*(?:(kg|lbs?)\s*(?:@|[x×*]|à)|(g|oz|ea)\s*@|@|[x×*]|à)\s*[$¥€£]?\s*(\d{1,6}(?:[.,]\d{1,2})?)(?![\d.,]*\d|\s*(?:ml|cl|l|g|oz)\b)\s*[$¥€£円]?(?:\s*\/\s*(kg|lb|g|oz|ea|each|un|lbs?|kgs)\b)?/iu;
// The suffix after a slash is the price unit and beats the quantity unit: "250 g @ 12.99/kg"
// is priced per kilogram, so the quantity converts to kilograms before it is multiplied.
/** "0.545 kg @ 4.39/kg" and "2 @ 3.99", when they are printed with the item. */
export function printedMeasure(value:unknown):Measure|null {
  const match=typeof value==='string'?measured.exec(value.normalize('NFKC')):null;
  const quantity=match&&Number(match[1].replace(',','.'));
  if(!quantity)return null;
  const unit=unitOf(match[2]??match[3]);
  const suffix=match[5]?unitOf(match[5]):null;
  const each=thousandths(match[4]);
  // The suffix after a slash names the price unit. A count with no unit anywhere is
  // priced per piece and stored as such ("2 @ 3.99" is two pieces).
  const priceUnit=suffix??unit;
  return {quantity,unit:unit??priceUnit??'each',each,eachUnit:priceUnit??'each'};
}
export function measureSummary(measure:Measure|null):{quantity:number;unit:ItemUnit|null;each:number|null}|null {
  return measure?{quantity:measure.quantity,unit:measure.unit,each:measure.each}:null;
}
function measureOf(line:RawLine):Measure|null {
  const quantity=Number(line.quantity);
  if(!(quantity>0&&quantity<=10000))return printedMeasure(line.detail)??printedMeasure(line.text);
  const eachRaw=line.each;
  const rawUnit=typeof line.unit==='string'?line.unit.trim():'';
  // No unit at all is a count of pieces. A printed but unknown unit stays unknown:
  // null, never a guessed "each". The count case is the only one that becomes "each".
  const unit=rawUnit?unitOf(line.unit):'each';
  const eachUnit=unitOf(line.eachUnit)??unit;
  return {quantity:Math.round(quantity*1000)/1000,unit,each:thousandths(eachRaw),eachUnit};
}
// The weight changes each time, so it is no part of the words that are remembered.
// A pack count ("4 x 110 g") is part of the product: the count stays, the size is dropped.
const packMeasure=/(\d{1,4})\s*[x×*]\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(g|kg|oz|lb|ml|l)\b/iu;
function wordsOnly(value:unknown) {
  const text=cleanText(value,160);
  const pack=packMeasure.exec(text);
  if(pack&&/@/.test(text)) {
    const rest=text.replace(/\s*\d{1,4}\s*[x×*]\s*\d{1,5}(?:[.,]\d{1,3})?\s*(?:g|kg|oz|lb|ml|l)\b[^\d]*/iu,' ').replace(measured,' ').replace(/\s+/g,' ').trim();
    const words=(/\p{L}{2}|\p{Script=Han}/u.test(rest)?rest:text.replace(measured,' ').replace(/\s+/g,' ').trim());
    return (words+' '+pack[1]+' x').replace(/\s+/g,' ').trim();
  }
  const rest=text.replace(measured,' ').replace(/\s+/g,' ').trim();
  return /\p{L}{2}|\p{Script=Han}/u.test(rest)?rest:text;
}
// Convert a quantity into the unit the "each" price is per. Null when the price unit is unknown
// or the two units cannot be compared; the amount is then left out rather than guessed.
const massToGrams:Partial<Record<ItemUnit,number>>={g:1,kg:1000,oz:28.349523125,lb:453.59237};
const volumeToMl:Partial<Record<ItemUnit,number>>={ml:1,l:1000};
function convertedQuantity(quantity:number,from:ItemUnit,to:ItemUnit):number|null {
  if(from===to)return quantity;
  if(from==='each'||to==='each')return null;
  const massFrom=massToGrams[from],massTo=massToGrams[to];
  if(massFrom!==undefined&&massTo!==undefined)return quantity*massFrom/massTo;
  const volFrom=volumeToMl[from],volTo=volumeToMl[to];
  if(volFrom!==undefined&&volTo!==undefined)return quantity*volFrom/volTo;
  return null;
}
function computedWorth(measure:Measure,digits:number):number|null {
  if(measure.each===null)return null;
  const step=10**(3-digits);
  if(measure.unit===null||measure.eachUnit===null)return null;
  const qtyInPriceUnit=convertedQuantity(measure.quantity,measure.unit,measure.eachUnit);
  if(qtyInPriceUnit===null)return null;
  return Math.round(qtyInPriceUnit*measure.each/step)*step;
}
function paid(amount:number|null,measure:Measure|null,digits:number) {
  if(!measure||measure.each===null)return amount;
  // A printed line total is never replaced. Compute only when nothing is printed for the line.
  if(amount!==null)return amount;
  return computedWorth(measure,digits);
}
function boughtLine(line:RawLine,text:string,currency?:string,digits=2):Line {
  const measure=measureOf(line),clear=line.clear===true;
  return {item:{printed:text,name:text,...kindAndGroup(line.kind,line.group),quantity:measure?.quantity??null,unit:measure?.unit??null,
    nameSource:'printed',sure:clear},thousandths:paid(thousandths(line.amount,currency),measure,digits)};
}

function takeOff(last:Line|undefined,amount:number|null) {
  if(!last?.thousandths)return;
  const left=last.thousandths-Math.abs(amount??0);
  if(left>=0)last.thousandths=left;
}
// A void names the item it cancels. Prefer the longest whole-word match, so VOID PINEAPPLE
// cancels PINEAPPLE and not the APPLE inside it. An unreadable amount still cancels by name.
// When the void names something that is not on the receipt, nothing is removed.
function voidMatchScore(voidText:string,printed:string):number {
  const voidKey=itemKey(voidText),key=itemKey(printed);
  if(!key)return 0;
  if(voidKey===key)return 1000+key.length;
  const word=new RegExp('(^|[^a-z0-9])'+key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'([^a-z0-9]|$)');
  if(word.test(voidKey))return 500+key.length;
  if(voidKey.includes(key))return key.length;
  return 0;
}
function removeVoided(lines:Line[],text:string,amount:number|null) {
  const target=amount===null?null:Math.abs(amount);
  let best:Line|undefined,bestScore=0;
  for(const line of lines) {
    if(target!==null&&line.thousandths!==target)continue;
    const score=voidMatchScore(text,line.item.printed);
    if(score>bestScore){bestScore=score;best=line;}
  }
  if(bestScore>0&&best)lines.splice(lines.lastIndexOf(best),1);
}
function receiptDigitCount(raw:readonly RawLine[],currency?:string):number {
  const printed=receiptDigits(raw.flatMap(line=>[line.amount,(measureOf(line)?.each??0)%1000?0.01:0]),currency);
  // A known 3-decimal currency keeps three digits even when every amount is whole.
  // A known 2-decimal currency keeps the printed choice (whole amounts stay whole).
  return currency&&getCurrencyMeta(currency)?.minorUnitDigits===3?Math.max(3,printed):printed;
}
function lineHandlers(lines:Line[],state:{last:Line|undefined},currency:string|undefined,digits:number):Record<LineType,(line:RawLine,text:string)=>void> {
  return {
    item:(line,text)=>{state.last=boughtLine(line,text,currency,digits);lines.push(state.last);},
    discount:line=>takeOff(state.last,thousandths(line.amount,currency)),
    void:(line,text)=>{removeVoided(lines,text,thousandths(line.amount,currency));state.last=undefined;},
    total:()=>{state.last=undefined;},
    ignored:()=>{},
  };
}
/** Only what was bought is left. A discount lowers its own item, a cancelled line removes it, and tax, tips, deposits and points are not items. */
export function boughtLines(raw:readonly RawLine[],currency?:string):{items:ReadItem[];digits:number;more:boolean} {
  const digits=receiptDigitCount(raw,currency);
  const lines:Line[]=[],state={last:undefined as Line|undefined};
  const add=lineHandlers(lines,state,currency,digits);
  for(const line of raw) {
    const text=wordsOnly(line.text);
    if(text)add[lineType(line,text,currency)](line,text);
  }
  const items=lines.slice(0,maxReceiptItems).map(({item,thousandths:amount})=>({...item,amount:amount===null?null:decimalText(amount,digits)}));
  return {items,digits,more:lines.length>maxReceiptItems};
}
