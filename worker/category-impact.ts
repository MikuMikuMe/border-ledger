import type { D1Database, D1Statement } from './db-types';
import type { FinancialContext } from './financial-authority';
import { reviewStateGuard } from './review-publication';
import { categoryDigest, identityQuery, type Identity } from './category-identities';

export const budgetTables = [
  { name: 'allocations', table: 'budget_allocations', keys: ['month'], value: 'assigned_minor' },
  { name: 'targets', table: 'budget_targets', keys: [], value: 'target_minor' },
  { name: 'plans', table: 'budget_tracking_plans', keys: ['month', 'direction'], value: 'planned_minor' },
  { name: 'rollovers', table: 'budget_rollover_policies', keys: ['effective_month'], value: 'policy' },
] as const;

export const transactionSnapshot = `SELECT t.id,t.category,t.note,t.override_revision,t.override_deleted_at,
  t.account_id,t.date,t.amount_minor,t.currency,t.kind,t.status,
  COALESCE((SELECT MAX(r.revision) FROM annotation_revisions r
    WHERE r.ledger_id=t.ledger_id AND r.transaction_id=t.id),0) AS revision
  FROM transaction_projections t WHERE t.ledger_id=? AND t.category IN (?,?) ORDER BY t.id`;

function jsonRows(fields: string[], query: string) {
  const columns = fields.map(key => `'${key}',${key}`).join(',');
  return `SELECT json_group_array(json_object(${columns})) AS value FROM (${query})`;
}

const recordQuery = jsonRows(['id','category','note','override_revision','override_deleted_at','account_id',
  'date','amount_minor','currency','kind','status','revision'], transactionSnapshot);
// Deletion preserves every record. Bind the linked IDs, including prior edits hidden by today's projection.
const historyQuery = jsonRows(['id','category','revision'], `SELECT id,category,MAX(revision) AS revision FROM (
  SELECT id,category,0 AS revision FROM transactions WHERE ledger_id=?1 AND category=?2
  UNION ALL SELECT transaction_id,category,revision FROM transaction_overrides WHERE ledger_id=?1 AND category=?2
  UNION ALL SELECT transaction_id,category,revision FROM annotation_revisions WHERE ledger_id=?1 AND category=?2
) GROUP BY id,category ORDER BY id`);
const budgetQueries = budgetTables.map(({ table, keys, value }) =>
  jsonRows(['category', ...keys, value], `SELECT * FROM ${table}
    WHERE ledger_id=? AND category IN (?,?) ORDER BY ${[...keys, 'category'].join(',')}`));
const aliasQuery = jsonRows(['name','target'], 'SELECT * FROM category_aliases WHERE ledger_id=? ORDER BY name');
const stateQueries = [
  jsonRows(['name','name_key','archived'], 'SELECT * FROM categories WHERE ledger_id=? ORDER BY name_key'),
  jsonRows(['name','parent','position','archived','removal_token','inherited_removed_from'],
    'SELECT * FROM category_layout WHERE ledger_id=? ORDER BY name'),
];
const identityRows = jsonRows(['name','categoryId','fallbackKey','choice','assetId','revision'], identityQuery);

export type BudgetRow = Record<string, string | number>;
type RecordRow = { id: string; category: string; revision: number };
type Alias = { name: string; target: string };
export type Impact = Awaited<ReturnType<typeof categoryImpact>>;

// Use the same SQL for the reviewed values and the in-batch preconditions.
export async function categoryImpact(db: D1Database, context: FinancialContext, from: string, to?: string) {
  const guards: D1Statement[] = [];
  async function capture<T>(query: string, ...labels: string[]): Promise<T[]> {
    const args = [context.ledgerId, ...labels];
    const value = await db.prepare(query).bind(...args).first<string>('value');
    if (value === null) throw new Error('Category cleanup conflict: missing snapshot');
    guards.push(reviewStateGuard(db, context, `(${query})=?`, [...args, value]));
    return JSON.parse(value);
  }
  const [transactions, budgets, aliases, state, identities] = await Promise.all([
    to === undefined ? capture<RecordRow>(historyQuery, from) : capture<RecordRow>(recordQuery, from, to),
    Promise.all(budgetQueries.map(query => capture<BudgetRow>(query, from, to ?? from))),
    capture<Alias>(aliasQuery),
    Promise.all(stateQueries.map(query => capture(query))),
    capture<Identity>(identityRows),
  ]);
  const fingerprint = await categoryDigest({ ledgerId: context.ledgerId, transactions, budgets, aliases, state, identities });
  return { transactions, budgets, aliases, guards, fingerprint, identities };
}

function budgetKey(row: BudgetRow, keys: readonly string[]) {
  return JSON.stringify(keys.map(key => row[key]));
}

export function budgetSummary({ budgets }: Impact, from: string, to: string) {
  const budget: Record<string, number> = {};
  const conflicts: string[] = [];
  budgetTables.forEach(({ name, keys }, index) => {
    const rows = budgets[index];
    const moved = rows.filter(row => row.category === from);
    const used = new Set(moved.map(row => budgetKey(row, keys)));
    budget[name] = moved.length;
    if (rows.some(row => row.category === to && used.has(budgetKey(row, keys)))) conflicts.push(name);
  });
  return { budget, conflicts };
}

export function impactAfterMerge({ transactions, budgets }: Impact, from: string, to: string) {
  return categoryDigest({
    transactions: transactions.map(row => row.category === from ? { ...row, category: to, revision: row.revision + 1 } : row),
    budgets: budgets.map(rows => rows.map(row => ({ ...row, category: to }))),
  });
}

export function budgetMapping({ budgets }: Impact, from: string) {
  return budgetTables.map(({ keys }, index) => budgets[index].filter(row => row.category === from)
    .map(row => keys.map(key => row[key])));
}
