import { assertCaptureAuthority, assertCaptureScope, captureScopePredicate, capturePublicationGuard, immutableCaptureContext } from './capture-authority';
import { ledgerScopedIdentifier } from './ledger-identifiers';
import { deriveAlertProjection, type BankAlertEventInput, type InstrumentMapping } from '../src/domain/bank-alerts';
import { getCurrencyMeta } from '../src/domain/currencies';
import { type CaptureScopeRecord, normalizeRfc3339Instant, requestDigest, assertCaptureEventScope, type CaptureContext } from './mobile-auth';
import { parseAlertBatch, type ValidationFailure } from './alert-ingestion-input';
import type { D1Database, D1Result, D1Statement } from './db-types';
import { findAlertStatementMatches, isReconciliationUniqueConflict, type AlertStatementMatch } from './reconciliation-store';

export { ALERT_EVENT_ID, AlertBatchError, parseAlertBatch } from './alert-ingestion-input';

export type IngestProjectionState = 'provisional' | 'non_spending' | 'needs_review' | 'voided' | 'superseded' | 'rejected';
export type IngestAckStatus = 'accepted' | 'replayed' | 'rejected' | 'conflict';

export interface IngestAck {
  eventId: string;
  status: IngestAckStatus;
  receiptId: string | null;
  revision: number | null;
  projectionState: IngestProjectionState | null;
  reasonCodes: string[];
  error: { code: string; message: string; retryable: boolean } | null;
}

export interface IngestBatchResponse {
  acks: IngestAck[];
}

interface ScopedEvent {
  context:CaptureContext;
  internalId:string;
  event: BankAlertEventInput;
  digest: string;
  accountId: string;
  scopeCurrency: string;
  deviceId: string;
  mapping: InstrumentMapping;
}

interface ExistingReceiptRow {
  event_id: string;
  device_id: string | null;
  payload_digest: string;
  projection_id: string | null;
  projection_state: IngestProjectionState | null;
  reason_codes_json: string | null;
  revision: number | null;
}

interface StatementResolution {
  candidates: AlertStatementMatch[];
  auto: AlertStatementMatch | null;
}

function rejection(eventId: string, reasonCodes: string[]): IngestAck {
  return { eventId, status: 'rejected', receiptId: null, revision: null, projectionState: null, reasonCodes, error: { code: reasonCodes[0] ?? 'validation_failed', message: 'The event was rejected.', retryable: false } };
}

function receipt(row: ExistingReceiptRow, status: 'accepted' | 'replayed'): IngestAck {
  let reasonCodes: string[] = [];
  try { reasonCodes = row.reason_codes_json ? JSON.parse(row.reason_codes_json) as string[] : []; } catch { reasonCodes = ['invalid_receipt']; }
  return { eventId: row.event_id, status, receiptId: row.projection_id ? row.event_id : null, revision: row.revision, projectionState: row.projection_state, reasonCodes, error: null };
}

function conflict(eventId: string): IngestAck {
  return { eventId, status: 'conflict', receiptId: null, revision: null, projectionState: null, reasonCodes: ['idempotency_conflict'], error: { code: 'idempotency_conflict', message: 'The event ID is already bound to different content.', retryable: false } };
}

async function activeEventScopes(db: D1Database, context: CaptureContext, event: BankAlertEventInput) {
  const scopes: CaptureScopeRecord[] = [];
  const currency = event.eventMoney?.currency;
  for (const scope of context.sourceScopes) {
    if (scope.sourceProfileId !== event.sourceProfileId) continue;
    if (currency !== undefined && scope.currency !== currency) continue;
    const guard = captureScopePredicate(context, scope);
    if (await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first()) scopes.push(scope);
  }
  return scopes;
}

function scopeHintMatches(scope: CaptureScopeRecord, hint: BankAlertEventInput['instrumentHint']) {
  const sameKind = (scope.instrumentHint?.kind ?? 'none') === (hint?.kind ?? 'none');
  const sameValue = (scope.instrumentHint?.value ?? '') === (hint?.value ?? '');
  return sameKind && sameValue;
}

