import {analysisInputError} from './ai-input-error';
import {containsCredential} from './ai-secret-scrub';
import type {D1Database} from './db-types';
import type {PulseSharing} from '../shared/pulse-preferences';
import {financialAuthorityPredicate,type FinancialContext} from './financial-authority';
import {sealAiCredential,type AiProvider} from './ai-crypto';
import {validateAiEndpoint} from './ai-provider';
import {validateProviderEndpoint} from './ai-endpoint';
export interface AiConfiguration {provider:AiProvider;endpoint:string;model:string;credential:string;sharingConfirmed?:boolean}
export interface AiAnalysisPreferences {merchantSummary:boolean;transactionDetails:boolean;revision:number}
export interface AiAnalysisPreferenceUpdate {merchantSummary:boolean;transactionDetails:boolean;expectedRevision?:number}
const consented=`EXISTS (SELECT 1 FROM pulse_sharing s WHERE s.ledger_id=c.ledger_id AND s.user_id=c.user_id AND s.provider=c.provider
  AND s.configuration_revision=c.revision AND s.merchant_summary=1 AND s.transaction_details=1)`;
function validateProvider(provider:unknown):asserts provider is AiProvider {
  if(!['openai','anthropic','deepseek'].includes(provider as string)) throw new RangeError('Invalid provider');
}
export async function listAiConfigurations(db:D1Database,context:FinancialContext) {
  const authority=financialAuthorityPredicate(context,'ledger:read');
  const rows=await db.prepare(`SELECT provider,endpoint,model,revision,sharing_confirmed AS sharingConfirmed,${consented} AS detailsAllowed FROM ai_credentials c WHERE ledger_id=? AND user_id=? AND ${authority.sql} ORDER BY provider`).bind(context.ledgerId,context.userId,...authority.bindings).all<{provider:AiProvider;endpoint:string;model:string;revision:string;sharingConfirmed:number;detailsAllowed:number}>();
  return rows.results.map(row=>({...row,sharingConfirmed:row.sharingConfirmed===1,detailsAllowed:row.detailsAllowed===1}));
}
interface ConfigurationOptions {secret:string;appOrigin:string;allowedHosts?:string}
function validateModel(model:unknown):void {
  if(typeof model!=='string' || !/^[\w.\-:/]{1,160}$/.test(model)) throw new RangeError('Invalid provider model');
}
function validateCredential(credential:unknown):asserts credential is string {
  if(typeof credential!=='string' || credential.trim()!==credential) throw new RangeError('Invalid provider credential');
}
function validateConfiguration(input:AiConfiguration,options:ConfigurationOptions):string {
  validateProvider(input.provider);
  validateModel(input.model);
  validateCredential(input.credential);
  const endpoint=validateAiEndpoint(input.endpoint,options.appOrigin,options.allowedHosts);
  validateProviderEndpoint(input.provider,endpoint);
  if(containsCredential(endpoint,input.credential) || containsCredential(input.model,input.credential)) throw new RangeError('Keep the provider key out of the endpoint');
  return endpoint;
}
type Owner=Pick<FinancialContext,'ledgerId'|'userId'>;
const owned='ledger_id=? AND user_id=? AND provider=?';
/** The other AI functions check their own marks. The one consent sets them, and withdrawing it clears them. */
export function mirrorAiConsent(db:D1Database,{ledgerId,userId}:Owner,{provider,merchantSummary,transactionDetails}:PulseSharing) {
  if(merchantSummary&&transactionDetails) return [db.prepare(`UPDATE ai_credentials AS c SET sharing_confirmed=1 WHERE ${owned} AND ${consented}`).bind(ledgerId,userId,provider)];
  if(merchantSummary||transactionDetails) return [];
  return [db.prepare(`UPDATE ai_credentials SET sharing_confirmed=0 WHERE ${owned}`).bind(ledgerId,userId,provider),
    db.prepare('UPDATE ai_sharing_settings SET detailed_transactions=0,revision=revision+1 WHERE ledger_id=? AND user_id=? AND detailed_transactions=1').bind(ledgerId,userId)];
}
// A new key or model at the same company keeps the consent. The database drops it with the old key, so it is saved again in the same step,
// unless the person changed their settings in between.
async function consentRenewal(db:D1Database,context:Owner,provider:AiProvider,revision:string) {
  const {ledgerId,userId}=context;
  const before=await db.prepare(`SELECT p.revision FROM pulse_settings p JOIN ai_credentials c ON c.ledger_id=p.ledger_id AND c.user_id=p.user_id
    WHERE c.ledger_id=? AND c.user_id=? AND c.provider=? AND ${consented}`).bind(ledgerId,userId,provider).first<number>('revision');
  if(before===null) return [];
  return [db.prepare(`INSERT INTO pulse_sharing(ledger_id,user_id,provider,configuration_revision,merchant_summary,transaction_details)
    SELECT ledger_id,user_id,?,?,1,1 FROM pulse_settings WHERE ledger_id=? AND user_id=? AND revision=?`).bind(provider,revision,ledgerId,userId,before+1),
    ...mirrorAiConsent(db,context,{provider,configurationRevision:revision,merchantSummary:true,transactionDetails:true})];
}
export async function saveAiConfiguration(db:D1Database,context:FinancialContext,input:AiConfiguration,options:ConfigurationOptions) {
  const endpoint=validateConfiguration(input,options);
  const sealed=await sealAiCredential(input.credential,options.secret,{userId:context.userId,ledgerId:context.ledgerId,provider:input.provider});
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const revision=crypto.randomUUID();
  const renewal=await consentRenewal(db,context,input.provider,revision);
  // D1 counts the reset triggers' writes in meta.changes. Check the credential row itself.
  const saving=db.prepare(`INSERT INTO ai_credentials(ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed) SELECT ?,?,?,?,?,?,?,?,? WHERE ${authority.sql}
    ON CONFLICT(ledger_id,user_id,provider) DO UPDATE SET endpoint=excluded.endpoint,model=excluded.model,ciphertext=excluded.ciphertext,iv=excluded.iv,revision=excluded.revision,sharing_confirmed=excluded.sharing_confirmed WHERE ${authority.sql}`)
    .bind(context.ledgerId,context.userId,input.provider,endpoint,input.model,sealed.ciphertext,sealed.iv,revision,Number(input.sharingConfirmed===true),...authority.bindings,...authority.bindings);
  await db.batch([saving,...renewal]);
  const saved=await db.prepare(`SELECT revision FROM ai_credentials WHERE ${owned}`).bind(context.ledgerId,context.userId,input.provider).first<string>('revision');
  if(saved!==revision) throw new Error('AI settings authority invalid');
}
export async function confirmAiSharing(db:D1Database,context:FinancialContext,provider:unknown,revision:unknown) {
  validateProvider(provider);
  if(typeof revision!=='string') throw new RangeError('Provider revision required');
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const result=await db.prepare(`UPDATE ai_credentials SET sharing_confirmed=1 WHERE ledger_id=? AND user_id=? AND provider=? AND revision=? AND ${authority.sql}`)
    .bind(context.ledgerId,context.userId,provider,revision,...authority.bindings).run();
  if(result.meta?.changes!==1) throw new RangeError('Provider settings changed; review the request again');
}
export async function removeAiConfiguration(db:D1Database,context:FinancialContext,provider:AiProvider) {
  validateProvider(provider);
  const authority=financialAuthorityPredicate(context,'preferences:write');
  await db.prepare(`DELETE FROM ai_credentials WHERE ledger_id=? AND user_id=? AND provider=? AND ${authority.sql}`).bind(context.ledgerId,context.userId,provider,...authority.bindings).run();
}
export async function readAiSharing(db:D1Database,context:FinancialContext):Promise<boolean> {
  const authority=financialAuthorityPredicate(context,'ledger:read');
  const row=await db.prepare(`SELECT detailed_transactions FROM ai_sharing_settings WHERE ledger_id=? AND user_id=? AND ${authority.sql}`).bind(context.ledgerId,context.userId,...authority.bindings).first<{detailed_transactions:number}>();
  return row?.detailed_transactions===1;
}
/** The one consent: both kinds of facts, for the company and the key or model that are in use now. */
export async function readAiConsent(db:D1Database,{ledgerId,userId}:Owner,provider:AiProvider):Promise<boolean> {
  return Boolean(await db.prepare(`SELECT 1 FROM ai_credentials c WHERE c.ledger_id=? AND c.user_id=? AND c.provider=? AND ${consented}`).bind(ledgerId,userId,provider).first());
}

