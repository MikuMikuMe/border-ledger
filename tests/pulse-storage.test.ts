import { describe, expect, it } from 'vitest';
import { applyMigrations, createD1Fixture, currentMigrationNames } from './helpers/d1';
import { OWNER_LEDGER, SECOND_LEDGER, seedTenants, tenantOwner } from './helpers/tenants';
import { categoryTreeGuard, categoryTreeStateStatements, createCategory, ensureCategoryLayoutStatements, listCategories, listCategoryTree } from '../worker/category-store';
import { readAiAnalysisPreferences, updateAiAnalysisPreferences } from '../worker/ai-store';
import { listMerchantAliases, saveMerchantAlias } from '../worker/merchant-aliases';
import type { D1Database } from '../worker/db-types';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { financialAuthorityGuard } from '../worker/financial-authority';
import { reconcileCategoryIdentities } from '../worker/pulse-storage';

const before = (number: string) => currentMigrationNames.filter(name => name < number);
const snapshots = [
  { label: 'fresh', schema: 'current-schema' },
  { label: 'through 0041', schema: before('0042') },
  { label: 'through 0043', schema: before('0044') },
] as const;

const installProvider = `INSERT INTO ai_credentials
  (ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed)
  VALUES ('personal','owner','openai','https://example.invalid','fixture','fixture','fixture','original',1)`;
const permission = `INSERT INTO pulse_permissions
  (ledger_id,user_id,provider,configuration_revision,purpose,decision_hash,expires_at)
  VALUES ('personal','owner','openai','original','image_generation',?,2100000000)`;

async function identities(db: D1Database) {
  return (await db.prepare(`SELECT ledger_id,category_id,name,backfill_version FROM category_identities
    WHERE name IS NOT NULL ORDER BY ledger_id,name`).all<{ ledger_id: string; category_id: string; name: string; backfill_version: number }>()).results;
}

// Exercise the pre-0044 writer, which neither reads nor publishes identity rows.
async function legacyCreate(db: D1Database, name: string) {
  const tree = await listCategoryTree(db, OWNER_LEDGER, false);
  const key = name.toLocaleLowerCase('und');
  await db.batch([
    financialAuthorityGuard(db, OWNER_LEDGER, 'ledger:review'),
    categoryTreeGuard(db, OWNER_LEDGER, tree.treeVersion),
    ...categoryTreeStateStatements(db, OWNER_LEDGER, crypto.randomUUID()),
    ...ensureCategoryLayoutStatements(db, OWNER_LEDGER, tree.categories),
    db.prepare("INSERT INTO categories(ledger_id,name,name_key,archived) VALUES('personal',?,?,0) ON CONFLICT(ledger_id,name_key) DO NOTHING").bind(name,key),
    db.prepare("INSERT INTO category_layout(ledger_id,name,name_key,parent,position,archived) VALUES('personal',?,?,NULL,NULL,0) ON CONFLICT(ledger_id,name) DO NOTHING").bind(name,key),
  ]);
}

