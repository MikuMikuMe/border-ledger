import { describe, expect, it } from 'vitest';
import { handleCategoryApi } from '../worker/category-http';
import { createCategory, createCategoryAtVersion, listCategories, listCategoryTree, removeCategory } from '../worker/category-store';
import type { D1Database } from '../worker/db-types';
import type { FinancialContext } from '../worker/financial-authority';
import { reconcileCategoryIdentities } from '../worker/pulse-storage';
import { createD1Fixture, currentMigrationNames } from './helpers/d1';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { OWNER_LEDGER, SECOND_LEDGER, seedTenants, tenantOwner } from './helpers/tenants';

function api(db: D1Database, context: FinancialContext = OWNER_LEDGER) {
  const root = 'credentialType' in context ? '/api/mobile/v1/categories' : '/api/categories';
  return async (path: string, body: unknown, status = 200) => {
    const request = new Request('https://example.test' + root + '/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const response = await handleCategoryApi(request, db, context, root);
    expect(response?.status, path).toBe(status);
    return response?.json();
  };
}

async function target(db: D1Database, name: string, context = OWNER_LEDGER) {
  const tree = await listCategoryTree(db, context);
  const item = tree.categories.find(row => row.name === name);
  if (!item?.categoryId) throw new Error('Missing fixture identity for ' + name);
  return { name, categoryId: item.categoryId, treeVersion: tree.treeVersion };
}

async function review(db: D1Database, name: string) {
  const source = await target(db, name);
  const preview = await api(db)('purge-preview', source);
  expect(preview).toMatchObject({ ...source, version: expect.stringMatching(/^[a-f0-9]{64}$/) });
  return { preview, confirmation: { ...source, version: preview.version, confirm: true } };
}

const categoryTables = ['category_layout','categories','category_tree_state','category_aliases','category_identities',
  'category_icon_assets','category_icons'];
const financialTables = ['transactions','transaction_overrides','annotation_revisions','budget_tracking_plans',
  'budget_allocations','budget_targets','budget_rollover_policies'];
async function capture(db: D1Database, tables = categoryTables) {
  return Promise.all(tables.map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results));
}

async function insertPlans(db: D1Database) {
  await db.prepare("INSERT INTO budget_settings(ledger_id,currency,start_month) VALUES ('personal','CAD','2026-01')").run();
  await db.prepare("INSERT INTO budget_allocations VALUES ('personal','2026-10','Food',700)").run();
  await db.prepare("INSERT INTO budget_targets VALUES ('personal','Food',450)").run();
  await db.prepare("INSERT INTO budget_tracking_plans VALUES ('personal','2026-10','expense','Food',600)").run();
  await db.prepare("INSERT INTO budget_rollover_policies VALUES ('personal','Food','2026-10','carry_all')").run();
}

