export const itemKinds=['food','drink','household','other'] as const;
export const foodGroups=['fruit','vegetables','meat','fish','dairy','eggs','grains','legumes_nuts','pantry','snacks','sweets','prepared','coffee_tea','soft_drinks','alcohol','other'] as const;
export const itemUnits=['each','kg','g','lb','oz','l','ml'] as const;
export const maxReceiptItems=120;

export type ItemKind=typeof itemKinds[number];
export type FoodGroup=typeof foodGroups[number];
export type ItemUnit=typeof itemUnits[number];
/** printed: as on the paper. known: remembered for this shop. person: typed or corrected by the person. */
export type NameSource='printed'|'known'|'ai'|'search'|'person';

type Item={
  /** The words on the paper. */
  printed:string;
  /** The product name. The printed words when it is not known. */
  name:string;
  kind:ItemKind;
  foodGroup:FoodGroup|null;
  quantity:number|null;
  unit:ItemUnit|null;
  nameSource:NameSource;
  /** False: show the name as "not sure". */
  sure:boolean;
};
/** One line of a scan, before it is saved. The amount is what was paid for the line, after its own discount, such as "3.99" or "398". */
export type ReadItem=Item&{amount:string|null};
export type ReceiptReading={
  shop:string|null;
  /** Any currency the receipt names, also outside CAD and USD. Null when it only shows a sign such as $. */
  currency:string|null;
  total:string|null;
  items:ReadItem[];
  /** True when the receipt has more lines than were read. */
  incomplete:boolean;
};
export type SavedItem=Item&{position:number;amountMinor:number|null;currency:string};
export type SavedReceipt={
  /** Send this as "replaces" to put another receipt in its place. */
  id:string;
  transactionId:string;
  shop:string;
  currency:string;
  items:SavedItem[];
  /** Lines whose name was never looked up. Ask for names when this is above zero. */
  toName:number;
  /** Names are being looked up now. Read the receipt again in a few seconds. */
  naming:boolean;
};
/** named: looked up now. nothing: no line needed it. busy: another request is doing it. not_allowed: no AI, or no consent. failed: try again later. */
export type NamingResult='named'|'nothing'|'busy'|'not_allowed'|'failed';

// Control characters, tags and marks that turn text around have no place in a product name.
export function cleanText(value:unknown,limit:number):string {
  if(typeof value!=='string')return '';
  const plain=value.normalize('NFKC').replace(/[<>\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/gu,' ').replace(/\s+/g,' ').trim();
  return [...plain].slice(0,limit).join('').trim();
}
export const itemKey=(value:string)=>cleanText(value,160).toLocaleLowerCase('en-US');
export function oneOf<T extends string>(list:readonly T[],value:unknown):T|null {
  return list.find(entry=>entry===value)??null;
}
export function kindAndGroup(kind:unknown,group:unknown):{kind:ItemKind;foodGroup:FoodGroup|null} {
  const known=oneOf(itemKinds,kind)??'other';
  return {kind:known,foodGroup:known==='food'||known==='drink'?oneOf(foodGroups,group):null};
}