// This fixture has two manual Food transactions, no children and no Food budget.
async function rename(db: D1Database, from: string, to: string) {
  const tree = await listCategoryTree(db, OWNER_LEDGER, false);
  await db.batch([
    financialAuthorityGuard(db, OWNER_LEDGER, 'ledger:review'),
    financialAuthorityGuard(db, OWNER_LEDGER, 'preferences:write'),
    categoryTreeGuard(db, OWNER_LEDGER, tree.treeVersion),
    ...ensureCategoryLayoutStatements(db, OWNER_LEDGER, tree.categories),
    db.prepare("DELETE FROM category_aliases WHERE ledger_id='personal' AND name=?").bind(to),
    db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
      SELECT lower(hex(randomblob(16))),ledger_id,id,'owner',1+COALESCE((SELECT MAX(revision) FROM annotation_revisions
        WHERE ledger_id=t.ledger_id AND transaction_id=t.id),0),?,note FROM transaction_projections t
        WHERE ledger_id='personal' AND category=?`).bind(to,from),
    db.prepare("UPDATE transactions SET category=? WHERE ledger_id='personal' AND category=?").bind(to,from),
    db.prepare("INSERT INTO categories VALUES ('personal',?,lower(?),0) ON CONFLICT(ledger_id,name_key) DO UPDATE SET archived=0").bind(to,to),
    db.prepare("INSERT INTO categories VALUES ('personal',?,lower(?),1) ON CONFLICT(ledger_id,name_key) DO UPDATE SET archived=1").bind(from,from),
    db.prepare("UPDATE category_aliases SET target=? WHERE ledger_id='personal' AND target=? AND name<>?").bind(to,from,to),
    db.prepare("INSERT INTO category_aliases VALUES('personal',?,?)").bind(from,to),
    db.prepare(`INSERT INTO category_layout(ledger_id,name,name_key,archived) VALUES ('personal',?,lower(?),0)
      ON CONFLICT(ledger_id,name) DO UPDATE SET archived=0`).bind(to,to),
    db.prepare("UPDATE category_layout SET archived=1,position=NULL WHERE ledger_id='personal' AND name=?").bind(from),
    ...categoryTreeStateStatements(db, OWNER_LEDGER, crypto.randomUUID()),
  ]);
}

async function assertStableIdentities(db: D1Database) {
  expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 3, remaining: 0, collisions: 0 });
  expect(await reconcileCategoryIdentities(db, SECOND_LEDGER)).toMatchObject({ inserted: 1 });
  const rows = await identities(db);
  expect(rows.map(row => row.name)).toEqual(['Books','Food','Skin Care','Food']);
  expect(rows.map(row => row.backfill_version)).toEqual([1,1,1,1]);
  expect(new Set(rows.map(row => row.category_id)).size).toBe(4);
  expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 0, remaining: 0 });
  expect(await identities(db)).toEqual(rows);
  const icon = db.prepare(`INSERT INTO category_icons(ledger_id,category_id,fallback_key,choice,revision)
    VALUES ('personal',?,'basket','manual',1)`);
  await expect(icon.bind(rows[3].category_id).run()).rejects.toThrow(/foreign key/i);
  await icon.bind(rows[1].category_id).run();
}

describe('Pulse storage failure', () => {
  it('counts unsupported import labels without truncating or blocking valid rows', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      const valid = 'A'.repeat(120), oversized = valid + 'A';
      await db.prepare("UPDATE transactions SET category=? WHERE id='owner-tx-1'").bind(oversized).run();
      await db.prepare("INSERT INTO budget_settings(ledger_id,currency,start_month) VALUES ('personal','CAD','2026-01')").run();
      await db.prepare("INSERT INTO budget_targets VALUES ('personal',?,5000)").bind(valid).run();
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 2, unsupported: 1, remaining: 0 });
      expect((await identities(db)).map(row => row.name)).toEqual([valid, 'Food']);
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 0, unsupported: 1 });
      expect(await db.prepare("SELECT category FROM transactions WHERE id='owner-tx-1'").first()).toEqual({ category: oversized });
    } finally { close(); }
  });

  it('detaches an old icon when a vanished transaction label is created anew', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await reconcileCategoryIdentities(db, OWNER_LEDGER);
      const original = (await identities(db))[0].category_id;
      await db.prepare("INSERT INTO category_icons VALUES ('personal',?,'basket','manual',NULL,1)").bind(original).run();
      await db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
        SELECT 'edit-'||id,ledger_id,id,'synthetic',1,'Dining',NULL FROM transactions WHERE ledger_id='personal'`).run();
      expect(await listCategories(db, OWNER_LEDGER)).toEqual([{ name: 'Dining', archived: false }]);
      await reconcileCategoryIdentities(db, OWNER_LEDGER);
      await createCategory(db, OWNER_LEDGER, 'Food');
      await reconcileCategoryIdentities(db, OWNER_LEDGER);
      const current = await identities(db);
      expect(current.map(row => row.name)).toEqual(['Dining','Food']);
      expect(current[1].category_id).not.toBe(original);
      expect(await db.prepare('SELECT name FROM category_identities JOIN category_icons USING(ledger_id,category_id)').first())
        .toEqual({ name: null });
    } finally { close(); }
  });

  it('refuses another ledger or category as the source of a custom icon', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await db.prepare(`INSERT INTO category_identities VALUES ('personal','a','Food',1),
        ('personal','b','Dining',1),('second-ledger','a','Food',1)`).run();
      await db.prepare("INSERT INTO category_icon_assets VALUES ('personal','a','choice',24,zeroblob(576))").run();
      const useIcon = db.prepare("INSERT INTO category_icons VALUES (?,?,'basket','custom','choice',1)");
      await expect(useIcon.bind('second-ledger','a').run()).rejects.toThrow(/foreign key/i);
      await expect(useIcon.bind('personal','b').run()).rejects.toThrow(/foreign key/i);
      await useIcon.bind('personal','a').run();
      expect(await db.prepare('SELECT ledger_id,category_id FROM category_icons').first()).toEqual({ ledger_id: 'personal', category_id: 'a' });
    } finally { close(); }
  });

  it('resumes an interrupted batch and reconciles one prior Worker label once', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seedLegacy(db);
      const prior = await legacySnapshot(db);
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER, 1)).toMatchObject({ inserted: 1, remaining: 2 });
      const first = await identities(db);
      await db.prepare("CREATE TRIGGER interrupt BEFORE INSERT ON category_identities WHEN NEW.name='Skin Care' BEGIN SELECT RAISE(ABORT,'interrupted'); END").run();
      await expect(reconcileCategoryIdentities(db, OWNER_LEDGER)).rejects.toThrow(/interrupted/);
      expect(await identities(db)).toEqual(first);
      await db.prepare('DROP TRIGGER interrupt').run();
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 2, remaining: 0 });
      expect(await legacySnapshot(db)).toEqual(prior);
      await db.prepare('ALTER TABLE category_icons RENAME COLUMN fallback_key TO missing_key').run();
      await legacyCreate(db, 'Prior Worker');
      const legacy = await legacySnapshot(db);
      await expect(reconcileCategoryIdentities(db, OWNER_LEDGER)).rejects.toThrow(/fallback_key/);
      expect(await identities(db)).toHaveLength(3);
      await db.prepare('ALTER TABLE category_icons RENAME COLUMN missing_key TO fallback_key').run();
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 1, remaining: 0 });
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 0, remaining: 0 });
      expect((await identities(db)).filter(row => row.name === 'Prior Worker')).toHaveLength(1);
      expect(await legacySnapshot(db)).toEqual(legacy);
    } finally { await fixture.dispose(); }
  }, 30000);

  it('keeps reused labels and historical collisions apart from prior icons', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seedLegacy(db);
      await assertStableIdentities(db);
      const previous = (await identities(db))[1].category_id;
      await rename(db, 'Food', 'Dining');
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 1, redirects: 1 });
      await rename(db, 'Dining', 'Food');
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 1, redirects: 1 });
      expect((await identities(db))[1].category_id).not.toBe(previous);
      expect(await db.prepare('SELECT name FROM category_identities JOIN category_icons USING(ledger_id,category_id)').first())
        .toEqual({ name: null });
      await db.prepare("INSERT INTO budget_targets VALUES ('personal','DINING',700)").run();
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 0, collisions: 1 });
      expect((await identities(db)).map(row => row.name)).toEqual(['Books','Food','Skin Care','Food']);
    } finally { await fixture.dispose(); }
  }, 30000);

  it('rejects missing scope and a switched ledger or mid-write revocation', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      for (const limit of [0, 1.5, 129]) {
        await expect(reconcileCategoryIdentities(db, OWNER_LEDGER, limit)).rejects.toThrow(/batch size/);
      }
      await expect(reconcileCategoryIdentities(db, tenantOwner(OWNER_LEDGER))).rejects.toThrow();
      await expect(reconcileCategoryIdentities(db, { ...OWNER_LEDGER, ledgerId: SECOND_LEDGER.ledgerId })).rejects.toThrow();
      const racingDb = {
        prepare: db.prepare.bind(db),
        async batch(statements: Parameters<D1Database['batch']>[0]) {
          await db.prepare("UPDATE users SET status='disabled' WHERE id='owner'").run();
          return db.batch(statements);
        },
      };
      await expect(reconcileCategoryIdentities(racingDb, OWNER_LEDGER)).rejects.toThrow();
      expect(await identities(db)).toEqual([]);
    } finally { close(); }
  });

  it('rejects an unrelated owner and stale provider grants after replacement', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await db.prepare(installProvider).run();
      const crossOwner = db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES ('personal','second')");
      await expect(crossOwner.run()).rejects.toThrow(/foreign key/i);
      await db.prepare(permission).bind('a'.repeat(64)).run();
      await db.prepare("UPDATE ai_credentials SET revision='replacement' WHERE ledger_id='personal'").run();
      expect(await db.prepare('SELECT count(*) AS n FROM pulse_permissions').first()).toEqual({ n: 0 });
      await expect(db.prepare(permission).bind('b'.repeat(64)).run()).rejects.toThrow(/foreign key/i);
    } finally { close(); }
  });

  it('revokes forgotten memory approvals and isolates reviewed undo', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES ('personal','owner')").run();
      await db.prepare(installProvider).run();
      await db.prepare(permission.replace("'image_generation'", "'memory'")).bind('c'.repeat(64)).run();
      await db.prepare(permission.replace("'image_generation'", "'text'")).bind('c'.repeat(64)).run();
      await db.prepare(permission).bind('d'.repeat(64)).run();
      await db.prepare(`INSERT INTO pulse_memory(ledger_id,user_id,item_id,kind,origin,value_json,expires_at)
        VALUES ('personal','owner','topic','preference','explicit','{"topic":"weekly"}',2100000000)`).run();
      await db.prepare("DELETE FROM pulse_memory WHERE ledger_id='personal' AND user_id='owner'").run();
      expect(await db.prepare('SELECT forget_generation,revision,default_screen FROM pulse_settings').first())
        .toEqual({ forget_generation: 1, revision: 2, default_screen: 'chart' });
      expect(await db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({ n: 0 });
      expect((await db.prepare('SELECT purpose FROM pulse_permissions').all()).results).toEqual([{ purpose: 'image_generation' }]);
      const review = db.prepare(`INSERT INTO pulse_review_operations
        (ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json)
        VALUES ('personal',?,'batch','alias',?,'v1','v2','{"remove":"Metro Inc"}')`);
      await expect(review.bind('second','a'.repeat(64)).run()).rejects.toThrow(/foreign key/i);
      await review.bind('owner','a'.repeat(64)).run();
      await expect(review.bind('owner','a'.repeat(64)).run()).rejects.toThrow(/unique/i);
      expect(await db.prepare('SELECT undo_json FROM pulse_review_operations').first()).toEqual({ undo_json: '{"remove":"Metro Inc"}' });
    } finally { close(); }
  });
});

