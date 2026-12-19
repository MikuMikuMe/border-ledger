import {account,connection} from '../src/dev/detailsFixtures';

export function connectionProbe(complete){
  let active=true;
  return {
    readAccounts:async()=>({accounts:[{...account,institution:connection.institution,
      status:active?'connected':'import_only',lastSyncedAt:connection.lastSyncedAt,
      balanceMinor:'72514',balanceObservedAt:connection.lastSyncedAt,balanceStale:!active}],nextCursor:null,limit:50}),
    readConnections:async()=>active?[connection]:[],
    startDisconnect:async({operationId,connectionId})=>{
      if(!active||connectionId!==connection.connectionId)throw Error('Unknown fixture connection');
      active=false;
      return complete(operationId,'disconnect');
    },
  };
}
