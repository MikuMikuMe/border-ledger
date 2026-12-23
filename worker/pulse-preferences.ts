import {memoryRecord,pulseSettings,type PulseEdit,type PulseForget,type PulseMemoryInput,type PulseSettings} from '../shared/pulse-preferences';
import type {Route} from './ai-http-common';
import {mirrorAiConsent} from './ai-store';
import {analysisInputError} from './ai-input-error';
import {isReviewStateConflict,reviewStateGuard} from './review-publication';
import {LedgerAccessError} from './tenant-context';
import {pulseConfiguration} from './pulse-text';

type Guard={sql:string;bindings:unknown[]};
type StoredSettings={memory:string;sharing:string;learningPaused:number;remindersDisabled:number};
type Fingerprint={revision:number;created_at:number;value_json:string};
type PreferenceDecision={kind:'local';disclosure:PulseEdit|PulseForget;fingerprint?:Fingerprint;configuration?:NonNullable<Awaited<ReturnType<typeof pulseConfiguration>>>};
const scope='ledger_id=? AND user_id=?';

// Settings and records must come from one snapshot, including a concurrent Forget.
const projection=`SELECT COALESCE(default_screen,'chart') AS defaultScreen,
  COALESCE(revision,1) AS revision,COALESCE(forget_generation,0) AS forgetGeneration,
  COALESCE(learning_paused,1) AS learningPaused,COALESCE(reminders_disabled,1) AS remindersDisabled,
  (SELECT json_group_array(json_object('itemId',item_id,'value',json(value_json),'origin',origin,
    'createdAt',created_at,'lastUsedAt',last_used_at,'expiresAt',expires_at,'revision',revision) ORDER BY item_id)
    FROM pulse_memory WHERE ledger_id=s.ledger_id AND user_id=s.user_id AND expires_at>unixepoch()) AS memory,
  (SELECT json_group_array(json_object('provider',provider,'configurationRevision',configuration_revision,
    'merchantSummary',json(iif(merchant_summary,'true','false')),
    'transactionDetails',json(iif(transaction_details,'true','false'))) ORDER BY provider)
    FROM pulse_sharing WHERE ledger_id=s.ledger_id AND user_id=s.user_id) AS sharing
  FROM (SELECT 1) LEFT JOIN pulse_settings s ON ${scope}`;

function activeMemory(raw:string){
  const items:unknown[]=JSON.parse(raw);
  return items.flatMap(item=>{
    try {return [memoryRecord(item)];}
    catch(error){
      // Legacy untyped entries may still be forgotten but must never reach a client or provider.
      if(error instanceof RangeError) return [];
      throw error;
    }
  });
}
export async function settings({db,context}:Route,guard:Guard):Promise<PulseSettings>{
  const {ledgerId,userId}=context;
  const row=await db.prepare(`${projection} WHERE ${guard.sql}`)
    .bind(ledgerId,userId,...guard.bindings).first<StoredSettings>();
  if(!row) throw new LedgerAccessError();
  return pulseSettings({...row,ledgerId,userId,learningPaused:row.learningPaused===1,remindersDisabled:row.remindersDisabled===1,
    memory:activeMemory(row.memory),sharing:JSON.parse(row.sharing)});
}

