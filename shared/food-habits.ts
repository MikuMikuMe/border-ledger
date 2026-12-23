import {suggestions} from './category-symbols';
import {itemKey,type FoodGroup,type ItemUnit,type SavedItem} from './receipt-items';
import {shopKey} from './report-evidence';

export type FoodItem=Pick<SavedItem,'name'|'kind'|'foodGroup'|'quantity'|'unit'|'amountMinor'|'currency'|'sure'>&{paymentId:string;date:string;shop:string};
export type FoodPayment={id:string;date:string;shop:string;category:string};
export type FoodEvidence={items:readonly FoodItem[];payments:readonly FoodPayment[]};
/** How many receipts with items, and how many payments, a result was read from. */
export type RestsOn={receipts:number;payments:number};
/** times counts visits, not pieces. everyDays is the average gap, from three visits on. */
export type Habit=RestsOn&{times:number;firstDate:string;lastDate:string;everyDays:number|null};
export type ItemHabit=Habit&{name:string;kind:SavedItem['kind'];foodGroup:FoodGroup|null;shops:string[]};
export type GroupHabit=Habit&{group:FoodGroup};
export type ShopHabit=Habit&{shop:string};
export type RestaurantHabit=ShopHabit&{dishes:ItemHabit[]};
export type FoodHabits={
  restsOn:RestsOn&{from:string|null;to:string|null;linesNotSure:number};
  items:ItemHabit[];groups:GroupHabit[];groceryShops:ShopHabit[];restaurants:RestaurantHabit[];
};
export type PriceSeries=RestsOn&{currency:string;unit:ItemUnit;points:{date:string;shop:string;name:string;eachMinor:number}[]};
export type FoodHistory={habit:Habit|null;names:string[];prices:PriceSeries[]};

type Visit={paymentId:string;date:string};
function habit(visits:readonly Visit[],receipts:ReadonlySet<string>):Habit {
  const byPayment=new Map(visits.map(visit=>[visit.paymentId,visit.date])),dates=[...byPayment.values()].sort();
  const [firstDate]=dates,lastDate=dates[dates.length-1],times=dates.length;
  const days=(Date.parse(lastDate)-Date.parse(firstDate))/86400000;
  return {times,firstDate,lastDate,everyDays:times>2?Math.round(days/(times-1)):null,receipts:[...byPayment.keys()].filter(id=>receipts.has(id)).length,payments:times};
}
function groupBy<T,K>(rows:readonly T[],key:(row:T)=>K|null) {
  const groups=new Map<K,T[]>();
  for(const row of rows) {
    const name=key(row);
    if(name===null)continue;
    const group=groups.get(name);
    if(group)group.push(row);else groups.set(name,[row]);
  }
  return [...groups.entries()];
}
const mostOften=(a:Habit,b:Habit)=>b.times-a.times||b.lastDate.localeCompare(a.lastDate);
const eaten=({kind,amountMinor}:FoodItem)=>(kind==='food'||kind==='drink')&&(amountMinor===null||amountMinor>=0);

function itemHabits(items:readonly FoodItem[],receipts:ReadonlySet<string>):ItemHabit[] {
  // A short word nobody could read is not something a person likes. It still counts for its food group.
  return groupBy(items.filter(item=>item.sure),item=>itemKey(item.name)).map(([,rows])=>{
    const {name,kind,foodGroup}=[...rows].sort((a,b)=>b.date.localeCompare(a.date))[0];
    return {name,kind,foodGroup,shops:[...new Set(rows.map(row=>row.shop))],...habit(rows,receipts)};
  }).sort((a,b)=>mostOften(a,b)||a.name.localeCompare(b.name));
}
const eatingOut=new Set(['cup','fork','takeout']);
type Place='grocery'|'restaurant';
function placeOf({category}:FoodPayment):Place|null {
  const symbol=suggestions(category)[0]?.key;
  if(symbol==='basket')return 'grocery';
  return symbol&&eatingOut.has(symbol)?'restaurant':null;
}
// Without a food category, the receipt itself tells: a restaurant sells dishes.
function placeOfReceipt(items:readonly FoodItem[]):Place {
  return items.filter(item=>item.foodGroup==='prepared').length*2>items.length?'restaurant':'grocery';
}
function visits({payments}:FoodEvidence,items:readonly FoodItem[]) {
  const receipts=new Map(groupBy(items,item=>item.paymentId)),paid=payments.map(payment=>({...payment,paymentId:payment.id}));
  return paid.flatMap(payment=>{
    const lines=receipts.get(payment.id),place=placeOf(payment)??(lines?placeOfReceipt(lines):null);
    return place?[{...payment,place,lines:lines??[]}]:[];
  });
}

