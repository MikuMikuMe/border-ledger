import {afterEach,describe,expect,it} from 'vitest';
import {VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS,provisionWebOwner} from './helpers/web-identity';
import {createD1Fixture,currentMigrationNames} from './helpers/d1';
import worker from '../worker/index';

const fixtures:Array<{dispose():Promise<void>}>=[];
afterEach(async()=>{while(fixtures.length) await fixtures.pop()!.dispose();});

describe('AI experience API',()=>{
  it('persists analysis display choices and ledger-scoped merchant aliases',async()=>{
    const f=await createD1Fixture(currentMigrationNames);fixtures.push(f);await provisionWebOwner(f.db);
    const env={DB:f.db,...VERIFIED_WEB_ENV,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32),LEDGER_APP_ORIGIN:'https://pf.example.com',ASSETS:{fetch:async()=>new Response('missing',{status:404})}};
    const root='https://pf.example.com/api/analysis',headers={...VERIFIED_WEB_HEADERS,origin:'https://pf.example.com','content-type':'application/json'};
    const initial=await worker.fetch(new Request(root,{headers:VERIFIED_WEB_HEADERS}),env as never);
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({preferences:{merchantSummary:false,transactionDetails:false,revision:1}});
    const preferences=await worker.fetch(new Request(root+'/preferences',{method:'PUT',headers,body:JSON.stringify({merchantSummary:true,transactionDetails:true,expectedRevision:1})}),env as never);
    expect(preferences.status).toBe(200);
    expect(await preferences.json()).toMatchObject({merchantSummary:true,transactionDetails:true,revision:2});
    const saveAlias=await worker.fetch(new Request(root+'/merchants',{method:'PUT',headers,body:JSON.stringify({alias:'Metro Inc',canonical:'Metro',source:'user'})}),env as never);
    expect(saveAlias.status).toBe(200);
    expect(await saveAlias.json()).toEqual({aliases:[{alias:'Metro Inc',canonical:'Metro',source:'user'}]});
    const removeAlias=await worker.fetch(new Request(root+'/merchants',{method:'PUT',headers,body:JSON.stringify({alias:'Metro Inc',canonical:'Metro',remove:true})}),env as never);
    expect(removeAlias.status).toBe(200);
    expect(await removeAlias.json()).toEqual({aliases:[]});
  },30000);
});
