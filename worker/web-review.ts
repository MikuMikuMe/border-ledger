import type {D1Database} from './db-types';
import type {LedgerContext} from './tenant-context';
import {applyMobileAlertReview,readMobileAlertPage} from './mobile-review';
import {boundedId,invalid} from './mobile-review-input';
import {assertFinancialAuthority} from './financial-authority';
import {notSupersededAlertTransactionPredicate} from './ledger-reports';

// Alert projections are authoritative even when a preserved source row still has needs_review status.
export async function reviewNoticeCount(db:D1Database,context:LedgerContext) {
  await assertFinancialAuthority(db,context,'ledger:read');
  const result=await db.prepare(`SELECT (
      SELECT count(*) FROM alert_projections p WHERE p.ledger_id=? AND p.state='needs_review'
      AND (p.transaction_id IS NULL OR EXISTS (
        SELECT 1 FROM effective_transactions t WHERE t.ledger_id=p.ledger_id AND t.id=p.transaction_id))
    ) + (
      SELECT count(*) FROM effective_transactions t WHERE t.ledger_id=? AND t.status='needs_review'
      AND ${notSupersededAlertTransactionPredicate('t')}
      AND NOT EXISTS (SELECT 1 FROM alert_projections p WHERE p.ledger_id=t.ledger_id AND p.transaction_id=t.id)
    ) AS notices`).bind(context.ledgerId,context.ledgerId).first<{notices:number}>();
  await assertFinancialAuthority(db,context,'ledger:read');
  if(!result)throw Error('Review count unavailable');
  return result.notices;
}

export async function readWebReview(db:D1Database,context:LedgerContext,params:URLSearchParams) {
  const page=await readMobileAlertPage(db,context,params);
  return {...page,reviewCount:await reviewNoticeCount(db,context)};
}

export async function decideWebReview(db:D1Database,context:LedgerContext,body:unknown) {
  if(!body||typeof body!=='object')invalid('Invalid alert decision.');
  if(Array.isArray(body))invalid('Invalid alert decision.');
  const {eventId,...decision}=body as Record<string,unknown>;
  return applyMobileAlertReview(db,context,boundedId(eventId,'eventId'),decision);
}
