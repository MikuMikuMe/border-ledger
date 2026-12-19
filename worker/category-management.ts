import type {D1Database,D1Statement} from './db-types';
import {assertFinancialAuthority,financialAuthorityGuard,type FinancialContext} from './financial-authority';
import {categoryName,categoryPositionStatement,isDescendant,listCategoryTree,removeCategory,categoryTreeGuard,categoryTreeStateStatements,ensureCategoryLayoutStatements,nextCategoryTreeVersion,categoryKey,requireAvailableCategoryLabel,requiredTreeVersion,type Category,type CategoryTree} from './category-store';
import {reviewStateGuard} from './review-publication';

import { categoryDigest, matchCategoryId } from './category-identities';
import { budgetSummary, budgetTables, categoryImpact, transactionSnapshot } from './category-impact';
import { recordCategoryMerge } from './category-reversal';

type CleanupHints = { fromId?: unknown; toId?: unknown; treeVersion?: unknown };
type CleanupInput = CleanupHints & { from: string; to: string; version: string };

function validLegacyName(value:string) { return Boolean(value.trim()) && value.length<=120; }
function nameValue(value:unknown) {
 if(typeof value!=='string')throw new RangeError('Invalid category');
 if(!validLegacyName(value))throw new RangeError('Invalid category');
 return value;
}
function cleanupChildren(categories: Category[], from: string, to: string) {
  return [...categories.filter(row => row.parent === to && row.name !== from), ...categories.filter(row => row.parent === from)];
}

function checkCleanupHints(hints: CleanupHints, source: Category, destination: Category | undefined, version: string) {
  matchCategoryId(hints.fromId, source);
  matchCategoryId(hints.toId, destination);
  if (hints.treeVersion !== undefined && requiredTreeVersion(hints.treeVersion) !== version) {
    throw new Error('Category cleanup conflict: stale layout');
  }
}

function mergeTarget(tree: CategoryTree, from: string, to: string) {
  requireAvailableCategoryLabel(tree,to,from);
  const destination = tree.categories.find(row => row.name === to);
  if (!destination) return;
  if (isDescendant(tree.categories, from, to)) throw new RangeError('Cannot merge into a descendant category');
  if (!destination.archived) return destination;
  if (tree.aliases.get(to) !== from) throw new RangeError('Cannot merge into an archived category');
}

async function prepareCleanup(db: D1Database, context: FinancialContext, input: CleanupHints & { from: string; to: string }) {
  const { from, to } = input;
  if (from === to) throw new RangeError('Choose a different category');
  await assertFinancialAuthority(db, context, 'ledger:read');
  const impact = await categoryImpact(db, context, from, to);
  const tree = await listCategoryTree(db, context);
  const source = tree.categories.find(row => row.name === from);
  requireActiveSource(source);
  const merge = mergeTarget(tree, from, to);
  checkCleanupHints(input, source, merge, tree.treeVersion);
  const survivor = merge ?? source;
  const children = cleanupChildren(tree.categories, from, to);
  const transactions = impact.transactions.filter(row => row.category === from).length;
  const aliases = impact.aliases.filter(row => row.target === from && row.name !== to).map(row => row.name);
  const version = await categoryDigest({ from, to, tree, impact: impact.fingerprint });
  const preview = {
    from, to, transactions, annotations: transactions, aliases, ...budgetSummary(impact, from, to),
    version, treeVersion: tree.treeVersion, fromId: source.categoryId, toId: merge?.categoryId,
    survivor: { name: to, categoryId: survivor.categoryId, icon: survivor.icon },
    children: children.map(({ name, categoryId }, position) => ({ name, categoryId, parent: to, position })),
  };
  await assertFinancialAuthority(db, context, 'ledger:read');
  return { preview, tree, source, merge, impact, children };
}

export async function previewCategoryCleanup(db: D1Database, context: FinancialContext, input: CleanupHints & { from?: unknown; to?: unknown }) {
  return (await prepareCleanup(db, context, { ...input, from: nameValue(input.from), to: categoryName(input.to) })).preview;
}

function requireCategory(category:Category|undefined): asserts category is Category { if(!category)throw new RangeError('Category not found'); }
function requireActiveSource(category:Category|undefined): asserts category is Category { requireCategory(category);if(category.archived)throw new RangeError('Category not found'); }
async function requireArchivableCategory(db:D1Database,context:FinancialContext,category:Category|undefined,name:string) {
 requireCategory(category);
 if(category.archived)throw new RangeError('Category already exists');
 const duplicate=await db.prepare('SELECT 1 AS present FROM categories WHERE ledger_id=? AND name_key=? AND name<>?').bind(context.ledgerId,categoryKey(name),name).first<{present:number}>();
 if(duplicate)throw new RangeError('Category already exists');
}

