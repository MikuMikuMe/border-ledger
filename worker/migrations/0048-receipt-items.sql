-- One receipt belongs to one payment. Its lines are evidence and never change the payment.
CREATE TABLE payment_receipts (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL CHECK(length(request_id) BETWEEN 16 AND 128),
  content_digest TEXT NOT NULL CHECK(length(content_digest)=64 AND content_digest NOT GLOB '*[^0-9a-f]*'),
  shop TEXT NOT NULL CHECK(length(trim(shop)) BETWEEN 1 AND 160),
  shop_key TEXT NOT NULL CHECK(length(shop_key) BETWEEN 1 AND 320),
  currency TEXT NOT NULL REFERENCES currencies(code),
  naming_request_id TEXT CHECK(length(naming_request_id) BETWEEN 16 AND 128),
  naming_until INTEGER CHECK(naming_until IS NULL OR typeof(naming_until)='integer'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(ledger_id,transaction_id),
  UNIQUE(ledger_id,request_id)
);
CREATE INDEX payment_receipts_transaction_idx ON payment_receipts(transaction_id);
CREATE INDEX payment_receipts_shop_idx ON payment_receipts(ledger_id,shop_key);

CREATE TABLE receipt_items (
  ledger_id TEXT NOT NULL,
  transaction_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(typeof(position)='integer' AND position BETWEEN 1 AND 120),
  printed TEXT NOT NULL CHECK(length(trim(printed)) BETWEEN 1 AND 160),
  printed_key TEXT NOT NULL CHECK(length(printed_key) BETWEEN 1 AND 320),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
  kind TEXT NOT NULL CHECK(kind IN ('food','drink','household','other')),
  food_group TEXT CHECK(food_group IS NULL OR (kind IN ('food','drink') AND length(food_group) BETWEEN 1 AND 40 AND food_group NOT GLOB '*[^a-z_]*')),
  quantity REAL CHECK(quantity IS NULL OR (quantity>0 AND quantity<=100000)),
  unit TEXT CHECK(unit IS NULL OR (quantity IS NOT NULL AND length(unit) BETWEEN 1 AND 16)),
  amount_minor INTEGER CHECK(amount_minor IS NULL OR (typeof(amount_minor)='integer' AND amount_minor BETWEEN -9999999999 AND 9999999999)),
  currency TEXT NOT NULL REFERENCES currencies(code),
  name_source TEXT NOT NULL CHECK(name_source IN ('printed','known','ai','search','person')),
  sure INTEGER NOT NULL CHECK(sure IN (0,1)),
  PRIMARY KEY(ledger_id,transaction_id,position),
  FOREIGN KEY(ledger_id,transaction_id) REFERENCES payment_receipts(ledger_id,transaction_id) ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX receipt_items_printed_idx ON receipt_items(ledger_id,printed_key);

-- What a shop's short word means. A row that is not sure says it was looked up and stayed unclear.
CREATE TABLE receipt_names (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  shop_key TEXT NOT NULL CHECK(length(shop_key) BETWEEN 1 AND 320),
  printed_key TEXT NOT NULL CHECK(length(printed_key) BETWEEN 1 AND 320),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
  kind TEXT NOT NULL CHECK(kind IN ('food','drink','household','other')),
  food_group TEXT CHECK(food_group IS NULL OR (kind IN ('food','drink') AND length(food_group) BETWEEN 1 AND 40 AND food_group NOT GLOB '*[^a-z_]*')),
  source TEXT NOT NULL CHECK(source IN ('ai','search','person')),
  sure INTEGER NOT NULL CHECK(sure IN (0,1) AND (sure=1 OR source<>'person')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(ledger_id,shop_key,printed_key)
);

CREATE TRIGGER payment_receipts_scope_insert BEFORE INSERT ON payment_receipts BEGIN SELECT RAISE(ABORT,'receipt ledger mismatch') WHERE NOT EXISTS (SELECT 1 FROM transactions WHERE id=NEW.transaction_id AND ledger_id=NEW.ledger_id); END;
CREATE TRIGGER payment_receipts_scope_update BEFORE UPDATE OF ledger_id,transaction_id ON payment_receipts BEGIN SELECT RAISE(ABORT,'receipt ledger mismatch') WHERE NEW.ledger_id IS NOT OLD.ledger_id OR NOT EXISTS (SELECT 1 FROM transactions WHERE id=NEW.transaction_id AND ledger_id=NEW.ledger_id); END;

-- A correction by the person is never replaced by a guess, whichever code writes.
CREATE TRIGGER receipt_names_person_wins BEFORE UPDATE ON receipt_names WHEN OLD.source='person' AND NEW.source<>'person' BEGIN SELECT RAISE(ABORT,'receipt name was corrected by the person'); END;

-- A payment that is emptied after a year in Recently deleted loses its receipt too, also when an older Worker runs the cleanup.
CREATE TRIGGER payment_receipts_retention AFTER INSERT ON transaction_retention_cleanup BEGIN DELETE FROM payment_receipts WHERE ledger_id=NEW.ledger_id AND transaction_id=NEW.transaction_id; END;

-- A bank alert or an early bank payment is removed when the final one arrives. The receipt goes with it to the final payment.
CREATE TRIGGER payment_receipts_follow_confirmed BEFORE DELETE ON transactions WHEN OLD.source='alert' AND EXISTS (SELECT 1 FROM payment_receipts WHERE transaction_id=OLD.id) BEGIN UPDATE OR IGNORE payment_receipts SET transaction_id=(SELECT l.to_transaction_id FROM transaction_source_records r JOIN alert_event_links l ON l.ledger_id=r.ledger_id AND l.from_event_id=r.event_id AND l.relation='confirms' WHERE r.ledger_id=OLD.ledger_id AND r.transaction_id=OLD.id AND l.to_transaction_id IS NOT NULL ORDER BY l.created_at DESC,l.id DESC LIMIT 1) WHERE transaction_id=OLD.id AND EXISTS (SELECT 1 FROM transaction_source_records r JOIN alert_event_links l ON l.ledger_id=r.ledger_id AND l.from_event_id=r.event_id AND l.relation='confirms' WHERE r.ledger_id=OLD.ledger_id AND r.transaction_id=OLD.id AND l.to_transaction_id IS NOT NULL); END;
CREATE TRIGGER payment_receipts_follow_final BEFORE DELETE ON transactions WHEN OLD.status='provisional' AND OLD.source<>'alert' AND EXISTS (SELECT 1 FROM payment_receipts WHERE transaction_id=OLD.id) BEGIN UPDATE OR IGNORE payment_receipts SET transaction_id=(SELECT MIN(t.id) FROM transactions t WHERE t.ledger_id=OLD.ledger_id AND t.source=OLD.source AND t.account_id=OLD.account_id AND t.currency=OLD.currency AND t.kind=OLD.kind AND t.amount_minor=OLD.amount_minor AND t.status='confirmed' AND t.created_at>=OLD.created_at AND ABS(julianday(t.date)-julianday(OLD.date))<=7) WHERE transaction_id=OLD.id AND (SELECT COUNT(*) FROM transactions t WHERE t.ledger_id=OLD.ledger_id AND t.source=OLD.source AND t.account_id=OLD.account_id AND t.currency=OLD.currency AND t.kind=OLD.kind AND t.amount_minor=OLD.amount_minor AND t.status='confirmed' AND t.created_at>=OLD.created_at AND ABS(julianday(t.date)-julianday(OLD.date))<=7)=1; END;
