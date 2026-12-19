import {files,row} from '../src/dev/toolsFixtures';

export function filesProbe({missing},complete){
  let items=[
    {...row,accountId:'everyday',merchant:'Maple Cafe',amountMinor:'-1295',date:'2026-12-14'},
    {...row,rowId:'second',rowIndex:2,accountId:'everyday',merchant:'Page One',category:'Books',currency:'CNY',amountMinor:'-8800',date:'2026-12-13'},
  ];
  let state={...files,rowCount:2,selectedRowCount:2,expiresAt:new Date(Date.now()+(missing?-1:3600000)).toISOString()};
  function finish(operationId,kind){
    if(!state.previewId||missing)throw Error('Unavailable preview');
    items=[];
    state={...state,previewId:null,expiresAt:null,importState:'idle',rowCount:0,selectedRowCount:0,
      importReceiptId:kind==='import_commit'?'sample-27':null};
    return complete(operationId,kind);
  }
  return {
    getSnapshot:async()=>state,
    readImportRows:async({offset,limit})=>({items:items.slice(offset,offset+limit),offset,total:items.length}),
    setRowSelected:async({rowId,selected})=>{
      items=items.map(item=>item.rowId===rowId?{...item,selected}:item);
      state={...state,selectedRowCount:items.filter(item=>item.selected).length};
      return state;
    },
    startCommitImport:async({operationId})=>finish(operationId,'import_commit'),
    startCancelImport:async({operationId})=>finish(operationId,'import_cancel'),
  };
}
