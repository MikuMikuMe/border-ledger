import { assertFinancialAuthority, financialAuthorityPredicate, type FinancialContext } from './financial-authority';
import { isRecord, nonEmptyString } from './input-bounds';
import { readRecurringJobBinding } from './recurring-jobs';
import { publishRecurringClassification } from './recurring-classification';
import { ledgerScopedIdentifier } from './ledger-identifiers';
import { recurringPublicationGuard } from './recurring-publication';
import { assertActiveLedgerContext, type LedgerContext } from './tenant-context';
import type {
  RecurringClassification,
  RecurringDetailPage,
  RecurringMembership,
  RecurringPage,
  RecurringQuery,
  RecurringStream,
  RecurringSummary,
  RecurringSummaryQuery,
} from '../src/domain/recurring';
import { analyzeRecurring } from '../src/domain/recurring';
import { emptyCurrencyTotals } from '../src/domain/currencies';
import type { Currency } from '../src/domain/types';
import type { D1Database, D1Statement } from './db-types';
import type { NormalizedRecurringSnapshot } from './plaid-recurring';

export type RecurringPublicationResult = 'published' | 'superseded' | 'disconnected';

export interface RecurringQueue {
  send(message: unknown): Promise<void>;
}

interface RecurringSyncState {
  item_id: string;
  requested_generation: number;
  completed_generation: number;
  source_updated_at: string | null;
  last_success_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  history_complete: number;
  coverage_warnings: string | null;
  lifecycle: 'active' | 'disconnecting' | 'disconnected';
  scope_version: number;
}

interface RecurringStreamRow {
  id: string;
  item_id: string;
  stream_id: string;
  account_id: string;
  merchant_name: string | null;
  merchant_entity_id: string | null;
  currency: Currency;
  source_status: string;
  source_frequency: string | null;
  frequency: RecurringStream['frequency'];
  is_outflow: number;
  first_date: string | null;
  last_date: string | null;
  predicted_next_date: string | null;
  average_amount_minor: number | null;
  last_amount_minor: number | null;
  predicted_amount_minor: number | null;
  source_updated_at: string | null;
  classification: string | null;
  revision?: number;
  sort_date?: string;
}

interface RecurringMembershipRow {
  recurring_stream_id: string;
  provider_transaction_id: string;
  provider_pending_transaction_id: string | null;
  date: string;
  amount_minor: number;
  currency: Currency;
  kind: RecurringMembership['kind'];
  transaction_status: 'confirmed' | 'provisional' | 'needs_review' | null;
  transaction_id: string | null;
}

interface CursorValue {
  date: string;
  id: string;
}

const RECURRING_CLASSIFICATIONS: ReadonlySet<unknown> = new Set<RecurringClassification>(['unclassified', 'subscription', 'bill', 'other', 'excluded']);
const DEFAULT_PAGE_LIMIT = 50;
const MAX_PAGE_LIMIT = 100;
const INACTIVE_RECURRING_ITEM = 'Recurring Item is not active.';

function isRecurringClassification(value: unknown): value is RecurringClassification {
  return RECURRING_CLASSIFICATIONS.has(value);
}

function classificationOrDefault(value: string | null | undefined): RecurringClassification {
  return isRecurringClassification(value) ? value : 'unclassified';
}

async function syncState(db: D1Database, context: LedgerContext, itemId: string) {
  const result = await db.prepare(`SELECT item_id, requested_generation, completed_generation, source_updated_at, lifecycle, scope_version
    FROM recurring_sync_state WHERE ledger_id = ? AND item_id = ?`).bind(context.ledgerId, itemId).all<RecurringSyncState>();
  return result.results[0] ?? null;
}

function boundedLimit(value: number | undefined) {
  if (value === undefined) return DEFAULT_PAGE_LIMIT;
  if (!Number.isInteger(value) || value < 1) throw new Error('Recurring page limit must be a positive integer.');
  return Math.min(value, MAX_PAGE_LIMIT);
}

