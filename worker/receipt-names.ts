import {decimalText,thousandths} from './receipt-lines';
import {getCurrencyMeta} from '../src/domain/currencies';
import type {NamingResult,SavedReceipt} from '../shared/receipt-items';
import {itemKey} from '../shared/receipt-items';
import {openAiCredential,type AiProvider} from './ai-crypto';
import type {Route} from './ai-http-common';
import {searchesWeb} from './ask-web';
import {aiConsent,allowsAi} from './ai-consent';
import {assertFinancialAuthority} from './financial-authority';
import {askNames,searchName,type FoundName,type NamingAi,type ShopLine} from './receipt-name-ai';
import {findReceipt,readReceipt,receiptItems} from './receipt-items-store';
import {paymentIdOf,requestIdOf} from './receipt-items-input';
import {publishReview} from './review-publication';

export const maxNameSearches=5;
const leaseSeconds=180;

type StoredAi=Omit<NamingAi,'credential'>&{ciphertext:string;iv:string};
// OpenAI comes first because it can also search the web.
async function namingAi({db,context,env}:Route):Promise<NamingAi|null> {
  const {ledgerId,userId}=context;
  const stored=await db.prepare(`SELECT c.provider,c.endpoint,c.model,c.ciphertext,c.iv FROM ai_credentials c WHERE c.ledger_id=? AND c.user_id=?
    AND EXISTS (${aiConsent} AND s.provider=c.provider AND s.configuration_revision=c.revision)
    ORDER BY CASE c.provider WHEN 'openai' THEN 0 WHEN 'anthropic' THEN 1 ELSE 2 END LIMIT 1`).bind(ledgerId,userId,ledgerId,userId).first<StoredAi>();
  if(!stored)return null;
  const {provider,endpoint,model}=stored;
  return {provider:provider as AiProvider,endpoint,model,credential:await openAiCredential(stored,env.secret,{userId,ledgerId,provider})};
}

type Receipt=NonNullable<Awaited<ReturnType<typeof findReceipt>>>;
type Item=Awaited<ReturnType<typeof receiptItems>>[number];
type Job={route:Route;ai:NamingAi;receipt:Receipt;items:Item[];asked:Item[]};

// Only one request at a time pays for the names of a receipt, and the same request never pays twice.
async function claim({db,context}:Route,{transactionId}:Receipt,requestId:string) {
  return Boolean(await db.prepare(`UPDATE payment_receipts SET naming_request_id=?,naming_until=unixepoch()+${leaseSeconds}
    WHERE ledger_id=? AND transaction_id=? AND (naming_until<=unixepoch() OR (naming_until IS NULL AND naming_request_id IS NOT ?)) RETURNING transaction_id`)
    .bind(requestId,context.ledgerId,transactionId,requestId).first());
}
async function release({db,context}:Route,{transactionId}:Receipt,requestId:string,done:boolean) {
  await db.prepare('UPDATE payment_receipts SET naming_until=NULL,naming_request_id=? WHERE ledger_id=? AND transaction_id=? AND naming_request_id=?')
    .bind(done?requestId:null,context.ledgerId,transactionId,requestId).run();
}