function uniquelyMatchedScope(scopes: CaptureScopeRecord[], hint: BankAlertEventInput['instrumentHint']) {
  const matching = scopes.filter(scope => scopeHintMatches(scope, hint));
  const accounts = new Set(matching.map(scope => scope.accountId));
  return accounts.size === 1 ? matching[0] : undefined;
}

async function resolveScopedEvent(db: D1Database, context: CaptureContext, event: BankAlertEventInput, digest: string): Promise<ScopedEvent | ValidationFailure> {
  if (event.eventMoney && getCurrencyMeta(event.eventMoney.currency) === null) return { eventId: event.eventId, reasonCodes: ['invalid_currency'] };
  const scopes = await activeEventScopes(db, context, event);
  const scope = uniquelyMatchedScope(scopes, event.instrumentHint);
  if (!scope) return { eventId: event.eventId, reasonCodes: ['out_of_scope'] };
  const { accountId, currency } = scope;
  const instrumentHint = event.instrumentHint ?? null;
  await assertCaptureEventScope(db, context, { sourceProfileId: event.sourceProfileId, accountId, currency, instrumentHint });
  return {
    context,
    internalId: await ledgerScopedIdentifier(context, 'alert-event', event.eventId),
    event,
    digest,
    accountId,
    scopeCurrency: currency,
    deviceId: context.deviceId,
    mapping: { accountId, sourceProfileId: event.sourceProfileId, approved: true, allowedCurrencies: [...new Set(scopes.map(candidate => candidate.currency))], instrumentHint },
  };
}

async function existingReceipt(db:D1Database,context:CaptureContext,eventId:string):Promise<ExistingReceiptRow|null> {
  return db.prepare(`SELECT COALESCE(e.raw_event_id,e.event_id) AS event_id,e.payload_digest,p.id AS projection_id,p.state AS projection_state,p.reason_codes_json,p.revision,e.device_id
    FROM alert_events e LEFT JOIN alert_projections p ON p.event_id=e.id AND p.ledger_id=e.ledger_id
    WHERE e.ledger_id=? AND COALESCE(e.raw_event_id,e.event_id)=? AND e.device_id=?`).bind(
      context.ledgerId,
      eventId,
      context.deviceId,
    ).first<ExistingReceiptRow>();
}
async function existingEventOwner(db:D1Database,context:CaptureContext,eventId:string) {
  return db.prepare('SELECT payload_digest,device_id FROM alert_events WHERE ledger_id=? AND COALESCE(raw_event_id,event_id)=?').bind(
    context.ledgerId,
    eventId,
  ).first<{payload_digest:string;device_id:string|null}>();
}
function bankTimeBindings(time: BankAlertEventInput['bankDisplayedTime']) {
  return [time?.localDateTime ?? null, time?.zone ?? null, time?.precision ?? null, time?.yearProvenance ?? null];
}

