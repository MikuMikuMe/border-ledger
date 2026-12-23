import type {D1Database} from './db-types';
import type {FinancialContext} from './financial-authority';

/** One consent covers all AI use. The two switches of the sharing settings, both on, are that consent. Binds the ledger and the user. */
export const aiConsent='SELECT 1 FROM pulse_sharing s WHERE s.ledger_id=? AND s.user_id=? AND s.merchant_summary=1 AND s.transaction_details=1';
export async function allowsAi(db:D1Database,{ledgerId,userId}:FinancialContext) {
  return Boolean(await db.prepare(aiConsent).bind(ledgerId,userId).first());
}
/** One consent covers all AI use, but only for the provider it was given to.
 *  An older app confirms each receipt for its own provider. That still counts.
 *  A request that says no for this scan (confirmed === false with no items) is refused
 *  unless the one consent for that provider is on; an explicit per-scan yes always counts. */
export async function allowsAiFor(db:D1Database,{ledgerId,userId}:FinancialContext,provider:string) {
  return Boolean(await db.prepare(`SELECT 1 FROM pulse_sharing s WHERE s.ledger_id=? AND s.user_id=? AND s.provider=? AND s.merchant_summary=1 AND s.transaction_details=1`).bind(ledgerId,userId,provider).first());
}
export async function requireReceiptConsent(db:D1Database,context:FinancialContext,confirmed:unknown,provider?:string) {
  if(confirmed===true)return;
  if(provider) {
    if(await allowsAiFor(db,context,provider))return;
  } else if(await allowsAi(db,context))return;
  throw new RangeError('Confirm receipt sharing first');
}