function encodeCursor(value: CursorValue) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function validCursor(value: unknown): value is CursorValue {
  if (!isRecord(value)) return false;
  if (typeof value.date !== 'string' || value.date.length > 32) return false;
  return nonEmptyString(value.id, 256);
}

function decodeCursor(value: string | undefined): CursorValue | null {
  if (!value) return null;
  try {
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!validCursor(parsed)) throw new Error('invalid cursor');
    return { date: parsed.date, id: parsed.id };
  } catch {
    throw new Error('Recurring cursor is not valid.');
  }
}

function mapStream(row: RecurringStreamRow, memberships: RecurringMembership[] = []): RecurringStream {
  return {
    id: row.id,
    itemId: row.item_id,
    streamId: row.stream_id,
    accountId: row.account_id,
    merchantName: row.merchant_name,
    merchantEntityId: row.merchant_entity_id,
    currency: row.currency,
    sourceStatus: row.source_status,
    sourceFrequency: row.source_frequency ?? row.frequency,
    frequency: row.frequency,
    isOutflow: row.is_outflow === 1,
    firstDate: row.first_date,
    lastDate: row.last_date,
    predictedNextDate: row.predicted_next_date,
    averageAmountMinor: row.average_amount_minor,
    lastAmountMinor: row.last_amount_minor,
    predictedAmountMinor: row.predicted_amount_minor,
    memberships,
    sourceUpdatedAt: row.source_updated_at,
    classification: classificationOrDefault(row.classification),
    revision: row.revision ?? 0,
  };
}

async function attachClassificationRevisions(db: D1Database, context: LedgerContext, rows: RecurringStreamRow[]) {
  if (rows.length === 0) return rows;
  const revisions = new Map<string, number>();
  try {
    const result = await db.prepare(`SELECT recurring_stream_id, revision
      FROM recurring_classifications WHERE ledger_id = ? AND recurring_stream_id IN (${rows.map(() => '?').join(', ')})`)
      .bind(context.ledgerId, ...rows.map((row) => row.id)).all<{ recurring_stream_id: string; revision: number }>();
    for (const row of result.results) revisions.set(row.recurring_stream_id, Number.isSafeInteger(row.revision) ? row.revision : 0);
  } catch {
    // Keep databases created before the classification revision migration readable during rollout.
  }
  return rows.map((row) => ({ ...row, revision: revisions.get(row.id) ?? 0 }));
}

function mapMembership(row: RecurringMembershipRow): RecurringMembership {
  const pending = row.transaction_status === 'provisional' || (row.transaction_id === null && row.provider_pending_transaction_id !== null);
  return {
    providerTransactionId: row.provider_transaction_id,
    pendingProviderTransactionId: row.provider_pending_transaction_id,
    date: row.date,
    amountMinor: row.amount_minor,
    currency: row.currency,
    status: pending ? 'pending' : 'posted',
    kind: row.kind,
  };
}

function parseWarnings(value: string | null | undefined) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
  } catch {
    return [];
  }
}

async function syncMetadata(db: D1Database, context: LedgerContext) {
  const result = await db.prepare(`SELECT item_id, history_complete, source_updated_at, last_success_at, last_attempt_at, last_error,
      coverage_warnings, lifecycle FROM recurring_sync_state WHERE ledger_id = ? ORDER BY updated_at DESC`).bind(context.ledgerId).all<RecurringSyncState>();
  const rows = result.results;
  const checkedAt = rows.map((row) => row.last_success_at).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  const sourceUpdatedAt = rows.map((row) => row.source_updated_at).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  const lastError = rows.find((row) => row.last_error)?.last_error ?? null;
  const coverageWarnings = [...new Set(rows.flatMap((row) => parseWarnings(row.coverage_warnings)))].slice(0, 20);
  const activeRows = rows.filter((row) => row.lifecycle === 'active');
  return {
    checkedAt,
    sourceUpdatedAt,
    lastError,
    coverageWarnings,
    hasActiveFeed: activeRows.length > 0,
    historyIncomplete: activeRows.some((row) => row.history_complete !== 1),
  };
}

