import {useEffect,useMemo,useRef,useState} from 'react';
import type {LedgerApi} from '../domain/api';
import {categoryRows} from '../domain/category-tree';
import type {CategoryRow} from '../domain/category-tree';
import {useCategorySnapshot} from './useCategorySnapshot';

// Worst-case picker cost is rendering, not searching: filtering is O(n) and
// cheap, but rendering a <select> option, a listbox button with an icon tile,
// and (in the draft) an icon lookup for every row blocks input. Bound what
// is rendered; search still runs over every row.
export const MAX_RENDERED_CATEGORIES = 50;

export function boundedRows<T>(rows: readonly T[], keep?: (row: T) => boolean): T[] {
 if (rows.length <= MAX_RENDERED_CATEGORIES) return [...rows];
 const bound = rows.slice(0, MAX_RENDERED_CATEGORIES);
 const extra = keep ? rows.find(row => keep(row) && !bound.includes(row)) : undefined;
 // Swap the kept row into the last slot so the rendered count stays at the cap.
 if (extra) bound[MAX_RENDERED_CATEGORIES - 1] = extra;
 return bound;
}

function searchRows(rows:CategoryRow[],search:string) {
 const query=search.trim().toLocaleLowerCase();
 if(!query)return rows;
 return rows.filter(row=>row.path.join(' / ').toLocaleLowerCase().includes(query));
}

function useQuickCreate(api:LedgerApi,name:string,onChange:(name:string)=>void,source:ReturnType<typeof useCategorySnapshot>){
 const [busy,setBusy]=useState(false);
 const {load,setError,snapshot}=source;
 const names=useMemo(()=>new Set(snapshot?.categories.map(category=>category.name.trim().toLocaleLowerCase('und'))),[snapshot]);
 const exists=Boolean(name)&&names.has(name.toLocaleLowerCase('und'));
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
 const {snapshot,loading,error,setError,load}=source;
 const rows=useMemo(()=>categoryRows(snapshot?.categories??[]),[snapshot]);
 const matches=useMemo(()=>searchRows(rows,search),[rows,search]);
 const selectedRow=rows.find(row=>row.category.name===value);
 const selectedArchived=snapshot?.categories.find(category=>category.name===value)?.archived;
 const createName=search.trim();
 const choose=(name:string)=>{setSearch('');accept(name);};
 // Keeps the search, so the open list does not change under the pointer.
 function accept(name:string){setError('');onChange(name);}
 const {busy,create,exists}=useQuickCreate(api,createName,choose,source);
 const managerChanged=(from?:string,to?:string)=>{
  if(from&&to){
   if(from===value)onChange(to);
   onCleanup?.();
  }
  return load(false);
 };
 return {snapshot,loading,error,load,search,setSearch,busy,matches,selectedRow,selectedArchived,createName,exists,create,choose,accept,managerChanged};
}
