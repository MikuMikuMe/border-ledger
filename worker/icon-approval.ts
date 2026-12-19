import {signGatewayBody} from './ai-egress-auth';
import {categoryDigest} from './category-identities';
import {listCategoryTree} from './category-store';
import type {Route} from './ai-http-common';
import type {FinancialContext} from './financial-authority';
import type {IconTarget,IconApproval,PulseTool} from '../shared/pulse-tools';
import type {Guard} from './pulse-text';

export async function iconSnapshot({db,context}:Route,change:PulseTool){
  if(!('target' in change)||!change.target)return;
  const {categoryId,revision}=change.target;
  const tree=await listCategoryTree(db,context);
  const current=tree.categories.find(item=>item.categoryId===categoryId&&!item.archived);
  if(!current||(current.icon?.revision??0)!==revision)return null;
  return {categoryId,revision,treeVersion:tree.treeVersion};
}

type Snapshot=IconTarget&{treeVersion:string};
export function iconGuard(guard:Guard,ledgerId:string,target?:Snapshot){
  if(!target)return guard;
  return {sql:guard.sql+` AND COALESCE((SELECT version FROM category_tree_state WHERE ledger_id=?),'0')=?
    AND COALESCE((SELECT revision FROM category_icons WHERE ledger_id=? AND category_id=?),0)=?`,
    bindings:[...guard.bindings,ledgerId,target.treeVersion,ledgerId,target.categoryId,target.revision]};
}

export type IconSession={sessionKey?:string;session:string|null;context:FinancialContext};
export function iconSession(request:Request,context:FinancialContext,sessionKey?:string):IconSession{
  return {sessionKey,context,session:request.headers.get('credentialType' in context?'authorization':'Cf-Access-Jwt-Assertion')};
}

export async function signIcon(auth:IconSession,target:Snapshot,
  draft:string,{previewHash,expiresAt,settingsRevision}:Omit<IconApproval,'signature'>){
  if(!auth.sessionKey||!auth.session)return null;
  const {context}=auth;
  const key=await categoryDigest(['pulse-icon-v1',auth.sessionKey]);
  return signGatewayBody(key,String(expiresAt),JSON.stringify([context,
    await categoryDigest(auth.session),target.categoryId,target.revision,target.treeVersion,draft,previewHash,settingsRevision]));
}