function feedState(streamCount: number, metadata: Awaited<ReturnType<typeof syncMetadata>>): RecurringPage['state'] {
  if (metadata.lastError) return 'error';
  const empty = streamCount === 0;
  if (!metadata.hasActiveFeed) return empty ? 'unavailable' : 'ready';
  const incomplete = empty ? 'waiting' : 'incomplete';
  if (!metadata.checkedAt) return incomplete;
  const checkedMillis = Date.parse(metadata.checkedAt);
  if (Date.now() - checkedMillis > 24 * 60 * 60 * 1000) return 'stale';
  if (metadata.historyIncomplete) return incomplete;
  return empty ? 'empty' : 'ready';
}

function streamFilter(clauses: string[], bindings: unknown[], query: RecurringQuery | RecurringSummaryQuery) {
  clauses.push('s.present_in_latest_snapshot = 1');
  if (query.accountId) {
    clauses.push('s.account_id = ?');
    bindings.push(query.accountId);
  }
  if (query.currency) {
    clauses.push('s.currency = ?');
    bindings.push(query.currency);
  }
  if (query.classification) {
    clauses.push("COALESCE(c.classification, 'unclassified') = ?");
    bindings.push(query.classification);
  }
}

async function readStreamRows(db: D1Database, context: LedgerContext, query: RecurringSummaryQuery | RecurringQuery, page: {limit?: number;cursor?: CursorValue | null} = {}) {
  const {limit,cursor} = page;
  const clauses: string[] = ['s.ledger_id = ?'];
  const bindings: unknown[] = [context.ledgerId];
  streamFilter(clauses, bindings, query);
  if (cursor) {
    clauses.push("(COALESCE(s.predicted_next_date, '9999-12-31') > ? OR (COALESCE(s.predicted_next_date, '9999-12-31') = ? AND s.id > ?))");
    bindings.push(cursor.date, cursor.date, cursor.id);
  }
  const where = `WHERE ${clauses.join(' AND ')}`;
  const suffix = limit ? ` LIMIT ${limit + 1}` : '';
  const result = await db.prepare(`SELECT s.id, s.item_id, s.stream_id, s.account_id, s.merchant_name, s.merchant_entity_id,
      s.currency, s.source_status, s.source_frequency, s.frequency, s.is_outflow, s.first_date, s.last_date,
      s.predicted_next_date, s.average_amount_minor, s.last_amount_minor, s.predicted_amount_minor, s.source_updated_at,
      COALESCE(c.classification, 'unclassified') AS classification,
      COALESCE(s.predicted_next_date, '9999-12-31') AS sort_date
    FROM recurring_streams s
    LEFT JOIN recurring_classifications c ON c.recurring_stream_id = s.id AND c.ledger_id = s.ledger_id
    ${where}
    ORDER BY sort_date ASC, s.id ASC${suffix}`).bind(...bindings).all<RecurringStreamRow>();
  return attachClassificationRevisions(db, context, result.results);
}

async function readMembershipRows(db: D1Database, context: LedgerContext, streamIds: readonly string[]) {
  if (streamIds.length === 0) return new Map<string, RecurringMembership[]>();
  const result = await db.prepare(`SELECT rt.recurring_stream_id, rt.provider_transaction_id, rt.provider_pending_transaction_id,
      COALESCE(t.date, rt.date) AS date, COALESCE(t.amount_minor, rt.amount_minor) AS amount_minor, COALESCE(t.currency, rt.currency) AS currency, COALESCE(t.kind, rt.kind) AS kind,
      t.status AS transaction_status, rt.transaction_id
    FROM recurring_stream_transactions rt
    LEFT JOIN effective_transactions t ON t.id = rt.transaction_id AND t.ledger_id = rt.ledger_id
    WHERE rt.ledger_id = ? AND rt.present_in_latest_snapshot = 1 AND (rt.transaction_id IS NULL OR t.id IS NOT NULL)
      AND rt.recurring_stream_id IN (${streamIds.map(() => '?').join(', ')})
    ORDER BY COALESCE(t.date, rt.date) DESC, rt.provider_transaction_id DESC`).bind(context.ledgerId, ...streamIds).all<RecurringMembershipRow>();
  const grouped = new Map<string, RecurringMembership[]>();
  for (const row of result.results) {
    const list = grouped.get(row.recurring_stream_id) ?? [];
    list.push(mapMembership(row));
    grouped.set(row.recurring_stream_id, list);
  }
  return grouped;
}

