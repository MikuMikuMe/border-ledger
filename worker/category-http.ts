import type {D1Database} from './db-types';
import type {FinancialContext} from './financial-authority';
import {listCategoryTree,createCategory,createCategoryAtVersion,moveCategory,removeCategory,type CategoryTree} from './category-store';
import {archiveCategory,restoreCategory,previewCategoryCleanup,applyCategoryCleanup} from './category-management';
import {isReviewStateConflict} from './review-publication';
import {budgetJson as json} from './budget-http-common';
import {readJsonBody} from './security';

function isRecord(value:unknown):value is Record<string,unknown> { return value!==null && typeof value==='object' && !Array.isArray(value); }
async function bodyRecord(request:Request) {
 const body=await readJsonBody<unknown>(request,4096);
 if(!isRecord(body))throw new RangeError('Invalid request body');
 return body;
}
type PostContext={db:D1Database;context:FinancialContext;body:Record<string,unknown>};
function categoryResponse(tree:CategoryTree) {
 return {treeVersion:tree.treeVersion,categories:tree.categories.map(category=>{
  const item:{name:string;archived:boolean;parent?:string|null;position?:number|null;restorable?:boolean}={name:category.name,archived:category.archived};
  if(category.parent!==null)item.parent=category.parent;
  if(category.position!==null)item.position=category.position;
  if(category.archived)item.restorable=category.restorable;
  return item;
 })};
}
async function cleanupRequest({db,context,body}:PostContext) {
 if(typeof body.from!=='string')throw new RangeError('Invalid cleanup source');
 if(typeof body.to!=='string')throw new RangeError('Invalid cleanup target');
 if(typeof body.version!=='string'||!/^[a-f0-9]{64}$/.test(body.version))throw new RangeError('Invalid cleanup version');
 await applyCategoryCleanup(db,context,{from:body.from,to:body.to,version:body.version});return json({ok:true});
}
const postHandlers:Record<string,(input:PostContext)=>Promise<Response>>={
 '':async({db,context,body})=>{await createCategory(db,context,body.name);return json({ok:true},201);},
 create:async({db,context,body})=>{if(!Object.prototype.hasOwnProperty.call(body,'parent'))throw new RangeError('Invalid category parent');await createCategoryAtVersion(db,context,{name:body.name,parent:body.parent,treeVersion:body.treeVersion});return json({ok:true},201);},
 move:async({db,context,body})=>{if(!Object.prototype.hasOwnProperty.call(body,'parent')||!Object.prototype.hasOwnProperty.call(body,'before'))throw new RangeError('Invalid category move');await moveCategory(db,context,{name:body.name,parent:body.parent,before:body.before,treeVersion:body.treeVersion});return json({ok:true});},
 remove:async({db,context,body})=>{if(typeof body.treeVersion!=='string'||!body.treeVersion)throw new RangeError('Invalid category tree version');await removeCategory(db,context,body.name,body.treeVersion);return json({ok:true});},
 archive:async({db,context,body})=>{await archiveCategory(db,context,body.name,{confirmBranch:body.confirmBranch===true,treeVersion:body.treeVersion});return json({ok:true});},
 restore:async({db,context,body})=>{await restoreCategory(db,context,body.name,body.treeVersion);return json({ok:true});},
 preview:async({db,context,body})=>json(await previewCategoryCleanup(db,context,body.from,body.to)),
 cleanup:cleanupRequest,
};
async function categoryPost(request:Request,db:D1Database,context:FinancialContext,path:string) {
 const handler=postHandlers[path];
 if(!handler)return json({code:'not_found',message:'Not found'},404);
 return handler({db,context,body:await bodyRecord(request)});
}
function categoryError(error:unknown) {
 if(error instanceof RangeError)return json({code:'invalid_request',message:error.message},400);
 if(isReviewStateConflict(error))return json({code:'category_conflict',message:'Category layout or financial state changed. Refresh categories and retry.'},409);
 if(error instanceof Error&&error.message.startsWith('Category cleanup conflict'))return json({code:'category_conflict',message:'Categories or budgets changed. Refresh categories or preview and retry.'},409);
 throw error;
}
export async function handleCategoryApi(request:Request,db:D1Database,context:FinancialContext,root:string):Promise<Response|null> {
 const path=new URL(request.url).pathname;
 if(path!==root&&!path.startsWith(`${root}/`))return null;
 try {
  if(request.method==='GET'&&path===root)return json(categoryResponse(await listCategoryTree(db,context)));
  if(request.method==='POST')return await categoryPost(request,db,context,path.slice(root.length+1));
  return json({code:'not_found',message:'Not found'},404);
 } catch(error) {
  return categoryError(error);
 }
}