/**
 * Saved yes for one company and current revision, for senders whose
 * configuration is not an ai_credentials row (Microsoft OCR: 'azure').
 */
export async function readSavedAiConsent(db:D1Database,{ledgerId,userId}:Owner,provider:string,revision:string):Promise<boolean> {
  if(!revision.trim()) return false;
  return Boolean(await db.prepare(`SELECT 1 FROM pulse_sharing WHERE ledger_id=? AND user_id=? AND provider=? AND configuration_revision=? AND merchant_summary=1 AND transaction_details=1`)
    .bind(ledgerId,userId,provider,revision).first());
}
export async function setAiSharing(db:D1Database,context:FinancialContext,enabled:boolean) {
  if(typeof enabled!=='boolean') throw new RangeError('Invalid sharing setting');
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const result=await db.prepare(`INSERT INTO ai_sharing_settings(ledger_id,user_id,detailed_transactions) SELECT ?,?,? WHERE ${authority.sql}
    ON CONFLICT(ledger_id,user_id) DO UPDATE SET detailed_transactions=excluded.detailed_transactions,revision=ai_sharing_settings.revision+1 WHERE ${authority.sql}`)
    .bind(context.ledgerId,context.userId,enabled?1:0,...authority.bindings,...authority.bindings).run();
  if(result.meta?.changes!==1) throw new Error('AI settings authority invalid');
}