export async function readRecurringPage(db: D1Database, context: LedgerContext, query: RecurringQuery = {}): Promise<RecurringPage> {
  const limit = boundedLimit(query.limit);
  const cursor = decodeCursor(query.cursor);
  const rows = await readStreamRows(db, context, query, { limit: limit, cursor: cursor });
  const hasMore = rows.length > limit;
  const visibleRows = rows.slice(0, limit);
  const metadata = await syncMetadata(db, context);
  const streams = visibleRows.map((row) => mapStream(row));
  const last = visibleRows.at(-1);
  return {
    streams,
    nextCursor: hasMore && last ? encodeCursor({ date: last.sort_date ?? '9999-12-31', id: last.id }) : null,
    state: feedState(streams.length, metadata),
    checkedAt: metadata.checkedAt,
    sourceUpdatedAt: metadata.sourceUpdatedAt,
    lastError: metadata.lastError,
    coverageWarnings: metadata.coverageWarnings,
  };
}

export async function readRecurringDetail(db: D1Database, context: LedgerContext, id: string, page: {cursor?: string;limit?: number} = {}): Promise<RecurringDetailPage | null> {
  const {cursor,limit:requestedLimit} = page;
  const streamResult = await db.prepare(`SELECT s.id, s.item_id, s.stream_id, s.account_id, s.merchant_name, s.merchant_entity_id,
      s.currency, s.source_status, s.source_frequency, s.frequency, s.is_outflow, s.first_date, s.last_date,
      s.predicted_next_date, s.average_amount_minor, s.last_amount_minor, s.predicted_amount_minor, s.source_updated_at,
      COALESCE(c.classification, 'unclassified') AS classification
    FROM recurring_streams s
    LEFT JOIN recurring_classifications c ON c.recurring_stream_id = s.id AND c.ledger_id = s.ledger_id
    WHERE s.ledger_id = ? AND s.id = ? AND s.present_in_latest_snapshot = 1`).bind(context.ledgerId, id).all<RecurringStreamRow>();
  const row = streamResult.results[0];
  if (!row) return null;
  const [rowWithRevision] = await attachClassificationRevisions(db, context, [row]);
  const limit = boundedLimit(requestedLimit);
  const decoded = decodeCursor(cursor);
  const clauses = ['rt.ledger_id = ?', 'rt.recurring_stream_id = ?', 'rt.present_in_latest_snapshot = 1', '(rt.transaction_id IS NULL OR t.id IS NOT NULL)'];
  const bindings: unknown[] = [context.ledgerId, id];
  if (decoded) {
    clauses.push('(COALESCE(t.date, rt.date) < ? OR (COALESCE(t.date, rt.date) = ? AND rt.provider_transaction_id < ?))');
    bindings.push(decoded.date, decoded.date, decoded.id);
  }
  const historyResult = await db.prepare(`SELECT rt.recurring_stream_id, rt.provider_transaction_id, rt.provider_pending_transaction_id,
      COALESCE(t.date, rt.date) AS date, COALESCE(t.amount_minor, rt.amount_minor) AS amount_minor, COALESCE(t.currency, rt.currency) AS currency, COALESCE(t.kind, rt.kind) AS kind,
      t.status AS transaction_status, rt.transaction_id
    FROM recurring_stream_transactions rt
    LEFT JOIN effective_transactions t ON t.id = rt.transaction_id AND t.ledger_id = rt.ledger_id
    WHERE ${clauses.join(' AND ')}
      ORDER BY COALESCE(t.date, rt.date) DESC, rt.provider_transaction_id DESC LIMIT ${limit + 1}`).bind(...bindings).all<RecurringMembershipRow>();
  const hasMore = historyResult.results.length > limit;
  const historyRows = historyResult.results.slice(0, limit);
  const history = historyRows.map(mapMembership);
  const last = historyRows.at(-1);
  return {
    stream: mapStream(rowWithRevision, history),
    history,
    nextCursor: hasMore && last ? encodeCursor({ date: last.date, id: last.provider_transaction_id }) : null,
    classification: classificationOrDefault(rowWithRevision.classification),
  };
}

