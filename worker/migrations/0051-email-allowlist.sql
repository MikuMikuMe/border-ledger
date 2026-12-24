-- App-level email allowlist. No identities, users or ledgers are seeded by a
-- migration; an operator provisions rows separately (see
-- scripts/provision-email-allowlist.sql).
CREATE TABLE ledger_email_allowlist (
  email TEXT PRIMARY KEY CHECK (
    email = lower(trim(email))
    AND length(trim(email)) >= 3
    AND instr(email, '@') > 1
    AND instr(substr(email, instr(email, '@') + 1), '.') > 0
    AND instr(email, ' ') = 0
  ),
  user_id TEXT NOT NULL REFERENCES users(id),
  ledger_id TEXT NOT NULL REFERENCES ledgers(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX ledger_email_allowlist_user_ledger_idx ON ledger_email_allowlist(user_id, ledger_id);
