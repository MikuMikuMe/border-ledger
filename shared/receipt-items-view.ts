import type {SavedItem} from './receipt-items';
import type {ReceiptItemsState} from './receipt-items-session';
import {receiptItemsLabel,type ReceiptItemsKey} from './i18n/receipt-items';
import type {Locale} from './i18n/locales';

/** What a screen shows for one line. The words are the person's and the receipt's; only the labels are ours. */
export type ItemView={
  position:number;
  name:string;
  printed:string;
  showPrinted:boolean;
  notSure:boolean;
  amountMinor:number|null;
  currency:string;
  quantity:number|null;
  unit:string|null;
  remembered:boolean;
};
export function itemView(item:SavedItem):ItemView {
  return {
    position:item.position,
    name:item.name,
    printed:item.printed,
    showPrinted:item.printed!==item.name,
    notSure:!item.sure,
    amountMinor:item.amountMinor,
    currency:item.currency,
    quantity:item.quantity,
    unit:item.unit,
    remembered:item.nameSource==='person'||item.nameSource==='known',
  };
}
export function itemViews(state:ReceiptItemsState):ItemView[] {
  return state.items.map(itemView);
}
export function quantityText(item:SavedItem,locale:Locale):string|null {
  if(item.quantity===null)return null;
  return `${item.quantity} ${item.unit??''}`.trim()||null;
}
export function failureKey(reason:ReceiptItemsState['reason']):ReceiptItemsKey|null {
  if(reason==='already_has_receipt')return 'This payment already has a receipt';
  if(reason)return 'Items could not be saved';
  return null;
}
export function failureText(reason:ReceiptItemsState['reason'],locale:Locale):string|null {
  const key=failureKey(reason);
  return key?receiptItemsLabel(locale,key):null;
}
export function canCorrect(state:ReceiptItemsState):boolean {
  return state.status==='saved'&&state.receipt!==null;
}
export function canRemove(state:ReceiptItemsState):boolean {
  return state.status==='saved'&&state.receipt!==null;
}
export function canAdd(state:ReceiptItemsState):boolean {
  return state.status==='saved_without_items';
}