export async function readRecurringSummary(db: D1Database, context: LedgerContext, query: RecurringSummaryQuery): Promise<RecurringSummary> {
  if (query.startDate > query.endDate) throw new Error('Recurring summary date range is not valid.');
  const rows = await readStreamRows(db, context, query);
  const streamIds = rows.map((row) => row.id);
  const memberships = await readMembershipRows(db, context, streamIds);
  const streams = rows.map((row) => mapStream(row, memberships.get(row.id) ?? []));
  const estimates = analyzeRecurring(streams, query.today);
  const actualCostByCurrency = emptyCurrencyTotals() as Record<Currency, number>;
  if (streamIds.length > 0) {
    const clauses: string[] = [
      'rt.ledger_id = ?',
      'rt.present_in_latest_snapshot = 1',
      't.status = \'confirmed\'',
      "t.kind IN ('expense', 'refund', 'fee')",
      't.date >= ?',
      't.date <= ?',
      "s.source_status NOT IN ('INACTIVE', 'TOMBSTONED')",
      "COALESCE(c.classification, 'unclassified') <> 'excluded'",
      `rt.recurring_stream_id IN (${streamIds.map(() => '?').join(', ')})`,
    ];
    const bindings: unknown[] = [context.ledgerId, query.startDate, query.endDate, ...streamIds];
    if (query.accountId) {
      clauses.push('s.account_id = ?');
      bindings.push(query.accountId);
    }
    if (query.currency) {
      clauses.push('t.currency = ?');
      bindings.push(query.currency);
    }
    const actual = await db.prepare(`SELECT t.id, t.currency, t.amount_minor
      FROM recurring_stream_transactions rt
      JOIN recurring_streams s ON s.id = rt.recurring_stream_id AND s.ledger_id = rt.ledger_id
      LEFT JOIN recurring_classifications c ON c.recurring_stream_id = s.id AND c.ledger_id = s.ledger_id
      JOIN effective_transactions t ON t.id = rt.transaction_id AND t.ledger_id = rt.ledger_id
      WHERE ${clauses.join(' AND ')}
      GROUP BY t.id, t.currency, t.amount_minor`).bind(...bindings).all<{ id: string; currency: Currency; amount_minor: number }>();
    for (const row of actual.results) actualCostByCurrency[row.currency] -= row.amount_minor;
  }
  const metadata = await syncMetadata(db, context);
  return {
    ...estimates,
    actualCostByCurrency,
    streamCount: streams.length,
    coverageWarnings: metadata.coverageWarnings,
    checkedAt: metadata.checkedAt,
    sourceUpdatedAt: metadata.sourceUpdatedAt,
    lastError: metadata.lastError,
    state: feedState(streams.length, metadata),
  };
}

async function requireOwnedRecurringBinding(db: D1Database, context: FinancialContext, itemId: string) {
  const binding = await readRecurringJobBinding(db, itemId);
  if (!binding) throw new Error(INACTIVE_RECURRING_ITEM);
  if (binding.ledgerId !== context.ledgerId || binding.userId !== context.userId) throw new Error(INACTIVE_RECURRING_ITEM);
  return binding;
}

