import {useMemo,useState} from 'react';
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

export function useCategoryPicker(api:LedgerApi,value:string,onChange:(value:string)=>void,onCleanup?:()=>void) {
 const [search,setSearch]=useState(''),[busy,setBusy]=useState(false);
 const {snapshot,error,setError,load}=useCategorySnapshot(api);
 const rows=useMemo(()=>categoryRows(snapshot?.categories??[]),[snapshot]);
 const matches=useMemo(()=>searchRows(rows,search),[rows,search]);
 const selectedRow=rows.find(row=>row.category.name===value);
 const selectedArchived=snapshot?.categories.find(category=>category.name===value)?.archived;
 const createName=search.trim();
 const exists=categoryExists(snapshot,createName);
 const create=async()=>{
  setBusy(true);setError('');
  try{await api('/api/categories',{method:'POST',body:JSON.stringify({name:createName})});onChange(createName);setSearch('');await load(false);}
  catch{setError('Could not create category. Refresh and try again.');}
  finally{setBusy(false);}
 };
 const managerChanged=(from?:string,to?:string)=>{
  void load(false);
  if(!from||!to)return;
  if(from===value)onChange(to);
  onCleanup?.();
 };
 return {snapshot,error,load,search,setSearch,busy,matches,selectedRow,selectedArchived,createName,exists,create,managerChanged};
}
