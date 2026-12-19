import type {D1Database,D1Statement} from './db-types';
import {assertFinancialAuthority,financialAuthorityGuard,type FinancialContext} from './financial-authority';
import { identifyCategories, readIdentities, type CategoryIcon } from './category-identities';
import {reviewStateGuard} from './review-publication';
import { analysisInputError } from './ai-input-error';

export type Category={name:string;categoryId?:string;icon?:CategoryIcon;archived:boolean;parent?:string|null;position?:number|null;restorable?:boolean};
export type CategoryTree={categories:Category[];treeVersion:string;aliases:ReadonlyMap<string,string>;retiredKeys:ReadonlySet<string>};
// Older workers already treat an inherited removal as non-restorable. Branch tokens are UUIDs or legacy:UUID.
export const retiredCategoryPrefix = 'retired:';
type UniverseRow={name:string;archived:number};
type LayoutRow={name:string;name_key:string;parent:string|null;position:number|null;archived:number;removal_token:string|null;inherited_removed_from:string|null};
const categoryUniverse=`
SELECT name,MAX(archived) AS archived FROM (
 SELECT name,archived FROM (
  SELECT name,archived FROM categories WHERE ledger_id=?
  UNION ALL SELECT category AS name,0 AS archived FROM transaction_projections WHERE ledger_id=? AND category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
  UNION ALL SELECT a.category AS name,0 AS archived FROM annotation_revisions a JOIN transaction_projections t ON t.ledger_id=a.ledger_id AND t.id=a.transaction_id
   WHERE a.ledger_id=? AND a.revision>t.override_annotation_revision AND a.revision=(SELECT MAX(latest.revision) FROM annotation_revisions latest WHERE latest.ledger_id=a.ledger_id AND latest.transaction_id=a.transaction_id)
   AND a.category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
  UNION ALL SELECT category AS name,0 AS archived FROM budget_allocations WHERE ledger_id=? AND category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
 )
 UNION ALL SELECT category AS name,0 AS archived FROM budget_targets WHERE ledger_id=? AND category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
 UNION ALL SELECT category AS name,0 AS archived FROM budget_tracking_plans WHERE ledger_id=? AND category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
 UNION ALL SELECT category AS name,0 AS archived FROM budget_rollover_policies WHERE ledger_id=? AND category NOT IN (SELECT name FROM categories WHERE ledger_id=?)
) WHERE name IS NOT NULL AND trim(name)<>'' GROUP BY name ORDER BY name`;
const universeBindings=(ledgerId:string)=>Array(13).fill(ledgerId);
function validCategoryName(name:string) { return Boolean(name) && name.length<=80 && !/[\u0000-\u001f\u007f]/.test(name); }
export function categoryName(value:unknown) {
 if(typeof value!=='string')throw new RangeError('Invalid category name');
 const name=value.trim();
 if(!validCategoryName(name))throw new RangeError('Invalid category name');
 return name;
}
export function categoryKey(name:string) { return name.toLocaleLowerCase('und'); }
export function requireAvailableCategoryLabel(tree:CategoryTree,name:string,from?:string) {
 const others=from===undefined?tree.categories:tree.categories.filter(row=>row.name!==from&&row.name!==name);
 if(tree.retiredKeys.has(categoryKey(name))||duplicateKey(others,name))throw new RangeError('Category already exists');
}
function validIdentity(name:string) { return name.length>0&&name.length<=120&&!/[\u0000-\u001f\u007f]/.test(name); }
export function identityName(value:unknown) {
 if(typeof value!=='string')throw new RangeError('Invalid category');
 if(!validIdentity(value))throw new RangeError('Invalid category');
 return value;
}
export function requiredTreeVersion(value:unknown) {
 if(typeof value!=='string'||!value)throw new RangeError('Invalid category tree version');
 return value;
}
export function nextCategoryTreeVersion() { return crypto.randomUUID(); }
async function readUniverse(db:D1Database,ledgerId:string) { return (await db.prepare(categoryUniverse).bind(...universeBindings(ledgerId)).all<UniverseRow>()).results; }
async function readLayout(db:D1Database,ledgerId:string) { return (await db.prepare('SELECT name,name_key,parent,position,archived,removal_token,inherited_removed_from FROM category_layout WHERE ledger_id=?').bind(ledgerId).all<LayoutRow>()).results; }
async function readAliases(db:D1Database,ledgerId:string) { return new Map((await db.prepare('SELECT name,target FROM category_aliases WHERE ledger_id=?').bind(ledgerId).all<{name:string;target:string}>()).results.map(row=>[row.name,row.target])); }
async function readTreeState(db:D1Database,ledgerId:string) { return (await db.prepare('SELECT version FROM category_tree_state WHERE ledger_id=?').bind(ledgerId).first<{version:string}>())?.version??'0'; }
function compareCategories(left:Category,right:Category) { return ((left.position??Infinity)-(right.position??Infinity))||left.name.localeCompare(right.name)||(left.name<right.name?-1:Number(left.name>right.name)); }
async function readConsistentCategoryData(db:D1Database,ledgerId:string,withIds:boolean) {
 for(let attempt=0;attempt<3;attempt++) {
  const before=await readTreeState(db,ledgerId),[universe,layout,aliases,identities]=await Promise.all([readUniverse(db,ledgerId),readLayout(db,ledgerId),readAliases(db,ledgerId),withIds?readIdentities(db,ledgerId):null]),after=await readTreeState(db,ledgerId);
  if(before===after)return {universe,layout,aliases,identities,version:before};
 }
 throw new Error('Category layout changed; refresh categories');
}
function categoryItems(universe:UniverseRow[],layout:LayoutRow[],aliases:ReadonlyMap<string,string>) {
 const universeByName=new Map(universe.map(row=>[row.name,row])),layoutByName=new Map(layout.map(row=>[row.name,row])),names=new Set([...universeByName.keys(),...layoutByName.keys()]);
 const retiredKeys = new Set<string>();
 for(const row of layout) {
  if(!row.inherited_removed_from?.startsWith(retiredCategoryPrefix))continue;
  names.delete(row.name);
  retiredKeys.add(categoryKey(row.name.trim()));
 }
 const categories=[...names].map(name=>categoryItem(name,universeByName.get(name),layoutByName.get(name),aliases));
 return {categories, retiredKeys};
}
function categoryArchived(source:UniverseRow|undefined,row:LayoutRow|undefined) { return Boolean(row?.archived||source?.archived); }
function categoryRestorable(name:string,archived:boolean,row:LayoutRow|undefined,aliases:ReadonlyMap<string,string>) { if(!archived)return false;if(row?.inherited_removed_from)return false;return !aliases.has(name); }
function categoryItem(name:string,source:UniverseRow|undefined,row:LayoutRow|undefined,aliases:ReadonlyMap<string,string>):Category {
 const archived=categoryArchived(source,row);
 return {name,archived,parent:row?.parent??null,position:row?.position??null,restorable:categoryRestorable(name,archived,row,aliases)};
}
function markNestedRestorable(categories:Category[]) {
 const byName=new Map(categories.map(category=>[category.name,category]));
 for(const category of categories)if(category.restorable){let parent=category.parent;const seen=new Set<string>();while(parent&&!seen.has(parent)){const ancestor=byName.get(parent);if(!ancestor||ancestor.archived){category.restorable=false;break;}seen.add(parent);parent=ancestor.parent;}}
}
export function orderedCategories(categories:Category[]) {
 const names=new Set(categories.map(category=>category.name)),children=new Map<string|null,Category[]>();
 for(const category of categories){const parent=category.parent&&names.has(category.parent)?category.parent:null;const siblings=children.get(parent)??[];siblings.push(category);children.set(parent,siblings);}
 for(const siblings of children.values())siblings.sort(compareCategories);
 const output:Category[]=[],visited=new Set<string>();const walk=(parent:string|null)=>{for(const category of children.get(parent)??[]){if(visited.has(category.name))continue;visited.add(category.name);output.push(category);walk(category.name);}};
 walk(null);for(const category of [...categories].sort(compareCategories))if(!visited.has(category.name)){visited.add(category.name);output.push(category);walk(category.name);}return output;
}
export async function listCategoryTree(db:D1Database,context:FinancialContext,withIds=true):Promise<CategoryTree> {
 await assertFinancialAuthority(db,context,'ledger:read');
 const data=await readConsistentCategoryData(db,context.ledgerId,withIds),{categories,retiredKeys}=categoryItems(data.universe,data.layout,data.aliases);markNestedRestorable(categories);
 if(data.identities)await identifyCategories(context.ledgerId,categories,data.identities,data.aliases);
 await assertFinancialAuthority(db,context,'ledger:read');return {categories:orderedCategories(categories),treeVersion:data.version,aliases:data.aliases,retiredKeys};
}
/** Legacy callers intentionally receive the old flat item shape. */
export async function listCategories(db:D1Database,context:FinancialContext) {
 const categories=(await listCategoryTree(db,context,false)).categories.map(({name,archived})=>({name,archived}));
 return categories.sort((left,right)=>left.name.localeCompare(right.name)||(left.name<right.name?-1:Number(left.name>right.name)));
}
export function categoryTreeGuard(db:D1Database,context:FinancialContext,expected:string) { return reviewStateGuard(db,context,'COALESCE((SELECT version FROM category_tree_state WHERE ledger_id=?),\'0\')=?',[context.ledgerId,expected]); }
export function categoryTreeStateStatements(db:D1Database,context:FinancialContext,version:string):D1Statement[] { return [db.prepare("INSERT INTO category_tree_state(ledger_id,version) VALUES(?, '0') ON CONFLICT(ledger_id) DO NOTHING").bind(context.ledgerId),db.prepare('UPDATE category_tree_state SET version=? WHERE ledger_id=?').bind(version,context.ledgerId)]; }
export function ensureCategoryLayoutStatements(db:D1Database,context:FinancialContext,categories:readonly Category[]):D1Statement[] {
 const payload=JSON.stringify(categories.map(category=>({name:category.name,nameKey:categoryKey(category.name),parent:category.parent??null,position:category.position??null,archived:category.archived?1:0,removalToken:category.archived&&category.restorable?`legacy:${crypto.randomUUID()}`:null})));
 return [db.prepare(`INSERT OR IGNORE INTO category_layout(ledger_id,name,name_key,parent,position,archived,removal_token)
  SELECT ?,json_extract(value,'$.name'),json_extract(value,'$.nameKey'),json_extract(value,'$.parent'),json_extract(value,'$.position'),json_extract(value,'$.archived'),json_extract(value,'$.removalToken') FROM json_each(?)`).bind(context.ledgerId,payload)];
}
function parentInput(value:unknown) { if(value===null)return null;return identityName(value); }
function allSiblings(categories:readonly Category[],parent:string|null) { return categories.filter(category=>(category.parent??null)===parent).sort(compareCategories); }
function allocateActivePositions(all:readonly Category[],desired:readonly Category[]) {
 const reserved=new Set(all.filter(category=>category.archived&&category.position!==null).map(category=>category.position as number)),positions=new Map<string,number>();let next=0;
 for(const category of desired.filter(row=>!row.archived)){while(reserved.has(next))next++;positions.set(category.name,next++);}
 return positions;
}
function categoryByName(categories:readonly Category[],name:string) { return categories.find(category=>category.name===name); }
export function isDescendant(categories:readonly Category[],source:string,target:string) { let current=categoryByName(categories,target)?.parent??null;const seen=new Set<string>();while(current&&!seen.has(current)){if(current===source)return true;seen.add(current);current=categoryByName(categories,current)?.parent??null;}return false; }
function duplicateKey(categories:readonly Category[],name:string) { return categories.some(category=>categoryKey(category.name.trim())===categoryKey(name)); }
function validateCreate(tree:CategoryTree,name:string,parent:string|null) {
 requireAvailableCategoryLabel(tree,name);
 if(parent!==null){const row=categoryByName(tree.categories,parent);if(!row||row.archived)throw new RangeError('Invalid category parent');}
}
function invalidMove():never { throw new RangeError('Invalid category move'); }
function invalidParentMove(tree:CategoryTree,source:Category,parent:string|null) {
 if(parent===null)return false;
 const destination=categoryByName(tree.categories,parent);
 return !destination||destination.archived||parent===source.name||isDescendant(tree.categories,source.name,parent);
}
function invalidBeforeMove(tree:CategoryTree,source:Category,parent:string|null,before:string|null) {
 if(before===null)return false;
 const destination=categoryByName(tree.categories,before);
 return !destination||destination.archived||(destination.parent??null)!==parent||before===source.name;
}
function validateMoveTarget(tree:CategoryTree,source:Category,parent:string|null,before:string|null) {
 if(invalidParentMove(tree,source,parent)||invalidBeforeMove(tree,source,parent,before))invalidMove();
}
function moveOrders(tree:CategoryTree,source:Category,parent:string|null,before:string|null) {
 const oldParent=source.parent??null,oldOrder=allSiblings(tree.categories,oldParent),oldSiblings=oldOrder.filter(row=>row.name!==source.name),newSiblings=parent===oldParent?oldSiblings:[...allSiblings(tree.categories,parent).filter(row=>row.name!==source.name)];
 const insertAt=before===null?newSiblings.length:newSiblings.findIndex(row=>row.name===before);if(insertAt<0)invalidMove();newSiblings.splice(insertAt,0,source);
 if(parent===oldParent&&oldOrder.every((row,index)=>row.name===newSiblings[index]?.name))invalidMove();
 return {oldParent,oldOrder,oldSiblings,newSiblings};
}

