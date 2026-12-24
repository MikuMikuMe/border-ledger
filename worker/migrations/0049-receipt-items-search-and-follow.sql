-- Per-receipt search budget: at most five web searches for one receipt, each printed word
-- searched once. Counts live with the receipt so an "again" request cannot spend them twice.
CREATE TABLE receipt_search_counts (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  search_count INTEGER NOT NULL CHECK(search_count BETWEEN 0 AND 5),
  PRIMARY KEY(ledger_id,transaction_id)
);
CREATE TABLE receipt_search_lines (
  ledger_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  printed_key TEXT NOT NULL CHECK(length(printed_key) BETWEEN 1 AND 320),
  PRIMARY KEY(ledger_id,transaction_id,printed_key),
  FOREIGN KEY(ledger_id,transaction_id) REFERENCES receipt_search_counts(ledger_id,transaction_id) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE TRIGGER receipt_search_counts_scope_insert BEFORE INSERT ON receipt_search_counts BEGIN SELECT RAISE(ABORT,'receipt search ledger mismatch') WHERE NOT EXISTS (SELECT 1 FROM transactions WHERE id=NEW.transaction_id AND ledger_id=NEW.ledger_id); END;

-- A receipt follows its payment only to the same payment: the bank alert to the statement
-- row its confirms link names, and an early LunchFlow payment to its final row. The final
-- row must be the same merchant (or the old row has none) and, where the provider gave an
-- identity, the same provider record. Amount and date alone never move a receipt.
DROP TRIGGER payment_receipts_follow_confirmed;
CREATE TRIGGER payment_receipts_follow_confirmed BEFORE DELETE ON transactions WHEN OLD.source='alert' AND EXISTS (SELECT 1 FROM payment_receipts WHERE transaction_id=OLD.id) BEGIN UPDATE OR IGNORE payment_receipts SET transaction_id=(SELECT l.to_transaction_id FROM transaction_source_records r JOIN alert_event_links l ON l.ledger_id=r.ledger_id AND l.from_event_id=r.event_id AND l.relation='confirms' JOIN transactions t ON t.id=l.to_transaction_id AND t.ledger_id=l.ledger_id WHERE r.ledger_id=OLD.ledger_id AND r.transaction_id=OLD.id AND l.to_transaction_id IS NOT NULL AND (OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant)) OR NOT EXISTS (SELECT 1 FROM payment_receipts pr WHERE pr.transaction_id=l.to_transaction_id)) ORDER BY l.created_at DESC,l.id DESC LIMIT 1) WHERE transaction_id=OLD.id AND EXISTS (SELECT 1 FROM transaction_source_records r JOIN alert_event_links l ON l.ledger_id=r.ledger_id AND l.from_event_id=r.event_id AND l.relation='confirms' JOIN transactions t ON t.id=l.to_transaction_id AND t.ledger_id=l.ledger_id WHERE r.ledger_id=OLD.ledger_id AND r.transaction_id=OLD.id AND l.to_transaction_id IS NOT NULL AND (OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant)) OR NOT EXISTS (SELECT 1 FROM payment_receipts pr WHERE pr.transaction_id=l.to_transaction_id))); END;
DROP TRIGGER payment_receipts_follow_final;
CREATE TRIGGER payment_receipts_follow_final BEFORE DELETE ON transactions WHEN OLD.status='provisional' AND OLD.source<>'alert' AND EXISTS (SELECT 1 FROM payment_receipts WHERE transaction_id=OLD.id) BEGIN UPDATE OR IGNORE payment_receipts SET transaction_id=(SELECT MIN(t.id) FROM transactions t WHERE t.ledger_id=OLD.ledger_id AND t.source=OLD.source AND t.account_id=OLD.account_id AND t.currency=OLD.currency AND t.kind=OLD.kind AND t.amount_minor=OLD.amount_minor AND t.status='confirmed' AND t.created_at>=OLD.created_at AND ABS(julianday(t.date)-julianday(OLD.date))<=7 AND (OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant))) AND (
      (OLD.provider_pending_transaction_id IS NOT NULL AND t.provider_transaction_id=OLD.provider_pending_transaction_id)
      OR (OLD.provider_transaction_id IS NOT NULL AND t.provider_transaction_id=OLD.provider_transaction_id)
      OR EXISTS (SELECT 1 FROM transaction_source_records ro JOIN transaction_source_records rn ON rn.ledger_id=ro.ledger_id AND rn.identity_key=ro.identity_key WHERE ro.ledger_id=OLD.ledger_id AND ro.transaction_id=OLD.id AND rn.transaction_id=t.id)
      OR ((OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant))) AND NOT EXISTS (SELECT 1 FROM transaction_source_records ro WHERE ro.ledger_id=OLD.ledger_id AND ro.transaction_id=OLD.id AND ro.provider_transaction_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM transaction_source_records rn2 WHERE rn2.ledger_id=OLD.ledger_id AND rn2.transaction_id=t.id AND rn2.provider_transaction_id IS NOT NULL))
    )) WHERE transaction_id=OLD.id AND (SELECT COUNT(*) FROM transactions t WHERE t.ledger_id=OLD.ledger_id AND t.source=OLD.source AND t.account_id=OLD.account_id AND t.currency=OLD.currency AND t.kind=OLD.kind AND t.amount_minor=OLD.amount_minor AND t.status='confirmed' AND t.created_at>=OLD.created_at AND ABS(julianday(t.date)-julianday(OLD.date))<=7 AND (OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant))) AND (
      (OLD.provider_pending_transaction_id IS NOT NULL AND t.provider_transaction_id=OLD.provider_pending_transaction_id)
      OR (OLD.provider_transaction_id IS NOT NULL AND t.provider_transaction_id=OLD.provider_transaction_id)
      OR EXISTS (SELECT 1 FROM transaction_source_records ro JOIN transaction_source_records rn ON rn.ledger_id=ro.ledger_id AND rn.identity_key=ro.identity_key WHERE ro.ledger_id=OLD.ledger_id AND ro.transaction_id=OLD.id AND rn.transaction_id=t.id)
      OR ((OLD.merchant='' OR lower(trim(t.merchant))=lower(trim(OLD.merchant))) AND NOT EXISTS (SELECT 1 FROM transaction_source_records ro WHERE ro.ledger_id=OLD.ledger_id AND ro.transaction_id=OLD.id AND ro.provider_transaction_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM transaction_source_records rn2 WHERE rn2.ledger_id=OLD.ledger_id AND rn2.transaction_id=t.id AND rn2.provider_transaction_id IS NOT NULL))
    ))=1; END;
