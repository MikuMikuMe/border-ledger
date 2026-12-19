CREATE TABLE ai_analysis_preferences (
  ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  merchant_summary INTEGER NOT NULL DEFAULT 0 CHECK(merchant_summary IN (0,1)),
  transaction_details INTEGER NOT NULL DEFAULT 0 CHECK(transaction_details IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),
  PRIMARY KEY(ledger_id,user_id)
);

CREATE INDEX ai_analysis_preferences_user_idx ON ai_analysis_preferences(user_id,ledger_id);
