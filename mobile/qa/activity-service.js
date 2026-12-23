import {parseMoneyMinor} from '../../src/domain/currencies';

export function activityService(seed,complete){
  const listeners=new Set();
  const rows=seed.transactions, deleted=new Map(), originals=new Map(rows.map(row=>[row.id,row]));
  function missing(){throw Error('Transaction unavailable');}
  function revised(row,body){
    if(row.editRevision!==body.expectedRevision)throw Error('Stale revision');
    return {...row,editRevision:row.editRevision+1};
  }
  function saved(row,draft){
    const minor=parseMoneyMinor(draft.amount,draft.currency);
    const credit=['income','refund'].includes(draft.kind)||draft.kind==='transfer'&&draft.direction==='in';
    return {...row,merchant:draft.merchant,currency:draft.currency,occurredAt:draft.date+'T16:00:00Z',accountId:draft.accountId,
      category:draft.category,kind:draft.kind,signedMinorUnits:String(credit?-minor:minor),sourceAmountMinor:String(credit?minor:-minor),note:draft.note};
  }
  function change(index,action,draft,key){
    if(index===-1)missing();
    const row=revised(rows[index],draft);
    if(action==='delete'){
      deleted.set(key,{row,index,deletedAt:new Date().toISOString()});rows.splice(index,1);
    }else if(action==='edit'&&draft.expectedAnnotationRevision===row.revision){
      rows[index]=saved({...row,revision:row.revision+1},draft);
    }else throw Error('Unsupported probe operation');
  }
  return {
    onChanged(listener){
      listeners.add(listener);
      return {remove:()=>listeners.delete(listener)};
    },
    async readTransactionOriginal(id){
      const row=originals.get(id);
      if(!row||deleted.has(id))missing();
      const {merchant,currency,kind,accountId}=row;
      return {merchant,currency,kind,accountId,date:row.occurredAt.slice(0,10),amountMinor:row.sourceAmountMinor};
    },
    async readDeletedTransactions(){
      return JSON.stringify({items:[...deleted.values()].map(({row,deletedAt})=>({
        id:row.id,merchant:row.merchant,date:row.occurredAt.slice(0,10),currency:row.currency,amountMinor:Number(row.sourceAmountMinor),
        accountName:row.accountLabel,revision:row.editRevision,deletedAt,
      }))});
    },
    async startManualWrite(id,action,body){
      const draft=JSON.parse(body),key=draft.transactionId;
      const index=rows.findIndex(item=>item.id===key);
      if(action==='create'){
        const row=saved({...rows[0],id,editRevision:0,revision:0},draft);
        originals.set(id,row);rows.unshift(row);
      }else if(action==='restore'){
        const item=deleted.get(key);
        if(!item)missing();
        rows.splice(item.index,0,revised(item.row,draft));deleted.delete(key);
      }else{
        change(index,action,draft,key);
      }
      for(const listener of listeners)listener();
      return {...complete(id,'manual_'+action),resultId:action==='create'?id:null};
    },
  };
}