function eventInsert(db:D1Database,scoped:ScopedEvent) {
  const event = scoped.event;
  return db.prepare(`INSERT INTO alert_events
    (id,ledger_id,device_id,event_id,raw_event_id,observation_id,source_profile_id,parser_version,notification_posted_at,captured_at,
    event_time_basis,event_type,direction,instrument_hint_kind,instrument_hint_value,account_id,event_money_currency,event_money_amount_minor,
    primary_money_role,amounts_json,fee_treatment,bank_reference,bank_displayed_time,bank_displayed_zone,bank_displayed_precision,bank_year_provenance,merchant,completeness_json,payload_digest)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      scoped.internalId,
      scoped.context.ledgerId,
      scoped.deviceId,
      scoped.internalId,
      event.eventId,
      event.observationId,
      event.sourceProfileId,
      event.parserVersion,
      event.notificationPostedAt,
      event.capturedAt,
      event.eventTimeBasis,
      event.eventType,
      event.direction,
      event.instrumentHint?.kind??null,
      event.instrumentHint?.value??null,
      scoped.accountId,
      event.eventMoney?.currency??null,
      event.eventMoney?.amountMinor??null,
      event.primaryMoneyRole,
      JSON.stringify(event.amounts),
      event.feeTreatment,
      event.bankReference??null,
      ...bankTimeBindings(event.bankDisplayedTime),
      event.merchant??null,
      JSON.stringify(event.completeness),
      scoped.digest,
    );
}
function guarded(db:D1Database,scoped:ScopedEvent,sql:string,values:readonly unknown[]) {
  return db.prepare(`${sql} WHERE EXISTS (SELECT 1 FROM alert_events e WHERE e.ledger_id=? AND e.id=? AND e.device_id=? AND e.payload_digest=?)`).bind(
    ...values,
    scoped.context.ledgerId,
    scoped.internalId,
    scoped.deviceId,
    scoped.digest,
  );
}
function automaticConfirmationStatements(db:D1Database,scoped:ScopedEvent,match:AlertStatementMatch):D1Statement[] {
  const id = scoped.internalId;
  const ledger = scoped.context.ledgerId;
  const linkId=`alert-review:${encodeURIComponent(`${id}:${match.statementTransactionId}`)}`;
  const linkExists="EXISTS (SELECT 1 FROM alert_event_links WHERE id=? AND ledger_id=? AND relation='confirms')";
  return [
    db.prepare(`INSERT INTO alert_event_links(id,ledger_id,from_event_id,to_transaction_id,relation,evidence_basis,revision)
      SELECT ?,?,?,?,'confirms','bank_reference',2 WHERE EXISTS (SELECT 1 FROM alert_events e WHERE e.ledger_id=? AND e.id=? AND e.device_id=? AND e.payload_digest=?)
      AND NOT EXISTS (SELECT 1 FROM alert_event_links WHERE ledger_id=? AND relation='confirms' AND (from_event_id=? OR to_transaction_id=?))`)
      .bind(linkId,ledger,id,match.statementTransactionId,ledger,id,scoped.deviceId,scoped.digest,ledger,id,match.statementTransactionId),
    db.prepare(`UPDATE alert_projections SET transaction_id=?,state='superseded',reason_codes_json=?,counted_currency=NULL,counted_amount_minor=NULL,revision=2,updated_at=CURRENT_TIMESTAMP WHERE id=? AND ledger_id=? AND revision=1 AND ${linkExists}`).bind(
      match.statementTransactionId,
      JSON.stringify(['confirmed_elsewhere']),
      id,
      ledger,
      linkId,
      ledger,
    ),
    db.prepare(`UPDATE transactions SET status='confirmed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND ledger_id=? AND source='statement' AND ${linkExists}`).bind(
      match.statementTransactionId,
      ledger,
      linkId,
      ledger,
    ),
    db.prepare(`INSERT INTO alert_projection_provenance(id,ledger_id,projection_id,source_kind,source_id,basis,revision) SELECT ?,?,?,'statement',?,'statement',2 WHERE ${linkExists}`).bind(
      `${id}:statement:${match.sourceRecordId}:2`,
      ledger,
      id,
      match.sourceRecordId,
      linkId,
      ledger,
    ),
    db.prepare(`UPDATE transactions SET status='needs_review',updated_at=CURRENT_TIMESTAMP WHERE id=? AND ledger_id=? AND source='alert' AND (EXISTS (SELECT 1 FROM annotation_revisions WHERE transaction_id=? AND ledger_id=?) OR EXISTS (SELECT 1 FROM transaction_overrides WHERE transaction_id=transactions.id AND ledger_id=transactions.ledger_id)) AND ${linkExists}`).bind(
      id,
      ledger,
      id,
      ledger,
      linkId,
      ledger,
    ),
    db.prepare(`DELETE FROM transactions WHERE id=? AND ledger_id=? AND source='alert'
      AND NOT EXISTS (SELECT 1 FROM annotation_revisions WHERE transaction_id=? AND ledger_id=?)
      AND NOT EXISTS (SELECT 1 FROM transaction_overrides WHERE transaction_id=transactions.id AND ledger_id=transactions.ledger_id)
      AND NOT EXISTS (SELECT 1 FROM alert_projections WHERE transaction_id=? AND event_id<>? AND ledger_id=?)
      AND NOT EXISTS (SELECT 1 FROM alert_event_links WHERE to_transaction_id=? AND ledger_id=?) AND ${linkExists}`).bind(
        id,
        ledger,
        id,
        ledger,
        id,
        id,
        ledger,
        id,
        ledger,
        linkId,
        ledger,
      ),
  ];
}
function projectionStatements(db:D1Database,scoped:ScopedEvent,projection:ReturnType<typeof deriveAlertProjection>,resolution:StatementResolution):D1Statement[] {
  const id = scoped.internalId;
  const ledger = scoped.context.ledgerId;
  const transaction = projection.transaction;
  const statements: D1Statement[] = [];
  if(transaction) {
    statements.push(guarded(
      db,
      scoped,
      `INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,fx_lock_date) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?`,
      [
        id, ledger, transaction.accountId,
        transaction.date, transaction.merchant, transaction.amountMinor,
        transaction.currency, transaction.category, transaction.kind,
        transaction.status, transaction.source, transaction.fingerprint,
        transaction.date,
      ],
    ));
    statements.push(guarded(
      db,
      scoped,
      `INSERT INTO transaction_source_records(id,ledger_id,source_kind,identity_key,transaction_id,account_id,event_id,content_digest) SELECT ?,?,'alert',?,?,?,?,?`,
      [
        `source-record:${id}`, ledger, `alert:${ledger}:${id}`,
        id, transaction.accountId, id,
        scoped.digest,
      ],
    ));
  }
  statements.push(guarded(
    db,
    scoped,
    `INSERT INTO alert_projections(id,ledger_id,event_id,transaction_id,state,reason_codes_json,counted_currency,counted_amount_minor,revision) SELECT ?,?,?,?,?,?,?,?,1`,
    [
      id, ledger, id,
      transaction?id:null, projection.state, JSON.stringify(projection.reasonCodes),
      projection.countedMoney?.currency??null, projection.countedMoney?.amountMinor??null,
    ],
  ));
  statements.push(guarded(
    db,
    scoped,
    `INSERT INTO alert_projection_provenance(id,ledger_id,projection_id,source_kind,source_id,basis,revision) SELECT ?,?,?,'alert',?,'alert_event',1`,
    [
      `${id}:alert:${id}:1`, ledger, id,
      id,
    ],
  ));
  for(const match of resolution.candidates)statements.push(guarded(
    db,
    scoped,
    `INSERT INTO statement_reconciliation_candidates(id,ledger_id,source_record_id,statement_transaction_id,candidate_transaction_id,score,reason_codes_json,evidence_basis,status) SELECT ?,?,?,?,?,?,?,?,'open'`,
    [
      `statement-candidate:${encodeURIComponent(`${match.sourceRecordId}:${id}`)}`, ledger, match.sourceRecordId,
      match.statementTransactionId, id, match.score,
      JSON.stringify(match.reasonCodes), match.basis,
    ],
  ));
  if(resolution.auto&&transaction)statements.push(...automaticConfirmationStatements(db,scoped,resolution.auto));
  return statements;
}
function digestStatement(db:D1Database,scoped:ScopedEvent) {
  return guarded(
    db,
    scoped,
    `INSERT INTO alert_event_digests(event_id,ledger_id,algorithm,digest) SELECT ?,?,'payload-sha256',?`,
    [
      scoped.internalId,
      scoped.context.ledgerId,
      scoped.digest,
    ],
  );
}
function eventScope(scoped:ScopedEvent) {
  return {sourceProfileId:scoped.event.sourceProfileId,accountId:scoped.accountId,currency:scoped.scopeCurrency,instrumentHint:scoped.event.instrumentHint};
}
async function revalidateEvents(db:D1Database,context:CaptureContext,events:ScopedEvent[]) {
  await assertCaptureAuthority(db,context);
  for(const scoped of events)await assertCaptureScope(db,context,eventScope(scoped));
}

