import {cleanText,itemKey,type ReceiptReading,type SavedItem,type SavedReceipt} from '../shared/receipt-items';
import type {D1Database,D1Statement} from './db-types';
import {assertFinancialAuthority,immutableFinancialContext,type FinancialContext} from './financial-authority';
import {createManualTransaction,ManualTransactionConflict,publishManual} from './manual-transactions';
import {readMerchantAliases,resolveMerchantName} from './merchant-aliases';
import {bodyRecord,correctedKind,minorAmount,paymentIdOf,receiptInput,type ItemInput,type ReceiptInput} from './receipt-items-input';
import {reviewStateGuard} from './review-publication';

type Known=Pick<SavedItem,'name'|'kind'|'foodGroup'>&{source:string;sure:boolean};
type NameRow={key:string;name:string;kind:SavedItem['kind'];foodGroup:SavedItem['foodGroup'];source:string;sure:number};

/** One shop, without the number of the branch, under the name this ledger uses for it. */
export async function receiptShop(db:D1Database,context:FinancialContext,name:string) {
  const aliases=await readMerchantAliases(db,context),printed=cleanText(name,160);
  const plain=printed.replace(/[\s,-]+(?:(?:store|no\.?|magasin)\s*)?#?\s*\d{2,}$/i,'').trim()||printed;
  const known=resolveMerchantName(printed,aliases);
  const shop=cleanText(known===printed?resolveMerchantName(plain,aliases):known,160);
  return {shop,key:itemKey(shop)};
}
export async function rememberedNames(db:D1Database,context:FinancialContext,shopKey:string,keys:readonly string[]) {
  const {results}=await db.prepare(`SELECT printed_key AS key,name,kind,food_group AS foodGroup,source,sure FROM receipt_names
    WHERE ledger_id=? AND shop_key=? AND printed_key IN (SELECT value FROM json_each(?))`).bind(context.ledgerId,shopKey,JSON.stringify(keys)).all<NameRow>();
  return new Map<string,Known>(results.map(({key,sure,...row})=>[key,{...row,sure:sure===1}]));
}
function withKnownName<T extends Pick<SavedItem,'name'|'kind'|'foodGroup'|'nameSource'|'sure'>>(item:T,known:Known|undefined):T {
  if(!known?.sure||item.nameSource==='person')return item;
  return {...item,name:known.name,kind:known.kind,foodGroup:known.foodGroup,nameSource:'known',sure:true};
}
async function withKnownNames(db:D1Database,context:FinancialContext,reading:ReceiptReading):Promise<ReceiptReading> {
  if(!reading.shop)return reading;
  const {key}=await receiptShop(db,context,reading.shop);
  const known=await rememberedNames(db,context,key,reading.items.map(item=>itemKey(item.printed)));
  return {...reading,items:reading.items.map(item=>withKnownName(item,known.get(itemKey(item.printed))))};
}

/** The items of a scan, already with the names this ledger knows, without asking anybody. Nothing for an app that did not ask for items. */
export async function scannedItems(db:D1Database,context:FinancialContext,receipt:ReceiptReading|undefined):Promise<{receipt?:ReceiptReading}> {
  return receipt?{receipt:await withKnownNames(db,context,receipt)}:{};
}

// A payment typed by hand and the bank's own row for it are one payment. So are a bank alert and its statement row, in both directions.
const samePayment=`SELECT ? UNION SELECT manual_id FROM manual_transaction_matches WHERE ledger_id=? AND bank_id=? AND decision='confirmed'
  UNION SELECT bank_id FROM manual_transaction_matches WHERE ledger_id=? AND manual_id=? AND decision='confirmed'
  UNION SELECT s.transaction_id FROM alert_event_links l JOIN transaction_source_records s ON s.ledger_id=l.ledger_id AND s.source_kind='alert' AND s.event_id=l.from_event_id
    WHERE l.ledger_id=? AND l.relation='confirms' AND l.to_transaction_id=?
  UNION SELECT l.to_transaction_id FROM alert_event_links l JOIN transaction_source_records s ON s.ledger_id=l.ledger_id AND s.source_kind='alert' AND s.event_id=l.from_event_id
    WHERE l.ledger_id=? AND l.relation='confirms' AND s.transaction_id=?`;
type ReceiptRow={id:string;transactionId:string;shop:string;shopKey:string;currency:string;digest:string;naming:number};
// samePayment placeholders: 1 (id) + 2+2 (manual matches) + 2+2 (alert both ways) = 9.
const samePaymentBinds=(ledgerId:string,paymentId:string)=>[paymentId,ledgerId,paymentId,ledgerId,paymentId,ledgerId,paymentId,ledgerId,paymentId];
// The statement row is the canonical row for an alert and its statement: a receipt saved
// by either id is read from there, and a second receipt for the same payment is refused.
const canonicalPayment=`CASE WHEN EXISTS (SELECT 1 FROM alert_event_links l JOIN transaction_source_records s ON s.ledger_id=l.ledger_id AND s.source_kind='alert' AND s.event_id=l.from_event_id WHERE l.ledger_id=? AND l.relation='confirms' AND s.transaction_id=?) THEN (SELECT l.to_transaction_id FROM alert_event_links l JOIN transaction_source_records s ON s.ledger_id=l.ledger_id AND s.source_kind='alert' AND s.event_id=l.from_event_id WHERE l.ledger_id=? AND l.relation='confirms' AND s.transaction_id=? ORDER BY l.created_at DESC,l.id DESC LIMIT 1) ELSE ? END`;
export async function findReceipt(db:D1Database,{ledgerId}:FinancialContext,paymentId:string) {
  // Placeholders: ledger_id, the nine of samePayment, EXISTS id, ORDER BY id = 12.
  const binds=[ledgerId,...samePaymentBinds(ledgerId,paymentId),paymentId,paymentId];
  return db.prepare(`SELECT r.request_id AS id,r.transaction_id AS transactionId,r.shop,r.shop_key AS shopKey,r.currency,r.content_digest AS digest,
      COALESCE(r.naming_until>unixepoch(),0) AS naming
    FROM payment_receipts r WHERE r.ledger_id=? AND r.transaction_id IN (${samePayment})
      AND EXISTS (SELECT 1 FROM effective_transactions t WHERE t.ledger_id=r.ledger_id AND t.id=?) ORDER BY r.transaction_id<>? LIMIT 1`)
    .bind(...binds).first<ReceiptRow>();
}
export async function canonicalReceiptId(db:D1Database,{ledgerId}:FinancialContext,paymentId:string){
  const row=await db.prepare(`SELECT ${canonicalPayment} AS id`).bind(ledgerId,paymentId,ledgerId,paymentId,paymentId).first<{id:string|null}>();
  return row?.id??paymentId;
}
type ItemRow=Omit<SavedItem,'sure'>&{sure:number;waiting:number};
/** Every line, and whether its name was never looked up. */
export async function receiptItems(db:D1Database,{ledgerId}:FinancialContext,receipt:ReceiptRow) {
  const {results}=await db.prepare(`SELECT i.position,i.printed,i.name,i.kind,i.food_group AS foodGroup,i.quantity,i.unit,i.amount_minor AS amountMinor,i.currency,
      i.name_source AS nameSource,i.sure,i.sure=0 AND n.printed_key IS NULL AS waiting
    FROM receipt_items i LEFT JOIN receipt_names n ON n.ledger_id=i.ledger_id AND n.shop_key=? AND n.printed_key=i.printed_key
    WHERE i.ledger_id=? AND i.transaction_id=? ORDER BY i.position`).bind(receipt.shopKey,ledgerId,receipt.transactionId).all<ItemRow>();
  return results.map(row=>({...row,sure:row.sure===1,waiting:row.waiting===1}));
}
export async function readReceipt(db:D1Database,context:FinancialContext,paymentId:string):Promise<SavedReceipt|null> {
  await assertFinancialAuthority(db,context,'ledger:read');
  const receipt=await findReceipt(db,context,paymentId);
  if(!receipt)return null;
  const rows=await receiptItems(db,context,receipt),{id,transactionId,shop,currency,naming}=receipt;
  return {id,transactionId,shop,currency,items:rows.map(({waiting:_waiting,...item})=>item),toName:rows.filter(row=>row.waiting).length,naming:naming===1};
}

type Shop=Awaited<ReturnType<typeof receiptShop>>;
type Ready={input:ReceiptInput;shop:Shop;currency:string;items:ItemInput[];digest:string};
async function sha256(value:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function readyReceipt(db:D1Database,context:FinancialContext,input:ReceiptInput,payment:{merchant:string;currency:string}):Promise<Ready> {
  const shop=await receiptShop(db,context,input.shop||payment.merchant),currency=input.currency??payment.currency;
  const known=await rememberedNames(db,context,shop.key,input.items.map(item=>item.key));
  return {input,shop,currency,items:input.items.map(item=>withKnownName(item,known.get(item.key))),
    digest:await sha256(JSON.stringify([input.shop,input.currency,input.items]))};
}
function personNames(db:D1Database,{ledgerId}:FinancialContext,shopKey:string,rows:string) {
  return db.prepare(`INSERT INTO receipt_names(ledger_id,shop_key,printed_key,name,kind,food_group,source,sure)
    SELECT ?,?,json_extract(value,'$.key'),json_extract(value,'$.name'),json_extract(value,'$.kind'),json_extract(value,'$.foodGroup'),'person',1 FROM json_each(?) WHERE 1
    ON CONFLICT(ledger_id,shop_key,printed_key) DO UPDATE SET name=excluded.name,kind=excluded.kind,food_group=excluded.food_group,source='person',sure=1,updated_at=CURRENT_TIMESTAMP`)
    .bind(ledgerId,shopKey,rows);
}
// All of it is one batch, so a receipt is never saved in part. The guard refuses a second receipt and a changed one under the same request.
function receiptStatements(db:D1Database,context:FinancialContext,transactionId:string,ready:Ready):D1Statement[] {
  const {ledgerId}=context,{input,shop,currency,items,digest}=ready,own=[ledgerId,transactionId];
  const taken=input.replaces?[reviewStateGuard(db,context,'EXISTS(SELECT 1 FROM payment_receipts WHERE ledger_id=? AND transaction_id=? AND request_id=?)',[...own,input.replaces]),
    db.prepare('DELETE FROM payment_receipts WHERE ledger_id=? AND transaction_id=? AND request_id=?').bind(...own,input.replaces)]:[];
  if(!items.length)return taken;
  const rows=JSON.stringify(items.map((item,index)=>({...item,sure:Number(item.sure),position:index+1,amountMinor:minorAmount(item.amount,currency)})));
  return [...taken,
    db.prepare(`INSERT INTO payment_receipts(ledger_id,transaction_id,request_id,content_digest,shop,shop_key,currency) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`)
      .bind(...own,input.requestId,digest,shop.shop,shop.key,currency),
    reviewStateGuard(db,context,'EXISTS(SELECT 1 FROM payment_receipts WHERE ledger_id=? AND transaction_id=? AND request_id=? AND content_digest=?)',[...own,input.requestId,digest]),
    db.prepare(`INSERT INTO receipt_items(ledger_id,transaction_id,position,printed,printed_key,name,kind,food_group,quantity,unit,amount_minor,currency,name_source,sure)
      SELECT ?,?,json_extract(value,'$.position'),json_extract(value,'$.printed'),json_extract(value,'$.key'),json_extract(value,'$.name'),json_extract(value,'$.kind'),
        json_extract(value,'$.foodGroup'),json_extract(value,'$.quantity'),json_extract(value,'$.unit'),json_extract(value,'$.amountMinor'),?,json_extract(value,'$.nameSource'),json_extract(value,'$.sure')
      FROM json_each(?) WHERE 1 ON CONFLICT DO NOTHING`).bind(...own,currency,rows),
    personNames(db,context,shop.key,JSON.stringify(items.filter(item=>item.nameSource==='person')))];
}

// The answer to the first try was lost. Names and corrections that came since then stay.
function isDone(saved:ReceiptRow|null,{input,digest}:Ready) {
  return saved?saved.id===input.requestId&&saved.digest===digest:!input.items.length;
}
type PublishReceipt={target:string;ready:Ready;paymentId:string};
async function publishReceipt(db:D1Database,context:FinancialContext,{target,ready,paymentId}:PublishReceipt) {
  await publishManual(db,context,receiptStatements(db,context,target,ready)).catch(async error=>{
    if(!isDone(await findReceipt(db,context,paymentId),ready))throw error;
  });
}
async function addToPayment(db:D1Database,context:FinancialContext,input:ReceiptInput,paymentId:string) {
  const payment=await db.prepare('SELECT id,merchant,currency FROM effective_transactions WHERE ledger_id=? AND id=?').bind(context.ledgerId,paymentId).first<{id:string;merchant:string;currency:string}>();
  if(!payment)return null;
  const [ready,saved,canonical]=await Promise.all([readyReceipt(db,context,input,payment),findReceipt(db,context,paymentId),canonicalReceiptId(db,context,paymentId)]);
  if(isDone(saved,ready))return paymentId;
  // One receipt for one payment, whichever of its rows the caller named. A different
  // receipt for the same payment (by either row id) is a conflict, never a second row.
  if(saved&&!input.replaces)throw new ManualTransactionConflict();
  await publishReceipt(db,context,{target:saved?.transactionId??canonical,ready,paymentId});
  return paymentId;
}
async function addWithPayment(db:D1Database,context:FinancialContext,input:ReceiptInput,value:unknown) {
  const payment={...bodyRecord(value,'Invalid transaction.'),requestId:input.requestId};
  const {merchant,currency}=payment as {merchant?:unknown;currency?:unknown};
  if(input.replaces||!input.items.length)throw new RangeError('Invalid receipt items.');
  const ready=await readyReceipt(db,context,input,{merchant:cleanText(merchant,160),currency:String(currency)});
  const earlier=await db.prepare('SELECT 1 FROM payment_receipts WHERE ledger_id=? AND request_id=? AND content_digest=?').bind(context.ledgerId,input.requestId,ready.digest).first();
  const {id}=await createManualTransaction(db,context,payment,transactionId=>earlier?[]:receiptStatements(db,context,transactionId,ready));
  return id;
}
/** Saves a receipt with a payment that exists, or together with a new one. Null: there is no such payment. */
export async function saveReceipt(db:D1Database,authority:FinancialContext,value:Record<string,unknown>) {
  const context=immutableFinancialContext(authority),input=receiptInput(value);
  await assertFinancialAuthority(db,context,'ledger:review');
  if((value.transactionId===undefined)===(value.payment===undefined))throw new RangeError('Name one payment for this receipt.');
  const transactionId=value.payment===undefined?await addToPayment(db,context,input,paymentIdOf(value.transactionId)):await addWithPayment(db,context,input,value.payment);
  return transactionId===null?null:{transactionId,receipt:await readReceipt(db,context,transactionId)};
}

/** The person's word is final: for this line, for the same words at this shop, and for every receipt to come. */
export async function correctName(db:D1Database,authority:FinancialContext,value:Record<string,unknown>) {
  const context=immutableFinancialContext(authority),name=cleanText(value.name,160),paymentId=paymentIdOf(value.transactionId);
  if(!name)throw new RangeError('Invalid product name.');
  await assertFinancialAuthority(db,context,'ledger:review');
  const receipt=await findReceipt(db,context,paymentId);
  const items=receipt?await receiptItems(db,context,receipt):[],item=items.find(row=>row.position===value.position);
  if(!receipt||!item)return null;
  const {kind,foodGroup}=correctedKind(value,item),key=itemKey(item.printed);
  await publishManual(db,context,[personNames(db,context,receipt.shopKey,JSON.stringify([{key,name,kind,foodGroup}])),
    db.prepare(`UPDATE receipt_items SET name=?,kind=?,food_group=?,name_source='person',sure=1 WHERE ledger_id=? AND printed_key=?
      AND transaction_id IN (SELECT transaction_id FROM payment_receipts WHERE ledger_id=? AND shop_key=?)`).bind(name,kind,foodGroup,context.ledgerId,key,context.ledgerId,receipt.shopKey)]);
  return readReceipt(db,context,paymentId);
}
