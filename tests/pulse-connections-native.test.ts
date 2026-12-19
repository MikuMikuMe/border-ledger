import {expect,it} from 'vitest';
it('keeps the native probe account after removing only its own connection',async()=>{
  const path='../mobile/qa/connections-pulse.js';
  const {connectionProbe}=await import(path);
  const port=connectionProbe((operationId:string)=>({operationId,status:'completed'}));
  const [connection]=await port.readConnections();
  await expect(port.startDisconnect({connectionId:'other',operationId:'a'})).rejects.toThrow();
  expect(await port.readConnections()).toHaveLength(1);
  await port.startDisconnect({connectionId:connection.connectionId,operationId:'a'});
  expect(await port.readConnections()).toEqual([]);
  expect((await port.readAccounts()).accounts[0]).toMatchObject({name:'Everyday CAD',status:'import_only'});
});
