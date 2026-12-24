CREATE INDEX manual_matches_bank_candidates ON transactions(ledger_id,source,status,account_id,currency,kind,amount_minor,date,id);
CREATE INDEX manual_matches_manual_order ON transactions(ledger_id,source,date DESC,id);
CREATE INDEX annotation_latest_lookup ON annotation_revisions(ledger_id,transaction_id,revision DESC,id,category,note);
