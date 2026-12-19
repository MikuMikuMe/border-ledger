import {useEffect,useMemo,useRef,useState} from 'react';
import type {LedgerApi} from '../domain/api';
import {categoryRows} from '../domain/category-tree';
import type {CategoryRow,CategorySnapshot} from '../domain/category-tree';
import {useCategorySnapshot} from './useCategorySnapshot';

function categoryExists(snapshot:CategorySnapshot|null,name:string) {
 const key=name.toLocaleLowerCase('und');
 return snapshot?.categories.some(category=>category.name.trim().toLocaleLowerCase('und')===key)??false;
}

function searchRows(rows:CategoryRow[],search:string) {
 const query=search.trim().toLocaleLowerCase();
 if(!query)return rows;
 return rows.filter(row=>row.path.join(' / ').toLocaleLowerCase().includes(query));
}

function useQuickCreate(api:LedgerApi,name:string,onChange:(name:string)=>void,source:ReturnType<typeof useCategorySnapshot>){
 const [busy,setBusy]=useState(false);
 const {load,setError,snapshot}=source;
 const exists=categoryExists(snapshot,name);
 const pending=useRef(false),active=useRef(false);
 useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
 const create=async()=>{
  if(pending.current)return;
  if(!name||exists)return;
  pending.current=true;
  setBusy(true);setError('');
  try{
   await api('/api/categories',{method:'POST',body:JSON.stringify({name})});
   if(!active.current)return;
   onChange(name);await load(false);return true;
  }
  catch{if(!active.current)return;await load(false);setError('Could not create category. Refresh and try again.');}
  finally{pending.current=false;setBusy(false);}
 };
 return {busy,create,exists};
}

export function useCategoryPicker(api:LedgerApi,value:string,onChange:(value:string)=>void,onCleanup?:()=>void) {
 const [search,setSearch]=useState('');
 const source=useCategorySnapshot(api);
 const {snapshot,error,setError,load}=source;
 const rows=useMemo(()=>categoryRows(snapshot?.categories??[]),[snapshot]);
 const matches=useMemo(()=>searchRows(rows,search),[rows,search]);
 const selectedRow=rows.find(row=>row.category.name===value);
 const selectedArchived=snapshot?.categories.find(category=>category.name===value)?.archived;
 const createName=search.trim();
 const choose=(name:string)=>{setError('');setSearch('');onChange(name);};
 const {busy,create,exists}=useQuickCreate(api,createName,choose,source);
 const managerChanged=(from?:string,to?:string)=>{
  if(from&&to){
   if(from===value)onChange(to);
   onCleanup?.();
  }
  return load(false);
 };
 return {snapshot,error,load,search,setSearch,busy,matches,selectedRow,selectedArchived,createName,exists,create,choose,managerChanged};
}
