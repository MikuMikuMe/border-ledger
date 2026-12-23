import {describe,expect,it,vi} from 'vitest';
import type {D1Database,D1Statement} from '../worker/db-types';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {callRoute,routeRequest,seedRouteTenants} from './helpers/tenant-routes';

vi.mock('jose',async original=>({...await original<typeof import('jose')>(),jwtVerify:async()=>({
  payload:{sub:'second-subject',iss:'https://access.example.com',aud:'tenant-route-audience'},
})}));

function afterSummaryRead(db:D1Database,intervene:()=>Promise<void>):D1Database {
  function wrap(statement:D1Statement):D1Statement {
    return {
      bind:(...args)=>wrap(statement.bind(...args)),
      run:()=>statement.run(),first:column=>statement.first(column),
      async all<T>(){const rows=await statement.all<T>();await intervene();return rows;},
    };
  }
  return {prepare:sql=>sql.includes('FROM effective_transactions t JOIN accounts')?wrap(db.prepare(sql)):db.prepare(sql),
    batch:statements=>db.batch(statements)};
}

describe('Pulse authority failure',()=>{
  it.each([
    ['mobile family revocation',"UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='second-family'"],
    ['mobile device swap',"UPDATE owner_session_families SET device_id=NULL WHERE id='second-family'"],
    ['web owner disabled',"UPDATE users SET status='disabled' WHERE id='second'"],
    ['mobile grant removed',"UPDATE owner_session_families SET scope_json='[]' WHERE id='second-family'"],
    ['web provider changed',"UPDATE ai_credentials SET revision='changed' WHERE user_id='second'"],
    ['mobile settings changed',"UPDATE pulse_settings SET revision=2 WHERE ledger_id='second-ledger'"],
  ])('withholds the disclosure after %s',async (scenario,change)=>{
    const {db,close}=createSqliteD1Fixture();
    try {
      const {env,tokens}=await seedRouteTenants(db);
      await db.prepare(`INSERT INTO ai_credentials(ledger_id,user_id,provider,revision,endpoint,model,ciphertext,iv)
        VALUES('second-ledger','second','openai','test','https://api.openai.com/v1/chat/completions','test','sealed','iv')`).run();
      // The saved one-time consent, so the preview reaches the summary read.
      await db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('second-ledger','second') ON CONFLICT DO NOTHING").run();
      await db.prepare("INSERT INTO pulse_sharing VALUES('second-ledger','second','openai','test',1,1)").run();
      let fired=false;
      const DB=afterSummaryRead(db,async()=>{await db.prepare(change).run();fired=true;});
      const web=scenario.startsWith('web');
      const request=routeRequest(web?'/api/analysis/pulse':'/api/mobile/v1/analysis/pulse',
        web?{web:'second-subject'}:{token:tokens.get('second')!},'POST',
        {version:1,operation:'preview',change:{kind:'text',provider:'openai',from:'2026-10-01',to:'2026-10-31'}});
      const response=await callRoute({...env,DB},request);
      expect(fired).toBe(true);
      expect([403,409]).toContain(response.status);
      expect(await response.text()).not.toMatch(/proof|disclosure|prompt|configurationRevision/);
    }finally{close();}
  });
});