export async function archiveCategory(db:D1Database,context:FinancialContext,value:unknown,options:{confirmBranch?:boolean;treeVersion?:unknown}={}) {
 const name=nameValue(value),tree=await listCategoryTree(db,context);
 const category=tree.categories.find(row=>row.name===name);
 await requireArchivableCategory(db,context,category,name);
 const hasActiveChildren=tree.categories.some(row=>!row.archived&&row.parent===name);
 if(hasActiveChildren&&!options.confirmBranch)throw new RangeError('Confirm branch archive to archive active children');
 await removeCategory(db,context,name,options.treeVersion===undefined?tree.treeVersion:requiredTreeVersion(options.treeVersion));
}

function validateCleanup(input: CleanupInput, { preview }: PreparedCleanup) {
  if (preview.version !== input.version || preview.conflicts.length) throw new Error('Category cleanup conflict: refresh preview');
  return categoryKey(preview.to);
}
function renamePlacement(db:D1Database,context:FinancialContext,input:{categories:readonly Category[];source:Category;to:string}) {
 const {categories,source,to}=input;
 const parent=source.parent??null;
 const siblings=categories.filter(category=>category.name!==to&&(category.parent??null)===parent);
 const names=siblings.map(category=>category.name===source.name?to:category.name);
 const insert=db.prepare(`INSERT INTO category_layout(ledger_id,name,name_key,parent,position,archived) VALUES(?,?,?,?,?,0)
  ON CONFLICT(ledger_id,name) DO UPDATE SET archived=0,parent=excluded.parent,position=excluded.position,removal_token=NULL,inherited_removed_from=NULL`).bind(context.ledgerId,to,categoryKey(to),parent,names.indexOf(to));
 return [insert,categoryPositionStatement(db,context,names)];
}

type PreparedCleanup = Awaited<ReturnType<typeof prepareCleanup>>;

function layoutMergeStatements(db:D1Database,context:FinancialContext,input:PreparedCleanup) {
 const {tree,source,merge,children:mergedChildren,preview:{from,to}}=input;
 const statements:D1Statement[]=[];
 if(!merge)statements.push(...renamePlacement(db,context,{categories:tree.categories,source,to}));
 statements.push(db.prepare('UPDATE category_layout SET archived=1,removal_token=NULL,inherited_removed_from=NULL,parent=NULL,position=NULL WHERE ledger_id=? AND name=?').bind(context.ledgerId,from));
 statements.push(db.prepare('UPDATE categories SET archived=1 WHERE ledger_id=? AND name=?').bind(context.ledgerId,from));
 const payload=JSON.stringify(mergedChildren.map((child,index)=>({name:child.name,position:index})));
 if(mergedChildren.length)statements.push(db.prepare(`UPDATE category_layout SET parent=?,position=(SELECT json_extract(value,'$.position') FROM json_each(?) WHERE json_extract(value,'$.name')=category_layout.name) WHERE ledger_id=? AND name IN (SELECT json_extract(value,'$.name') FROM json_each(?))`).bind(to,payload,context.ledgerId,payload));
 return statements;
}
function ensureCleanupIdentities(db: D1Database, ledgerId: string, { source, merge }: PreparedCleanup) {
  const categories = merge ? [source, merge] : [source];
  return categories.map(row => db.prepare(
    'INSERT INTO category_identities(ledger_id,category_id,name,backfill_version) VALUES(?,?,?,1) ON CONFLICT(ledger_id,name) DO NOTHING'
  ).bind(ledgerId,row.categoryId,row.name));
}