async function readStoredReceipts(db: D1Database, context: CaptureContext, eventIds: readonly string[]) {
  const rows = new Map<string, ExistingReceiptRow>();
  for (const eventId of eventIds) {
    const row = await existingReceipt(db, context, eventId);
    if (row) rows.set(eventId, row);
  }
  return rows;
}

async function resolveStatement(db: D1Database, scoped: ScopedEvent, projection: ReturnType<typeof deriveAlertProjection>, reserved: Set<string>): Promise<StatementResolution> {
  const transaction = projection.transaction;
  if (!transaction) return { candidates: [], auto: null };
  const matches = await findAlertStatementMatches(db, scoped.context, {
    accountId: scoped.accountId, date: transaction.date, merchant: transaction.merchant,
    amountMinor: transaction.amountMinor, currency: transaction.currency, kind: transaction.kind,
    bankReference: scoped.event.bankReference ?? null,
  });
  const bankMatches = matches.filter(match => match.basis === 'bank_reference');
  if (bankMatches.length !== 1 || reserved.has(bankMatches[0].statementTransactionId)) return { candidates: matches, auto: null };
  const match = bankMatches[0];
  const occupied = await db.prepare(`SELECT id FROM alert_event_links
    WHERE ledger_id = ? AND relation = 'confirms' AND to_transaction_id = ? LIMIT 1`)
    .bind(scoped.context.ledgerId, match.statementTransactionId).first();
  if (occupied) return { candidates: matches, auto: null };
  reserved.add(match.statementTransactionId);
  return { candidates: [match], auto: match };
}