/** What a person buys and eats, from receipts and from payments. The most frequent comes first. */
export function foodHabits(evidence:FoodEvidence,limit=20):FoodHabits {
  const items=evidence.items.filter(eaten),receipts=new Set(items.map(item=>item.paymentId)),places=visits(evidence,items);
  const dates=[...items.map(item=>item.date),...places.map(place=>place.date)].sort();
  const shops=(place:Place)=>groupBy(places.filter(visit=>visit.place===place),visit=>shopKey(visit.shop)).map(([,rows])=>({
    shop:rows[0].shop,...habit(rows,receipts),dishes:itemHabits(rows.flatMap(row=>row.lines),receipts).slice(0,limit)})).sort(mostOften).slice(0,limit);
  return {
    restsOn:{receipts:receipts.size,payments:new Set([...receipts,...places.map(place=>place.id)]).size,from:dates[0]??null,to:dates.at(-1)??null,linesNotSure:items.filter(item=>!item.sure).length},
    items:itemHabits(items,receipts).slice(0,limit),
    groups:groupBy(items,item=>item.foodGroup).map(([group,rows])=>({group,...habit(rows,receipts)})).sort(mostOften),
    groceryShops:shops('grocery').map(({dishes:_dishes,...shop})=>shop),
    restaurants:shops('restaurant'),
  };
}

const singular=(word:string)=>word.replace(/ies$/,'y').replace(/(?<=o|ch|sh|x)es$|s$/,'');
const words=(text:string)=>itemKey(text).normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)?.map(singular)??[];
const spaced=(word:string)=>/^[\p{Script=Latin}\p{N}]+$/u.test(word);
/** "eggs" finds "Free range egg" and not "eggplant". Chinese and Japanese have no spaces, so there a part is enough. */
export function matchesFood(name:string,wanted:string) {
  const have=words(name),want=words(wanted);
  return want.length>0&&want.every(word=>spaced(word)?have.includes(word):itemKey(name).includes(word));
}
/** How often a product was bought, when last, and what one cost each time. Prices in another currency or unit are another series. */
export function foodHistory(items:readonly FoodItem[],wanted:string):FoodHistory {
  const found=items.filter(item=>eaten(item)&&item.sure&&matchesFood(item.name,wanted)),receipts=new Set(found.map(item=>item.paymentId));
  const priced=found.flatMap(({amountMinor,quantity,unit,...item})=>amountMinor?[{...item,unit:unit??'each' as const,eachMinor:Math.round(amountMinor/(quantity??1))}]:[]);
  const prices=groupBy(priced,item=>item.currency+' '+item.unit).map(([,rows])=>{
    const ids=new Set(rows.map(row=>row.paymentId)).size;
    return {currency:rows[0].currency,unit:rows[0].unit,receipts:ids,payments:ids,
      points:[...rows].sort((a,b)=>a.date.localeCompare(b.date)).map(({date,shop,name,eachMinor})=>({date,shop,name,eachMinor}))};
  });
  return {habit:found.length?habit(found,receipts):null,names:[...new Set(found.map(item=>item.name))],prices};
}
