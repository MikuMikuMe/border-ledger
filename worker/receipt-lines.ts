import {cleanText,itemKey,itemUnits,kindAndGroup,maxReceiptItems,oneOf,type ItemUnit,type ReadItem} from '../shared/receipt-items';
import {getCurrencyMeta} from '../src/domain/currencies';

/** One printed line, from any reader. Nothing in it is trusted yet. */
export type RawLine={type?:unknown;text?:unknown;quantity?:unknown;unit?:unknown;each?:unknown;eachUnit?:unknown;amount?:unknown;kind?:unknown;group?:unknown;clear?:unknown;detail?:unknown;currency?:unknown};
type LineType='item'|'discount'|'void'|'total'|'ignored';
// Amounts are whole thousandths, so 0.545 kg at 4.39 is exact before it is rounded.
type Line={item:Omit<ReadItem,'amount'>;thousandths:number|null};
const largest=9_999_999_990;

type AmountText={text:string};
type NegativeAmount={negative:boolean};
function isAmountValue(value:unknown):value is string|number{
  return typeof value==='string'||typeof value==='number';
}
function cleanedAmountText(value:string|number):AmountText{
  return {text:String(value).normalize('NFKC').replace(/[\s'’]|CAD|USD|CNY|JPY|RMB|CA|US|[$¥€£円元]/gi,'').replace(/[−–]/g,'-')};
}
function negativeAmount(entry:AmountText):NegativeAmount{
  return {negative:/^-|-$|^\(.*\)$/.test(entry.text)};
}
function amountDigits(entry:AmountText,currency?:string){
  return plainDigits(entry.text.replace(/[-()]/g,''),currency);
}
function amountPattern(entry:AmountText){
  return /^(\d{1,9})(?:[.,](\d{1,3}))?$/;
}
function amountMatch(entry:AmountText,currency?:string){
  return amountPattern(entry).exec(amountDigits(entry,currency));
}
function thousandthsForMatch(match:RegExpExecArray){
  return Number(match[1])*1000+Number((match[2]??'').padEnd(3,'0'));
}
function signedThousandths(amount:number,negative:NegativeAmount){
  return negative.negative?-amount:amount;
}
// "1,234.50", "2,39", "¥1,580", "2.00-" and "(2.00)" are all printed somewhere.
export function thousandths(value:unknown,currency?:string):number|null {
  if(!isAmountValue(value))return null;
  const entry=cleanedAmountText(value);
  const match=amountMatch(entry,currency);
  if(!match)return null;
  const amount=thousandthsForMatch(match);
  return amount>largest?null:signedThousandths(amount,negativeAmount(entry));
}
type DigitText={text:string};
type DecimalAmount={amount:number|null;value:unknown;currency?:string};
type DecimalDigits={digits:number};
type DecimalFormat={amount:number;digits:number};
type CurrencyCode={currency:unknown};
function isThreeDecimalCurrency(currency?:string){
  return currency!==undefined&&getCurrencyMeta(currency)?.minorUnitDigits===3;
}
function isCommaDecimalText(entry:DigitText){
  return /^\d+[.,]\d{3}$/.test(entry.text);
}
function commaDecimalText(entry:DigitText){
  return entry.text.replace(',','.');
}
function isCommaThousandsText(entry:DigitText){
  return /^\d{1,3}(?:,\d{3})+(?:\.\d{1,3})?$/.test(entry.text);
}
function commaThousandsText(entry:DigitText){
  return entry.text.replaceAll(',','');
}
function isDotThousandsCommaDecimalText(entry:DigitText){
  return /^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(entry.text);
}
function dotThousandsText(entry:DigitText){
  return entry.text.replaceAll('.','');
}
// A 3-decimal currency can print its third decimal after a comma ("1,234" in KWD is 1.234).
// A 2-decimal currency reads "1,234" as a thousand. Both keep a trailing .dd or ,dd as decimals.
function plainDigits(text:string,currency?:string) {
  const entry:DigitText={text};
  if(isThreeDecimalCurrency(currency)&&isCommaDecimalText(entry))return commaDecimalText(entry);
  if(isCommaThousandsText(entry))return commaThousandsText(entry);
  return isDotThousandsCommaDecimalText(entry)?dotThousandsText(entry):text;
}
function stepForDigits(entry:DecimalDigits){return 10**(3-entry.digits);}
function roundedUnits(entry:DecimalFormat){return Math.round(Math.abs(entry.amount)/stepForDigits(entry));}
function paddedUnits(entry:DecimalFormat){
  return {units:roundedUnits(entry),text:String(roundedUnits(entry)).padStart(entry.digits+1,'0')};
}
function decimalSign(entry:DecimalFormat,units:number){
  return entry.amount<0&&units>0?'-':'';
}
function decimalBody(entry:DecimalFormat,text:string){
  return entry.digits?text.slice(0,-entry.digits)+'.'+text.slice(-entry.digits):text;
}
function decimalTextFrom(entry:DecimalFormat){
  const units=roundedUnits(entry);
  const text=String(units).padStart(entry.digits+1,'0');
  return decimalSign(entry,units)+decimalBody({amount:entry.amount,digits:entry.digits},text);
}
export function decimalText(amount:number,digits:number) {
  return decimalTextFrom({amount,digits});
}
function decimalsForAmount(request:DecimalAmount){
  if(request.amount===null)return 0;
  if(request.amount%10)return 3;
  return request.amount%1000||/[.,]\d\d\D*$/.test(String(request.value))?2:0;
}
function decimalsOf(value:unknown,currency?:string) {
  return decimalsForAmount({amount:thousandths(value,currency),value,currency});
}
/** Yen have no cents. One price with cents says the whole receipt has them. */
export const receiptDigits=(amounts:readonly unknown[],currency?:string)=>Math.max(0,...amounts.map(value=>decimalsOf(value,currency)));
function minorDigitsFor(code:CurrencyCode){
  return typeof code.currency==='string'?(getCurrencyMeta(code.currency)?.minorUnitDigits??0):0;
}
export function currencyDigits(currency:unknown):number {
  return minorDigitsFor({currency});
}

// A brand can start with such a word, as in "Tip Top bread" or "Total 0% yogurt". Only a line without other words counts.
const alone=(words:string)=>new RegExp('^(?:'+words+')[^\\p{L}]*(?:(?:[a-z]|点|點|件|円|元)[^\\p{L}]*)?$','iu');
const total=alone('sub ?-?total|(?:grand |net )?total|balance(?: due)?|amount (?:due|paid)|sous-?total|solde|montant|小計|小计|合計|合计|総計|總計|总计|應付|应付|實付|实付');
const notBought=alone('(?:sales )?tax|gst|hst|pst|qst|tps|tvq|tvh|tva|vat|tip|gratuity|service(?: charge)?|pourboire|frais de service|change|cash|visa|master ?card|debit|credit|interac|amex|points?|rewards?|loyalty|(?:bottle )?deposit|crv|eco ?fee|consigne|écofrais|消費税|内税|外税|税額|税额|税|サービス料|お預り|お預かり|お釣り?|ポイント|小费|小費|服务费|服務費|找零|找續|现金|現金|积分|積分|押金');
const discount=/\b(?:discount|coupon|savings?|saved|promo(?:tion)?|rebate|markdown|rabais|escompte|remise|économies?)\b|値引|割引|折扣|优惠|優惠|減價|减价|满减|滿減/iu;
const cancelled=/^\W*(?:void(?:ed)?|cancell?ed|annul(?:é|ée|ation)?)\b|取消|取り消し|作废|作廢|訂正/iu;
const types:Record<string,LineType>={item:'item',discount:'discount',void:'void',total:'total'};

const worded:[LineType,RegExp][]=[['total',total],['void',cancelled],['ignored',notBought]];
type TextToClassify={text:string;takesOff:boolean};
type RawLineToClassify={line:RawLine;text:TextToClassify;currency?:string};
function matchedWordType(text:TextToClassify):LineType|null{
  const [type]=worded.find(([,words])=>words.test(text.text))??[null];
  return type;
}
function discountType(text:TextToClassify):LineType|null{
  return text.takesOff&&discount.test(text.text)?'discount':null;
}
function wordsType(text:string,takesOff:boolean):LineType|null {
  const entry:TextToClassify={text,takesOff};
  return matchedWordType(entry)??discountType(entry);
}
function takesOffAmount(amount:unknown,currency?:string){
  return (thousandths(amount,currency)??0)<0;
}
function printedLineType(request:RawLineToClassify):LineType|null{
  return wordsType(request.text.text,request.text.takesOff);
}
function typedOrItem(type:unknown):LineType{
  return typeof type==='string'?(Object.hasOwn(types,type)?types[type]:'ignored'):'item';
}
function lineType({type,amount}:RawLine,text:string,currency?:string):LineType {
  const request:RawLineToClassify={line:{type,amount},text:{text,takesOff:takesOffAmount(amount,currency)},currency};
  const printed=printedLineType(request);
  if(printed)return printed;
  // A negative amount is never a bought item, whatever type the reader gave it.
  if(request.text.takesOff)return 'discount';
  return typedOrItem(type);
}

const unitNames:Record<string,ItemUnit>={ea:'each',pc:'each',pcs:'each',x:'each',lbs:'lb',kgs:'kg',gr:'g',litre:'l',liter:'l',
  kilogram:'kg',kilograms:'kg',pound:'lb',pounds:'lb',ounce:'oz',ounces:'oz',gram:'g',grams:'g',litres:'l',liters:'l',millilitre:'ml',milliliter:'ml',millilitres:'ml',milliliters:'ml',each:'each'};
type UnitText={value:unknown};
function cleanedUnitText(entry:UnitText){
  return cleanText(entry.value,20).toLowerCase().replace(/[.\-_ ]/g,'');
}
function hasUnitText(text:string){return !!text;}
function unitFromList(text:string){return oneOf(itemUnits,text);}
function unitFromNames(text:string){
  return Object.hasOwn(unitNames,text)?unitNames[text]:null;
}
function unitOf(value:unknown):ItemUnit|null {
  const text=cleanedUnitText({value});
  if(!hasUnitText(text))return null;
  return unitFromList(text)??unitFromNames(text);
}
type Measure={quantity:number;unit:ItemUnit|null;each:number|null;eachUnit:ItemUnit|null;pack?:number};
// Not "6 x 355 ml", which is a size.
const measured=/(\d{1,5}(?:[.,]\d{1,3})?)\s*(?:(kg|lbs?)\s*(?:@|[x×*]|à)|(g|oz|ea)\s*@|@|[x×*]|à)\s*[$¥€£]?\s*(\d{1,6}(?:[.,]\d{1,2})?)(?![\d.,]*\d|\s*(?:ml|cl|l|g|oz)\b)\s*[$¥€£円]?(?:\s*\/\s*(kg|lb|g|oz|ea|each|un|lbs?|kgs)\b)?/iu;
// The suffix after a slash is the price unit and beats the quantity unit: "250 g @ 12.99/kg"
// is priced per kilogram, so the quantity converts to kilograms before it is multiplied.
type MeasuredMatch={match:RegExpExecArray};
function measuredMatch(value:unknown):MeasuredMatch|null{
  const match=typeof value==='string'?measured.exec(value.normalize('NFKC')):null;
  return match?{match}:null;
}
function measuredQuantity(entry:MeasuredMatch){
  return Number(entry.match[1].replace(',','.'));
}
function measuredUnit(entry:MeasuredMatch){
  return unitOf(entry.match[2]??entry.match[3]);
}
function measuredSuffix(entry:MeasuredMatch){
  return entry.match[5]?unitOf(entry.match[5]):null;
}
function measuredEach(entry:MeasuredMatch){return thousandths(entry.match[4]);}
function priceUnitFor(unit:ItemUnit|null,suffix:ItemUnit|null){
  return suffix??unit;
}
function measureUnits(entry:MeasuredMatch){
  const unit=measuredUnit(entry);
  const suffix=measuredSuffix(entry);
  const priceUnit=priceUnitFor(unit,suffix);
  return {unit:unit??priceUnit??'each' as ItemUnit,eachUnit:priceUnit??'each' as ItemUnit};
}
/** "0.545 kg @ 4.39/kg" and "2 @ 3.99", when they are printed with the item. */
export function printedMeasure(value:unknown):Measure|null {
  const entry=measuredMatch(value);
  if(!entry)return null;
  const quantity=measuredQuantity(entry);
  if(!quantity)return null;
  const units=measureUnits(entry);
  return {quantity,unit:units.unit,each:measuredEach(entry),eachUnit:units.eachUnit};
}
export function measureSummary(measure:Measure|null):{quantity:number;unit:ItemUnit|null;each:number|null}|null {
  return measure?{quantity:measure.quantity,unit:measure.unit,each:measure.each}:null;
}
type StructuredUnit={rawUnit:string;unitValue:unknown};
type MeasureFromFields={line:RawLine;quantity:number;unit:StructuredUnit;eachUnit:unknown};
function isUsableQuantity(quantity:number){return quantity>0&&quantity<=10000;}
function quantityFrom(line:RawLine){return Number(line.quantity);}
function printedMeasureFallback(line:RawLine){
  return printedMeasure(line.detail)??printedMeasure(line.text);
}
function rawUnitText(value:unknown){return typeof value==='string'?value.trim():'';}
function structuredMeasureUnit(entry:StructuredUnit):ItemUnit|null{
  return entry.rawUnit?unitOf(entry.unitValue):'each';
}
function eachUnitFor(unit:ItemUnit|null,eachUnitValue:unknown):ItemUnit|null{
  return unitOf(eachUnitValue)??unit;
}
function measuredFields(entry:MeasureFromFields){
  const unit=structuredMeasureUnit(entry.unit);
  return {quantity:entry.quantity,unit,each:thousandths(entry.line.each),eachUnit:eachUnitFor(unit,entry.eachUnit)};
}
function measureOf(line:RawLine):Measure|null {
  const quantity=quantityFrom(line);
  if(!isUsableQuantity(quantity))return printedMeasureFallback(line);
  const fields=measuredFields({line,quantity,unit:{rawUnit:rawUnitText(line.unit),unitValue:line.unit},eachUnit:line.eachUnit});
  // No unit at all is a count of pieces. A printed but unknown unit stays unknown:
  // null, never a guessed "each". The count case is the only one that becomes "each".
  return {quantity:Math.round(fields.quantity*1000)/1000,unit:fields.unit,each:fields.each,eachUnit:fields.eachUnit};
}
// The weight changes each time, so it is no part of the words that are remembered.
// A pack count ("4 x 110 g") is part of the product: the count stays, the size is dropped.
const packMeasure=/(\d{1,4})\s*[x×*]\s*(\d{1,5}(?:[.,]\d{1,3})?)\s*(g|kg|oz|lb|ml|l)\b/iu;
type WordsText={text:string};
type WordsValue={value:unknown};
type PackWords={text:WordsText;pack:RegExpExecArray};
function cleanedWords(entry:WordsValue){
  return cleanText(entry.value,160);
}
function collapsedWords(text:string){
  return text.replace(/\s+/g,' ').trim();
}
function withoutMeasured(text:string){
  return collapsedWords(text.replace(measured,' '));
}
function withoutPack(text:string){
  return text.replace(/\s*\d{1,4}\s*[x×*]\s*\d{1,5}(?:[.,]\d{1,3})?\s*(?:g|kg|oz|lb|ml|l)\b[^\d]*/iu,' ').replace(measured,' ').replace(/\s+/g,' ').trim();
}
function hasRememberedWords(text:string){
  return /\p{L}{2}|\p{Script=Han}/u.test(text);
}
function packWords(entry:PackWords){
  const text=entry.text.text;
  const rest=withoutPack(text);
  const words=hasRememberedWords(rest)?rest:withoutMeasured(text);
  return collapsedWords(words+' '+entry.pack[1]+' x');
}
function plainWords(entry:WordsText){
  const text=entry.text;
  const rest=withoutMeasured(text);
  return hasRememberedWords(rest)?rest:text;
}
function wordsOnly(value:unknown) {
  const text=cleanedWords({value});
  const pack=packMeasure.exec(text);
  return pack&&/@/.test(text)?packWords({text:{text},pack}):plainWords({text});
}
// Convert a quantity into the unit the "each" price is per. Null when the price unit is unknown
// or the two units cannot be compared; the amount is then left out rather than guessed.
const massToGrams:Partial<Record<ItemUnit,number>>={g:1,kg:1000,oz:28.349523125,lb:453.59237};
const volumeToMl:Partial<Record<ItemUnit,number>>={ml:1,l:1000};
type QuantityConversion={quantity:number;from:ItemUnit;to:ItemUnit};
type WorthRequest={measure:Measure;digits:number};
type PaidRequest={amount:number|null;measure:Measure|null;digits:number};
function sameUnit(request:QuantityConversion){return request.from===request.to;}
function involvesEach(request:QuantityConversion){return request.from==='each'||request.to==='each';}
function massRatio(request:QuantityConversion){
  const massFrom=massToGrams[request.from],massTo=massToGrams[request.to];
  return massFrom!==undefined&&massTo!==undefined?request.quantity*massFrom/massTo:null;
}
function volumeRatio(request:QuantityConversion){
  const volFrom=volumeToMl[request.from],volTo=volumeToMl[request.to];
  return volFrom!==undefined&&volTo!==undefined?request.quantity*volFrom/volTo:null;
}
function convertedQuantity(request:QuantityConversion):number|null {
  if(sameUnit(request))return request.quantity;
  if(involvesEach(request))return null;
  return massRatio(request)??volumeRatio(request);
}
function hasEachPrice(request:WorthRequest){return request.measure.each!==null;}
function hasBothUnits(request:WorthRequest){return request.measure.unit!==null&&request.measure.eachUnit!==null;}
function quantityInPriceUnit(request:WorthRequest):number|null{
  return hasBothUnits(request)?convertedQuantity({quantity:request.measure.quantity,from:request.measure.unit!,to:request.measure.eachUnit!}):null;
}
function stepForDigitsValue(digits:number){return 10**(3-digits);}
function roundedWorth(qtyInPriceUnit:number,measure:Measure,step:number){
  return Math.round(qtyInPriceUnit*measure.each!/step)*step;
}
function computedWorth(request:WorthRequest):number|null {
  if(!hasEachPrice(request))return null;
  const step=stepForDigitsValue(request.digits);
  const qtyInPriceUnit=quantityInPriceUnit(request);
  return qtyInPriceUnit===null?null:roundedWorth(qtyInPriceUnit,request.measure,step);
}
function hasUsableMeasure(request:PaidRequest){return !!request.measure&&request.measure.each!==null;}
function hasPrintedAmount(request:PaidRequest){return request.amount!==null;}
function paid(request:PaidRequest) {
  if(!hasUsableMeasure(request))return request.amount;
  // A printed line total is never replaced. Compute only when nothing is printed for the line.
  if(hasPrintedAmount(request))return request.amount;
  return computedWorth({measure:request.measure!,digits:request.digits});
}
type BoughtLineRequest={line:RawLine;text:string;currency?:string;digits:number};
function boughtFields(request:BoughtLineRequest){
  const measure=measureOf(request.line);
  return {measure,clear:request.line.clear===true};
}
function boughtItem(request:BoughtLineRequest,fields:{measure:Measure|null;clear:boolean}):Omit<ReadItem,'amount'> {
  return {printed:request.text,name:request.text,...kindAndGroup(request.line.kind,request.line.group),quantity:fields.measure?.quantity??null,unit:fields.measure?.unit??null,nameSource:'printed',sure:fields.clear};
}
function boughtThousandths(request:BoughtLineRequest,measure:Measure|null){
  return paid({amount:thousandths(request.line.amount,request.currency),measure,digits:request.digits});
}
function boughtLine(line:RawLine,text:string,currency?:string,digits=2):Line {
  const request:BoughtLineRequest={line,text,currency,digits};
  const fields=boughtFields(request);
  return {item:boughtItem(request,fields),thousandths:boughtThousandths(request,fields.measure)};
}

type TakeOffRequest={last:Line|undefined;amount:number|null};
function hasLastAmount(request:TakeOffRequest){return !!request.last?.thousandths;}
function remainingAmount(request:TakeOffRequest){
  return request.last!.thousandths!-Math.abs(request.amount??0);
}
function takeOffFrom(request:TakeOffRequest) {
  const left=remainingAmount(request);
  if(left>=0)request.last!.thousandths=left;
}
function takeOff(last:Line|undefined,amount:number|null) {
  const request:TakeOffRequest={last,amount};
  if(!hasLastAmount(request))return;
  takeOffFrom(request);
}
// A void names the item it cancels. Prefer the longest whole-word match, so VOID PINEAPPLE
// cancels PINEAPPLE and not the APPLE inside it. An unreadable amount still cancels by name.
// When the void names something that is not on the receipt, nothing is removed.
type VoidCandidate={voidKey:string;key:string;printed:string};
type VoidScore=number;
function escapedKey(key:string){return key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');}
function wholeWordPattern(key:string){return new RegExp('(^|[^a-z0-9])'+escapedKey(key)+'([^a-z0-9]|$)');}
function exactVoidScore(candidate:VoidCandidate):VoidScore|null{
  return candidate.voidKey===candidate.key?1000+candidate.key.length:null;
}
function wordVoidScore(candidate:VoidCandidate):VoidScore|null{
  return wholeWordPattern(candidate.key).test(candidate.voidKey)?500+candidate.key.length:null;
}
function substringVoidScore(candidate:VoidCandidate):VoidScore{
  return candidate.voidKey.includes(candidate.key)?candidate.key.length:0;
}
function voidMatchScore(voidText:string,printed:string):number {
  const candidate:VoidCandidate={voidKey:itemKey(voidText),key:itemKey(printed),printed};
  if(!candidate.key)return 0;
  return exactVoidScore(candidate)??wordVoidScore(candidate)??substringVoidScore(candidate);
}
type VoidRemoval={lines:Line[];text:string;amount:number|null};
type VoidTarget={target:number|null};
function voidTarget(request:VoidRemoval):VoidTarget{
  return {target:request.amount===null?null:Math.abs(request.amount)};
}
function candidateMatchesTarget(line:Line,target:VoidTarget){
  return target.target===null||line.thousandths===target.target;
}
function bestVoidCandidate(request:VoidRemoval,target:VoidTarget){
  let best:Line|undefined,bestScore=0;
  for(const line of request.lines) {
    if(!candidateMatchesTarget(line,target))continue;
    const score=voidMatchScore(request.text,line.item.printed);
    if(score>bestScore){bestScore=score;best=line;}
  }
  return {best,bestScore};
}
function removeBestVoid(request:VoidRemoval,target:VoidTarget){
  const {best,bestScore}=bestVoidCandidate(request,target);
  if(bestScore>0&&best)request.lines.splice(request.lines.lastIndexOf(best),1);
}
function removeVoided(lines:Line[],text:string,amount:number|null) {
  const request:VoidRemoval={lines,text,amount};
  removeBestVoid(request,voidTarget(request));
}
type ReceiptDigitsSource={raw:readonly RawLine[];currency?:string};
type ReceiptDigitResult={printed:number;currency?:string};
type HandlerContext={lines:Line[];state:{last:Line|undefined};currency:string|undefined;digits:number};
type BoughtReceipt={raw:readonly RawLine[];currency?:string;digits:number;lines:Line[];state:{last:Line|undefined}};
function eachRemainderAmount(line:RawLine){
  return (measureOf(line)?.each??0)%1000?0.01:0;
}
function digitAmounts(request:ReceiptDigitsSource){
  return request.raw.flatMap(line=>[line.amount,eachRemainderAmount(line)]);
}
function printedDigits(request:ReceiptDigitsSource){
  return receiptDigits(digitAmounts(request),request.currency);
}
function isThreeDecimalCurrencyCode(currency:string|undefined){
  return currency!==undefined&&getCurrencyMeta(currency)?.minorUnitDigits===3;
}
function digitResult(request:ReceiptDigitsSource,printed:number):ReceiptDigitResult{
  return {printed,currency:request.currency};
}
function receiptDigitCount(raw:readonly RawLine[],currency?:string):number {
  const request:ReceiptDigitsSource={raw,currency};
  const result=digitResult(request,printedDigits(request));
  // A known 3-decimal currency keeps three digits even when every amount is whole.
  // A known 2-decimal currency keeps the printed choice (whole amounts stay whole).
  return isThreeDecimalCurrencyCode(result.currency)?Math.max(3,result.printed):result.printed;
}
type LineHandler=(line:RawLine,text:string)=>void;
type HandlerRecord=Record<LineType,LineHandler>;
function boughtHandler(context:HandlerContext,line:RawLine,text:string){
  context.state.last=boughtLine(line,text,context.currency,context.digits);
  context.lines.push(context.state.last);
}
function discountHandler(context:HandlerContext,line:RawLine){
  takeOff(context.state.last,thousandths(line.amount,context.currency));
}
function voidHandlerFor(context:HandlerContext,line:RawLine,text:string){
  removeVoided(context.lines,text,thousandths(line.amount,context.currency));
  context.state.last=undefined;
}
function lineHandlers(context:HandlerContext):HandlerRecord {
  return {
    item:(line,text)=>boughtHandler(context,line,text),
    discount:line=>discountHandler(context,line),
    void:(line,text)=>voidHandlerFor(context,line,text),
    total:()=>{context.state.last=undefined;},
    ignored:()=>{},
  };
}
function dispatchLine(context:BoughtReceipt,line:RawLine){
  const text=wordsOnly(line.text);
  const handlers=lineHandlers({lines:context.lines,state:context.state,currency:context.currency,digits:context.digits});
  if(text)handlers[lineType(line,text,context.currency)](line,text);
}
function readItemFrom(line:Line,digits:number):ReadItem{
  const {item,thousandths:amount}=line;
  return {...item,amount:amount===null?null:decimalText(amount,digits)};
}
function boughtItems(lines:Line[],digits:number){
  return lines.slice(0,maxReceiptItems).map(line=>readItemFrom(line,digits));
}
/** Only what was bought is left. A discount lowers its own item, a cancelled line removes it, and tax, tips, deposits and points are not items. */
export function boughtLines(raw:readonly RawLine[],currency?:string):{items:ReadItem[];digits:number;more:boolean} {
  const digits=receiptDigitCount(raw,currency);
  const context:BoughtReceipt={raw,currency,digits,lines:[],state:{last:undefined}};
  for(const line of raw)dispatchLine(context,line);
  return {items:boughtItems(context.lines,digits),digits,more:context.lines.length>maxReceiptItems};
}