export async function requestRecurringSync(db:D1Database,context:FinancialContext,queue:RecurringQueue,itemId:string) {
  await assertFinancialAuthority(db,context,'connections:manage');
  const binding = await requireOwnedRecurringBinding(db, context, itemId);
  const authority=financialAuthorityPredicate(context,'connections:manage');
  const demand=await db.prepare(`UPDATE recurring_sync_state SET requested_generation=requested_generation+1,updated_at=CURRENT_TIMESTAMP
    WHERE item_id=? AND ledger_id=? AND lifecycle='active' AND ${authority.sql}
    AND EXISTS(SELECT 1 FROM sync_state c WHERE c.connection_id=? AND c.ledger_id=? AND c.lifecycle='active' AND c.connection_revision=?)
    RETURNING requested_generation AS generation,scope_version AS scopeVersion`)
    .bind(itemId,context.ledgerId,...authority.bindings,`plaid:${itemId}`,context.ledgerId,binding.connectionRevision).first<{generation:number;scopeVersion:number}>();
  if (!demand) throw new Error(INACTIVE_RECURRING_ITEM);
  await assertFinancialAuthority(db,context,'connections:manage');
  await queue.send({type:'plaid-recurring-sync',userId:context.userId,ledgerId:context.ledgerId,itemId,...demand,connectionRevision:binding.connectionRevision});
  return demand.generation;
}

function streamStatements(db: D1Database, context: LedgerContext, itemId: string, stream: RecurringStream): D1Statement[] {
  const statements: D1Statement[] = [
    db.prepare(`INSERT INTO recurring_streams
      (id, ledger_id, item_id, stream_id, account_id, merchant_name, merchant_entity_id, currency, source_status, source_frequency, frequency, is_outflow,
       first_date, last_date, predicted_next_date, average_amount_minor, last_amount_minor, predicted_amount_minor,
       source_updated_at, present_in_latest_snapshot)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(id) DO UPDATE SET
        item_id = excluded.item_id,
        stream_id = excluded.stream_id,
        account_id = excluded.account_id,
        merchant_name = excluded.merchant_name,
        merchant_entity_id = excluded.merchant_entity_id,
        currency = excluded.currency,
        source_status = excluded.source_status,
        source_frequency = excluded.source_frequency,
        frequency = excluded.frequency,
        is_outflow = excluded.is_outflow,
        first_date = excluded.first_date,
        last_date = excluded.last_date,
        predicted_next_date = excluded.predicted_next_date,
        average_amount_minor = excluded.average_amount_minor,
        last_amount_minor = excluded.last_amount_minor,
        predicted_amount_minor = excluded.predicted_amount_minor,
        source_updated_at = excluded.source_updated_at,
        present_in_latest_snapshot = 1,
        updated_at = CURRENT_TIMESTAMP`)
      .bind(
        stream.id,
        context.ledgerId,
        itemId,
        stream.streamId,
        stream.accountId,
        stream.merchantName,
        stream.merchantEntityId,
        stream.currency,
        stream.sourceStatus,
        stream.sourceFrequency,
        stream.frequency,
        stream.isOutflow ? 1 : 0,
        stream.firstDate,
        stream.lastDate,
        stream.predictedNextDate,
        stream.averageAmountMinor,
        stream.lastAmountMinor,
        stream.predictedAmountMinor,
        stream.sourceUpdatedAt,
      ),
    db.prepare(`INSERT INTO recurring_classifications (recurring_stream_id, ledger_id, classification)
      VALUES (?, ?, 'unclassified') ON CONFLICT(recurring_stream_id) DO NOTHING`).bind(stream.id, context.ledgerId),
    db.prepare('DELETE FROM recurring_stream_transactions WHERE recurring_stream_id = ? AND ledger_id = ?').bind(stream.id, context.ledgerId),
  ];
  statements.push(...membershipStatements(db, context, itemId, stream));
  return statements;
}