async function createCategoryMutation(db:D1Database,context:FinancialContext,input:{name:string;parent:string|null;expected:string|null}) {
 const {name,parent,expected}=input,tree=await listCategoryTree(db,context);
 validateCreate(tree,name,parent);
 const siblings=allSiblings(tree.categories,parent),position=parent===null?null:(siblings.length?Math.max(...siblings.map(row=>row.position??-1))+1:0),version=nextCategoryTreeVersion();
 const statements=[financialAuthorityGuard(db,context,'ledger:review'),categoryTreeGuard(db,context,expected??tree.treeVersion)];
 statements.push(...categoryTreeStateStatements(db,context,version),...ensureCategoryLayoutStatements(db,context,tree.categories));
 statements.push(db.prepare('INSERT INTO categories(ledger_id,name,name_key,archived) VALUES(?,?,?,0)').bind(context.ledgerId,name,categoryKey(name)));
 statements.push(db.prepare('INSERT INTO category_layout(ledger_id,name,name_key,parent,position,archived) VALUES(?,?,?,?,?,0)').bind(context.ledgerId,name,categoryKey(name),parent,position));
 statements.push(db.prepare('INSERT INTO category_identities(ledger_id,category_id,name,backfill_version) VALUES(?,?,?,1)').bind(context.ledgerId,crypto.randomUUID(),name));
 try {await db.batch(statements);}
 catch(error) {
  if(/UNIQUE constraint failed: categories\.ledger_id, categories\.name_key/.test(String(error)))throw analysisInputError('Category already exists');
  throw error;
 }
}
export async function createCategory(db:D1Database,context:FinancialContext,value:unknown) { await createCategoryMutation(db,context,{name:categoryName(value),parent:null,expected:null}); }
export async function createCategoryAtVersion(db:D1Database,context:FinancialContext,input:{name:unknown;parent:unknown;treeVersion:unknown}) { await createCategoryMutation(db,context,{name:categoryName(input.name),parent:parentInput(input.parent),expected:requiredTreeVersion(input.treeVersion)}); }