export async function readAiAnalysisPreferences(db:D1Database,context:FinancialContext):Promise<AiAnalysisPreferences> {
  const authority=financialAuthorityPredicate(context,'ledger:read');
  const row=await db.prepare(`SELECT merchant_summary,transaction_details,revision FROM ai_analysis_preferences WHERE ledger_id=? AND user_id=? AND ${authority.sql}`)
    .bind(context.ledgerId,context.userId,...authority.bindings)
    .first<{merchant_summary:number;transaction_details:number;revision:number}>();
  return {
    merchantSummary:row?.merchant_summary===1,
    transactionDetails:row?.transaction_details===1,
    revision:row?.revision??1,
  };
}

function preferenceFlag(value:unknown,name:string):boolean {
  if(typeof value!=='boolean') throw new RangeError(`${name} must be a boolean`);
  return value;
}

function assertPreferenceRevision(expected:number|undefined,current:number) {
  if(expected!==undefined && expected!==current) throw analysisInputError('AI analysis preferences changed; review the request again');
}

async function persistAiAnalysisPreferences(db:D1Database,context:FinancialContext,{merchantSummary,transactionDetails}:AiAnalysisPreferenceUpdate,current:number) {
  const authority=financialAuthorityPredicate(context,'preferences:write');
  const result=await db.prepare(`INSERT INTO ai_analysis_preferences(ledger_id,user_id,merchant_summary,transaction_details,revision)
    SELECT ?,?,?,?,? WHERE ${authority.sql}
    ON CONFLICT(ledger_id,user_id) DO UPDATE SET merchant_summary=excluded.merchant_summary,transaction_details=excluded.transaction_details,revision=ai_analysis_preferences.revision+1
    WHERE ${authority.sql} AND ai_analysis_preferences.revision=?`)
    .bind(context.ledgerId,context.userId,merchantSummary?1:0,transactionDetails?1:0,current+1,...authority.bindings,...authority.bindings,current)
    .run();
  if(result.meta?.changes!==1) throw new Error('AI settings authority invalid');
}

export async function updateAiAnalysisPreferences(db:D1Database,context:FinancialContext,input:AiAnalysisPreferenceUpdate):Promise<AiAnalysisPreferences> {
  const merchantSummary=preferenceFlag(input.merchantSummary,'merchantSummary');
  const transactionDetails=preferenceFlag(input.transactionDetails,'transactionDetails');
  const current=await readAiAnalysisPreferences(db,context);
  assertPreferenceRevision(input.expectedRevision,current.revision);
  await persistAiAnalysisPreferences(db,context,{merchantSummary,transactionDetails},current.revision);
  return readAiAnalysisPreferences(db,context);
}
