import type { D1Database } from './db-types';
import { analysisInputError } from './ai-input-error';
import { categoryTreeGuard, categoryKey, identityName, listCategoryTree, type Category } from './category-store';
import { assertFinancialAuthority, financialAuthorityGuard, immutableFinancialContext, type FinancialContext } from './financial-authority';
import { reviewStateGuard } from './review-publication';

// Read-only projections also let the publication gate check schema compatibility without fetching personal data.
export const pulseSchemaProjections = [
  'SELECT ledger_id,user_id,merchant_summary,transaction_details,revision FROM ai_analysis_preferences LIMIT 0',
  'SELECT ledger_id,alias,alias_key,canonical,canonical_key,source FROM merchant_aliases LIMIT 0',
  'SELECT ledger_id,category_id,name,backfill_version FROM category_identities LIMIT 0',
  'SELECT ledger_id,category_id,asset_id,side,alpha_mask FROM category_icon_assets LIMIT 0',
  'SELECT ledger_id,category_id,fallback_key,choice,asset_id,revision FROM category_icons LIMIT 0',
  'SELECT ledger_id,user_id,default_screen,learning_paused,reminders_disabled,forget_generation,revision FROM pulse_settings LIMIT 0',
  'SELECT ledger_id,user_id,item_id,kind,origin,value_json,created_at,last_used_at,expires_at,revision FROM pulse_memory LIMIT 0',
  'SELECT ledger_id,user_id,provider,configuration_revision,purpose,decision_hash,expires_at,consumed_at FROM pulse_permissions LIMIT 0',
  'SELECT ledger_id,user_id,provider,nonce,preview_hash,expires_at,consumed_at FROM pulse_provider_nonces LIMIT 0',
  'SELECT ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json,applied_at,undone_at FROM pulse_review_operations LIMIT 0',
] as const;

const redirectQuery = 'SELECT json_group_array(name) AS names FROM (SELECT name FROM category_aliases WHERE ledger_id=? ORDER BY name)';
const batchSize = 128;

function validBatchSize(limit: number) {
  return Number.isInteger(limit) && limit >= 1 && limit <= batchSize;
}

function supportedLabel(name: string) {
  try {
    return identityName(name).trim().length > 0;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function classifyLabels(categories: Category[], existing: Set<string>, redirects: Set<string>) {
  const names = new Set([...categories.map(row => row.name), ...existing, ...redirects]);
  const counts = new Map<string, number>();
  for (const name of names) {
    const key = categoryKey(name.trim());
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const pending = categories.map(row => row.name).filter(name => !existing.has(name) && !redirects.has(name));
  const supported = pending.filter(supportedLabel);
  const safe = supported.filter(name => counts.get(categoryKey(name.trim())) === 1);
  return { safe, collisions: supported.length - safe.length, unsupported: pending.length - supported.length };
}

function insertIdentities(db: D1Database, ledgerId: string, names: Category[]) {
  return db.prepare(`INSERT INTO category_identities(ledger_id,category_id,name,backfill_version)
    SELECT ?,json_extract(value,'$.categoryId'),json_extract(value,'$.name'),1 FROM json_each(?) WHERE 1
    ON CONFLICT(ledger_id,name) DO NOTHING`).bind(ledgerId, JSON.stringify(names));
}

/** One bounded, resumable batch. Only a reviewed rename may transfer an existing identity. */
export async function reconcileCategoryIdentities(db: D1Database, source: FinancialContext, limit = batchSize) {
  if (!validBatchSize(limit)) throw analysisInputError('Invalid backfill batch size');
  const context = immutableFinancialContext(source);
  await assertFinancialAuthority(db, context, 'ledger:read');
  await assertFinancialAuthority(db, context, 'ledger:review');
  const tree = await listCategoryTree(db, context);
  const aliasSnapshot = await db.prepare(redirectQuery).bind(context.ledgerId).first<string>('names');
  if (aliasSnapshot === null) throw new Error('Missing category redirect snapshot');
  const redirects = new Set<string>(JSON.parse(aliasSnapshot));
  const rows = await db.prepare('SELECT name FROM category_identities WHERE ledger_id=? AND name IS NOT NULL')
    .bind(context.ledgerId).all<{name: string}>();
  const existing = new Set(rows.results.map(row => row.name));
  const { safe, collisions, unsupported } = classifyLabels(tree.categories, existing, redirects);
  const selected = new Set(safe.slice(0, limit));
  const names = tree.categories.filter(row => selected.has(row.name));
  const results = await db.batch([
    ...pulseSchemaProjections.map(sql => db.prepare(sql)),
    financialAuthorityGuard(db, context, 'ledger:read'),
    financialAuthorityGuard(db, context, 'ledger:review'),
    categoryTreeGuard(db, context, tree.treeVersion),
    reviewStateGuard(db, context, `(${redirectQuery})=?`, [context.ledgerId, aliasSnapshot]),
    insertIdentities(db, context.ledgerId, names),
  ]);
  await assertFinancialAuthority(db, context, 'ledger:read');
  await assertFinancialAuthority(db, context, 'ledger:review');
  return { version: 1, inserted: Number(results.at(-1)?.meta?.changes), remaining: safe.length - names.length,
    collisions, unsupported, redirects: redirects.size };
}
