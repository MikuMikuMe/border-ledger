import { analysisInputError } from './ai-input-error';
import type { D1Database } from './db-types';
import { assertFinancialAuthority, financialAuthorityGuard, type FinancialContext } from './financial-authority';
import { categoryTreeGuard, categoryTreeStateStatements, nextCategoryTreeVersion, type Category } from './category-store';
import { budgetMapping, budgetTables, categoryImpact, impactAfterMerge, type Impact } from './category-impact';
import { categoryDigest, iconForIdentity } from './category-identities';
import { reviewStateGuard } from './review-publication';

type Merge = {
  source: Category; merge: Category; children: Category[]; impact: Impact; operationId: string; version: string;
  preview: { version: string; treeVersion: string; transactions: number; aliases: string[] };
};
type Mapping = {
  source: Category; merge: Category; aliases: string[]; transactions: number; financialHash: string;
  positions: Pick<Category, 'name' | 'parent' | 'position'>[];
  budgets: ReturnType<typeof budgetMapping>;
};

export async function recordCategoryMerge(db: D1Database, context: FinancialContext, input: Merge) {
  const { source, merge, children, impact, preview, operationId, version } = input;
  const mapping: Mapping = {
    source, merge, aliases: preview.aliases, transactions: preview.transactions,
    positions: [source, ...children].map(({ name, parent, position }) => ({ name, parent, position })),
    financialHash: await impactAfterMerge(impact, source.name, merge.name),
    budgets: budgetMapping(impact, source.name),
  };
  const undo = JSON.stringify(mapping);
  if (undo.length > 65536) throw analysisInputError('Too many category changes to reverse safely');
  return db.prepare(`INSERT INTO pulse_review_operations
    (ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json)
    VALUES(?,?,?,'merge',?,?,?,?)`).bind(context.ledgerId,context.userId,operationId,preview.version,preview.treeVersion,version,undo);
}

function conflict(): never {
  throw new Error('Category cleanup conflict: review the current merge');
}
const activeMerge = `SELECT after_revision,undo_json FROM pulse_review_operations WHERE ledger_id=? AND user_id=?
  AND operation_id=? AND kind='merge' AND undone_at IS NULL`;

// A later tree change makes a merge permanent, so at most one can be offered.
export async function undoableMerge(db: D1Database, context: FinancialContext, treeVersion: string) {
  return db.prepare(`SELECT operation_id FROM pulse_review_operations WHERE ledger_id=? AND user_id=?
    AND kind='merge' AND undone_at IS NULL AND after_revision=?`)
    .bind(context.ledgerId, context.userId, treeVersion).first<string>('operation_id');
}

function requireIdentity(impact: Impact, category: Category, name: string | null) {
  const row = impact.identities.find(item => item.categoryId === category.categoryId);
  if (!row || row.name !== name) conflict();
  if (JSON.stringify(iconForIdentity(row)) !== JSON.stringify(category.icon)) conflict();
}

function requireMergeState(impact: Impact, { source, merge, aliases }: Mapping) {
  requireIdentity(impact, source, null);
  requireIdentity(impact, merge, merge.name);
  const targets = new Map(impact.aliases.map(row => [row.name, row.target]));
  if (![source.name, ...aliases].every(name => targets.get(name) === merge.name)) conflict();
}

async function reversal(db: D1Database, context: FinancialContext, operationId: unknown) {
  if (typeof operationId !== 'string' || !/^category-merge-[a-f0-9-]{36}$/.test(operationId)) throw analysisInputError('Invalid merge');
  await assertFinancialAuthority(db, context, 'ledger:read');
  await assertFinancialAuthority(db, context, 'ledger:review');
  const scope = [context.ledgerId, context.userId, operationId];
  const row = await db.prepare(activeMerge).bind(...scope).first<{ after_revision: string; undo_json: string }>();
  if (!row) conflict();
  const mapping = JSON.parse(row.undo_json) as Mapping;
  const { source, merge, transactions, aliases, positions, budgets } = mapping;
  const treeVersion = row.after_revision;
  const impact = await categoryImpact(db, context, source.name, merge.name);
  const current = await db.prepare("SELECT COALESCE((SELECT version FROM category_tree_state WHERE ledger_id=?),'0') AS version")
    .bind(context.ledgerId).first<string>('version');
  if (treeVersion !== current) conflict();
  requireMergeState(impact,mapping);
  if (await categoryDigest({ transactions: impact.transactions, budgets: impact.budgets }) !== mapping.financialHash) conflict();
  const version = await categoryDigest({ operationId, treeVersion, mapping, impact: impact.fingerprint });
  const budget = Object.fromEntries(budgetTables.map(({ name }, i) => [name, budgets[i].length]));
  const preview = { operationId, from: merge.name, to: source.name, source, survivor: merge, transactions,
    aliases, budget, children: positions.slice(1), treeVersion, version };
  const guard = reviewStateGuard(db, context, `EXISTS(SELECT 1 FROM (${activeMerge}) WHERE after_revision=? AND undo_json=?)`,
    [...scope, treeVersion, row.undo_json]);
  await assertFinancialAuthority(db, context, 'ledger:read');
  await assertFinancialAuthority(db, context, 'ledger:review');
  return { mapping, preview, guards: [guard, categoryTreeGuard(db, context, treeVersion), ...impact.guards] };
}