function isAlertPublicationConflict(error: unknown) {
  return isReconciliationUniqueConflict(error)
    || (error instanceof Error && error.message.includes('alert event identity collision'));
}

function repeatedAcknowledgment(ack: IngestAck): IngestAck {
  if (ack.status === 'rejected' || ack.status === 'conflict') return { ...ack };
  const durableReceipt = ack.receiptId && ack.revision !== null;
  const publishedProjection = ack.projectionState !== null && ack.error === null;
  if (!durableReceipt || !publishedProjection) throw new Error('The repeated event has no durable receipt.');
  return { ...ack, status: 'replayed' };
}

function resolveAcknowledgments(acks: Array<IngestAck | null>, duplicates: Map<number, number>) {
  return acks.map((ack, index) => {
    const first = duplicates.get(index);
    if (first === undefined) return ack ?? rejection('event-' + index, ['invalid_event']);
    const resolved = acks[first];
    if (!resolved) throw new Error('The repeated event has no resolved acknowledgment.');
    return repeatedAcknowledgment(resolved);
  });
}

interface PendingEvent {
  index: number;
  scoped: ScopedEvent;
}

async function priorAcknowledgment(db: D1Database, scoped: ScopedEvent) {
  const { context, digest, event } = scoped;
  const existing = await existingReceipt(db, context, event.eventId);
  if (existing?.payload_digest === digest) return receipt(existing, 'replayed');
  if (existing || await existingEventOwner(db, context, event.eventId)) return conflict(event.eventId);
  return null;
}

async function classifyBatch(db: D1Database, context: CaptureContext, events: ReturnType<typeof parseAlertBatch>) {
  const acks: Array<IngestAck | null> = Array.from({ length: events.length }, () => null);
  const firstEvents = new Map<string, { digest: string; index: number }>();
  const duplicateIndexes = new Map<number, number>();
  const pending: PendingEvent[] = [];
  const touched: ScopedEvent[] = [];
  for (const [index, candidate] of events.entries()) {
    if ('reasonCodes' in candidate) {
      acks[index] = rejection(candidate.eventId, candidate.reasonCodes);
      continue;
    }
    const scoped = await resolveScopedEvent(db, context, candidate, await requestDigest(candidate));
    if ('reasonCodes' in scoped) {
      acks[index] = rejection(scoped.eventId, scoped.reasonCodes);
      continue;
    }
    touched.push(scoped);
    const { event: { eventId }, digest } = scoped;
    const prior = firstEvents.get(eventId);
    if (prior?.digest === digest) {
      duplicateIndexes.set(index, prior.index);
      continue;
    }
    if (prior) {
      acks[index] = conflict(eventId);
      continue;
    }
    firstEvents.set(eventId, { digest, index });
    const ack = await priorAcknowledgment(db, scoped);
    if (ack) acks[index] = ack;
    else pending.push({ index, scoped });
  }
  return { acks, duplicateIndexes, pending, touched };
}

type ClassifiedBatch = Awaited<ReturnType<typeof classifyBatch>>;