async function legacySnapshot(db: D1Database) {
  return {
    money: (await db.prepare(`SELECT ledger_id, count(*) AS count, sum(amount_minor) AS total
      FROM effective_transactions GROUP BY ledger_id ORDER BY ledger_id`).all()).results,
    labels: await listCategories(db, OWNER_LEDGER),
    versions: (await db.prepare('SELECT ledger_id, version FROM category_tree_state ORDER BY ledger_id').all()).results,
    consent: await db.prepare('SELECT detailed_transactions, revision FROM ai_sharing_settings').first(),
    provider: await db.prepare('SELECT sharing_confirmed,revision FROM ai_credentials').first(),
  };
}

async function stagePreferences(db: D1Database) {
  await updateAiAnalysisPreferences(db, OWNER_LEDGER, { merchantSummary: true, transactionDetails: false, expectedRevision: 1 });
  await saveMerchantAlias(db, OWNER_LEDGER, { alias: 'Metro Inc', canonical: 'Metro' });
}

async function seedLegacy(db: D1Database) {
  await seedTenants(db);
  await legacyCreate(db, 'Skin Care');
  await db.prepare(installProvider).run();
  await db.prepare("INSERT INTO ai_sharing_settings VALUES ('personal','owner',1,7)").run();
  await db.prepare("INSERT INTO budget_settings(ledger_id,currency,start_month) VALUES ('personal','CAD','2026-01')").run();
  await db.prepare("INSERT INTO budget_targets VALUES ('personal','Books',5000)").run();
}