function membershipStatements(db: D1Database, context: LedgerContext, itemId: string, stream: RecurringStream) {
  return stream.memberships.map(membership => {
    return db.prepare(`INSERT INTO recurring_stream_transactions
      (recurring_stream_id, ledger_id, item_id, provider_transaction_id, provider_pending_transaction_id, transaction_id, account_id,
       date, amount_minor, currency, kind, is_outflow, membership_id, present_in_latest_snapshot)
      SELECT ?, ?, ?, ?, ?, COALESCE(
        (SELECT id FROM transactions WHERE ledger_id = ? AND plaid_item_id = ? AND provider_transaction_id = ? LIMIT 1),
        (SELECT id FROM transactions WHERE ledger_id = ? AND plaid_item_id = ? AND provider_pending_transaction_id = ? LIMIT 1)
      ), ?, ?, ?, ?, ?, ?, ?, 1 WHERE NOT EXISTS (
        SELECT 1 FROM transactions t JOIN transaction_overrides o ON o.ledger_id=t.ledger_id AND o.transaction_id=t.id
        WHERE t.ledger_id=? AND t.plaid_item_id=? AND (t.provider_transaction_id IN (?,?) OR t.provider_pending_transaction_id IN (?,?))
          AND o.deleted_at IS NOT NULL AND julianday('now')-julianday(o.deleted_at)>=365)`)
      .bind(
        stream.id,
        context.ledgerId,
        itemId,
        membership.providerTransactionId,
        membership.pendingProviderTransactionId,
        context.ledgerId,
        itemId,
        membership.providerTransactionId,
        context.ledgerId,
        itemId,
        membership.pendingProviderTransactionId,
        stream.accountId,
        membership.date,
        membership.amountMinor,
        membership.currency,
        stream.isOutflow ? 'expense' : 'income',
        stream.isOutflow ? 1 : 0,
        membership.providerTransactionId,
        context.ledgerId,
        itemId,
        membership.providerTransactionId,
        membership.pendingProviderTransactionId,
        membership.providerTransactionId,
        membership.pendingProviderTransactionId,
      );
  });
}

function isSupersededSnapshot(state: RecurringSyncState, { generation, scopeVersion, sourceUpdatedAt }: {
  generation: number;
  scopeVersion: number;
  sourceUpdatedAt: string;
}) {
  if (state.scope_version !== scopeVersion) return true;
  if (generation !== state.requested_generation || generation < state.completed_generation) return true;
  return state.source_updated_at !== null && state.source_updated_at > sourceUpdatedAt;
}

interface RecurringSnapshotPublication {
  itemId: string;
  generation: number;
  scopeVersion: number;
  connectionRevision: number;
  snapshot: NormalizedRecurringSnapshot;
  checkedAt: string;
}

function recurringSnapshotVersion({ itemId, generation, scopeVersion, connectionRevision, snapshot }: RecurringSnapshotPublication) {
  if (snapshot.itemId !== itemId) throw new Error('Recurring snapshot Item does not match the requested Item.');
  if (!snapshot.sourceUpdatedAt) throw new Error('Recurring source timestamp is required before publication.');
  return { itemId, generation, scopeVersion, connectionRevision, sourceUpdatedAt: snapshot.sourceUpdatedAt };
}

export async function publishRecurringSnapshot(
  db: D1Database,
  context: LedgerContext,
  publication: RecurringSnapshotPublication,
): Promise<RecurringPublicationResult> {
  const { snapshot, checkedAt } = publication;
  const version = recurringSnapshotVersion(publication);
  const { itemId, generation, scopeVersion, sourceUpdatedAt } = version;
  await assertActiveLedgerContext(db, context);
  const state = await syncState(db, context, itemId);
  if (!state || state.lifecycle !== 'active') return 'disconnected';
  if (isSupersededSnapshot(state, version)) return 'superseded';

  const statements: D1Statement[] = [
    recurringPublicationGuard(db, context, version),
    db.prepare(`UPDATE recurring_streams SET present_in_latest_snapshot = 0, updated_at = CURRENT_TIMESTAMP WHERE item_id = ? AND ledger_id = ?`).bind(itemId, context.ledgerId),
    db.prepare('DELETE FROM recurring_stream_transactions WHERE item_id = ? AND ledger_id = ?').bind(itemId, context.ledgerId),
  ];
  for (const stream of snapshot.streams) {
    const id = await ledgerScopedIdentifier(context, 'recurring-stream', stream.id);
    statements.push(...streamStatements(db, context, itemId, { ...stream, id }));
  }
  statements.push(db.prepare(`UPDATE recurring_sync_state SET
    history_complete = ?, completed_generation = ?, source_updated_at = ?, last_success_at = ?, last_attempt_at = ?, last_error = NULL, coverage_warnings = ?, updated_at = CURRENT_TIMESTAMP
    WHERE item_id = ? AND ledger_id = ? AND lifecycle = 'active' AND scope_version = ? AND requested_generation <= ?`)
    .bind(snapshot.historyComplete === true ? 1 : 0, generation, sourceUpdatedAt, checkedAt, checkedAt, JSON.stringify(snapshot.coverageWarnings.slice(0, 20)), itemId, context.ledgerId, scopeVersion, generation));
  await db.batch(statements);
  return 'published';
}

