CREATE TABLE pulse_sharing (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  configuration_revision TEXT NOT NULL CHECK(length(trim(configuration_revision))>0),
  merchant_summary INTEGER NOT NULL CHECK(merchant_summary IN (0,1)),
  transaction_details INTEGER NOT NULL CHECK(transaction_details IN (0,1)),
  PRIMARY KEY(ledger_id,user_id,provider),
  FOREIGN KEY(ledger_id,user_id) REFERENCES pulse_settings(ledger_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(ledger_id,user_id,provider,configuration_revision) REFERENCES ai_credentials(ledger_id,user_id,provider,revision) ON DELETE CASCADE
);

-- Signed previews include this revision, even before a profile exists. A credential reset must also invalidate unused previews.
CREATE TRIGGER pulse_reset_sharing AFTER UPDATE OF revision,endpoint,model,ciphertext,iv ON ai_credentials
BEGIN DELETE FROM pulse_sharing WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND provider=OLD.provider; INSERT INTO pulse_settings(ledger_id,user_id,revision)
  SELECT l.id,l.user_id,2 FROM ledgers l JOIN users u ON u.id=l.user_id WHERE l.id=OLD.ledger_id AND l.user_id=OLD.user_id
  ON CONFLICT(ledger_id,user_id) DO UPDATE SET revision=revision+1; END;

CREATE TRIGGER pulse_provider_removed AFTER DELETE ON ai_credentials
BEGIN INSERT INTO pulse_settings(ledger_id,user_id,revision)
  SELECT l.id,l.user_id,2 FROM ledgers l JOIN users u ON u.id=l.user_id WHERE l.id=OLD.ledger_id AND l.user_id=OLD.user_id
  ON CONFLICT(ledger_id,user_id) DO UPDATE SET revision=revision+1; END;