export async function previewCategoryReversal(db: D1Database, context: FinancialContext, operationId: unknown) {
  return (await reversal(db, context, operationId)).preview;
}

function restoreBudgets(db: D1Database, ledgerId: string, { budgets, source, merge }: Mapping) {
  return budgetTables.map(({ table, keys }, i) => {
    const where = keys.map((key, j) => ` AND ${key}=json_extract(value,'$[${j}]')`).join('');
    return db.prepare(`UPDATE ${table} SET category=? WHERE ledger_id=? AND category=?
      AND EXISTS (SELECT 1 FROM json_each(?) WHERE 1${where})`)
      .bind(source.name, ledgerId, merge.name, JSON.stringify(budgets[i]));
  });
}

function restoreLayout(db: D1Database, ledgerId: string, { source, positions, aliases }: Mapping) {
  const payload = JSON.stringify(positions);
  return [
    db.prepare('DELETE FROM category_aliases WHERE ledger_id=? AND name=?').bind(ledgerId,source.name),
    db.prepare('UPDATE category_aliases SET target=? WHERE ledger_id=? AND name IN (SELECT value FROM json_each(?))')
      .bind(source.name,ledgerId,JSON.stringify(aliases)),
    db.prepare('UPDATE category_identities SET name=? WHERE ledger_id=? AND category_id=? AND name IS NULL')
      .bind(source.name,ledgerId,source.categoryId),
    db.prepare('UPDATE categories SET archived=0 WHERE ledger_id=? AND name=?').bind(ledgerId,source.name),
    db.prepare(`UPDATE category_layout SET archived=CASE WHEN name=? THEN 0 ELSE archived END,
      (parent,position)=(SELECT json_extract(value,'$.parent'),json_extract(value,'$.position')
        FROM json_each(?) WHERE json_extract(value,'$.name')=category_layout.name)
      WHERE ledger_id=? AND name IN (SELECT json_extract(value,'$.name') FROM json_each(?))`)
      .bind(source.name,payload,ledgerId,payload),
  ];
}

export async function reverseCategoryMerge(db: D1Database, context: FinancialContext, operationId: unknown, version: unknown) {
  await assertFinancialAuthority(db, context, 'preferences:write');
  const { mapping, preview, guards } = await reversal(db, context, operationId);
  if (version !== preview.version) conflict();
  const { ledgerId, userId } = context;
  const prefix = `category-cleanup-${operationId}-`;
  const author = 'subjectHash' in context ? context.subjectHash : await categoryDigest(userId);
  const from = mapping.source.name;
  await db.batch([
    financialAuthorityGuard(db,context,'ledger:read'), financialAuthorityGuard(db,context,'ledger:review'),
    financialAuthorityGuard(db,context,'preferences:write'), ...guards,
    ...restoreLayout(db,ledgerId,mapping), ...restoreBudgets(db,ledgerId,mapping),
    db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
      SELECT 'category-undo-'||lower(hex(randomblob(16))),ledger_id,transaction_id,?,revision+1,?,note
      FROM annotation_revisions WHERE ledger_id=? AND substr(id,1,?)=?`).bind(author,from,ledgerId,prefix.length,prefix),
    db.prepare(`UPDATE transactions SET category=?,updated_at=CURRENT_TIMESTAMP WHERE ledger_id=? AND id IN
      (SELECT transaction_id FROM annotation_revisions WHERE ledger_id=? AND substr(id,1,?)=?)`)
      .bind(from,ledgerId,ledgerId,prefix.length,prefix),
    ...categoryTreeStateStatements(db,context,nextCategoryTreeVersion()),
    db.prepare(`UPDATE pulse_review_operations SET undone_at=unixepoch()
      WHERE ledger_id=? AND user_id=? AND operation_id=? AND kind='merge'`).bind(ledgerId,userId,operationId),
  ]);
}
