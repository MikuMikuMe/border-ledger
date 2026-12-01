import {useCallback,useEffect,useRef,useState} from 'react';
import type {LedgerApi} from '../domain/api';
import type {Category,CategorySnapshot} from '../domain/category-tree';

function isCategory(value:unknown):value is Category {
 if(!value||typeof value!=='object')return false;
 const category=value as Category;
 return typeof category.name==='string'&&typeof category.archived==='boolean';
}

export function parseCategorySnapshot(value:unknown):CategorySnapshot {
 if(!value||typeof value!=='object')throw new Error('The category response was incomplete.');
 const source=value as {categories?:unknown;treeVersion?:unknown};
 if(!Array.isArray(source.categories))throw new Error('The category response was incomplete.');
 return {categories:source.categories.filter(isCategory),treeVersion:typeof source.treeVersion==='string'?source.treeVersion:undefined};
}

function applyLatest(sequence:{current:number},request:number,apply:()=>void) {
 if(request===sequence.current)apply();
}

export function useCategorySnapshot(api:LedgerApi,categories?:Category[],providedTreeVersion?:string) {
 const provided=categories!==undefined;
 const [snapshot,setSnapshot]=useState<CategorySnapshot|null>(provided?{categories,treeVersion:providedTreeVersion}:null);
 const [loading,setLoading]=useState(!provided),[error,setError]=useState('');
 const sequence=useRef(0);
 const load=useCallback(async(showLoading=true)=>{
  if(provided)return;
  const request=++sequence.current;
  if(showLoading)setLoading(true);
  setError('');
  try{
   const next=parseCategorySnapshot(await api<CategorySnapshot>('/api/categories'));
   applyLatest(sequence,request,()=>{setSnapshot(next);setError('');});
  }catch(error){
   applyLatest(sequence,request,()=>setError(error instanceof Error?error.message:'Could not load categories.'));
  }finally{
   applyLatest(sequence,request,()=>setLoading(false));
  }
 },[api,provided]);
 useEffect(()=>{
  if(provided){setSnapshot({categories,treeVersion:providedTreeVersion});setLoading(false);}
  else void load();
  return ()=>{sequence.current++;};
 },[categories,load,provided,providedTreeVersion]);
 return {provided,snapshot,loading,error,setError,load};
}