export async function moveCategory(db:D1Database,context:FinancialContext,input:{name:unknown;parent:unknown;before:unknown;treeVersion:unknown}) {
 const name=identityName(input.name),parent=parentInput(input.parent),before=input.before===null?null:identityName(input.before),expected=requiredTreeVersion(input.treeVersion),tree=await listCategoryTree(db,context),source=categoryByName(tree.categories,name);if(!source||source.archived)invalidMove();
 validateMoveTarget(tree,source,parent,before);const {oldParent,oldOrder,oldSiblings,newSiblings}=moveOrders(tree,source,parent,before);
 const positions=allocateActivePositions(parent===oldParent?oldOrder:allSiblings(tree.categories,parent),newSiblings);if(parent!==oldParent)for(const [movedName,position] of allocateActivePositions(oldOrder,oldSiblings))positions.set(movedName,position);
 const changes=[...positions].map(([movedName,position])=>({name:movedName,parent:movedName===name?parent:(categoryByName(tree.categories,movedName)?.parent??null),position})),payload=JSON.stringify(changes);
 const statements=[financialAuthorityGuard(db,context,'ledger:review'),categoryTreeGuard(db,context,expected),...categoryTreeStateStatements(db,context,nextCategoryTreeVersion()),...ensureCategoryLayoutStatements(db,context,tree.categories)];
 statements.push(db.prepare(`UPDATE category_layout SET parent=(SELECT json_extract(value,'$.parent') FROM json_each(?) WHERE json_extract(value,'$.name')=category_layout.name),position=(SELECT json_extract(value,'$.position') FROM json_each(?) WHERE json_extract(value,'$.name')=category_layout.name) WHERE ledger_id=? AND name IN (SELECT json_extract(value,'$.name') FROM json_each(?))`).bind(payload,payload,context.ledgerId,payload));
 await db.batch(statements);
}

