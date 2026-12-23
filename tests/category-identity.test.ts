import { describe, expect, it } from 'vitest';
import { handleCategoryApi } from '../worker/category-http';
import { applyCategoryCleanup, previewCategoryCleanup } from '../worker/category-management';
import type { D1Database } from '../worker/db-types';
import { reconcileCategoryIdentities } from '../worker/pulse-storage';
import { createD1Fixture, currentMigrationNames } from './helpers/d1';
import { createSqliteD1Fixture } from './helpers/sqlite-d1';
import { OWNER_LEDGER, SECOND_LEDGER, seedTenants, tenantOwner } from './helpers/tenants';

const root = '/api/categories';
type Item = { name: string; categoryId: string; archived: boolean; parent?: string; icon?: { fallbackKey: string } };
type Tree = { treeVersion: string; categories: Item[] };
type Preview = { from: string; to: string; version: string; treeVersion: string };
function api(db: D1Database, context = OWNER_LEDGER) {
  const call = async (path = '', body?: unknown, expected = 200) => {
    const response = await handleCategoryApi(new Request('https://example.test' + root + path, {
      method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }), db, context, root);
    expect(response?.status, path).toBe(expected);
    return response!.json();
  };
  const tree = async () => await call() as Tree;
  const category = async (name: string) => (await tree()).categories.find(row => row.name === name)!;
  const create = async (name: string, parent: string | null = null) =>
    call('/create', { name, parent, treeVersion: (await tree()).treeVersion }, 201);
  const preview = async (from: string, to: string) => await call('/preview', { from, to }) as Preview;
  const apply = async ({ from, to, version }: Preview) => await call('/cleanup', { from, to, version }) as { operationId: string };
  return { call, tree, category, create, preview, apply };
}

async function seed(db: D1Database) {
  await seedTenants(db);
  for (const { ledgerId } of [OWNER_LEDGER, SECOND_LEDGER]) {
    await db.prepare("INSERT INTO budget_settings(ledger_id,currency,start_month) VALUES (?,'CAD','2026-01')").bind(ledgerId).run();
    await db.prepare("INSERT INTO budget_allocations VALUES (?,'2026-10','Food',700)").bind(ledgerId).run();
  }
  await db.prepare("INSERT INTO budget_tracking_plans VALUES ('personal','2026-10','expense','Food',600)").run();
  await db.prepare("INSERT INTO budget_targets VALUES ('personal','Food',450)").run();
  await db.prepare("INSERT INTO budget_rollover_policies VALUES ('personal','Food','2026-10','carry_all')").run();
  await reconcileCategoryIdentities(db, OWNER_LEDGER);
  await reconcileCategoryIdentities(db, SECOND_LEDGER);
  await db.prepare(`INSERT INTO category_icons SELECT ledger_id,category_id,'basket','manual',NULL,1
    FROM category_identities WHERE name='Food'`).run();
}

async function state(db: D1Database) {
  const tables = ['category_identities', 'category_icons', 'categories', 'category_aliases', 'category_layout',
    'category_tree_state', 'pulse_review_operations', 'transactions', 'annotation_revisions', 'budget_allocations',
    'budget_tracking_plans', 'budget_targets', 'budget_rollover_policies'];
  return Promise.all(tables.map(async table => (await db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()).results));
}

async function checkHistory(db: D1Database, label: string) {
  const totals = await db.prepare(`SELECT ledger_id,category,SUM(amount_minor) AS total FROM effective_transactions
    GROUP BY ledger_id,category ORDER BY ledger_id`).all();
  expect(totals.results).toEqual([
    { ledger_id: 'personal', category: label, total: -230 }, { ledger_id: 'second-ledger', category: 'Food', total: -1800 },
  ]);
  const allocations = await db.prepare('SELECT ledger_id,month,category,assigned_minor FROM budget_allocations ORDER BY ledger_id').all();
  expect(allocations.results).toEqual([
    { ledger_id: 'personal', month: '2026-10', category: label, assigned_minor: 700 },
    { ledger_id: 'second-ledger', month: '2026-10', category: 'Food', assigned_minor: 700 },
  ]);
  expect(await db.prepare('SELECT category,planned_minor FROM budget_tracking_plans').first()).toEqual({ category: label, planned_minor: 600 });
  expect(await db.prepare('SELECT category,target_minor FROM budget_targets').first()).toEqual({ category: label, target_minor: 450 });
  expect(await db.prepare('SELECT category,policy FROM budget_rollover_policies').first()).toEqual({ category: label, policy: 'carry_all' });
}

