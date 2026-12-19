import { analysisInputError } from './ai-input-error';
import type { D1Database } from './db-types';
import type { Category } from './category-store';

export type CategoryIcon = {
  fallbackKey: string;
  choice: 'manual' | 'suggested' | 'custom';
  assetId: string | null;
  revision: number;
};
export type Identity = { name: string | null; categoryId: string } & (CategoryIcon | {
  fallbackKey: null; choice: null; assetId: null; revision: null;
});

export async function categoryDigest(value: unknown) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const identityQuery = `SELECT i.name,i.category_id AS categoryId,c.fallback_key AS fallbackKey,
  c.choice,c.asset_id AS assetId,c.revision FROM category_identities i
  LEFT JOIN category_icons c USING(ledger_id,category_id) WHERE i.ledger_id=? ORDER BY i.category_id`;

export async function readIdentities(db: D1Database, ledgerId: string) {
  const rows = await db.prepare(identityQuery).bind(ledgerId).all<Identity>();
  return rows.results;
}

// Imported rows have a read-only ID before backfill. Never reuse a detached ID left by an older Worker.
async function importedId(ledgerId: string, name: string, reserved: Set<string>) {
  let generation = 0;
  let id: string;
  do {
    id = await categoryDigest([ledgerId, name, generation++]);
  } while (reserved.has(id));
  return id;
}

export function iconForIdentity(row: Identity) {
  if (!row.fallbackKey) return;
  const { fallbackKey, choice, assetId, revision } = row;
  return { fallbackKey, choice, assetId, revision };
}

export async function identifyCategories(ledgerId: string, categories: Category[], identities: Identity[], aliases: ReadonlyMap<string,string>) {
  const byName = new Map(identities.map(row => [row.name, row]));
  const reserved = new Set(identities.map(row => row.categoryId));
  await Promise.all(categories.map(async category => {
    if (aliases.has(category.name)) return;
    const current = byName.get(category.name);
    category.categoryId = current?.categoryId ?? await importedId(ledgerId, category.name, reserved);
    if (current) category.icon = iconForIdentity(current);
  }));
}

function validCategoryId(value: unknown) {
  return typeof value === 'string' && /^.{1,64}$/u.test(value);
}

export function matchCategoryId(expected: unknown, category?: Category) {
  if (expected === undefined) return;
  if (!validCategoryId(expected)) throw analysisInputError('Invalid category ID');
  if (expected !== category?.categoryId) throw new Error('Category cleanup conflict: refresh category');
}