function validExpiry(expiresAt:number){
  const now=Math.floor(Date.now()/1000);
  if(expiresAt<=now || expiresAt>now+366*86400) throw analysisInputError('Choose an expiry within one year.');
}
function activeItem(current:PulseSettings,change:PulseEdit){
  if('useItem' in change) return current.memory.some(item=>item.itemId===change.useItem);
  if(!('remember' in change)) return true;
  const {itemId,expiresAt}=change.remember;
  validExpiry(expiresAt);
  return !itemId || current.memory.some(item=>item.itemId===itemId);
}
async function ocrRevision(route:Route,provider:string){
  return route.db.prepare('SELECT revision FROM receipt_ocr_settings WHERE ledger_id=? AND user_id=? AND provider=?')
    .bind(route.context.ledgerId,route.context.userId,provider).first<{revision:string}>();
}
async function revisionMatches(route:Route,provider:string,expectedRevision:string){
  const ocr=await ocrRevision(route,provider);
  return ocr?.revision===expectedRevision;
}
async function configurationDecision(route:Route,provider:string,expectedRevision:string,decision:PreferenceDecision):Promise<PreferenceDecision|null>{
  const configuration=await pulseConfiguration(route,provider as never);
  return configuration?.revision===expectedRevision?{...decision,configuration}:null;
}
async function prepareSharing(route:Route,change:PulseEdit,decision:PreferenceDecision):Promise<PreferenceDecision|null>{
  const sharing=(change as Extract<PulseEdit,{sharing:unknown}>).sharing as {provider:string;configurationRevision:string};
  if(sharing.provider==='azure')return await revisionMatches(route,'azure',sharing.configurationRevision)?decision:null;
  // Receipt OCR for openai/anthropic has its own revision when there is no chat row.
  if(await revisionMatches(route,sharing.provider,sharing.configurationRevision))
    return await configurationDecision(route,sharing.provider,sharing.configurationRevision,decision)??decision;
  return configurationDecision(route,sharing.provider,sharing.configurationRevision,decision);
}
async function prepareEdit(route:Route,change:PulseEdit,current:PulseSettings):Promise<PreferenceDecision|null>{
  if(!activeItem(current,change)) return null;
  const decision={kind:'local',disclosure:change} as const;
  if(!('sharing' in change)) return decision;
  return prepareSharing(route,change,decision);
}
async function prepareForget({db,context}:Route,change:PulseForget):Promise<PreferenceDecision|null>{
  const decision={kind:'local',disclosure:change} as const;
  if(!('itemId' in change)) return decision;
  const fingerprint=await db.prepare(`SELECT revision,created_at,value_json FROM pulse_memory WHERE ${scope} AND item_id=?`)
    .bind(context.ledgerId,context.userId,change.itemId).first<Fingerprint>();
  return fingerprint?{...decision,fingerprint}:null;
}
export async function preparePreference(route:Route,change:PulseEdit|PulseForget,current:PulseSettings):Promise<PreferenceDecision|null>{
  if(change.expectedRevision!==current.revision) return null;
  if(change.expectedGeneration!==undefined && change.expectedGeneration!==current.forgetGeneration) return null;
  return change.kind==='edit'?prepareEdit(route,change,current):prepareForget(route,change);
}

function memoryGuard({itemId,expiresAt}:PulseMemoryInput):Guard{
  if(itemId) return {sql:`SELECT 1 FROM pulse_memory WHERE ${scope} AND item_id=? AND expires_at>unixepoch()
    AND ?>unixepoch()`,bindings:[itemId,expiresAt]};
  // Hidden legacy rows count toward the same database limit until cleared.
  return {sql:`SELECT count(*) FROM pulse_memory WHERE ${scope} AND expires_at>unixepoch()
    HAVING count(*)<64 AND ?>unixepoch()`,bindings:[expiresAt]};
}
function ocrSharingGuard(provider:string,revision:string):Guard{
  return {sql:`SELECT 1 FROM receipt_ocr_settings WHERE ${scope} AND provider=? AND revision=?`,bindings:[provider,revision]};
}
function sharingGuard(provider:string,{endpoint,model,ciphertext,iv,revision}:NonNullable<PreferenceDecision['configuration']>):Guard{
  return {sql:`SELECT 1 FROM ai_credentials WHERE ${scope} AND provider=? AND revision=?
    AND endpoint=? AND model=? AND ciphertext=? AND iv=?`,bindings:[provider,revision,endpoint,model,ciphertext,iv]};
}
function sharingItem(decision:PreferenceDecision):Guard|null{
  const {disclosure:change}=decision;
  if(!('sharing' in change))return null;
  if(!decision.configuration)return ocrSharingGuard(change.sharing.provider,change.sharing.configurationRevision);
  return sharingGuard(change.sharing.provider,decision.configuration);
}
function unchangedItem(route:Route,decision:PreferenceDecision):Guard|null{
  const sharing=sharingItem(decision);
  if(sharing)return sharing;
  const {disclosure:change,fingerprint}=decision;
  if('itemId' in change && fingerprint){
    return {sql:`SELECT 1 FROM pulse_memory WHERE ${scope} AND item_id=? AND revision=? AND created_at=? AND value_json=?`,
      bindings:[change.itemId,fingerprint.revision,fingerprint.created_at,fingerprint.value_json]};
  }
  if('remember' in change) return memoryGuard(change.remember);
  if('useItem' in change) return {sql:`SELECT 1 FROM pulse_memory WHERE ${scope} AND item_id=? AND expires_at>unixepoch()`,bindings:[change.useItem]};
  return null;
}
export function preferenceGuard(route:Route,decision:PreferenceDecision,guard:Guard):Guard{
  const {context}=route;
  const item=unchangedItem(route,decision);
  if(!item) return guard;
  return {sql:guard.sql+' AND EXISTS ('+item.sql+')',
    bindings:[...guard.bindings,context.ledgerId,context.userId,...item.bindings]};
}

