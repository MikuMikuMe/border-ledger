import {useEffect,useRef,useState} from 'react';
import type {HomeNavigation} from '../../shared/pulse-navigation';
import {parseStatementCsv} from '../domain/imports';
import type {Account} from '../domain/types';

type Destination=Pick<Account,'id'|'currency'>;
type Owner=HomeNavigation['identity'];
export type StatementPreview=ReturnType<typeof parseStatementCsv>&{
  destination:Destination; filename:string; fileSha256:string; operationId:string; expires:number;
};

async function digest(bytes:ArrayBuffer) {
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('');
}

async function readStatement(file:File,account:Destination,owner:NonNullable<Owner>) {
  const bytes=await file.arrayBuffer();
  const fileSha256=await digest(bytes);
  const filename=file.name||'statement.csv';
  const parsed=parseStatementCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes),
    {accountId:account.id,source:'statement',defaultCurrency:account.currency,fileSha256});
  const destination={id:account.id,currency:account.currency};
  // Reselecting the same bytes after a lost response recovers the exact operation without storing the file.
  const binding=[1,owner.userId,owner.ledgerId,destination,filename,fileSha256,parsed.transactions];
  const operationId=parsed.errors.length||parsed.transactions.length>500?'':await digest(new TextEncoder().encode(JSON.stringify(binding)).buffer);
  return {...parsed,filename,fileSha256,operationId,destination,expires:Date.now()+86400000};
}

type Failure='expired'|'unavailable'|'stale'|'oversized'|null;

export function useStatementDraft(accounts:Destination[],owner:Owner){
  const [selected,setSelected]=useState('');
  const [draft,setDraft]=useState<StatementPreview|null>(null);
  const [phase,setPhase]=useState<'reading'|'saving'|null>(null);
  const [failure,setFailure]=useState<Failure>(null);
  const operation=useRef<AbortController|null>(null);
  const account=selected?accounts.find(item=>item.id===selected):accounts[0];
  const stale=draft&&(draft.destination.id!==account?.id||draft.destination.currency!==account.currency);
  const preview=stale?null:draft;
  function clear(reason:Failure=null){
    operation.current?.abort();
    operation.current=null;
    setPhase(null);
    setDraft(null);
    setFailure(reason);
  }
  useEffect(()=>()=>operation.current?.abort(),[]);
  useEffect(()=>{
    if(!draft||phase==='saving')return;
    if(stale){clear('stale');return;}
    const timer=setTimeout(()=>clear('expired'),Math.max(0,draft.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[draft,phase,stale]);
  async function loadFile(file:File){
    if(!account||!owner)return;
    if(operation.current)return;
    clear();
    setSelected(account.id);
    if(file.size>10*1024*1024){setFailure('oversized');return;}
    const read=new AbortController();
    operation.current=read;
    setPhase('reading');
    try{
      const result=await readStatement(file,account,owner);
      if(!read.signal.aborted)setDraft(result);
    }catch{
      if(!read.signal.aborted)setFailure('unavailable');
    }finally{
      if(!read.signal.aborted){operation.current=null;setPhase(null);}
    }
  }
  async function commit(send:(preview:StatementPreview)=>Promise<boolean>){
    if(!preview?.operationId||!preview.transactions.length)return;
    if(operation.current)return;
    if(preview.expires<=Date.now()){clear('expired');return;}
    operation.current=new AbortController();
    setPhase('saving');
    try{if(await send(preview))setDraft(null);}
    finally{operation.current=null;setPhase(null);}
  }
  return {account,preview,phase,failure,loadFile,commit,clear,select:(id:string)=>{clear();setSelected(id);}};
}
