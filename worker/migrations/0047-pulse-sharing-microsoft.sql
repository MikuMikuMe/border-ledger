-- A Microsoft (receipt OCR) yes names provider 'azure', the existing OCR id
-- in receipt_ocr_settings. That company has no ai_credentials row, so the
-- chat foreign key cannot name it. Rebuild pulse_sharing with a trigger that
-- requires an azure row's revision to be the current OCR revision; chat
-- providers keep the same foreign key and triggers as before.
PRAGMA defer_foreign_keys = ON;
DROP TRIGGER IF EXISTS pulse_reset_sharing;
DROP TRIGGER IF EXISTS pulse_provider_removed;
CREATE TABLE pulse_sharing_v46 (
  ledger_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('openai','anthropic','deepseek','azure')),
  configuration_revision TEXT NOT NULL CHECK(length(trim(configuration_revision))>0),
  merchant_summary INTEGER NOT NULL CHECK(merchant_summary IN (0,1)),
  transaction_details INTEGER NOT NULL CHECK(transaction_details IN (0,1)),
  PRIMARY KEY(ledger_id,user_id,provider),
  FOREIGN KEY(ledger_id,user_id) REFERENCES pulse_settings(ledger_id,user_id) ON DELETE CASCADE
);
INSERT INTO pulse_sharing_v46 SELECT ledger_id,user_id,provider,configuration_revision,merchant_summary,transaction_details FROM pulse_sharing;
DROP TABLE pulse_sharing;
ALTER TABLE pulse_sharing_v46 RENAME TO pulse_sharing;
CREATE TRIGGER pulse_sharing_azure_revision BEFORE INSERT ON pulse_sharing
WHEN NEW.provider='azure'
BEGIN SELECT RAISE(ABORT,'azure sharing needs current OCR revision')
  WHERE NOT EXISTS (SELECT 1 FROM receipt_ocr_settings WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider='azure' AND revision=NEW.configuration_revision); END;
CREATE TRIGGER pulse_sharing_azure_revision_upd BEFORE UPDATE ON pulse_sharing
WHEN NEW.provider='azure'
BEGIN SELECT RAISE(ABORT,'azure sharing needs current OCR revision')
  WHERE NOT EXISTS (SELECT 1 FROM receipt_ocr_settings WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider='azure' AND revision=NEW.configuration_revision); END;
CREATE TRIGGER pulse_sharing_chat_revision BEFORE INSERT ON pulse_sharing
WHEN NEW.provider<>'azure'
BEGIN SELECT RAISE(ABORT,'sharing needs current provider revision')
  WHERE NOT EXISTS (SELECT 1 FROM ai_credentials WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider=NEW.provider AND revision=NEW.configuration_revision)
    AND NOT EXISTS (SELECT 1 FROM receipt_ocr_settings WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider=NEW.provider AND revision=NEW.configuration_revision); END;
CREATE TRIGGER pulse_sharing_chat_revision_upd BEFORE UPDATE ON pulse_sharing
WHEN NEW.provider<>'azure'
BEGIN SELECT RAISE(ABORT,'sharing needs current provider revision')
  WHERE NOT EXISTS (SELECT 1 FROM ai_credentials WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider=NEW.provider AND revision=NEW.configuration_revision)
    AND NOT EXISTS (SELECT 1 FROM receipt_ocr_settings WHERE ledger_id=NEW.ledger_id AND user_id=NEW.user_id AND provider=NEW.provider AND revision=NEW.configuration_revision); END;
CREATE TRIGGER pulse_reset_sharing AFTER UPDATE OF revision,endpoint,model,ciphertext,iv ON ai_credentials
BEGIN DELETE FROM pulse_sharing WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND provider=OLD.provider; INSERT INTO pulse_settings(ledger_id,user_id,revision)
  SELECT l.id,l.user_id,2 FROM ledgers l JOIN users u ON u.id=l.user_id WHERE l.id=OLD.ledger_id AND l.user_id=OLD.user_id
  ON CONFLICT(ledger_id,user_id) DO UPDATE SET revision=revision+1; END;
CREATE TRIGGER pulse_provider_removed AFTER DELETE ON ai_credentials
BEGIN DELETE FROM pulse_sharing WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND provider=OLD.provider; INSERT INTO pulse_settings(ledger_id,user_id,revision)
  SELECT l.id,l.user_id,2 FROM ledgers l JOIN users u ON u.id=l.user_id WHERE l.id=OLD.ledger_id AND l.user_id=OLD.user_id
  ON CONFLICT(ledger_id,user_id) DO UPDATE SET revision=revision+1; END;
CREATE TRIGGER pulse_reset_azure_sharing AFTER UPDATE OF revision ON receipt_ocr_settings
BEGIN DELETE FROM pulse_sharing WHERE ledger_id=OLD.ledger_id AND user_id=OLD.user_id AND provider='azure'; INSERT INTO pulse_settings(ledger_id,user_id,revision)
  SELECT l.id,l.user_id,2 FROM ledgers l JOIN users u ON u.id=l.user_id WHERE l.id=OLD.ledger_id AND l.user_id=OLD.user_id
  ON CONFLICT(ledger_id,user_id) DO UPDATE SET revision=revision+1; END;