describe('Permanent category deletion', () => {
  it('rejects a changed set of hidden transaction links even when the count stays the same', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await removeCategory(db, OWNER_LEDGER, 'Food');
      await db.prepare("UPDATE transactions SET category='Other' WHERE id='owner-tx-2'").run();
      await db.prepare(`INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,category)
        SELECT ledger_id,id,1,'Dining' FROM transactions WHERE ledger_id='personal'`).run();
      const {preview, confirmation} = await review(db,'Food');
      expect(preview.transactions).toBe(1);
      const before = await capture(db);
      await db.prepare(`UPDATE transactions SET category=CASE WHEN id='owner-tx-2' THEN 'Food' ELSE 'Other' END
        WHERE ledger_id='personal'`).run();
      await api(db)('purge',confirmation,409);
      expect(await capture(db)).toEqual(before);
    } finally { close(); }
  });

  it('preserves hidden edits and original labels after annotation and override changes', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await removeCategory(db, OWNER_LEDGER, 'Food');
      await db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,category) VALUES ('personal','owner-tx-1',1,'Food')").run();
      await db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category)
        VALUES ('earlier','personal','owner-tx-2','owner',1,'Food'),('latest','personal','owner-tx-2','owner',2,'Dining')`).run();
      await db.prepare("UPDATE transactions SET category='Dining' WHERE ledger_id='personal'").run();
      const {preview, confirmation} = await review(db,'Food');
      expect(preview).toMatchObject({retained:true, transactions:2});
      const records = await capture(db,financialTables);
      await api(db)('purge',confirmation);
      expect(await capture(db,financialTables)).toEqual(records);
      await api(db)('',{name:'Food'},400);
    } finally { close(); }
  });

  it('never reissues an imported identity after the last link is removed and a new import arrives', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await removeCategory(db, OWNER_LEDGER, 'Food');
      await db.prepare("UPDATE transactions SET category='Dining' WHERE ledger_id='personal'").run();
      const {preview, confirmation} = await review(db,'Food');
      expect(preview.retained).toBe(false);
      await api(db)('purge',confirmation);
      expect(await db.prepare("SELECT 1 FROM category_identities WHERE name='Food'").first()).toBeNull();
      await db.prepare("UPDATE transactions SET category='Food' WHERE ledger_id='personal'").run();
      expect((await target(db,'Food')).categoryId).not.toBe(preview.categoryId);
    } finally { close(); }
  });

  it('retains all 3001 payments and their total on a large D1 history', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seedTenants(db);
      await db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<3001)
        INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,note)
        SELECT 'p-'||n,'personal','owner-account','2026-10-22','Shop',-10,'CAD','Many','expense','confirmed','manual',
          'p-'||n,hex(zeroblob(460)) FROM seq`).run();
      await removeCategory(db, OWNER_LEDGER, 'Many');
      const {preview, confirmation} = await review(db,'Many');
      expect(preview.transactions).toBe(3001);
      await api(db)('purge',confirmation);
      expect(await db.prepare("SELECT sum(amount_minor) AS total FROM effective_transactions WHERE category='Many'").first())
        .toEqual({total:-30010});
    } finally { await fixture.dispose(); }
  }, 60000);

  it('physically removes an unused category and its asset, and rejects old requests after name reuse', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      await createCategory(db, OWNER_LEDGER, 'Unused');
      const { categoryId } = await target(db, 'Unused');
      await db.prepare("INSERT INTO category_icon_assets VALUES ('personal',?,'draft',1,zeroblob(1))").bind(categoryId).run();
      await db.prepare("INSERT INTO category_icons VALUES ('personal',?,'fork','custom','draft',1)").bind(categoryId).run();
      await removeCategory(db, OWNER_LEDGER, 'Unused');
      const {preview, confirmation} = await review(db, 'Unused');
      expect(preview).toMatchObject({ transactions: 0, plans: 0, aliases: 0, children: [], retained: false });
      expect(await api(db)('purge', confirmation)).toEqual({ ok: true });
      for (const table of categoryTables.filter(table => table !== 'category_tree_state')) {
        expect(await db.prepare(`SELECT 1 FROM ${table}`).first(), table).toBeNull();
      }
      await api(db)('purge', confirmation, 409);
      await createCategory(db, OWNER_LEDGER, 'Unused');
      await removeCategory(db, OWNER_LEDGER, 'Unused');
      const fresh = await target(db, 'Unused');
      expect(fresh.categoryId).not.toBe(categoryId);
      await api(db)('purge-preview', { ...fresh, categoryId }, 409);
      await api(db)('purge', { ...confirmation, treeVersion: fresh.treeVersion }, 409);
      expect(await target(db, 'Unused')).toEqual(fresh);
    } finally { close(); }
  });

  it('retains financial history across imports, aliases and backfill on migrated D1', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seedTenants(db);
      await insertPlans(db);
      const call = api(db);
      const rename = await call('preview', { from: 'Food', to: 'Dining' });
      await call('cleanup', rename);
      await removeCategory(db, OWNER_LEDGER, 'Dining');
      const before = await capture(db);
      const { preview, confirmation } = await review(db, 'Dining');
      expect(await capture(db)).toEqual(before);
      expect(preview).toMatchObject({ transactions: 2, plans: 4, aliases: 1, children: [], retained: true });
      const records = await capture(db, financialTables);
      await call('purge', confirmation);
      expect(await capture(db, financialTables)).toEqual(records);
      await db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
        VALUES ('import','personal','owner-account','2026-10-24','Cafe',-30,'CAD','Food','expense','confirmed','statement','import')`).run();
      expect(await db.prepare("SELECT category,amount_minor FROM effective_transactions WHERE id='import'").first())
        .toEqual({ category: 'Dining', amount_minor: -30 });
      expect(await reconcileCategoryIdentities(db, OWNER_LEDGER)).toMatchObject({ inserted: 0 });
      expect(await listCategories(db, OWNER_LEDGER)).toEqual([{ name: 'Food', archived: true }]);
      expect(await listCategories(db, SECOND_LEDGER)).toEqual([{ name: 'Food', archived: false }]);
      await call('restore', { name: 'Dining' }, 400);
      await call('', { name: 'dining' }, 400);
      await createCategory(db, OWNER_LEDGER, 'New');
      await call('preview', { from: 'New', to: 'Dining' }, 400);
      await call('preview', { from: 'New', to: 'Food' }, 400);
      await call('preview', { from: 'New', to: 'FOOD' }, 400);
    } finally { await fixture.dispose(); }
  }, 60000);

  it('leaves each removed child independently recoverable with its own branch', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      for (const [name, parent] of [['Root',null],['Branch','Root'],['Leaf','Branch'],['Earlier','Branch'],['Sibling','Root']] as const) {
        const { treeVersion } = await listCategoryTree(db, OWNER_LEDGER);
        await createCategoryAtVersion(db, OWNER_LEDGER, { name, parent, treeVersion });
      }
      await removeCategory(db, OWNER_LEDGER, 'Earlier');
      await removeCategory(db, OWNER_LEDGER, 'Root');
      await api(db)('purge-preview', await target(db, 'Branch'), 409);
      const {preview, confirmation} = await review(db, 'Root');
      expect(preview.children).toEqual(['Branch','Sibling']);
      await api(db)('purge', confirmation);
      const {categories} = await listCategoryTree(db, OWNER_LEDGER);
      expect(categories.filter(c => c.restorable).map(c => [c.name,c.parent])).toEqual([['Branch',null],['Sibling',null]]);
      await api(db)('restore', { name: 'Branch' });
      expect(await listCategories(db, OWNER_LEDGER)).toEqual([
        {name:'Branch',archived:false}, {name:'Earlier',archived:true}, {name:'Leaf',archived:false}, {name:'Sibling',archived:true},
      ]);
    } finally { close(); }
  });

  it('requires a reviewed archived identity, explicit confirmation and current ledger authority', async () => {
    const {db, close} = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      const call = api(db);
      await call('purge-preview', await target(db, 'Food'), 409);
      await removeCategory(db, OWNER_LEDGER, 'Food');
      const { confirmation } = await review(db, 'Food');
      const foreign = await target(db, 'Food', SECOND_LEDGER);
      const before = await capture(db);
      for (const change of [{categoryId:undefined},{treeVersion:undefined},{confirm:'true'},{confirm:false},{version:undefined}]) {
        await call('purge', { ...confirmation, ...change }, 400);
      }
      for (const change of [{categoryId:foreign.categoryId},{treeVersion:'stale'},{version:'a'.repeat(64)}]) {
        await call('purge', { ...confirmation, ...change }, 409);
      }
      const readOnly = api(db, tenantOwner(OWNER_LEDGER));
      await expect(readOnly('purge-preview', confirmation)).rejects.toThrow('Access is not enabled');
      await expect(readOnly('purge', confirmation)).rejects.toThrow('Access is not enabled');
      expect(await capture(db)).toEqual(before);
    } finally { close(); }
  });

  it('rolls back repeated interruptions and rejects impact and authorization races on D1', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seedTenants(db);
      await removeCategory(db, OWNER_LEDGER, 'Food');
      const before = await capture(db);
      const stale = await review(db, 'Food');
      await insertPlans(db);
      await api(db)('purge', stale.confirmation, 409);
      const { confirmation } = await review(db, 'Food');
      await db.prepare("CREATE TRIGGER interrupt BEFORE UPDATE ON category_tree_state BEGIN SELECT RAISE(ABORT,'interrupted'); END").run();
      for (let attempt=0; attempt<2; attempt++) {
        await expect(api(db)('purge', confirmation)).rejects.toThrow(/interrupted/);
        expect(await capture(db)).toEqual(before);
      }
      await db.prepare('DROP TRIGGER interrupt').run();
      for (const sql of ["UPDATE budget_targets SET target_minor=300", "UPDATE users SET status='disabled' WHERE id='owner'"]) {
        const latest = await review(db, 'Food');
        const racing = { prepare: db.prepare.bind(db), async batch(statements: Parameters<D1Database['batch']>[0]) {
          await db.prepare(sql).run();
          return db.batch(statements);
        } };
        await api(racing)('purge', latest.confirmation, 409);
        expect(await capture(db)).toEqual(before);
      }
    } finally { await fixture.dispose(); }
  }, 60000);
});