type Learned=FoundName&{key:string;source:'ai'|'search'};
/** What was learned counts for every receipt of the shop. It never replaces the person's word or a name that is already sure. */
async function remember({route:{db,context},receipt:{shopKey}}:Job,names:Learned[]) {
  if(!names.length)return;
  const {ledgerId}=context;
  await publishReview(db,context,[
    db.prepare(`INSERT INTO receipt_names(ledger_id,shop_key,printed_key,name,kind,food_group,source,sure)
      SELECT ?,?,json_extract(value,'$.key'),json_extract(value,'$.name'),json_extract(value,'$.kind'),json_extract(value,'$.foodGroup'),json_extract(value,'$.source'),json_extract(value,'$.sure') FROM json_each(?) WHERE 1
      ON CONFLICT(ledger_id,shop_key,printed_key) DO UPDATE SET name=excluded.name,kind=excluded.kind,food_group=excluded.food_group,source=excluded.source,sure=excluded.sure,updated_at=CURRENT_TIMESTAMP
      WHERE receipt_names.source<>'person' AND receipt_names.sure=0`).bind(ledgerId,shopKey,JSON.stringify(names)),
    db.prepare(`UPDATE receipt_items SET kind=n.kind,food_group=n.food_group,sure=n.sure,name=CASE n.sure WHEN 1 THEN n.name ELSE receipt_items.printed END,
        name_source=CASE WHEN n.sure=0 THEN 'printed' WHEN n.source='person' THEN 'known' ELSE n.source END
      FROM receipt_names n WHERE n.ledger_id=? AND n.shop_key=? AND n.printed_key IN (SELECT json_extract(value,'$.key') FROM json_each(?))
        AND receipt_items.ledger_id=n.ledger_id AND receipt_items.printed_key=n.printed_key AND receipt_items.sure=0
        AND receipt_items.transaction_id IN (SELECT transaction_id FROM payment_receipts WHERE ledger_id=? AND shop_key=?)`)
      .bind(ledgerId,shopKey,JSON.stringify(names),ledgerId,shopKey),
  ]);
}

function shopLine({position,printed,quantity,unit,amountMinor,currency}:Item,ask:boolean):ShopLine {
  const digits=getCurrencyMeta(currency)?.minorUnitDigits??2;
  return {position,printed,ask,quantity:quantity===null?null:`${quantity} ${unit??''}`.trim(),price:amountMinor===null?null:`${decimalText(amountMinor*10**(3-digits),digits)} ${currency}`};
}
async function firstNames({route,ai,receipt,items,asked}:Job) {
  const wanted=new Set(asked.map(item=>item.position));
  const found=await askNames(route,ai,{shop:receipt.shop,lines:items.map(item=>shopLine(item,wanted.has(item.position)))});
  return asked.map(item=>({key:itemKey(item.printed),printed:item.printed,waiting:item.waiting,source:'ai' as const,...found.get(item.position)!}));
}
async function searched({route,ai,receipt}:Job,name:Awaited<ReturnType<typeof firstNames>>[number]):Promise<Learned[]> {
  try {
    const found=await searchName(route,ai,{shop:receipt.shop,printed:name.printed});
    return [{...found,kind:found.sure?found.kind:name.kind,foodGroup:found.sure?found.foodGroup:name.foodGroup,key:name.key,source:'search'}];
  }catch{
    // Nothing was looked up, so the line stays open for the next time.
    return [];
  }
}
async function lookUp(job:Job) {
  const {route,ai}=job,names=await firstNames(job);
  // A line that was searched in vain before waits behind the others, but the search budget
  // is per receipt and per line: a name that was already searched does not consume it again.
  const unclearAll=names.filter(name=>!name.sure);
  const budget=await searchBudgetLeft(route,job.receipt,unclearAll);
  const eligible=unclearAll.filter(name=>budget.eligible.has(name.key));
  const unclear=searchesWeb(ai.provider,ai.endpoint)?eligible.sort((a,b)=>Number(b.waiting)-Number(a.waiting)).slice(0,budget.left):[];
  // Save before the search. If the connection ends there, this part is not paid for again.
  await remember(job,names.filter(name=>!unclear.includes(name)));
  if(!unclear.length||!await allowsAi(route.db,route.context))return;
  const searchedNames=(await Promise.all(unclear.map(name=>searched(job,name)))).flat();
  await recordSearches(route,job.receipt,searchedNames.map(name=>name.key));
  await remember(job,searchedNames);
}
async function searchBudgetLeft(route:Route,receipt:Receipt,unclearAll:{key:string}[]) {
  const {db,context}=route;
  const row=await db.prepare('SELECT search_count AS searches FROM receipt_search_counts WHERE ledger_id=? AND transaction_id=?')
    .bind(context.ledgerId,receipt.transactionId).first<{searches:number}>();
  const left=Math.max(0,maxNameSearches-(row?.searches??0));
  const eligible=new Set<string>();
  if(left<=0)return {left,eligible};
  const keys=[...new Set(unclearAll.map(name=>name.key))];
  const done=await db.prepare(`SELECT printed_key AS key FROM receipt_search_lines
    WHERE ledger_id=? AND transaction_id=? AND printed_key IN (SELECT value FROM json_each(?))`)
    .bind(context.ledgerId,receipt.transactionId,JSON.stringify(keys)).all<{key:string}>();
  const doneKeys=new Set(done.results.map(entry=>entry.key));
  for(const key of keys)if(!doneKeys.has(key))eligible.add(key);
  return {left,eligible};
}
async function recordSearches(route:Route,receipt:Receipt,keys:string[]) {
  if(!keys.length)return;
  const {db,context}=route,{ledgerId}=context;
  const unique=[...new Set(keys)];
  const fresh=await db.prepare(`SELECT printed_key AS key FROM receipt_search_lines
    WHERE ledger_id=? AND transaction_id=? AND printed_key IN (SELECT value FROM json_each(?))`)
    .bind(ledgerId,receipt.transactionId,JSON.stringify(unique)).all<{key:string}>();
  const done=new Set(fresh.results.map(entry=>entry.key));
  const toRecord=unique.filter(key=>!done.has(key));
  if(!toRecord.length)return;
  await db.prepare(`INSERT INTO receipt_search_counts(ledger_id,transaction_id,search_count) VALUES(?,?,?)
    ON CONFLICT(ledger_id,transaction_id) DO UPDATE SET search_count=search_count+excluded.search_count`)
    .bind(ledgerId,receipt.transactionId,toRecord.length).run();
  for(const key of toRecord) {
    await db.prepare('INSERT INTO receipt_search_lines(ledger_id,transaction_id,printed_key) VALUES(?,?,?) ON CONFLICT DO NOTHING')
      .bind(ledgerId,receipt.transactionId,key).run();
  }
}