function remember({db,context}:Route,input:PulseMemoryInput){
  const ids=[context.ledgerId,context.userId];
  const kind=input.value.type==='question'?'question':'preference';
  const data=[kind,input.origin,JSON.stringify(input.value),input.expiresAt];
  if(input.itemId) return db.prepare(`UPDATE pulse_memory SET kind=?,origin=?,value_json=?,expires_at=?,
    revision=revision+1,last_used_at=NULL WHERE ${scope} AND item_id=?`).bind(...data,...ids,input.itemId);
  return db.prepare(`INSERT INTO pulse_memory(ledger_id,user_id,item_id,kind,origin,value_json,expires_at)
    VALUES(?,?,lower(hex(randomblob(16))),?,?,?,?)`).bind(...ids,...data);
}
function profileStatement({db,context:{ledgerId,userId}}:Route,change:PulseEdit){
  return db.prepare(`UPDATE pulse_settings SET revision=revision+1,default_screen=COALESCE(?,default_screen),
    learning_paused=COALESCE(?,learning_paused),reminders_disabled=COALESCE(?,reminders_disabled) WHERE ${scope}`)
    .bind('defaultScreen' in change?change.defaultScreen:null,'learningPaused' in change?Number(change.learningPaused):null,
      'remindersDisabled' in change?Number(change.remindersDisabled):null,ledgerId,userId);
}
function editStatements(route:Route,change:PulseEdit){
  const {db,context:{ledgerId,userId}}=route;
  const ids=[ledgerId,userId];
  const profile=profileStatement(route,change);
  if('sharing' in change){
    const {provider,configurationRevision,merchantSummary,transactionDetails}=change.sharing;
    return [profile,db.prepare(`INSERT INTO pulse_sharing(ledger_id,user_id,provider,configuration_revision,merchant_summary,transaction_details)
      VALUES(?,?,?,?,?,?) ON CONFLICT(ledger_id,user_id,provider) DO UPDATE SET configuration_revision=excluded.configuration_revision,
      merchant_summary=excluded.merchant_summary,transaction_details=excluded.transaction_details`)
      .bind(...ids,provider,configurationRevision,Number(merchantSummary),Number(transactionDetails)),...mirrorAiConsent(db,route.context,change.sharing)];
  }
  if('useItem' in change) return [profile,db.prepare(`UPDATE pulse_memory SET last_used_at=unixepoch() WHERE ${scope} AND item_id=?`).bind(...ids,change.useItem)];
  if('remember' in change) return [profile,db.prepare(`DELETE FROM pulse_memory WHERE ${scope} AND expires_at<=unixepoch()`).bind(...ids),
    remember(route,change.remember)];
  return [profile];
}

function forgetStatements({db,context}:Route,change:PulseForget){
  const ids=[context.ledgerId,context.userId];
  if('itemId' in change) return [db.prepare(`DELETE FROM pulse_memory WHERE ${scope} AND item_id=?`).bind(...ids,change.itemId)];
  // DELETE advances the generation per row. Even an empty Clear must invalidate offline edits.
  return [
    db.prepare(`UPDATE pulse_settings SET forget_generation=forget_generation+1,revision=revision+1
      WHERE ${scope} AND NOT EXISTS (SELECT 1 FROM pulse_memory WHERE ${scope})`).bind(...ids,...ids),
    db.prepare(`DELETE FROM pulse_memory WHERE ${scope}`).bind(...ids),
  ];
}

export async function applyPreference(route:Route,change:PulseEdit|PulseForget,guard:Guard){
  const {db,context}=route;
  const writes=change.kind==='edit'?editStatements(route,change):forgetStatements(route,change);
  try {
    await db.batch([
      reviewStateGuard(db,context,guard.sql,guard.bindings),
      db.prepare('INSERT INTO pulse_settings(ledger_id,user_id) VALUES(?,?) ON CONFLICT DO NOTHING').bind(context.ledgerId,context.userId),
      ...writes,
    ]);
    return true;
  } catch(error){
    if(isReviewStateConflict(error)) return false;
    throw error;
  }
}