export interface RecurringClassificationUpdateResult {
  kind: 'updated' | 'not_found' | 'conflict';
  id: string;
  revision: number;
  updatedAt: string | null;
}

async function recurringClassificationRevision(db: D1Database, context: LedgerContext, id: string) {
  const row = await db.prepare('SELECT revision FROM recurring_classifications WHERE recurring_stream_id = ? AND ledger_id = ?').bind(id, context.ledgerId).first<{ revision: number }>();
  if (!row) return 0;
  if (!Number.isSafeInteger(row.revision) || row.revision < 0) throw new Error('Recurring classification revision is unavailable.');
  return row.revision;
}

interface RecurringClassificationUpdate {
  classification: RecurringClassification;
  expectedRevision: number;
}

async function writeRecurringClassification(
  db: D1Database,
  context: LedgerContext,
  { id, classification, expectedRevision }: RecurringClassificationUpdate & { id: string },
): Promise<RecurringClassificationUpdateResult> {
  const currentRevision = await recurringClassificationRevision(db, context, id);
  if (expectedRevision !== currentRevision) return { kind: 'conflict', id, revision: currentRevision, updatedAt: null };
  const changed = await publishRecurringClassification(db, context, { id, classification, expectedRevision });
  if (!changed) {
    const revision = await recurringClassificationRevision(db, context, id);
    return { kind: 'conflict', id, revision, updatedAt: null };
  }
  const updated = await db.prepare('SELECT updated_at FROM recurring_classifications WHERE recurring_stream_id = ? AND ledger_id = ?').bind(id, context.ledgerId).first<{ updated_at: string | null }>();
  if (!updated?.updated_at) throw new Error('Recurring classification acknowledgement is unavailable.');
  return { kind: 'updated', id, revision: currentRevision + 1, updatedAt: updated.updated_at };
}

export async function updateRecurringClassification(
  db: D1Database,
  context: LedgerContext,
  id: string,
  input: RecurringClassificationUpdate,
): Promise<RecurringClassificationUpdateResult> {
  const { classification, expectedRevision } = input;
  await assertActiveLedgerContext(db, context);
  if (!isRecurringClassification(classification)) return { kind: 'not_found', id, revision: 0, updatedAt: null };
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error('Recurring classification revision is not valid.');
  const existing = await db.prepare('SELECT id FROM recurring_streams WHERE id = ? AND ledger_id = ? AND present_in_latest_snapshot = 1').bind(id, context.ledgerId).first<{ id: string }>();
  if (!existing) return { kind: 'not_found', id, revision: 0, updatedAt: null };
  return writeRecurringClassification(db, context, { id, classification, expectedRevision });
}

export async function setRecurringClassification(db: D1Database, context: LedgerContext, id: string, classification: RecurringClassification) {
  if (!isRecurringClassification(classification)) return false;
  const currentRevision = await recurringClassificationRevision(db, context, id);
  const result = await updateRecurringClassification(db, context, id, { classification: classification, expectedRevision: currentRevision });
  return result.kind === 'updated';
}
