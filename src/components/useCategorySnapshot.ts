import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import type {LedgerApi} from '../domain/api';
import type {Category,CategorySnapshot} from '../domain/category-tree';
import {useRouteRevision} from '../workspace-refresh';

// The private session binds a new API for every owner, ledger or session change.
const cached=new WeakMap<LedgerApi,CategorySnapshot>();
const pending=new WeakMap<LedgerApi,Promise<CategorySnapshot>>();
function readCategories(api:LedgerApi,afterWrite:boolean) {
 const active=pending.get(api);
 if(active&&!afterWrite)return active;
 if(afterWrite)cached.delete(api);
 const request=api<CategorySnapshot>('/api/categories').then(parseCategorySnapshot).then(snapshot=>{
  if(pending.get(api)!==request)throw Error('Categories changed. Refresh and try again.');
  cached.set(api,snapshot);
  return snapshot;
 }).finally(()=>{if(pending.get(api)===request)pending.delete(api);});
 pending.set(api,request);
 return request;
}

function isCategory(value:unknown):value is Category {
 if(!value||typeof value!=='object')return false;
 const category=value as Category;
 return typeof category.name==='string'&&typeof category.archived==='boolean';
}

export function parseCategorySnapshot(value:unknown):CategorySnapshot {
 if(!value||typeof value!=='object')throw new Error('The category response was incomplete.');
 const source=value as {categories?:unknown;treeVersion?:unknown;undoMergeId?:unknown};
 if(!Array.isArray(source.categories))throw new Error('The category response was incomplete.');
 return {categories:source.categories.filter(isCategory),treeVersion:typeof source.treeVersion==='string'?source.treeVersion:undefined,
  ...(typeof source.undoMergeId==='string'&&{undoMergeId:source.undoMergeId})};
}

function applyLatest(sequence:{current:number},request:number,apply:()=>void) {
 if(request===sequence.current)apply();
}

type CategoryRead={api:LedgerApi;snapshot:CategorySnapshot};
function latestSnapshot(api:LedgerApi,result?:CategoryRead){
 return result?.api===api?result.snapshot:cached.get(api)??null;
}

export function useCategorySnapshot(api:LedgerApi,categories?:Category[],treeVersion?:string,undoMergeId?:string) {
 const provided=categories!==undefined;
 const [result,setResult]=useState<CategoryRead>();
 const snapshot=provided?{categories,treeVersion,undoMergeId}:latestSnapshot(api,result);
 const [loading,setLoading]=useState(!provided),[error,setError]=useState('');
 const revision=useRouteRevision(loading);
 const sequence=useRef(0);
 const load=useCallback(async(showLoading=true)=>{
  if(provided)return;
  const request=++sequence.current;
  if(showLoading)setLoading(true);
  setError('');
  try{
   const next=await readCategories(api,!showLoading);
   applyLatest(sequence,request,()=>{setResult({api,snapshot:next});setError('');});
  }catch(error){
   applyLatest(sequence,request,()=>setError(error instanceof Error?error.message:'Could not load categories.'));
  }finally{
   applyLatest(sequence,request,()=>setLoading(false));
  }
 },[api,provided]);
 useLayoutEffect(()=>{
  if(provided)setLoading(false);
  else void load();
  return ()=>{sequence.current++;};
 },[load,provided,revision]);
 return {provided,snapshot,loading,error,setError,load};
}
