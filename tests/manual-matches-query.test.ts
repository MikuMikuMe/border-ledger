import { describe, expect, it } from 'vitest';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { listManualMatches } from '../worker/manual-transactions';
import { manualMatchPredicate } from '../worker/manual-match-predicate';
import type { D1Database } from '../worker/db-types';

const owner = { userId: 'owner', ledgerId: 'personal' };

// Verbatim pre-fix query (origin/main@911ddfa). Kept here only as the oracle:
// the production query must return exactly these rows on the seeded database.
function preFixQuery(db: D1Database, offset: number) {
  const matchCondition = manualMatchPredicate();
  return db.prepare(`SELECT m.id AS manualId,b.id AS bankId,m.account_id AS accountId,m.date AS manualDate,b.date AS bankDate,
    m.merchant AS manualMerchant,b.merchant AS bankMerchant,m.amount_minor AS amountMinor,m.currency,b.amount_minor AS bankAmountMinor,b.currency AS bankCurrency,m.category,m.note,
    CASE WHEN d.decision='confirmed' AND NOT COALESCE((${matchCondition}),0) THEN 'stale' ELSE COALESCE(d.decision,'open') END AS decision,COALESCE(d.revision,0) AS revision
    FROM effective_transactions m JOIN effective_transactions b ON b.ledger_id=m.ledger_id AND (b.account_id=m.account_id OR EXISTS(SELECT 1 FROM manual_transaction_matches prior WHERE prior.ledger_id=m.ledger_id AND prior.manual_id=m.id AND prior.bank_id=b.id))
    LEFT JOIN manual_transaction_matches d ON d.ledger_id=m.ledger_id AND d.manual_id=m.id AND d.bank_id=b.id
    WHERE m.ledger_id=? AND m.source='manual' AND ((${matchCondition}) OR d.decision IS NOT NULL)
    ORDER BY m.date DESC,m.id,b.id LIMIT 200 OFFSET ?`).bind('personal', offset).all();
}

async function seedLedger(db: D1Database) {
  await db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
  await db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct2','Account2','Bank','CAD','chequing','connected','personal')").run();
  const bank = db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
  const base = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 300; i += 1) {
    const date = new Date(base + (i % 365) * 86_400_000).toISOString().slice(0, 10);
    await bank.bind(`bank-${i}`, 'acct', date, `Merchant${i % 40}`, -(1000 + (i % 20) * 10), 'CAD', 'Food', 'expense', 'confirmed', i % 5 === 0 ? 'statement' : 'plaid', `fp-bank-${i}`, 'personal').run();
  }
  for (let i = 0; i < 30; i += 1) {
    const date = new Date(base + (i % 365) * 86_400_000).toISOString().slice(0, 10);
    await bank.bind(`manual-${i}`, 'acct', date, `Manual${i}`, -(1000 + (i % 20) * 10), 'CAD', 'Food', 'expense', 'confirmed', 'manual', `fp-manual-${i}`, 'personal').run();
  }
  // Cross-account recorded pair: predicate is false, decision keeps it listed.
  await bank.bind('manual-x', 'acct2', '2026-06-15', 'CrossManual', -5555, 'CAD', 'Food', 'expense', 'confirmed', 'manual', 'fp-manual-x', 'personal').run();
  await bank.bind('bank-x', 'acct', '2026-06-16', 'CrossBank', -7777, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-x', 'personal').run();
  // Manual amount overridden into a match; bank amount overridden into a match.
  await bank.bind('manual-ov', 'acct', '2026-06-15', 'OvManual', -1111, 'CAD', 'Food', 'expense', 'confirmed', 'manual', 'fp-manual-ov', 'personal').run();
  await bank.bind('bank-ov', 'acct', '2026-06-16', 'OvBank', -2222, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-ov', 'personal').run();
  await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,amount_minor,has_edits) VALUES('personal','manual-ov',1,-2222,1)").run();
  await bank.bind('manual-ov2', 'acct', '2026-06-15', 'OvManual2', -3333, 'CAD', 'Food', 'expense', 'confirmed', 'manual', 'fp-manual-ov2', 'personal').run();
  await bank.bind('bank-ov2', 'acct', '2026-06-16', 'OvBank2', -4444, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-ov2', 'personal').run();
  await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,amount_minor,has_edits) VALUES('personal','bank-ov2',1,-3333,1)").run();
  // Deleted bank row must stay invisible.
  await bank.bind('bank-del', 'acct', '2026-06-16', 'DelBank', -2222, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-del', 'personal').run();
  await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,deleted_at) VALUES('personal','bank-del',1,'2026-06-20 00:00:00')").run();
  // Manual date overridden into the window.
  await bank.bind('manual-ov3', 'acct', '2026-01-01', 'OvManual3', -1000, 'CAD', 'Food', 'expense', 'confirmed', 'manual', 'fp-manual-ov3', 'personal').run();
  await bank.bind('bank-ov3', 'acct', '2026-06-16', 'OvBank3', -1000, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-ov3', 'personal').run();
  await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,date,has_edits) VALUES('personal','manual-ov3',1,'2026-06-16',1)").run();
  // Annotation supplies category/note through effective_transactions.
  await db.prepare("INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note) VALUES('ann-manual-0','personal','manual-0','hash',1,'AnnotatedCat','AnnotatedNote')").run();
  // Confirmed pair made stale by a later override.
  await bank.bind('manual-stale', 'acct', '2026-06-15', 'StaleManual', -8888, 'CAD', 'Food', 'expense', 'confirmed', 'manual', 'fp-manual-stale', 'personal').run();
  await bank.bind('bank-stale', 'acct', '2026-06-16', 'StaleBank', -8888, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', 'fp-bank-stale', 'personal').run();
  await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,amount_minor,has_edits) VALUES('personal','bank-stale',1,-9999,1)").run();
  await db.batch([
    db.prepare("INSERT INTO manual_transaction_matches(ledger_id,manual_id,bank_id,decision,revision) VALUES('personal','manual-0','bank-0','dismissed',1)"),
    db.prepare("INSERT INTO manual_transaction_matches(ledger_id,manual_id,bank_id,decision,revision) VALUES('personal','manual-x','bank-x','confirmed',1)"),
    db.prepare("INSERT INTO manual_transaction_matches(ledger_id,manual_id,bank_id,decision,revision) VALUES('personal','manual-ov','bank-ov','dismissed',1)"),
    db.prepare("INSERT INTO manual_transaction_matches(ledger_id,manual_id,bank_id,decision,revision) VALUES('personal','manual-stale','bank-stale','confirmed',1)"),
  ]);
}