describe('Category identity happy', () => {
  it('keeps the original icon through repeated legacy renames on D1', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seed(db);
      const original = await db.prepare("SELECT category_id FROM category_identities WHERE ledger_id='personal'").first('category_id');
      for (const [from, to] of [['Food','Dining'], ['Dining','Restaurants'], ['Restaurants','Food']]) {
        const { version } = await previewCategoryCleanup(db, OWNER_LEDGER, { from, to });
        await applyCategoryCleanup(db, OWNER_LEDGER, { from, to, version });
        expect(await db.prepare(`SELECT name,category_id,fallback_key FROM category_identities
          JOIN category_icons USING(ledger_id,category_id) WHERE ledger_id='personal'`).first())
          .toEqual({ name: to, category_id: original, fallback_key: 'basket' });
      }
      await db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
        VALUES ('import','personal','owner-account','2026-10-24','Cafe',-30,'CAD','Dining','expense','confirmed','statement','import')`).run();
      await checkHistory(db, 'Food');
      const { call, create, tree, category, preview, apply } = api(db);
      await apply(await preview('Food', 'Meals'));
      expect(await call('/resolve?name=Dining')).toMatchObject({ name: 'Meals', categoryId: original });
      await create('Travel');
      await call('/move', { name: 'Travel', before: 'Meals', parent: null, treeVersion: (await tree()).treeVersion });
      await call('/archive', { name: 'Meals', treeVersion: (await tree()).treeVersion });
      expect(await category('Meals')).toMatchObject({ archived: true, categoryId: original });
      await call('/restore', { name: 'Meals', treeVersion: (await tree()).treeVersion });
      expect(await category('Meals')).toMatchObject({ archived: false, categoryId: original, icon: { fallbackKey: 'basket' } });
      expect((await api(db, SECOND_LEDGER).category('Food')).categoryId).not.toBe(original);
      await checkHistory(db, 'Meals');
    } finally { await fixture.dispose(); }
  }, 60000);

  it('keeps a restored historical name in its current branch', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      const { create, category, preview, apply, call } = api(db);
      await create('Parent');
      await create('Food', 'Parent');
      const original = await category('Food');
      await apply(await preview('Food', 'Meals'));
      await apply(await preview('Meals', 'Food'));
      expect(await category('Food')).toEqual(original);
      expect(await call('/resolve?categoryId=' + original.categoryId)).toMatchObject({ name: 'Food' });
      expect(await preview('Food', 'Parent')).toMatchObject({ children: [] });
    } finally { close(); }
  });

  it('previews the survivor and reverses only the reviewed merge on D1', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seed(db);
      const { create, category, preview, apply, call } = api(db);
      await db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
        VALUES ('import','personal','owner-account','2026-10-24','Cafe',-30,'CAD','Food','expense','confirmed','statement','import')`).run();
      await apply(await preview('Food', 'Meals'));
      await create('Dining');
      await create('Lunch', 'Meals');
      await create('Dinner', 'Dining');
      await db.prepare(`INSERT INTO category_icons SELECT ledger_id,category_id,'fork','manual',NULL,1
        FROM category_identities WHERE name='Dining'`).run();
      await db.prepare("INSERT INTO budget_allocations VALUES ('personal','2026-11','Dining',400)").run();
      const source = await category('Meals'), target = await category('Dining');
      const before = await state(db);
      const review = await preview('Meals', 'Dining');
      expect(await state(db)).toEqual(before);
      expect(review).toMatchObject({
        survivor: { name: 'Dining', categoryId: expect.any(String), icon: { fallbackKey: 'fork' } },
        children: [{ name: 'Dinner', position: 0 }, { name: 'Lunch', position: 1 }],
        aliases: ['Food'], transactions: 3, annotations: 3, budget: { allocations: 1, targets: 1, plans: 1, rollovers: 1 },
      });
      const { operationId } = await apply(review);
      expect(operationId).toEqual(expect.any(String));
      expect(await call()).toMatchObject({ undoMergeId: operationId });
      expect(await call('/resolve?name=Food')).toMatchObject({ categoryId: target.categoryId });
      expect(await category('Lunch')).toMatchObject({ parent: 'Dining' });
      const reverse = await call('/reversal-preview', { operationId }) as { version: string };
      expect(reverse).toMatchObject({ from: 'Dining', to: 'Meals', transactions: 3, version: expect.any(String) });
      await call('/reverse', { operationId, version: reverse.version });
      expect(await call()).not.toHaveProperty('undoMergeId');
      expect(await category('Meals')).toEqual(source);
      expect(await category('Dining')).toEqual(target);
      expect(await category('Lunch')).toMatchObject({ parent: 'Meals' });
      expect(await category('Dinner')).toMatchObject({ parent: 'Dining' });
      expect(await call('/resolve?name=Food')).toMatchObject({ categoryId: source.categoryId });
      expect(await db.prepare("SELECT category,assigned_minor FROM budget_allocations WHERE month='2026-11'").first())
        .toEqual({ category: 'Dining', assigned_minor: 400 });
      expect(await db.prepare("SELECT COUNT(*) AS n FROM annotation_revisions WHERE transaction_id='owner-tx-1'").first()).toEqual({ n: 3 });
      await db.prepare("DELETE FROM budget_allocations WHERE month='2026-11'").run();
      await checkHistory(db, 'Meals');
      await call('/reverse', { operationId, version: reverse.version }, 409);
    } finally { await fixture.dispose(); }
  }, 60000);
});