describe('Pulse storage happy', () => {
  it.each(snapshots)('$label keeps money and prior consent while isolating equal names', async ({ schema, label }) => {
    const fixture = await createD1Fixture(schema);
    const { db } = fixture;
    try {
      await seedLegacy(db);
      if (label !== 'through 0041') await stagePreferences(db);
      const prior = await legacySnapshot(db);
      expect(prior.provider).toEqual({ sharing_confirmed: 1, revision: 'original' });
      expect(prior.money).toEqual([
        { ledger_id: 'personal', count: 2, total: -200 },
        { ledger_id: 'second-ledger', count: 2, total: -1800 },
      ]);
      if (schema !== 'current-schema') await applyMigrations(db, currentMigrationNames);
      if (label === 'through 0041') await stagePreferences(db);
      await assertStableIdentities(db);
      expect(await db.prepare('SELECT count(*) AS n FROM pulse_permissions').first()).toEqual({ n: 0 });
      expect(await legacySnapshot(db)).toEqual(prior);
      expect(await readAiAnalysisPreferences(db, OWNER_LEDGER)).toEqual({ merchantSummary: true, transactionDetails: false, revision: 2 });
      expect(await listMerchantAliases(db, OWNER_LEDGER)).toEqual([{ alias: 'Metro Inc', canonical: 'Metro', source: 'user' }]);
      expect(await listMerchantAliases(db, SECOND_LEDGER)).toEqual([]);
    } finally { await fixture.dispose(); }
  }, 30000);
});