describe('manual matches query equivalence', () => {
  it('returns the same rows and order as the pre-fix query, including overrides and decisions', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await seedLedger(fixture.db);
      const expected = (await preFixQuery(fixture.db, 0)).results;
      const actual = await listManualMatches(fixture.db, owner, 0);
      expect(actual).toEqual(expected);
      expect(actual.length).toBeGreaterThan(10);
      expect(actual).toContainEqual(expect.objectContaining({ manualId: 'manual-x', bankId: 'bank-x', decision: 'stale' }));
      expect(actual).toContainEqual(expect.objectContaining({ manualId: 'manual-stale', bankId: 'bank-stale', decision: 'stale' }));
      expect(actual).toContainEqual(expect.objectContaining({ manualId: 'manual-ov', bankId: 'bank-ov', amountMinor: -2222, decision: 'dismissed' }));
      expect(actual).toContainEqual(expect.objectContaining({ manualId: 'manual-0', bankId: 'bank-0', category: 'AnnotatedCat', note: 'AnnotatedNote' }));
      expect(actual.some((row) => (row as { bankId: string }).bankId === 'bank-del')).toBe(false);
      const expectedNext = (await preFixQuery(fixture.db, 200)).results;
      expect(await listManualMatches(fixture.db, owner, 200)).toEqual(expectedNext);
    } finally {
      fixture.close();
    }
  });

  it('keeps pagination identical when matches span more than one page', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await fixture.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Account','Bank','CAD','chequing','connected','personal')").run();
      const bank = fixture.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
      for (let i = 0; i < 15; i += 1) {
        await bank.bind(`pmanual-${i}`, 'acct', '2026-11-07', 'Coffee', -1234, 'CAD', 'Food', 'expense', 'confirmed', 'manual', `fp-pmanual-${i}`, 'personal').run();
      }
      for (let i = 0; i < 14; i += 1) {
        await bank.bind(`pbank-${i}`, 'acct', '2026-11-08', 'Coffee', -1234, 'CAD', 'Food', 'expense', 'confirmed', 'plaid', `fp-pbank-${i}`, 'personal').run();
      }
      expect(await listManualMatches(fixture.db, owner, 0)).toEqual((await preFixQuery(fixture.db, 0)).results);
      expect(await listManualMatches(fixture.db, owner, 200)).toEqual((await preFixQuery(fixture.db, 200)).results);
      expect(await listManualMatches(fixture.db, owner, 0)).toHaveLength(200);
      expect(await listManualMatches(fixture.db, owner, 200)).toHaveLength(10);
    } finally {
      fixture.close();
    }
  });

  it('uses the new candidate indexes in its plan', async () => {
    const fixture = createSqliteD1Fixture();
    try {
      await seedLedger(fixture.db);
      const indexes = (await fixture.db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name IN ('transactions','annotation_revisions')").all<{ name: string }>()).results.map((row) => row.name);
      expect(indexes).toContain('manual_matches_bank_candidates');
      expect(indexes).toContain('manual_matches_manual_order');
      expect(indexes).toContain('annotation_latest_lookup');
      const matchCondition = manualMatchPredicate();
      const plan = (await fixture.db.prepare(`EXPLAIN QUERY PLAN WITH manual_rows AS MATERIALIZED (
          SELECT * FROM effective_transactions WHERE ledger_id=? AND source='manual'
        ), bank_rows AS MATERIALIZED (
          SELECT * FROM effective_transactions WHERE ledger_id=? AND source IN ('statement','plaid','lunchflow') AND status='confirmed'
        )
        SELECT * FROM (
          SELECT m.id AS manualId,b.id AS bankId FROM manual_rows m JOIN bank_rows b ON b.ledger_id=m.ledger_id AND b.account_id=m.account_id
          LEFT JOIN manual_transaction_matches d ON d.ledger_id=m.ledger_id AND d.manual_id=m.id AND d.bank_id=b.id
          WHERE (${matchCondition})
          UNION
          SELECT m.id AS manualId,b.id AS bankId FROM manual_transaction_matches d
          JOIN manual_rows m ON m.ledger_id=d.ledger_id AND m.id=d.manual_id
          JOIN bank_rows b ON b.ledger_id=d.ledger_id AND b.id=d.bank_id
          WHERE d.ledger_id=?
        ) ORDER BY manualId,bankId LIMIT 200 OFFSET ?`).bind('personal', 'personal', 'personal', 0).all<{ detail: string }>()).results.map((row) => row.detail).join('\n');
      expect(plan).toContain('manual_matches_bank_candidates');
      expect(plan).toContain('annotation_latest_lookup');
      expect(plan).not.toContain('SCAN t\n');
    } finally {
      fixture.close();
    }
  });
});
