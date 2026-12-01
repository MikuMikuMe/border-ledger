import {describe, expect, it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {createD1Fixture,currentMigrationNames} from './helpers/d1';
import {provisionWebOwner} from './helpers/web-identity';
import {handleCategoryApi} from '../worker/category-http';

const owner={userId:'owner',ledgerId:'personal'};
const request=(path:string,method:'GET'|'POST',body?:unknown)=>new Request(`https://example.test/api/categories${path}`,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});

describe('category tree backend',()=>{
 it('applies the tree migration and rejects a stale migrated-D1 create',async()=>{
  const f=await createD1Fixture(currentMigrationNames);try{
   await provisionWebOwner(f.db);
   const initial=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');
   const version=(await initial!.json() as {treeVersion:string}).treeVersion;
   expect((await handleCategoryApi(request('/create','POST',{name:'D1 Food',parent:null,treeVersion:version}),f.db,owner,'/api/categories'))?.status).toBe(201);
   expect((await handleCategoryApi(request('/create','POST',{name:'D1 Other',parent:null,treeVersion:version}),f.db,owner,'/api/categories'))?.status).toBe(409);
   const afterCreate=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string};
   expect((await handleCategoryApi(request('/create','POST',{name:'D1 Child',parent:'D1 Food',treeVersion:afterCreate.treeVersion}),f.db,owner,'/api/categories'))?.status).toBe(201);
   const beforeMove=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string};
   expect((await handleCategoryApi(request('/move','POST',{name:'D1 Child',parent:null,before:null,treeVersion:beforeMove.treeVersion}),f.db,owner,'/api/categories'))?.status).toBe(200);
  }finally{await f.dispose();}
 },30000);

 it('lists inferred names at the alpha root and returns an optimistic tree version',async()=>{
  const f=createSqliteD1Fixture();try{
   await f.db.prepare("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('tree-account','Tree account','Test','CAD','chequing','connected','personal')").run();
   await f.db.prepare("INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES('tree-a','personal','tree-account','2026-10-24','Store',-1,'CAD','zeta','expense','confirmed','manual','tree-a'),('tree-b','personal','tree-account','2026-10-24','Store',-1,'CAD','Alpha','expense','confirmed','manual','tree-b')").run();
   const response=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');
   expect(await response?.json()).toMatchObject({categories:[{name:'Alpha',archived:false},{name:'zeta',archived:false}],treeVersion:expect.any(String)});
  }finally{f.close();}
 });

 it('creates and moves a child with a current tree version',async()=>{
  const f=createSqliteD1Fixture();try{
   const first=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');const version=(await first!.json() as {treeVersion:string}).treeVersion;
   expect((await handleCategoryApi(request('/create','POST',{name:'Food',parent:null,treeVersion:version}),f.db,owner,'/api/categories'))?.status).toBe(201);
   const current=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');const next=await current!.json() as {categories:{name:string}[];treeVersion:string};
   expect((await handleCategoryApi(request('/create','POST',{name:'Restaurants',parent:'Food',treeVersion:next.treeVersion}),f.db,owner,'/api/categories'))?.status).toBe(201);
   const moved=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');const movedData=await moved!.json() as {categories:{name:string;parent?:string|null}[]};
   expect(movedData.categories.find(category=>category.name==='Restaurants')).toMatchObject({parent:'Food'});
  }finally{f.close();}
 });

 it('archives a branch and restores only descendants removed by that branch',async()=>{
  const f=createSqliteD1Fixture();try{
   let response=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');let version=(await response!.json() as {treeVersion:string}).treeVersion;
   for(const [name,parent] of [['Parent',null],['Child','Parent'],['Independent','Child']] as const){
    response=await handleCategoryApi(request('/create','POST',{name,parent,treeVersion:version}),f.db,owner,'/api/categories');expect(response!.status).toBe(201);
    version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   }
   response=await handleCategoryApi(request('/remove','POST',{name:'Child',treeVersion:version}),f.db,owner,'/api/categories');expect(response!.status).toBe(200);
   version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   response=await handleCategoryApi(request('/restore','POST',{name:'Child',treeVersion:version}),f.db,owner,'/api/categories');expect(response!.status).toBe(200);
   const restored=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {categories:{name:string;archived:boolean;parent?:string|null}[]};
   expect(restored.categories.find(category=>category.name==='Child')).toMatchObject({archived:false,parent:'Parent'});
   expect(restored.categories.find(category=>category.name==='Independent')).toMatchObject({archived:false,parent:'Child'});
  }finally{f.close();}
 });

 it('keeps independently removed descendants unavailable while their parent is archived',async()=>{
  const f=createSqliteD1Fixture();try{
   let response=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');let version=(await response!.json() as {treeVersion:string}).treeVersion;
   for(const [name,parent] of [['Parent',null],['Child','Parent'],['Independent','Child']] as const){
    response=await handleCategoryApi(request('/create','POST',{name,parent,treeVersion:version}),f.db,owner,'/api/categories');version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   }
   response=await handleCategoryApi(request('/remove','POST',{name:'Independent',treeVersion:version}),f.db,owner,'/api/categories');expect(response!.status).toBe(200);
   version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   response=await handleCategoryApi(request('/remove','POST',{name:'Parent',treeVersion:version}),f.db,owner,'/api/categories');expect(response!.status).toBe(200);
   const removed=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {categories:{name:string;archived:boolean;restorable?:boolean}[]};
   expect(removed.categories.find(category=>category.name==='Independent')).toMatchObject({archived:true,restorable:false});
   version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   expect((await handleCategoryApi(request('/restore','POST',{name:'Independent',treeVersion:version}),f.db,owner,'/api/categories'))?.status).toBe(400);
   expect((await handleCategoryApi(request('/restore','POST',{name:'Parent',treeVersion:version}),f.db,owner,'/api/categories'))?.status).toBe(200);
   const restored=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {categories:{name:string;archived:boolean;restorable?:boolean}[]};
   expect(restored.categories.find(category=>category.name==='Independent')).toMatchObject({archived:true,restorable:true});
  }finally{f.close();}
 });

 it('requires explicit confirmation for legacy branch archive',async()=>{
  const f=createSqliteD1Fixture();try{
   let response=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');let version=(await response!.json() as {treeVersion:string}).treeVersion;
   response=await handleCategoryApi(request('/create','POST',{name:'Parent',parent:null,treeVersion:version}),f.db,owner,'/api/categories');version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   response=await handleCategoryApi(request('/create','POST',{name:'Child',parent:'Parent',treeVersion:version}),f.db,owner,'/api/categories');
   expect((await handleCategoryApi(request('/archive','POST',{name:'Parent'}),f.db,owner,'/api/categories'))?.status).toBe(400);
   const current=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   expect((await handleCategoryApi(request('/archive','POST',{name:'Parent',confirmBranch:true,treeVersion:current}),f.db,owner,'/api/categories'))?.status).toBe(200);
  }finally{f.close();}
 });

 it('keeps destination placement and appends source children during a merge',async()=>{
  const f=createSqliteD1Fixture();try{
   let response=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');let version=(await response!.json() as {treeVersion:string}).treeVersion;
   for(const [name,parent] of [['Source',null],['Source child','Source'],['Destination',null],['Destination child','Destination']] as const){
    response=await handleCategoryApi(request('/create','POST',{name,parent,treeVersion:version}),f.db,owner,'/api/categories');version=(await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string}).treeVersion;
   }
   expect((await handleCategoryApi(request('/preview','POST',{from:'Source',to:'Source child'}),f.db,owner,'/api/categories'))?.status).toBe(400);
   const preview=await handleCategoryApi(request('/preview','POST',{from:'Source',to:'Destination'}),f.db,owner,'/api/categories');expect(preview!.status).toBe(200);
   const data=await preview!.json() as {from:string;to:string;version:string};
   expect((await handleCategoryApi(request('/cleanup','POST',data),f.db,owner,'/api/categories'))?.status).toBe(200);
   const result=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {categories:{name:string;parent?:string|null;archived:boolean}[]};
   expect(result.categories.find(category=>category.name==='Source child')).toMatchObject({parent:'Destination',archived:false});
   expect(result.categories.find(category=>category.name==='Destination child')).toMatchObject({parent:'Destination',archived:false});
  }finally{f.close();}
 });

 it('returns actionable stale and invalid mutation responses',async()=>{
  const f=createSqliteD1Fixture();try{
   const current=await (await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories'))!.json() as {treeVersion:string};
   expect((await handleCategoryApi(request('/create','POST',{name:'Food',parent:null,treeVersion:'stale'}),f.db,owner,'/api/categories'))?.status).toBe(409);
   expect((await handleCategoryApi(request('/move','POST',{name:'Food',parent:'Missing',before:null,treeVersion:current.treeVersion}),f.db,owner,'/api/categories'))?.status).toBe(400);
  }finally{f.close();}
 });

 it('restores a category archived before the hierarchy migration',async()=>{
  const f=createSqliteD1Fixture();
  try{
   await f.db.prepare("INSERT INTO categories(ledger_id,name,name_key,archived) VALUES('personal','Old category','old category',1)").run();
   const restored=await handleCategoryApi(request('/restore','POST',{name:'Old category',treeVersion:'0'}),f.db,owner,'/api/categories');
   expect(restored?.status).toBe(200);
   const read=await handleCategoryApi(request('','GET'),f.db,owner,'/api/categories');
   expect(await read?.json()).toMatchObject({categories:[{name:'Old category',archived:false}]});
  }finally{f.close();}
 });

 it('keeps the original alphabetical slot after a rename and after removal and restoration',async()=>{
  const f=createSqliteD1Fixture();
  try{
   const call=(path:string,body?:unknown)=>handleCategoryApi(request(path,body?'POST':'GET',body),f.db,owner,'/api/categories');
   const snapshot=async()=>await (await call(''))!.json() as {treeVersion:string;categories:{name:string;archived:boolean}[]};
   const names=async()=>(await snapshot()).categories.filter(category=>!category.archived).map(category=>category.name);
   for(const name of ['Apples','Berries','Cherries'])expect((await call('',{name}))?.status).toBe(201);
   expect((await call('/remove',{name:'Berries',treeVersion:(await snapshot()).treeVersion}))?.status).toBe(200);
   expect((await call('/restore',{name:'Berries',treeVersion:(await snapshot()).treeVersion}))?.status).toBe(200);
   expect(await names()).toEqual(['Apples','Berries','Cherries']);
   const preview=await call('/preview',{from:'Apples',to:'Zucchini'});
   expect((await call('/cleanup',await preview!.json()))?.status).toBe(200);
   expect(await names()).toEqual(['Zucchini','Berries','Cherries']);
  }finally{f.close();}
 });

 it('compares new category names with trimmed legacy labels',async()=>{
  const f=createSqliteD1Fixture();
  try{
   await f.db.prepare("INSERT INTO categories(ledger_id,name,name_key) VALUES('personal',' Groceries ',' groceries ')").run();
   const response=await handleCategoryApi(request('','POST',{name:'GROCERIES'}),f.db,owner,'/api/categories');
   expect(response?.status).toBe(400);
  }finally{f.close();}
 });
});
