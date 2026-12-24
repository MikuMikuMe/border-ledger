import {localeTags,type Locale} from './locales';

/** Texts for receipt items. Every key is in the six app languages; the English word is the key. */
export const receiptItemsLabels={
  Items:['Items','项目','項目','品目','Articles','Artículos'],
  'Not sure':['Not sure','不确定','不確定','不明','Pas sûr','Sin certeza'],
  'Printed as':['Printed as','原文打印为','原文印為','印刷どおり','Imprimé','Impreso como'],
  Quantity:['Quantity','数量','數量','数量','Quantité','Cantidad'],
  'Correct this name':['Correct this name','更正此名称','更正此名稱','この名前を直す','Corriger ce nom','Corregir este nombre'],
  'Save name':['Save name','保存名称','儲存名稱','名前を保存','Enregistrer le nom','Guardar el nombre'],
  'Cancel':['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  'Remembered for this shop':['Remembered for this shop','已记住此商店','已記住此商店','このお店用に覚えました','Mémorisé pour ce magasin','Recordado para esta tienda'],
  'Name copied from this shop':['This name is remembered for this shop.','此名称已记住此商店。','此名稱已記住此商店。','この名前はこのお店用に覚えています。','Ce nom est mémorisé pour ce magasin.','Este nombre se recuerda para esta tienda.'],
  'Add receipt':['Add receipt','添加收据','新增收據','レシートを追加','Ajouter un reçu','Añadir recibo'],
  'Remove receipt':['Remove receipt','移除收据','移除收據','レシートを削除','Retirer le reçu','Quitar recibo'],
  'Receipt removed':['Receipt removed','已移除收据','已移除收據','レシートを削除しました','Reçu retiré','Recibo retirado'],
  'Undo':['Undo','撤销','復原','元に戻す','Annuler la suppression','Deshacer'],
  'Remove this receipt from the payment?':['Remove this receipt from the payment?','从此付款中移除此收据？','從此付款中移除此收據？','このレシートを支払いから削除しますか？','Retirer ce reçu du paiement ?','¿Quitar este recibo del pago?'],
  'The payment stays as it was.':['The payment stays as it was.','付款保持不变。','付款保持不變。','支払いはそのままです。','Le paiement reste inchangé.','El pago queda como estaba.'],
  'Items could not be saved':['Items could not be saved','无法保存项目','無法儲存項目','品目を保存できませんでした','Les articles n’ont pas pu être enregistrés','No se pudieron guardar los artículos'],
  'The payment is saved without its items.':['The payment is saved without its items.','付款已保存，但项目未保存。','付款已儲存，但項目未儲存。','支払いは品目なしで保存されました。','Le paiement est enregistré sans ses articles.','El pago se guardó sin sus artículos.'],
  'Retry':['Retry','重试','重試','再試行','Réessayer','Reintentar'],
  'This payment already has a receipt':['This payment already has a receipt','此付款已有收据','此付款已有收據','この支払いにはすでにレシートがあります','Ce paiement a déjà un reçu','Este pago ya tiene un recibo'],
  'Items are from the receipt':['Items from the receipt','收据上的项目','收據上的項目','レシートの品目','Articles du reçu','Artículos del recibo'],
  'Reading the items…':['Reading the items…','正在读取项目…','正在讀取項目…','品目を読み込み中…','Lecture des articles…','Leyendo los artículos…'],
  'No amount printed':['No amount printed','未打印金额','未印金額','金額の印刷なし','Montant non imprimé','Sin importe impreso'],
  'Saving…':['Saving…','正在保存…','正在儲存…','保存中…','Enregistrement…','Guardando…'],
} as const;

export type ReceiptItemsKey=keyof typeof receiptItemsLabels;
export function receiptItemsLabel(locale:Locale,key:ReceiptItemsKey):string {
  return receiptItemsLabels[key][localeTags.indexOf(locale)];
}