async function cleanupRecords(db: D1Database, context: FinancialContext, { preview }: PreparedCleanup, operationId: string) {
 const { from, to } = preview;
 const id=`category-cleanup-${operationId}-`,author='subjectHash' in context?context.subjectHash:await categoryDigest(context.userId);
 const annotations=db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
 SELECT ? || lower(hex(randomblob(16))),?,id,?,revision+1,?,note FROM (${transactionSnapshot}) WHERE category=?`)
 .bind(id,context.ledgerId,author,to,context.ledgerId,from,to,from);
 const projection=db.prepare(`UPDATE transactions SET category=?,note=(SELECT a.note FROM annotation_revisions a WHERE a.ledger_id=transactions.ledger_id AND a.transaction_id=transactions.id ORDER BY a.revision DESC LIMIT 1),updated_at=CURRENT_TIMESTAMP WHERE ledger_id=? AND id IN (SELECT transaction_id FROM annotation_revisions WHERE ledger_id=? AND substr(id,1,?)=?)`)
 .bind(to,context.ledgerId,context.ledgerId,id.length,id);
 const budgetUpdates=budgetTables.map(table=>db.prepare(`UPDATE ${table.table} SET category=? WHERE ledger_id=? AND category=?`).bind(to,context.ledgerId,from));
 return [annotations, projection, ...budgetUpdates];
}

function cleanupNames(db: D1Database, context: FinancialContext, prepared: PreparedCleanup, key: string) {
 const { source, merge, preview: { from, to } } = prepared;
 const target=db.prepare(`INSERT INTO categories(ledger_id,name,name_key,archived) VALUES(?,?,?,0) ON CONFLICT(ledger_id,name_key) DO UPDATE SET name=excluded.name,archived=0`).bind(context.ledgerId,to,key);
 const old=db.prepare(`INSERT INTO categories(ledger_id,name,name_key,archived) SELECT ?,?,?,1 WHERE ?<>? ON CONFLICT(ledger_id,name_key) DO UPDATE SET archived=1 WHERE name=excluded.name`).bind(context.ledgerId,from,from.toLocaleLowerCase('und'),from.toLocaleLowerCase('und'),key);
 const redirects=db.prepare('UPDATE category_aliases SET target=? WHERE ledger_id=? AND target=? AND name<>?').bind(to,context.ledgerId,from,to);
 const alias=db.prepare('INSERT INTO category_aliases(ledger_id,name,target) VALUES(?,?,?) ON CONFLICT(ledger_id,name) DO UPDATE SET target=excluded.target').bind(context.ledgerId,from,to);
 const changes = [target, old];
 // Transfer a rename before the legacy alias trigger detaches the old label.
 if (!merge) changes.push(db.prepare('UPDATE category_identities SET name=? WHERE ledger_id=? AND category_id=? AND name=?')
   .bind(to,context.ledgerId,source.categoryId,from));
 return [...changes, redirects, alias];
}

export async function applyCategoryCleanup(db: D1Database, context: FinancialContext, input: CleanupInput) {
 const from=nameValue(input.from),to=categoryName(input.to);
 await assertFinancialAuthority(db,context,'ledger:review');
 await assertFinancialAuthority(db,context,'preferences:write');
 const prepared=await prepareCleanup(db,context,{ ...input, from, to });
 const key=validateCleanup(input,prepared),{tree,merge,impact}=prepared;
 const operationId=`category-merge-${crypto.randomUUID()}`,version=nextCategoryTreeVersion();
 const guards=[categoryTreeGuard(db,context,tree.treeVersion),...impact.guards];
 const ids = ensureCleanupIdentities(db,context.ledgerId,prepared);
 const clearTarget=db.prepare('DELETE FROM category_aliases WHERE ledger_id=? AND name=?').bind(context.ledgerId,to);
 const records = await cleanupRecords(db,context,prepared,operationId);
 const history = merge ? [await recordCategoryMerge(db,context,{...prepared,merge,operationId,version})] : [];
 await db.batch([
   financialAuthorityGuard(db,context,'ledger:read'),financialAuthorityGuard(db,context,'ledger:review'),
   financialAuthorityGuard(db,context,'preferences:write'),...guards,
   ...ensureCategoryLayoutStatements(db,context,tree.categories),...ids,clearTarget,...records,
   ...cleanupNames(db,context,prepared,key),...layoutMergeStatements(db,context,prepared),
   ...categoryTreeStateStatements(db,context,version),...history,
 ]);
 return merge ? { operationId } : {};
}

async function restoreContext(db:D1Database,context:FinancialContext,name:string) {
 const tree=await listCategoryTree(db,context);
 const category=tree.categories.find(row=>row.name===name);
 requireCategory(category);
 if(!category.archived)throw new RangeError('Category not found');
 if(!category.restorable)throw new RangeError('This category cannot be restored on its own. Restore its parent first if it was removed with a branch.');
 const layout=await db.prepare('SELECT removal_token FROM category_layout WHERE ledger_id=? AND name=?').bind(context.ledgerId,name).first<{removal_token:string|null}>();
 return {tree,layout};
}
export async function restoreCategory(db:D1Database,context:FinancialContext,value:unknown,expectedVersion?:unknown):Promise<void> {
 const name=nameValue(value),expected=expectedVersion===undefined?null:requiredTreeVersion(expectedVersion),{tree,layout}=await restoreContext(db,context,name);
 const allowed=`EXISTS(SELECT 1 FROM category_layout WHERE ledger_id=? AND name=? AND archived=1 AND inherited_removed_from IS NULL) AND NOT EXISTS(SELECT 1 FROM category_aliases WHERE ledger_id=? AND name=?)`;
 const statements=[financialAuthorityGuard(db,context,'ledger:review'),categoryTreeGuard(db,context,expected??tree.treeVersion)];
 statements.push(...ensureCategoryLayoutStatements(db,context,tree.categories),reviewStateGuard(db,context,allowed,[context.ledgerId,name,context.ledgerId,name]),...categoryTreeStateStatements(db,context,nextCategoryTreeVersion()));
 statements.push(db.prepare('UPDATE category_layout SET archived=0,removal_token=NULL WHERE ledger_id=? AND name=?').bind(context.ledgerId,name));
 statements.push(db.prepare('UPDATE categories SET archived=0 WHERE ledger_id=? AND name=?').bind(context.ledgerId,name));
 if(layout?.removal_token){
  statements.push(db.prepare('UPDATE categories SET archived=0 WHERE ledger_id=? AND name IN (SELECT name FROM category_layout WHERE ledger_id=? AND inherited_removed_from=?)').bind(context.ledgerId,context.ledgerId,layout.removal_token));
  statements.push(db.prepare('UPDATE category_layout SET archived=0,inherited_removed_from=NULL WHERE ledger_id=? AND inherited_removed_from=?').bind(context.ledgerId,layout.removal_token));
 }
 await db.batch(statements);
}