export function categoryPositionStatement(db:D1Database,context:FinancialContext,names:readonly string[]) {
 const payload=JSON.stringify(names);
 return db.prepare("UPDATE category_layout SET position=(SELECT CAST(key AS INTEGER) FROM json_each(?) WHERE value=category_layout.name) WHERE ledger_id=? AND name IN (SELECT value FROM json_each(?))").bind(payload,context.ledgerId,payload);
}
function archivePositions(db:D1Database,context:FinancialContext,categories:readonly Category[],removed:readonly Category[]) {
 const affectedParents=new Set(removed.map(category=>category.parent??null));
 return [...affectedParents].map(parent=>categoryPositionStatement(db,context,allSiblings(categories,parent).map(category=>category.name)));
}

export async function removeCategory(db:D1Database,context:FinancialContext,value:unknown,expectedVersion?:unknown) {
 const name=identityName(value),expected=expectedVersion===undefined?null:requiredTreeVersion(expectedVersion),tree=await listCategoryTree(db,context),source=categoryByName(tree.categories,name);
 if(!source||source.archived)throw new RangeError('Category not found');
 const descendants=tree.categories.filter(category=>category.name!==name&&!category.archived&&isDescendant(tree.categories,name,category.name)),token=crypto.randomUUID(),version=nextCategoryTreeVersion(),statements=[financialAuthorityGuard(db,context,'ledger:review'),categoryTreeGuard(db,context,expected??tree.treeVersion)];
 statements.push(...categoryTreeStateStatements(db,context,version),...ensureCategoryLayoutStatements(db,context,tree.categories));
 statements.push(...archivePositions(db,context,tree.categories,[source,...descendants]));
 statements.push(db.prepare('UPDATE category_layout SET archived=1,removal_token=?,inherited_removed_from=NULL WHERE ledger_id=? AND name=?').bind(token,context.ledgerId,name));
 statements.push(db.prepare('UPDATE categories SET archived=1 WHERE ledger_id=? AND name=?').bind(context.ledgerId,name));
 if(descendants.length){
  const payload=JSON.stringify(descendants.map(category=>category.name));
  statements.push(db.prepare('UPDATE category_layout SET archived=1,removal_token=NULL,inherited_removed_from=? WHERE ledger_id=? AND archived=0 AND name IN (SELECT value FROM json_each(?))').bind(token,context.ledgerId,payload));
  statements.push(db.prepare('UPDATE categories SET archived=1 WHERE ledger_id=? AND name IN (SELECT value FROM json_each(?))').bind(context.ledgerId,payload));
 }
 await db.batch(statements);
}
