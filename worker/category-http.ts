import { analysisInputError } from './ai-input-error';
import type {D1Database} from './db-types';
import type {FinancialContext} from './financial-authority';
import {listCategoryTree,createCategory,createCategoryAtVersion,moveCategory,removeCategory,type CategoryTree} from './category-store';
import {archiveCategory,restoreCategory,previewCategoryCleanup,applyCategoryCleanup} from './category-management';
import { previewCategoryReversal, reverseCategoryMerge, undoableMerge } from './category-reversal';
import { previewCategoryPurge, purgeCategory } from './category-purge';
import { reconcileCategoryIdentities } from './pulse-storage';
import { immutableFinancialContext } from './financial-authority';
import {iconSession,type IconSession} from './icon-approval';
import {changeCategoryIcon,InvalidCategoryIcon,readCategoryIcon} from './category-icons';
import { matchCategoryId } from './category-identities';
import {isReviewStateConflict} from './review-publication';
import {budgetJson as json} from './budget-http-common';
import {readJsonBody} from './security';

function isRecord(value:unknown):value is Record<string,unknown> { return value!==null && typeof value==='object' && !Array.isArray(value); }
async function bodyRecord(request:Request) {
 const body=await readJsonBody<unknown>(request,4096);
 if(!isRecord(body))throw new RangeError('Invalid request body');
 return body;
}
type PostContext={auth:IconSession;db:D1Database;context:FinancialContext;body:Record<string,unknown>};
function categoryResponse(tree:CategoryTree) {
 return {treeVersion:tree.treeVersion,categories:tree.categories.map(category=>{
  const item:typeof category={name:category.name,archived:category.archived,categoryId:category.categoryId,icon:category.icon};
  if(category.parent!==null)item.parent=category.parent;
  if(category.position!==null)item.position=category.position;
  if(category.archived)item.restorable=category.restorable;
  return item;
 })};
}
async function resolveCategory(db: D1Database, context: FinancialContext, params: URLSearchParams) {
 const name=params.get('name'),id=params.get('categoryId');
 if(Boolean(name)===Boolean(id))throw analysisInputError('Supply one category name or ID');
 const tree=await listCategoryTree(db,context);
 const target=name && tree.aliases.get(name);
 const category=tree.categories.find(row=>id?row.categoryId===id:row.name===(target??name));
 if(!category?.categoryId)throw analysisInputError('Category not found');
 return json(category);
}
async function cleanupRequest({db,context,body}:PostContext) {
 if(typeof body.from!=='string')throw new RangeError('Invalid cleanup source');
 if(typeof body.to!=='string')throw new RangeError('Invalid cleanup target');
 if(typeof body.version!=='string'||!/^[a-f0-9]{64}$/.test(body.version))throw new RangeError('Invalid cleanup version');
 const result=await applyCategoryCleanup(db,context,{from:body.from,to:body.to,version:body.version,
  fromId:body.fromId,toId:body.toId,treeVersion:body.treeVersion});
 return json({ok:true,...result});
}
const postHandlers:Record<string,(input:PostContext)=>Promise<Response>>={
 '':async({db,context,body})=>{await createCategory(db,context,body.name);return json({ok:true},201);},
 create:async({db,context,body})=>{if(!Object.prototype.hasOwnProperty.call(body,'parent'))throw new RangeError('Invalid category parent');await createCategoryAtVersion(db,context,{name:body.name,parent:body.parent,treeVersion:body.treeVersion});return json({ok:true},201);},
 move:async({db,context,body})=>{if(!Object.prototype.hasOwnProperty.call(body,'parent')||!Object.prototype.hasOwnProperty.call(body,'before'))throw new RangeError('Invalid category move');await moveCategory(db,context,{name:body.name,parent:body.parent,before:body.before,treeVersion:body.treeVersion});return json({ok:true});},
 remove:async({db,context,body})=>{if(typeof body.treeVersion!=='string'||!body.treeVersion)throw new RangeError('Invalid category tree version');await removeCategory(db,context,body.name,body.treeVersion);return json({ok:true});},
 archive:async({db,context,body})=>{await archiveCategory(db,context,body.name,{confirmBranch:body.confirmBranch===true,treeVersion:body.treeVersion});return json({ok:true});},
 restore:async({db,context,body})=>{await restoreCategory(db,context,body.name,body.treeVersion);return json({ok:true});},
 'purge-preview':async({db,context,body})=>json(await previewCategoryPurge(db,context,body)),
 purge:async({db,context,body})=>{await purgeCategory(db,context,body);return json({ok:true});},
 preview:async({db,context,body})=>json(await previewCategoryCleanup(db,context,body)),
 cleanup:cleanupRequest,
 icon:async({db,context,body,auth})=>{
  if('readAsset' in body)return json(await readCategoryIcon(db,context,body));
  await changeCategoryIcon(db,context,body,auth);return json({ok:true});
 },
 identities:async({db,context})=>json(await reconcileCategoryIdentities(db,context)),
 'reversal-preview':async({db,context,body})=>json(await previewCategoryReversal(db,context,body.operationId)),
 reverse:async({db,context,body})=>{await reverseCategoryMerge(db,context,body.operationId,body.version);return json({ok:true});},
};
async function categoryPost(request:Request,db:D1Database,auth:IconSession,path:string) {
 const {context}=auth;
 const handler=Object.hasOwn(postHandlers,path)?postHandlers[path]:undefined;
 if(!handler)return json({code:'not_found',message:'Not found'},404);
 const body=await bodyRecord(request);
 if(!['icon','purge-preview','purge'].includes(path)&&body.categoryId!==undefined) {
  const tree=await listCategoryTree(db,context);
  matchCategoryId(body.categoryId,tree.categories.find(row=>row.name===body.name));
  body.treeVersion??=tree.treeVersion;
 }
 return handler({db,context,body,auth});
}
function categoryError(error:unknown) {
 if(error instanceof InvalidCategoryIcon)return json({code:'invalid_category_icon'},400);
 if(error instanceof RangeError)return json({code:'invalid_request',message:error.message},400);
 if(isReviewStateConflict(error))return json({code:'category_conflict',message:'Category layout or financial state changed. Refresh categories and retry.'},409);
 if(error instanceof Error&&error.message.startsWith('Category cleanup conflict'))return json({code:'category_conflict',message:'Categories or budgets changed. Refresh categories or preview and retry.'},409);
 throw error;
}
// Later payments or budget changes can make the last merge permanent.
async function usableMerge(db:D1Database,context:FinancialContext,treeVersion:string) {
 const id=await undoableMerge(db,context,treeVersion);
 return id?previewCategoryReversal(db,context,id).then(()=>id,()=>undefined):undefined;
}
async function categoryGet(db:D1Database,context:FinancialContext,url:URL,root:string) {
 if(url.pathname===root+'/resolve')return resolveCategory(db,context,url.searchParams);
 if(url.pathname===root){
  const tree=await listCategoryTree(db,context);
  return json({...categoryResponse(tree),undoMergeId:await usableMerge(db,context,tree.treeVersion)});
 }
 return json({code:'not_found',message:'Not found'},404);
}
export async function handleCategoryApi(request:Request,db:D1Database,context:FinancialContext,route:string|{root:string;sessionKey?:string}):Promise<Response|null> {
 const {root,sessionKey}=typeof route==='string'?{root:route}:route;
 const url=new URL(request.url),path=url.pathname;
 context=immutableFinancialContext(context);
 if(path!==root&&!path.startsWith(`${root}/`))return null;
 try {
  if(request.method==='GET')return await categoryGet(db,context,url,root);
  if(request.method==='POST')return await categoryPost(request,db,iconSession(request,context,sessionKey),path.slice(root.length+1));
  return json({code:'not_found',message:'Not found'},404);
 } catch(error) {
  return categoryError(error);
 }
}
