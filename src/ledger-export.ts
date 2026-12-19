import {useEffect,useRef,useState} from 'react';
import type {LedgerApi} from './domain/api';
import type {Transaction} from './domain/types';
import {serializeTransactionsCsv} from './domain/export';
import {mapApiTransaction} from './workspace-records';

export type ExportFilter=(rows:Transaction[])=>Transaction[];

function parsePage(page:Record<string,unknown>[],ids:Set<string>){
  if(!Array.isArray(page)||page.length>500)throw Error();
  return page.map(raw=>{
    const row=mapApiTransaction(raw);
    if(!row||!Number.isSafeInteger(row.amountMinor))throw Error();
    if(ids.has(row.id))throw Error();
    ids.add(row.id);
    return row;
  });
}

async function readAll(api:LedgerApi,signal:AbortSignal){
  const rows:Transaction[]=[];
  const ids=new Set<string>();
  for(;;){
    signal.throwIfAborted();
    const page=await api<{transactions:Record<string,unknown>[]}>('/api/transactions?offset='+rows.length,{signal});
    rows.push(...parsePage(page.transactions,ids));
    if(page.transactions.length<500)return rows;
  }
}

async function stableRows(api:LedgerApi,signal:AbortSignal){
  const rows=await readAll(api,signal);
  // The offset API has no snapshot token. Reject changes across two complete multi-page reads.
  if(rows.length>=500&&JSON.stringify(rows)!==JSON.stringify(await readAll(api,signal)))throw Error();
  signal.throwIfAborted();
  return rows;
}

function download(rows:Transaction[]){
  const csv=serializeTransactionsCsv(rows);
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  try{
    const link=document.createElement('a');
    link.href=url;
    link.download='border-ledger.csv';
    link.click();
  }finally{URL.revokeObjectURL(url);}
}

export function useLedgerExport(api:LedgerApi,finish:(count:number|null)=>void){
  const active=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>()=>active.current?.abort(),[api]);
  async function save(filter?:ExportFilter){
    if(active.current)return;
    const job=new AbortController();
    active.current=job;
    setBusy(true);
    try{
      const rows=await stableRows(api,job.signal);
      const selected=filter?filter(rows):rows;
      download(selected);
      finish(selected.length);
    }catch{
      if(!job.signal.aborted)finish(null);
    }finally{active.current=null;setBusy(false);}
  }
  return {busy,save,cancel:()=>active.current?.abort()};
}
