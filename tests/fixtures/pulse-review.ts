import type {D1Database} from '../../worker/db-types';
import {appendAlertEventBatch,appendAlertProjection} from '../../worker/alert-store';
import {OWNER_LEDGER,seedTenants} from '../helpers/tenants';

export async function seedReview(db:D1Database,competing=false,bankReference?:string) {
  await seedTenants(db);
  const run=(sql:string,...values:unknown[])=>db.prepare(sql).bind(...values).run();
  await run("INSERT INTO source_profiles(id,provider,source_kind,display_name,parser_version,status) VALUES('review-profile','bank','email','Example','v1','approved')");
  const merchant=competing?'Metro Transit':'Sephora';
  const event={id:'review-event',eventId:'review-event',observationId:'review-observation',sourceProfileId:'review-profile',
    parserVersion:'v1',notificationPostedAt:'2026-12-12T19:42:09Z',capturedAt:'2026-12-12T19:42:11Z',eventTimeBasis:'notification_posted',
    eventType:'purchase_notice',direction:'outflow',accountId:'owner-account',eventMoneyCurrency:'CAD',eventMoneyAmountMinor:3000,
    bankReference,amountsJson:'[]',feeTreatment:'unknown',completenessJson:'{}',payloadDigest:'review-digest',merchant} as const;
  await appendAlertEventBatch(db,OWNER_LEDGER,[event]);
  await run("UPDATE transactions SET source='alert',status='needs_review',merchant=?,amount_minor=-3000,date='2026-12-12' WHERE id='owner-tx-1'",merchant);
  await run("UPDATE transactions SET source='statement',merchant=?,amount_minor=?,date='2026-12-13' WHERE id='owner-tx-2'",competing?'Metro Market':'Sephora Canada',competing?-3100:-3000);
  await appendAlertProjection(db,OWNER_LEDGER,{id:'pending',eventId:event.eventId,transactionId:'owner-tx-1',state:'needs_review',reasonCodes:['possible_duplicate'],revision:1});
  await run(`INSERT INTO transaction_source_records(id,source_kind,identity_key,transaction_id,account_id,file_sha256,row_index,content_digest)
    VALUES('posted','statement','posted','owner-tx-2','owner-account','file',0,'digest')`);
  await run(`INSERT INTO transaction_source_records(id,source_kind,identity_key,transaction_id,account_id,event_id,content_digest)
    SELECT 'original','alert','original','owner-tx-1','owner-account',event_id,'digest' FROM alert_events WHERE ledger_id='personal'`);
  await run(`INSERT INTO statement_reconciliation_candidates(id,source_record_id,statement_transaction_id,candidate_transaction_id,score,evidence_basis)
    VALUES('comparison','posted','owner-tx-2','owner-tx-1',91,'candidate_rank')`);
  return event;
}

export async function seedReversal(db:D1Database,bankReference='AUTH-112'){
  const purchase=await seedReview(db,false,'AUTH-112');
  await db.prepare("UPDATE transactions SET status='provisional' WHERE id='owner-tx-1'").run();
  await db.prepare("UPDATE alert_projections SET state='provisional',counted_currency='CAD',counted_amount_minor=3000 WHERE id='pending'").run();
  await appendAlertEventBatch(db,OWNER_LEDGER,[{...purchase,id:'reversal',eventId:'reversal',observationId:'reverse-observation',
    bankReference,eventType:'authorization_reversal',direction:'none',eventMoneyAmountMinor:500,payloadDigest:'reverse-digest'}]);
  await appendAlertProjection(db,OWNER_LEDGER,{id:'cancel',eventId:'reversal',state:'needs_review',reasonCodes:['orphan_reversal'],revision:1});
}
