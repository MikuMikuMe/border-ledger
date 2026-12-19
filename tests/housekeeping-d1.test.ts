import {expect,it} from 'vitest';
import {createD1Fixture,currentMigrationNames} from './helpers/d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import worker from '../worker/index';
import {createOpaqueCredential,hashSecret,OWNER_SCOPES} from '../worker/mobile-auth';
import {readAiLedgerSummary} from '../worker/ai-summary';
import type {HousekeepingProposal,ReviewHistory} from '../shared/housekeeping';

const origin='https://pf.example.com',sessionEncryptionKey='synthetic-housekeeping';
const config={canonicalOrigin:origin,callbackUrl:origin+'/android/auth/callback',environment:'sandbox',
  accessAuthorizationUrl:origin+'/mobile/authorize',sessionEncryptionKey};
const base={version:1,operation:'housekeeping'};

it('rechecks owner scope in D1 and reverses web approval from a new native session',async()=>{
  const {db,dispose}=await createD1Fixture(currentMigrationNames);
  try {
    await provisionWebOwner(db);
    const environmentHash=await hashSecret('sandbox'),expiresAt=new Date(Date.now()+3600000).toISOString();
    await db.batch([
      db.prepare("INSERT INTO users(id) VALUES('second')"),
      db.prepare("INSERT INTO ledgers(id,user_id) VALUES('second','second')"),
      db.prepare("INSERT INTO accounts(id,name,institution,kind,status,currency,ledger_id) VALUES('card','Cash','Bank','chequing','connected','CAD','personal')"),
      db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES
        ('a','card','2026-10-05','Metro',-3000,'CAD','Groceries','expense','confirmed','statement','a','personal'),
        ('b','card','2026-10-06','Metro Inc',-5000,'CAD','Groceries','expense','confirmed','statement','b','personal')`),
    ]);
    const tokens=new Map<string,string>();
    for(const familyId of ['owner','reader','second']){
      const scopes=familyId==='reader'?['ledger:read']:OWNER_SCOPES;
      await db.prepare(`INSERT INTO owner_session_families(id,ledger_id,subject_hash,access_generation,refresh_generation,access_expires_at,refresh_expires_at,scope_json,environment_hash,created_at)
        VALUES(?,?,'subject',1,1,?,?,?,?,CURRENT_TIMESTAMP)`).bind(familyId,familyId==='second'?'second':'personal',expiresAt,expiresAt,JSON.stringify(scopes),environmentHash).run();
      tokens.set(familyId,await createOpaqueCredential({kind:'owner-access',familyId,generation:1,expiresAt,environmentHash},config));
    }
    async function send(client:string,body:object){
      const web=client==='web';
      const headers=web?VERIFIED_WEB_HEADERS:{authorization:'Bearer '+tokens.get(client)};
      const target=origin+(web?'/api':'/api/mobile/v1')+'/analysis/pulse';
      return worker.fetch(new ClientRequest(target,{method:'POST',headers:{...headers,origin,'content-type':'application/json'},
        body:JSON.stringify({...base,...body})}),{DB:db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,MOBILE_ENVIRONMENT:'sandbox',
        MOBILE_SESSION_ENCRYPTION_KEY:sessionEncryptionKey,MOBILE_ACCESS_AUTHORIZATION_URL:config.accessAuthorizationUrl} as never);
    }
    async function approved(client:string,choice:object){
      const response=await send(client,{action:'preview',choice});
      expect(response.status).toBe(200);
      const {proof}=await response.json() as {proof:unknown};
      return {action:'apply',consent:true,proof,choice};
    }
    const list=await send('web',{action:'list'});
    expect(list.status).toBe(200);
    const {proposals}=await list.json() as {proposals:HousekeepingProposal[]};
    const change=await approved('web',{decision:'selected',proposalId:proposals[0].id});
    expect((await send('owner',change)).status).toBe(409);
    expect((await send('reader',{action:'list'})).status).toBe(403);
    expect((await send('web',change)).status).toBe(200);
    const summary=()=>readAiLedgerSummary(db,{userId:'owner',ledgerId:'personal'},{detail:false,from:'2026-10-01',to:'2026-10-31',includeMerchants:true});
    expect((await summary()).merchants?.[0].topSpending).toEqual([{merchant:'Metro',amountMinor:8000,payments:2}]);
    expect(await (await send('second',{action:'history'})).json()).toMatchObject({history:[]});
    const {history}=await (await send('owner',{action:'history'})).json() as {history:ReviewHistory[]};
    const choice={decision:'undo',operationId:history[0].operationId};
    expect((await send('second',{action:'preview',choice})).status).toBe(409);
    const undo=await approved('owner',choice);
    expect((await send('owner',undo)).status).toBe(200);
    expect((await send('owner',undo)).status).toBe(200);
    expect((await summary()).merchants?.[0].topSpending).toHaveLength(2);
    await db.prepare("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner'").run();
    expect((await send('owner',undo)).status).toBe(401);
  } finally {await dispose();}
},30000);
