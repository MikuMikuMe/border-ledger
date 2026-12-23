import {afterEach,beforeEach,expect,vi} from 'vitest';
import {createSqliteD1Fixture} from './sqlite-d1';
import {provisionWebOwner,VERIFIED_WEB_ENV} from './web-identity';
import {callRoute,routeRequest,seedRouteTenants} from './tenant-routes';
import {webPulsePreferences} from '../../src/pulse-preferences';
import {mobilePulsePreferences} from '../../mobile/src/features/pulse/preferences';

export const read={version:1,operation:'read'};
export const base={kind:'edit',expectedRevision:1,expectedGeneration:0};
export const weekly={type:'summary',frequency:'weekly'} as const;
export const remember={...base,remember:{value:weekly,origin:'explicit',expiresAt:Math.floor(Date.now()/1000)+3600}} as const;
export const provider={provider:'openai',configurationRevision:'a4d965bc-d839-4ddb-8cad-095bba5bd366'} as const;
export const sharing={...provider,merchantSummary:true,transactionDetails:false};

export function usePulseFixture(){
  let fixture:ReturnType<typeof createSqliteD1Fixture>;
  let tenants:Awaited<ReturnType<typeof seedRouteTenants>>;

  beforeEach(async()=>{
    fixture=createSqliteD1Fixture();
    tenants=await seedRouteTenants(fixture.db);
    await provisionWebOwner(fixture.db);
  });
  afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();fixture.close();});

  async function request(client:string,body:unknown,memory='2'){
    const web=client==='web';
    const identity=web?{web:'fixture-verified-owner'}:{token:tenants.tokens.get(client)??client};
    const env={...tenants.env,...VERIFIED_WEB_ENV,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)};
    const call=routeRequest((web?'/api':'/api/mobile/v1')+'/analysis/pulse',identity,'POST',body);
    if(memory)call.headers.set('X-Pulse-Memory',memory);
    return callRoute(env,call);
  }

  async function install(){
    await fixture.db.prepare(`INSERT INTO ai_credentials(ledger_id,user_id,provider,revision,endpoint,model,ciphertext,iv)
      VALUES('personal','owner','openai',?,'https://api.openai.com/v1/chat/completions','test','sealed','iv')`)
      .bind(provider.configurationRevision).run();
  }

  function clients(){
    let connected=true,owner='owner';
    const web=webPulsePreferences(async(path,init)=>{
      expect([path,init.method]).toEqual(['/api/analysis/pulse','POST']);
      const response=await request('web',JSON.parse(String(init.body)));
      if(!response.ok) throw new Error('web '+response.status);
      return response.json();
    });
    const android=mobilePulsePreferences({async executePulse(body){
      if(!connected) throw new Error('offline');
      const response=await request(owner,JSON.parse(body));
      if(!response.ok) throw new Error('mobile '+response.status);
      return response.text();
    }});
    return {web,android,connect(value:boolean){connected=value;},switchOwner(){owner='second';}};
  }
  return {clients,request,install,get db(){return fixture.db;},get env(){return tenants.env;}};
}