async function finishLookUp(job:Job,requestId:string):Promise<NamingResult> {
  const {route,receipt}=job;
  let done=false;
  try {await lookUp(job);done=true;return 'named';}
  catch(error) {
    await assertFinancialAuthority(route.db,route.context,'ledger:review');
    console.error('receipt_names_failed',error instanceof Error?error.name:'unknown');
    return 'failed';
  }
  finally {await release(route,receipt,requestId,done);}
}
// The same words are asked once, however often they are on the receipt.
const once=(items:Item[])=>items.filter((item,index)=>items.findIndex(other=>itemKey(other.printed)===itemKey(item.printed))===index);
async function nameLines(route:Route,receipt:Receipt,{requestId,again}:{requestId:string;again:boolean}):Promise<NamingResult> {
  const items=await receiptItems(route.db,route.context,receipt);
  const asked=once(items.filter(item=>again?!item.sure:item.waiting));
  if(!asked.length)return 'nothing';
  const ai=await namingAi(route);
  if(!ai)return 'not_allowed';
  // Not claimed: somebody else is at it, or this very request was already answered.
  if(!await claim(route,receipt,requestId))return (await findReceipt(route.db,route.context,receipt.transactionId))?.naming?'busy':'nothing';
  return finishLookUp({route,ai,receipt,items,asked},requestId);
}
/** Looks up the names of a saved receipt. It never changes the payment, and a failure leaves the printed words. */
export async function nameReceipt(route:Route,value:Record<string,unknown>):Promise<{result:NamingResult;receipt:SavedReceipt|null}|null> {
  const {db,context}=route,paymentId=paymentIdOf(value.transactionId),requestId=requestIdOf(value.requestId);
  await assertFinancialAuthority(db,context,'ledger:review');
  const receipt=await findReceipt(db,context,paymentId);
  if(!receipt)return null;
  const result=await nameLines(route,receipt,{requestId,again:value.again===true});
  return {result,receipt:await readReceipt(db,context,paymentId)};
}