describe('Category identity failure', () => {
  it('rejects a forged identity on move and rechecks authority before reversing', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      const { call, create, preview, apply, tree } = api(db);
      await create('Dining');
      const other = await api(db, SECOND_LEDGER).category('Food');
      await call('/move', { name: 'Food', categoryId: other.categoryId, parent: 'Dining',
        before: null, treeVersion: (await tree()).treeVersion }, 409);
      const { operationId } = await apply(await preview('Food', 'Dining'));
      const { version } = await call('/reversal-preview', { operationId }) as { version: string };
      const noRead = { ...tenantOwner(OWNER_LEDGER), scopes: ['ledger:review', 'preferences:write'] };
      await db.prepare("UPDATE owner_session_families SET scope_json=? WHERE ledger_id='personal'").bind(JSON.stringify(noRead.scopes)).run();
      await expect(api(db, noRead).call('/reversal-preview', { operationId })).rejects.toThrow('Access is not enabled');
      const before = await state(db);
      const batch = db.batch.bind(db);
      db.batch = async statements => {
        await db.prepare("UPDATE users SET status='disabled' WHERE id='owner'").run();
        return batch(statements);
      };
      await call('/reverse', { operationId, version }, 409);
      expect(await state(db)).toEqual(before);
    } finally { close(); }
  });

  it('refuses cross-ledger and stale identity hints and reused historical names', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      const { call, preview, apply, create, category } = api(db);
      const other = await db.prepare("SELECT category_id FROM category_identities WHERE ledger_id='second-ledger'").first('category_id');
      const before = await state(db);
      await call('/preview', { from: 'Food', fromId: other, to: 'Dining' }, 409);
      await call('/resolve?categoryId=' + other, undefined, 400);
      await call('/preview', { from: 'Food', fromId: {}, to: 'Dining' }, 400);
      await call('/preview', { from: 'Food', to: "x\u0000y" }, 400);
      expect(await state(db)).toEqual(before);
      await apply(await preview('Food', 'Meals'));
      await create('Dining');
      const after = await state(db);
      await call('/preview', { from: 'Dining', to: 'Food' }, 400);
      await call('', { name: 'food' }, 400);
      expect(await state(db)).toEqual(after);
      expect((await category('Dining')).icon).toBeFalsy();
      await expect(api(db, tenantOwner(OWNER_LEDGER)).call('/archive', { name: 'Meals' })).rejects.toThrow();
    } finally { close(); }
  });

  it('rolls back stale trees icon races budget collisions and interrupted D1 writes', async () => {
    const fixture = await createD1Fixture(currentMigrationNames);
    const { db } = fixture;
    try {
      await seed(db);
      const { call, preview, create } = api(db);
      await create('Dining');
      const stale = await preview('Food', 'Dining');
      await create('Extra');
      const stable = await state(db);
      await call('/cleanup', stale, 409);
      expect(await state(db)).toEqual(stable);
      await db.prepare("INSERT INTO budget_allocations VALUES ('personal','2026-10','Dining',400)").run();
      const collision = await preview('Food', 'Dining'), before = await state(db);
      await call('/cleanup', collision, 409);
      expect(await state(db)).toEqual(before);
      await db.prepare("DELETE FROM budget_allocations WHERE category='Dining'").run();
      const review = await preview('Food', 'Dining');
      await db.prepare("UPDATE category_icons SET fallback_key='fork',revision=2 WHERE ledger_id='personal'").run();
      const changed = await state(db);
      await call('/cleanup', review, 409);
      expect(await state(db)).toEqual(changed);
      const retry = await preview('Food', 'Dining');
      await db.prepare("CREATE TRIGGER interrupt BEFORE INSERT ON pulse_review_operations BEGIN SELECT RAISE(ABORT,'interrupted'); END").run();
      for (let i = 0; i < 2; i++) {
        await expect(call('/cleanup', retry)).rejects.toThrow(/interrupted/);
        expect(await state(db)).toEqual(changed);
      }
      await db.prepare('DROP TRIGGER interrupt').run();
      const { operationId } = await call('/cleanup', retry) as { operationId: string };
      const reversal = await call('/reversal-preview', { operationId }) as { version: string };
      await db.prepare("UPDATE budget_targets SET target_minor=500 WHERE ledger_id='personal'").run();
      const edited = await state(db);
      await call('/reverse', { operationId, version: reversal.version }, 409);
      await call('/reversal-preview', { operationId }, 409);
      await api(db, SECOND_LEDGER).call('/reversal-preview', { operationId }, 409);
      expect(await state(db)).toEqual(edited);
    } finally { await fixture.dispose(); }
  }, 60000);

  it('stops offering a merge once the categories change again, and never to another person', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      const { create, preview, apply, call } = api(db);
      await create('Dining');
      const { operationId } = await apply(await preview('Food', 'Dining'));
      expect(await call()).toMatchObject({ undoMergeId: operationId });
      expect(await api(db, SECOND_LEDGER).call()).not.toHaveProperty('undoMergeId');
      await create('Gifts');
      expect(await call()).not.toHaveProperty('undoMergeId');
    } finally { close(); }
  }, 60000);

  it('stops offering a merge once a later payment makes undo impossible', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      const { create, preview, apply, call } = api(db);
      await create('Dining');
      const { operationId } = await apply(await preview('Food', 'Dining'));
      expect(await call()).toMatchObject({ undoMergeId: operationId });
      await db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
        VALUES ('later','personal','owner-account','2026-11-24','Cafe',-30,'CAD','Dining','expense','confirmed','statement','later')`).run();
      expect(await call()).not.toHaveProperty('undoMergeId');
    } finally { close(); }
  }, 60000);
  it('refuses reversal if the detached archived identity changes', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seed(db);
      const { create, preview, apply, call, category } = api(db);
      await create('Dining');
      const original = await category('Food');
      const { operationId } = await apply(await preview('Food', 'Dining'));
      await db.prepare("DELETE FROM category_identities WHERE ledger_id='personal' AND category_id=?").bind(original.categoryId).run();
      const before = await state(db);
      await call('/reversal-preview', { operationId }, 409);
      expect(await state(db)).toEqual(before);
    } finally { close(); }
  });

  it('blocks backfill when a mobile owner loses read scope before publication', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      const owner = { ...tenantOwner(OWNER_LEDGER), scopes: ['ledger:read','ledger:review'] };
      const scopes = db.prepare("UPDATE owner_session_families SET scope_json=? WHERE ledger_id='personal'");
      await scopes.bind(JSON.stringify(owner.scopes)).run();
      const batch = db.batch.bind(db);
      db.batch = async statements => {
        await scopes.bind(JSON.stringify(['ledger:review'])).run();
        return batch(statements);
      };
      await api(db, owner).call('/identities', {}, 409);
      expect((await db.prepare('SELECT * FROM category_identities').all()).results).toEqual([]);
    } finally { close(); }
  });

  it('never gives a new category an abandoned import asset', async () => {
    const { db, close } = createSqliteD1Fixture();
    try {
      await seedTenants(db);
      await reconcileCategoryIdentities(db, OWNER_LEDGER);
      const { category, create } = api(db);
      const previous = await db.prepare("SELECT category_id AS categoryId FROM category_identities WHERE ledger_id='personal'").first<{ categoryId: string }>();
      expect(previous).toBeTruthy();
      await db.prepare("INSERT INTO category_icon_assets VALUES ('personal',?,'old',1,zeroblob(1))").bind(previous!.categoryId).run();
      await db.prepare("INSERT INTO category_icons VALUES ('personal',?,'basket','custom','old',1)").bind(previous!.categoryId).run();
      await db.prepare("UPDATE transactions SET category='Meals' WHERE ledger_id='personal'").run();
      await create('Food');
      const current = await category('Food');
      expect(current.categoryId).toEqual(expect.any(String));
      expect(current.categoryId).not.toBe(previous!.categoryId);
      expect(current.icon).toBeFalsy();
    } finally { close(); }
  });
});