async function prepareBatchStatements(db: D1Database, context: CaptureContext, pending: PendingEvent[]) {
  const statements = [capturePublicationGuard(db, context)];
  const insertIndexes: number[] = [];
  const reservedMatches = new Set<string>();
  const preferences = await db.prepare('SELECT reporting_timezone FROM ledger_preferences WHERE ledger_id = ?')
    .bind(context.ledgerId).first<{ reporting_timezone: string }>();
  for (const { scoped } of pending) {
    statements.push(capturePublicationGuard(db, context, eventScope(scoped)));
    insertIndexes.push(statements.length);
    statements.push(eventInsert(db, scoped), digestStatement(db, scoped));
    const mapping = { ...scoped.mapping, reportingZone: preferences?.reporting_timezone };
    const projection = deriveAlertProjection({ ...scoped.event, eventId: scoped.internalId }, mapping, []);
    const resolution = await resolveStatement(db, scoped, projection, reservedMatches);
    statements.push(...projectionStatements(db, scoped, projection, resolution));
  }
  return { statements, insertIndexes };
}

function pendingIds(pending: PendingEvent[]) {
  return pending.map(({ scoped }) => scoped.event.eventId);
}

async function reconcileConcurrentReceipts(db: D1Database, context: CaptureContext, state: ClassifiedBatch) {
  const eventIds = pendingIds(state.pending);
  const rows = await readStoredReceipts(db, context, eventIds);
  const ownedIds = new Set<string>();
  for (const eventId of eventIds) {
    if (await existingEventOwner(db, context, eventId)) ownedIds.add(eventId);
  }
  return state.pending.every(({ index, scoped }) => {
    const eventId = scoped.event.eventId;
    const stored = rows.get(eventId);
    if (stored?.payload_digest === scoped.digest) {
      state.acks[index] = receipt(stored, 'replayed');
      return true;
    }
    if (!ownedIds.has(eventId)) return false;
    state.acks[index] = conflict(eventId);
    return true;
  });
}

async function recoverBatch(db: D1Database, context: CaptureContext, state: ClassifiedBatch, { error, retryOnUnique }: { error: unknown; retryOnUnique: boolean }) {
  await revalidateEvents(db, context, state.touched);
  if (await reconcileConcurrentReceipts(db, context, state)) return;
  if (!isAlertPublicationConflict(error)) throw error;
  if (!retryOnUnique) {
    for (const { index, scoped } of state.pending) state.acks[index] = conflict(scoped.event.eventId);
    return;
  }
  const retry = await ingestAlertBatch(db, context, { events: state.pending.map(({ scoped }) => scoped.event) }, false);
  state.pending.forEach(({ index }, slot) => { state.acks[index] = retry.acks[slot]; });
}

async function acknowledgePublishedBatch(db: D1Database, context: CaptureContext, state: ClassifiedBatch, insertResults: Array<D1Result | undefined>) {
  const rows = await readStoredReceipts(db, context, pendingIds(state.pending));
  for (const [slot, { index, scoped }] of state.pending.entries()) {
    const eventId = scoped.event.eventId;
    const stored = rows.get(eventId);
    if (!stored) throw new Error('Alert ingestion commit did not produce a receipt.');
    if (stored.payload_digest !== scoped.digest) {
      state.acks[index] = conflict(eventId);
      continue;
    }
    const inserted = Number(insertResults[slot]?.meta?.changes ?? 1) > 0;
    state.acks[index] = receipt(stored, inserted ? 'accepted' : 'replayed');
  }
}

async function publishBatch(db: D1Database, context: CaptureContext, state: ClassifiedBatch, retryOnUnique: boolean) {
  const { statements, insertIndexes } = await prepareBatchStatements(db, context, state.pending);
  let results: D1Result[];
  try {
    results = await db.batch(statements);
  } catch (error) {
    await recoverBatch(db, context, state, { error, retryOnUnique });
    return;
  }
  await acknowledgePublishedBatch(db, context, state, insertIndexes.map(index => results[index]));
}

export async function ingestAlertBatch(db: D1Database, inputContext: CaptureContext, value: unknown, retryOnUnique = true): Promise<IngestBatchResponse> {
  const context = immutableCaptureContext(inputContext);
  await assertCaptureAuthority(db, context);
  const state = await classifyBatch(db, context, parseAlertBatch(value));
  if (state.pending.length > 0) await publishBatch(db, context, state, retryOnUnique);
  await revalidateEvents(db, context, state.touched);
  return { acks: resolveAcknowledgments(state.acks, state.duplicateIndexes) };
}

