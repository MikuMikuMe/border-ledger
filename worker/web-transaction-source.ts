import type { TransactionSourceTime } from '../src/domain/types';
import type { D1Database } from './db-types';
import { readMobileTransactionPage } from './mobile-transactions';
import type { LedgerContext } from './tenant-context';

export const webTransactionSourceTime = `(
  SELECT CASE
    WHEN NULLIF(TRIM(e.bank_displayed_time), '') IS NOT NULL
      THEN json_object('kind', 'bank', 'time', e.bank_displayed_time, 'zone', e.bank_displayed_zone, 'precision', e.bank_displayed_precision)
    WHEN e.notification_posted_at IS NOT NULL
      THEN json_object('kind', 'notification', 'time', e.notification_posted_at, 'zone', NULL, 'precision', NULL)
  END
  FROM transaction_source_records s
  JOIN alert_events e ON e.ledger_id = s.ledger_id AND e.event_id = s.event_id
  WHERE t.source = 'alert' AND s.ledger_id = t.ledger_id AND s.transaction_id = t.id AND s.source_kind = 'alert'
  ORDER BY s.created_at DESC, s.id DESC
  LIMIT 1
)`;

export function parseWebTransactionSourceTime(value: string | null): TransactionSourceTime | null {
  return value ? JSON.parse(value) : null;
}

export async function readWebCategoryActivity(db: D1Database, context: LedgerContext, params: URLSearchParams) {
  const page = await readMobileTransactionPage(db, context, params);
  const ids = page.items.filter(item => item.source === 'alert').map(item => item.id);
  if (ids.length === 0) return page;
  const { results } = await db.prepare(`SELECT t.id, ${webTransactionSourceTime} AS source_time FROM effective_transactions t
    WHERE t.ledger_id = ? AND t.id IN (SELECT value FROM json_each(?))`)
    .bind(context.ledgerId, JSON.stringify(ids)).all<{ id: string; source_time: string | null }>();
  const times = new Map(results.map(row => [row.id, parseWebTransactionSourceTime(row.source_time)]));
  return { ...page, items: page.items.map(item => ({ ...item, sourceTime: times.get(item.id) ?? null })) };
}
