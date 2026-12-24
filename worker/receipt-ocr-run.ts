import {parseReceipt,type ReceiptSuggestion} from '../src/domain/receipt';
import {reconcileReceiptTotal} from './receipt-reconcile';
import {openAiCredential} from './ai-crypto';
import type {AiEgressBinding} from './ai-egress';
import type {D1Database} from './db-types';
import {assertFinancialAuthority,type FinancialContext} from './financial-authority';
import {analyzeAzureReceipt} from './receipt-azure';
import {type StoredOcrConfiguration} from './receipt-ocr-settings';
import {allowsAiFor} from './ai-consent';
import {readSavedAiConsent} from './ai-store';
import {scannedItems} from './receipt-items-store';
import {analyzeVisionReceipt} from './receipt-vision';
import {decodeReceiptImage} from './receipt-ocr-image';
import {receiptAiCategories,receiptAiCategory} from './receipt-ai-category';

type Input={configurationRevision:string;image:string;contentType:string;text:string;confirmed:boolean;items?:boolean};
type Environment={secret:string;origin:string;fetcher?:typeof fetch;egress?:AiEgressBinding;egressSecret?:string;azureEndpoint?:string;azureKey?:string};
type VisionRequest={stored:StoredOcrConfiguration;credential:string;input:Input;contentType:'image/jpeg'|'image/png'};
type OcrConsentRequest={provider:string;explicitlyRefused:boolean};
async function configuration(db:D1Database,context:FinancialContext) {
  await assertFinancialAuthority(db,context,'ledger:read');
  return db.prepare('SELECT provider,endpoint,model,revision,ciphertext,iv FROM receipt_ocr_settings WHERE ledger_id=? AND user_id=?').bind(context.ledgerId,context.userId).first<StoredOcrConfiguration>();
}
function protectSuggestion(suggestion:ReceiptSuggestion,text:string) {
  const local=parseReceipt(text),result=reconcileReceiptTotal(suggestion,text);
  return {...result,suggestion:{...result.suggestion,currency:suggestion.currency===local.currency?local.currency:null}};
}
function isSharedAzure(stored:StoredOcrConfiguration){
  return stored.provider==='azure' && stored.ciphertext==='' && stored.iv==='';
}
function sharedAzureCredential(stored:StoredOcrConfiguration,env:Environment){
  if(!env.azureKey || stored.endpoint!==env.azureEndpoint?.replace(/\/$/,''))throw new RangeError('Microsoft OCR settings changed; review again');
  return env.azureKey;
}
async function credentialFor(stored:StoredOcrConfiguration,context:FinancialContext,env:Environment) {
  return isSharedAzure(stored)?sharedAzureCredential(stored,env):
    await openAiCredential(stored,env.secret,{userId:context.userId,ledgerId:context.ledgerId,provider:`receipt-${stored.provider}`});
}
function requireRevision(current:StoredOcrConfiguration|null|undefined,expectedRevision:string){
  if(!current||current.revision!==expectedRevision)throw new RangeError('OCR settings changed; review again');
}
function requireStoredRevision(current:StoredOcrConfiguration|null|undefined,expectedRevision:string):StoredOcrConfiguration{
  requireRevision(current,expectedRevision);
  return current!;
}
async function authorizedConfiguration(db:D1Database,context:FinancialContext,revision:string,env:Environment) {
  const stored=requireStoredRevision(await configuration(db,context),revision);
  const credential=await credentialFor(stored,context,env);
  requireRevision(await configuration(db,context),stored.revision);
  return {stored,credential};
}
async function analysisCategory(db:D1Database,context:FinancialContext,suggestion:{category?:string|null}){
  const category=suggestion.category;
  if(category && !receiptAiCategory(category,await receiptAiCategories(db,context)))delete suggestion.category;
}
async function runVisionOcr(db:D1Database,context:FinancialContext,request:VisionRequest,env:Environment) {
  const {stored,credential,input,contentType}=request;
  const categories=await receiptAiCategories(db,context);
  requireRevision(await configuration(db,context),stored.revision);
  const {receipt,...suggestion}=await analyzeVisionReceipt({provider:stored.provider as 'openai'|'anthropic',endpoint:stored.endpoint,model:stored.model,credential,image:input.image,contentType,categories,items:input.items===true},env.fetcher ?? fetch);
  await analysisCategory(db,context,suggestion);
  return {...protectSuggestion(suggestion,input.text),deletionRequested:null,...await scannedItems(db,context,receipt)};
}
function validateReceiptText(text:string){
  if(typeof text!=='string' || new TextEncoder().encode(text).length>12000)throw new RangeError('Invalid receipt text');
}
async function requireOcrConsent(db:D1Database,context:FinancialContext,request:OcrConsentRequest){
  const {provider,explicitlyRefused}=request;
  // Saving the settings again changes the OCR revision, so the saved yes is matched
  // to this provider. An explicit no for this scan still refuses it.
  if(explicitlyRefused||!await allowsAiFor(db,context,provider))throw new RangeError(explicitlyRefused?'Confirm receipt sharing first':'Confirm sharing with this provider before sending');
}
export async function runReceiptOcr(db:D1Database,context:FinancialContext,input:Input,env:Environment) {
  validateReceiptText(input.text);
  const bytes=decodeReceiptImage(input),{stored,credential}=await authorizedConfiguration(db,context,input.configurationRevision,env);
  await requireOcrConsent(db,context,{provider:stored.provider,explicitlyRefused:input.confirmed===false});
  const contentType=input.contentType as 'image/jpeg'|'image/png';
  if(stored.provider==='azure') {
    const result=await analyzeAzureReceipt({endpoint:stored.endpoint,credential,image:bytes,contentType,items:input.items===true},env.fetcher);
    return {...result,...protectSuggestion(result.suggestion,input.text),...await scannedItems(db,context,result.receipt)};
  }
  return runVisionOcr(db,context,{stored,credential,input,contentType},env);
}
