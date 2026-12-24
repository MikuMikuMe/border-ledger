-- Operator-only provisioning for the app-level email allowlist.
-- Run ONLY after migration 0051-email-allowlist.sql has been applied.
-- Grants the operator-supplied email address a NEW SEPARATE empty ledger
-- (not any existing ledger or its data). Idempotent: safe to re-run.
-- Never run this as part of a schema migration deploy.
--
-- Replace <EMAIL>, <USER_ID> and <LEDGER_ID> before running. Generate a
-- fresh random 64-hex user id and ledger id for each, for example:
--   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
-- Keep the filled copy private and never commit it.

INSERT OR IGNORE INTO users (id, status) VALUES ('<USER_ID>', 'active');
INSERT OR IGNORE INTO ledgers (id, user_id) VALUES ('<LEDGER_ID>', '<USER_ID>');
INSERT OR IGNORE INTO ledger_preferences (ledger_id) VALUES ('<LEDGER_ID>');
INSERT INTO ledger_email_allowlist (email, user_id, ledger_id) VALUES ('<EMAIL>', '<USER_ID>', '<LEDGER_ID>') ON CONFLICT(email) DO NOTHING;
