-- A provider update revokes approvals, but the fact that a nonce was spent must survive it. Otherwise restoring
-- the exact earlier provider row would let a consumed proof be spent again.
CREATE TABLE pulse_provider_nonces (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  nonce TEXT NOT NULL CHECK(length(nonce)=36),
  preview_hash TEXT NOT NULL CHECK(length(preview_hash)=64 AND preview_hash NOT GLOB '*[^0-9a-f]*'),
  expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer'),
  consumed_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(ledger_id,user_id,nonce),
  FOREIGN KEY(ledger_id,user_id) REFERENCES ledgers(id,user_id) ON DELETE CASCADE
);
