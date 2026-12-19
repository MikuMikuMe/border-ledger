import { categoryDigest, matchCategoryId } from './category-identities';
import { analysisInputError } from './ai-input-error';
import { categoryImpact } from './category-impact';
import {
  categoryKey, categoryTreeGuard, categoryTreeStateStatements, identityName, listCategoryTree,
  nextCategoryTreeVersion, requiredTreeVersion, retiredCategoryPrefix,
} from './category-store';
import type { D1Database } from './db-types';
import { assertFinancialAuthority, financialAuthorityGuard, type FinancialContext } from './financial-authority';
import type { PurgePreview } from '../shared/category-purge';

function conflict(): never {
  throw new Error('Category cleanup conflict: refresh deletion preview');
}

async function purgeReview(db: D1Database, context: FinancialContext, body: Record<string,unknown>) {
  const name = identityName(body.name), treeVersion = requiredTreeVersion(body.treeVersion);
  if (typeof body.categoryId !== 'string') throw analysisInputError('Invalid category ID');
  await assertFinancialAuthority(db, context, 'ledger:review');
  const tree = await listCategoryTree(db, context);
  const source = tree.categories.find(row => row.name === name);
  matchCategoryId(body.categoryId, source);
  if (tree.treeVersion !== treeVersion) conflict();
  if (!source?.archived || !source.restorable) conflict();
  const children = tree.categories.filter(row => row.parent === name).map(row => row.name);
  const impact = await categoryImpact(db, context, name);
  const transactions = impact.transactions.length;
  const plans = impact.budgets.reduce((total, rows) => total + rows.length, 0);
  const aliases = impact.aliases.filter(row => row.target === name).length;
  const retained = transactions + plans + aliases > 0;
  const details = { name, categoryId: body.categoryId, treeVersion, transactions, plans, aliases, children, retained };
  const version = await categoryDigest({ details, impact: impact.fingerprint });
  await assertFinancialAuthority(db, context, 'ledger:read');
  await assertFinancialAuthority(db, context, 'ledger:review');
  return { preview: { ...details, version }, guards: impact.guards };
}

export async function previewCategoryPurge(db: D1Database, context: FinancialContext, body: Record<string,unknown>): Promise<PurgePreview> {
  return (await purgeReview(db, context, body)).preview;
}

function separateBranches(db: D1Database, ledgerId: string, {name, children}: PurgePreview) {
  if (!children.length) return [];
  // Give each detached branch a fresh token. Independently archived descendants keep theirs.
  const tokens = Object.fromEntries(children.map(child => [child, crypto.randomUUID()]));
  return [
    db.prepare(`WITH RECURSIVE branches(name,token) AS (
      SELECT key,value FROM json_each(?)
      UNION SELECT c.name,b.token FROM category_layout c JOIN branches b ON c.parent=b.name WHERE c.ledger_id=?
    ) UPDATE category_layout SET (removal_token,inherited_removed_from)=(
      SELECT CASE WHEN parent=? THEN token END,CASE WHEN parent<>? THEN token END
      FROM branches WHERE branches.name=category_layout.name)
      WHERE ledger_id=? AND inherited_removed_from=(
        SELECT removal_token FROM category_layout WHERE ledger_id=? AND name=?)`)
      .bind(JSON.stringify(tokens),ledgerId,name,name,ledgerId,ledgerId,name),
    db.prepare('UPDATE category_layout SET parent=NULL,position=NULL WHERE ledger_id=? AND parent=?').bind(ledgerId,name),
  ];
}

function deleteUnused(db: D1Database, ledgerId: string, {name,categoryId}: PurgePreview) {
  const remove = [
    db.prepare('DELETE FROM category_layout WHERE ledger_id=? AND name=?').bind(ledgerId,name),
    db.prepare('DELETE FROM category_identities WHERE ledger_id=? AND category_id=?').bind(ledgerId,categoryId),
  ];
  // Imported IDs are deterministic. Reserve only the old ID so a later import gets a fresh generation.
  if (/^[0-9a-f]{64}$/.test(categoryId)) {
    remove.push(db.prepare('INSERT INTO category_identities(ledger_id,category_id,backfill_version) VALUES(?,?,1)')
      .bind(ledgerId,categoryId));
  }
  return remove;
}

function preserveHistory(db: D1Database, ledgerId: string, {name,categoryId}: PurgePreview) {
  return [
    db.prepare(`INSERT INTO category_layout(ledger_id,name,name_key,archived,inherited_removed_from)
      VALUES(?,?,?,1,?) ON CONFLICT(ledger_id,name) DO UPDATE SET archived=1,parent=NULL,position=NULL,
        removal_token=NULL,inherited_removed_from=excluded.inherited_removed_from`)
      .bind(ledgerId,name,categoryKey(name),retiredCategoryPrefix + categoryId),
    db.prepare(`INSERT INTO category_identities(ledger_id,category_id,name,backfill_version)
      VALUES(?,?,?,1) ON CONFLICT(ledger_id,name) DO NOTHING`).bind(ledgerId,categoryId,name),
    db.prepare('DELETE FROM category_icons WHERE ledger_id=? AND category_id=?').bind(ledgerId,categoryId),
    db.prepare('DELETE FROM category_icon_assets WHERE ledger_id=? AND category_id=?').bind(ledgerId,categoryId),
  ];
}

export async function purgeCategory(db: D1Database, context: FinancialContext, body: Record<string,unknown>) {
  if (body.confirm !== true) throw analysisInputError('Invalid request body');
  if (typeof body.version !== 'string' || !/^[a-f0-9]{64}$/.test(body.version)) throw analysisInputError('Invalid cleanup version');
  const { preview, guards } = await purgeReview(db, context, body);
  if (preview.version !== body.version) conflict();
  const { ledgerId } = context;
  const retire = preview.retained ? preserveHistory : deleteUnused;
  await db.batch([
    financialAuthorityGuard(db,context,'ledger:read'), financialAuthorityGuard(db,context,'ledger:review'),
    categoryTreeGuard(db,context,preview.treeVersion), ...guards,
    ...separateBranches(db,ledgerId,preview),
    db.prepare('DELETE FROM categories WHERE ledger_id=? AND name=?').bind(ledgerId,preview.name),
    ...retire(db,ledgerId,preview),
    ...categoryTreeStateStatements(db,context,nextCategoryTreeVersion()),
  ]);
}