async function activeStatusScopes(db:D1Database,context:CaptureContext) {
  const scopes=[];
  for(const scope of context.sourceScopes) {
    const guard=captureScopePredicate(context,scope);
    if(await db.prepare(`SELECT 1 WHERE ${guard.sql}`).bind(...guard.bindings).first())scopes.push(scope);
  }
  return scopes;
}
export async function readCaptureStatus(db:D1Database,inputContext:CaptureContext,eventId?:string|null) {
  const context=immutableCaptureContext(inputContext);
  await assertCaptureAuthority(db,context);
  const credentialExpiresAt=normalizeRfc3339Instant(context.expiresAt);
  if(!credentialExpiresAt)throw new Error('The capture credential expiry is not a valid RFC3339 instant.');
  const scopes=await activeStatusScopes(db,context);
  const row=await db.prepare(`SELECT COALESCE(e.raw_event_id,e.event_id) AS event_id,e.payload_digest,p.id AS projection_id,p.state AS projection_state,p.reason_codes_json,p.revision,e.created_at,e.source_profile_id,e.account_id,e.event_money_currency,e.instrument_hint_kind,e.instrument_hint_value
    FROM alert_events e LEFT JOIN alert_projections p ON p.event_id=e.id AND p.ledger_id=e.ledger_id
    WHERE e.ledger_id=? AND e.device_id=? AND (? IS NULL OR COALESCE(e.raw_event_id,e.event_id)=?) AND EXISTS
    (SELECT 1 FROM json_each(?) s WHERE json_extract(s.value,'$.sourceProfileId')=e.source_profile_id AND json_extract(s.value,'$.accountId')=e.account_id
    AND (e.event_money_currency IS NULL OR json_extract(s.value,'$.currency')=e.event_money_currency)
    AND COALESCE(json_extract(s.value,'$.instrumentHint.kind'),'none')=COALESCE(e.instrument_hint_kind,'none')
    AND COALESCE(json_extract(s.value,'$.instrumentHint.value'),'')=COALESCE(e.instrument_hint_value,''))
    ORDER BY e.created_at DESC,e.id DESC LIMIT 1`).bind(
      context.ledgerId,
      context.deviceId,
      eventId??null,
      eventId??null,
      JSON.stringify(scopes),
    ).first<StatusReceiptRow>();
  await assertStatusReceiptScope(db,context,scopes,row);
  await assertCaptureAuthority(db,context);
  return {deviceId:context.deviceId,credentialExpiresAt,ingestionState:'ready' as const,...statusReceipt(row)};
}

interface StatusReceiptRow extends ExistingReceiptRow {
  created_at: string;
  source_profile_id: string;
  account_id: string;
  event_money_currency: string | null;
  instrument_hint_kind: string | null;
  instrument_hint_value: string | null;
}
function statusHintMatches(scope: CaptureScopeRecord, row: StatusReceiptRow) {
  return (scope.instrumentHint?.kind ?? 'none') === (row.instrument_hint_kind ?? 'none')
    && (scope.instrumentHint?.value ?? '') === (row.instrument_hint_value ?? '');
}
function statusScopeMatches(scope: CaptureScopeRecord, row: StatusReceiptRow) {
  return scope.sourceProfileId === row.source_profile_id && scope.accountId === row.account_id
    && (!row.event_money_currency || scope.currency === row.event_money_currency) && statusHintMatches(scope,row);
}
async function assertStatusReceiptScope(db: D1Database, context: CaptureContext, scopes: CaptureScopeRecord[], row: StatusReceiptRow | null) {
  if (!row) return;
  const scope = scopes.find(candidate => statusScopeMatches(candidate,row));
  if (!scope) throw new Error('The capture receipt has no approved source scope.');
  await assertCaptureScope(db,context,scope);
}
function statusReceipt(row: StatusReceiptRow | null) {
  if (!row) return {lastAcceptedAt:null, receipt:null};
  const instant = /Z$|[+-]\d{2}:\d{2}$/.test(row.created_at) ? row.created_at : `${row.created_at.replace(' ','T')}Z`;
  return {lastAcceptedAt:new Date(instant).toISOString(),receipt:receipt(row,'replayed')};
}
