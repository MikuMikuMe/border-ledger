CREATE TABLE merchant_aliases (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  alias TEXT NOT NULL CHECK(length(trim(alias)) BETWEEN 1 AND 120),
  alias_key TEXT NOT NULL CHECK(length(trim(alias_key)) BETWEEN 1 AND 120),
  canonical_key TEXT NOT NULL,
  canonical TEXT NOT NULL CHECK(length(trim(canonical)) BETWEEN 1 AND 120),
  source TEXT NOT NULL DEFAULT 'user' CHECK(source IN ('user','ai')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(ledger_id,alias_key),
  CHECK(lower(trim(alias))<>lower(trim(canonical)))
);
CREATE INDEX merchant_aliases_canonical_idx ON merchant_aliases(ledger_id,canonical_key);
