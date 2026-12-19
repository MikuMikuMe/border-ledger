import {validAlpha} from '../shared/icon-png';
import type {CustomIcon} from '../shared/pulse-tools';
import {signIcon,type IconSession} from './icon-approval';
import {iconSelection} from '../shared/icon-chooser';
import {getSymbol} from '../shared/category-symbols';
import {categoryTreeGuard,listCategoryTree} from './category-store';
import {assertFinancialAuthority,financialAuthorityGuard,type FinancialContext} from './financial-authority';
import type {D1Database} from './db-types';
import {reviewStateGuard} from './review-publication';

export class InvalidCategoryIcon extends Error {}

function parseChoice({categoryId,key,revision}:Record<string,unknown>){
  if(typeof categoryId!=='string'||!categoryId)throw new InvalidCategoryIcon();
  const version=iconRevision(revision);
  if(key===null)return {categoryId,key,revision:version};
  if(typeof key!=='string'||!getSymbol(key))throw new InvalidCategoryIcon();
  return {categoryId,key,revision:version};
}

function iconRevision(revision:unknown){
  if(typeof revision!=='number'||!Number.isSafeInteger(revision))throw new InvalidCategoryIcon();
  if(revision<0||revision>=Number.MAX_SAFE_INTEGER)throw new InvalidCategoryIcon();
  return revision;
}

export async function readCategoryIcon(db:D1Database,context:FinancialContext,body:Record<string,unknown>){
  const {categoryId,readAsset}=body;
  if(typeof categoryId!=='string'||typeof readAsset!=='string')throw new InvalidCategoryIcon();
  const revision=iconRevision(body.revision);
  await assertFinancialAuthority(db,context,'ledger:read');
  const row=await db.prepare(`SELECT a.alpha_mask AS mask FROM category_icon_assets a
    JOIN category_icons c USING(ledger_id,category_id,asset_id) JOIN category_identities i USING(ledger_id,category_id)
    WHERE a.ledger_id=? AND a.category_id=? AND a.asset_id=? AND a.side=48 AND c.revision=? AND i.name IS NOT NULL`)
    .bind(context.ledgerId,categoryId,readAsset,revision).first<{mask:ArrayBuffer|number[]}>();
  await assertFinancialAuthority(db,context,'ledger:read');
  if(!row)throw new Error('Category cleanup conflict: refresh icon');
  return {draft:btoa(String.fromCharCode(...new Uint8Array(row.mask)))};
}

function approvedAsset(db:D1Database,context:FinancialContext,{approval,draft}:CustomIcon,categoryId:string){
  const {ledgerId,userId}=context;
  const {expiresAt,previewHash,settingsRevision}=approval;
  const assetId=crypto.randomUUID();
  const statements=[
    reviewStateGuard(db,context,`EXISTS (SELECT 1 FROM pulse_permissions p LEFT JOIN pulse_settings s USING(ledger_id,user_id)
      WHERE p.ledger_id=? AND p.user_id=? AND p.provider='openai' AND p.purpose='image_generation'
      AND p.decision_hash=? AND p.consumed_at IS NOT NULL AND p.expires_at=? AND p.expires_at>unixepoch()
      AND COALESCE(s.revision,1)=?)`,[ledgerId,userId,previewHash,expiresAt,settingsRevision]),
    db.prepare('INSERT INTO category_icon_assets(ledger_id,category_id,asset_id,side,alpha_mask) VALUES(?,?,?,48,?)')
      .bind(ledgerId,categoryId,assetId,Uint8Array.from(atob(draft),char=>char.charCodeAt(0))),
  ];
  if('credentialType' in context)statements.unshift(reviewStateGuard(db,context,
    'EXISTS (SELECT 1 FROM owner_session_families WHERE id=? AND device_id IS ?)',[context.familyId,context.deviceId]));
  return {assetId,statements};
}

function validateApproval({signature,previewHash,expiresAt,settingsRevision}:CustomIcon['approval']){
  if(!Number.isSafeInteger(expiresAt)||!Number.isSafeInteger(settingsRevision))throw new InvalidCategoryIcon();
  if(typeof signature!=='string'||typeof previewHash!=='string')throw new InvalidCategoryIcon();
}

async function verifiedDraft(auth:IconSession,target:Parameters<typeof signIcon>[1],value:unknown){
  const custom=value as CustomIcon;
  if(!validAlpha(custom?.draft)||!custom.approval)throw new InvalidCategoryIcon();
  validateApproval(custom.approval);
  if(custom.approval.signature!==await signIcon(auth,target,custom.draft,custom.approval))throw new InvalidCategoryIcon();
  return custom;
}

async function currentCategory(db:D1Database,context:FinancialContext,{categoryId,revision}:ReturnType<typeof parseChoice>){
  await assertFinancialAuthority(db,context,'ledger:review');
  const tree=await listCategoryTree(db,context);
  const category=tree.categories.find(item=>item.categoryId===categoryId&&!item.archived);
  if(!category||revision!==(category.icon?.revision??0))throw new Error('Category cleanup conflict: refresh icon');
  const parent=tree.categories.find(item=>item.name===category.parent);
  return {category,parent,treeVersion:tree.treeVersion};
}

export async function changeCategoryIcon(db:D1Database,context:FinancialContext,body:Record<string,unknown>,auth:IconSession){
  const choice=parseChoice(body);
  const {categoryId,key,revision}=choice;
  const {category,parent,treeVersion}=await currentCategory(db,context,choice);
  const target={categoryId,revision,treeVersion};
  const custom=body.custom===undefined?null:await verifiedDraft(auth,target,body.custom);
  if(!custom&&!iconSelection(category,parent,key).changed)return;
  const {assetId,statements}=custom?approvedAsset(db,context,custom,categoryId):{assetId:null,statements:[]};
  // A reset keeps the concurrency token but lets future names and parents choose the glyph.
  const fallback=key??'automatic';
  const source=custom?'custom':key===null?'suggested':'manual';
  const {ledgerId}=context;
  await db.batch([
    financialAuthorityGuard(db,context,'ledger:read'),financialAuthorityGuard(db,context,'ledger:review'),
    categoryTreeGuard(db,context,treeVersion),
    db.prepare('INSERT OR IGNORE INTO category_identities(ledger_id,category_id,name,backfill_version) VALUES(?,?,?,1)')
      .bind(ledgerId,categoryId,category.name),
    reviewStateGuard(db,context,`EXISTS (SELECT 1 FROM category_identities i LEFT JOIN category_icons c USING(ledger_id,category_id)
      WHERE i.ledger_id=? AND i.category_id=? AND i.name=? AND COALESCE(c.revision,0)=?)`,[ledgerId,categoryId,category.name,revision]),
    ...statements,
    db.prepare(`INSERT INTO category_icons(ledger_id,category_id,fallback_key,choice,revision,asset_id) VALUES(?,?,?,?,?,?)
      ON CONFLICT(ledger_id,category_id) DO UPDATE SET fallback_key=excluded.fallback_key,choice=excluded.choice,
        asset_id=excluded.asset_id,revision=excluded.revision`).bind(ledgerId,categoryId,fallback,source,revision+1,assetId),
    db.prepare('DELETE FROM category_icon_assets WHERE ledger_id=? AND category_id=? AND asset_id IS NOT ?')
      .bind(ledgerId,categoryId,assetId),
  ]);
}
