import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {createD1Fixture,currentMigrationNames} from './helpers/d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import worker from '../worker/index';
import {createOpaqueCredential,hashSecret,OWNER_SCOPES} from '../worker/mobile-auth';

const origin='https://pf.example.com', sessionEncryptionKey='synthetic-pulse-session';
const config={canonicalOrigin:origin,callbackUrl:origin+'/android/auth/callback',environment:'sandbox',accessAuthorizationUrl:origin+'/mobile/authorize',sessionEncryptionKey};
const provider={provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'synthetic-key',sharingConfirmed:true};
const edit={kind:'edit',defaultScreen:'quick_look',expectedRevision:1};
const forget={kind:'forget',itemId:'item',expectedRevision:1};
const text={kind:'text',provider:'openai',from:'2026-10-01',to:'2026-10-31'};
const clients=['web','owner'] as const;
const tokens:Record<string,string>={capture:'synthetic-capture'};
const outgoing=vi.fn(async (_url:unknown,_init?:RequestInit)=>Response.json({choices:[{message:{content:'approved'}}]}));
let fixture:Awaited<ReturnType<typeof createD1Fixture>>;

async function request(client:string,body?:unknown,path='/analysis/pulse',method='POST') {
  const web=client==='web';
  const headers=web?VERIFIED_WEB_HEADERS:{authorization:'Bearer '+tokens[client]};
  const target=origin+(web?'/api':'/api/mobile/v1')+path;
  return worker.fetch(new ClientRequest(target,{method,headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify(body)}),{
    DB:fixture.db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,MOBILE_ENVIRONMENT:'sandbox',MOBILE_SESSION_ENCRYPTION_KEY:sessionEncryptionKey,
    MOBILE_ACCESS_AUTHORIZATION_URL:config.accessAuthorizationUrl,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32),
  } as never);
}
const read={version:1,operation:'read'};
async function reviewed(client:string,change:{kind:string}) {
  const result=await request(client,{version:1,operation:'preview',change});
  expect(result.status).toBe(200);
  const preview=await result.json() as {version:number;proof:{previewHash:string;expiresAt:number;nonce:string};disclosure:unknown};
  expect(preview).toMatchObject({version:1,proof:{previewHash:expect.stringMatching(/^[a-f0-9]{64}$/),expiresAt:expect.any(Number)}});
  expect(JSON.stringify(preview)).not.toContain('synthetic-key');
  const operation=change.kind==='text'?'confirm':change.kind;
  return {version:1,operation,change,proof:preview.proof,consent:true};
}

beforeAll(async()=>{
  fixture=await createD1Fixture(currentMigrationNames);
  const {db}=fixture;
  await provisionWebOwner(db);
  const environmentHash=await hashSecret('sandbox'),expiresAt=new Date(Date.now()+3600000).toISOString();
  await db.batch([
    db.prepare("INSERT INTO users(id) VALUES('other')"),
    db.prepare("INSERT INTO ledgers(id,user_id) VALUES('other','other')"),
    db.prepare("INSERT INTO mobile_devices(id,device_name,platform) VALUES('device','Test','android')"),
    db.prepare(`INSERT INTO capture_credentials(id,device_id,credential_hash,credential_type,scope,generation,issued_at,expires_at,environment_hash)
      VALUES('capture','device',?,'capture','alerts:write',1,CURRENT_TIMESTAMP,?,?)`).bind(await hashSecret(tokens.capture),expiresAt,environmentHash),
  ]);
  for(const id of ['owner','reader','other','swapped']){
    await db.prepare(`INSERT INTO owner_session_families(id,ledger_id,subject_hash,access_generation,refresh_generation,access_expires_at,refresh_expires_at,scope_json,environment_hash,created_at)
      VALUES(?,?,'subject',1,1,?,?,?,?,CURRENT_TIMESTAMP)`).bind(id,id==='other'?'other':'personal',expiresAt,expiresAt,JSON.stringify(id==='reader'?['ledger:read']:OWNER_SCOPES),environmentHash).run();
    tokens[id]=await createOpaqueCredential({kind:'owner-access',familyId:id,generation:1,expiresAt,environmentHash},config);
  }
},30000);
afterAll(async()=>{await fixture?.dispose();});
beforeEach(async()=>{
  const {db}=fixture;
  await db.batch([
    db.prepare("UPDATE owner_session_families SET revoked_at=NULL,device_id=NULL"),
    db.prepare("DELETE FROM ai_credentials"),
    db.prepare("DELETE FROM pulse_settings"),
    db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES('personal','owner'),('other','other')"),
    db.prepare(`INSERT INTO pulse_memory(ledger_id,user_id,item_id,kind,origin,value_json,expires_at)
       SELECT ledger_id,user_id,'item','question','explicit','{}',unixepoch()+3600 FROM pulse_settings`),
  ]);
  outgoing.mockClear();
  vi.stubGlobal('fetch',outgoing);
  expect((await request('web',provider,'/analysis/configuration','PUT')).status).toBe(200);
  // The saved one-time consent for this provider (the preview also confirms it).
  await db.prepare("INSERT OR REPLACE INTO pulse_sharing SELECT ledger_id,user_id,provider,revision,1,1 FROM ai_credentials").run();
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('Pulse authority happy',()=>{
  it.each(clients)('reads edits forgets and sends once via %s',async client=>{
    const settings=await request(client,read);
    expect(settings.status).toBe(200);
    expect(await settings.json()).toMatchObject({version:1,settings:{revision:1,defaultScreen:'chart'}});
    for(const change of [edit,{...forget,expectedRevision:2},text]){
      const approval=await reviewed(client,change);
      expect((await request(client,approval)).status,change.kind).toBe(200);
    }
    expect(await (await request(client,read)).json()).toMatchObject({settings:{revision:3,forgetGeneration:1,defaultScreen:'quick_look'}});
    expect(outgoing).toHaveBeenCalledOnce();
    expect(outgoing.mock.calls[0][0]).toBe(provider.endpoint);
    expect(outgoing.mock.calls[0][1]?.body).not.toMatch(/synthetic-key|transactions|merchantPatterns|tools/);
  });
  it('preserves legacy text and capture boundaries',async()=>{
    expect((await request('capture',undefined,'/status','GET')).status).toBe(200);
    const selection={provider:'openai',from:text.from,to:text.to,mode:'ledger',detail:false};
    const preview=await request('owner',selection,'/analysis/preview');
    expect(preview.status).toBe(200);
    const {configurationRevision}=await preview.json() as {configurationRevision:string};
    expect((await request('owner',{...selection,configurationRevision,confirmed:true,consentMode:'provider'},'/analysis/run')).status).toBe(200);
    expect(outgoing).toHaveBeenCalledOnce();
  });
});

async function unchanged(personalRevision=1){
  const {db}=fixture;
  const settings=await db.prepare("SELECT ledger_id,revision,default_screen FROM pulse_settings ORDER BY ledger_id").all();
  expect(settings.results).toEqual([
    {ledger_id:'other',revision:1,default_screen:'chart'},
    {ledger_id:'personal',revision:personalRevision,default_screen:'chart'},
  ]);
  expect(await db.prepare('SELECT count(*) FROM pulse_memory').first('count(*)')).toBe(2);
  expect(await db.prepare('SELECT count(*) FROM pulse_permissions WHERE consumed_at IS NOT NULL').first('count(*)')).toBe(0);
  expect(outgoing).not.toHaveBeenCalled();
}

describe('Pulse authority failure',()=>{
  it('denies legacy sends to a read only grant',async()=>{

    for(const path of ['run','chat','receipt','ocr/scan','merchants/suggest']){
      expect.soft((await request('reader',{},'/analysis/'+path)).status).toBe(403);
    }
    expect((await request('reader',read)).status).toBe(200);
    await unchanged();
  });
  it.each(clients)('rejects unapproved swapped expired and malformed changes via %s',async client=>{
    for(const change of [edit,forget,text]){
      const approval=await reviewed(client,change);
      for(const other of ['capture','reader','other','swapped']){
        expect([400,401,403,409]).toContain((await request(other,approval)).status);
      }
      expect((await request(client,{...approval,consent:undefined})).status).toBe(400);
      expect((await request(client,{...approval,proof:{...approval.proof,previewHash:'f'.repeat(64)}})).status).toBe(409);
      const date=vi.spyOn(Date,'now').mockReturnValue((approval.proof.expiresAt+1)*1000);
      try {expect((await request(client,approval)).status).toBe(409);} finally {date.mockRestore();}
      expect((await request(client,{...approval,change:{...change,ledgerId:'other'}})).status).toBe(400);
    }
    await unchanged();
  });
  it('rejects unsupported versions tools undo and unknown actions',async()=>{
    for(const client of clients){
      expect((await request(client,{...read,version:2})).status).toBe(400);
      for(const operation of ['tool','undo','__proto__']){
        expect((await request(client,{version:1,operation})).status).toBe(404);
      }
    }
    await unchanged();
  });
  it('rejects revoked mobile sessions before changes',async()=>{
    const approvals=await Promise.all([edit,forget,text].map(change=>reviewed('owner',change)));
    await fixture.db.prepare("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner'").run();
    for(const approval of approvals)expect((await request('owner',approval)).status).toBe(401);
    await unchanged();
  });
  it('rejects a rebound device with the same family token',async()=>{
    const approval=await reviewed('owner',edit);
    await fixture.db.prepare("UPDATE owner_session_families SET device_id='device' WHERE id='owner'").run();
    expect((await request('owner',approval)).status).toBe(409);
    await unchanged();
  });
  it('rejects a forgotten item replaced after preview',async()=>{
    const approval=await reviewed('web',forget);
    await fixture.db.prepare("UPDATE pulse_memory SET revision=2 WHERE user_id='owner'").run();
    expect((await request('web',approval)).status).toBe(409);
    await unchanged();
  });
  it('discards replies after revocation and does not retry an ambiguous send',async()=>{
    const approval=await reviewed('owner',text);
    outgoing.mockImplementationOnce(async()=>{
      await fixture.db.prepare("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner'").run();
      return Response.json({choices:[{message:{content:'stale'}}]});
    });
    const response=await request('owner',approval);
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain('stale');
    const other=await reviewed('web',text);
    outgoing.mockRejectedValueOnce(new Error('disconnected'));
    expect((await request('web',other)).status).toBe(503);
    expect((await request('web',other)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledTimes(2);
  });
  it('rejects concurrent replay after one success per preview',async()=>{
    for(const change of [edit,{...forget,expectedRevision:2},text]){
      const approval=await reviewed('owner',change);
      const results=await Promise.all([request('owner',approval),request('owner',approval)]);
      expect(results.map(result=>result.status).sort(),change.kind).toEqual([200,409]);
    }
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('invalidates previews after key or endpoint replacement despite legacy consent',async()=>{
    const approval=await reviewed('web',text);
    expect((await request('web',{...provider,credential:'new-key'},'/analysis/configuration','PUT')).status).toBe(200);
    expect((await request('web',approval)).status).toBe(409);
    const next=await reviewed('owner',text);
    await fixture.db.prepare("UPDATE ai_credentials SET endpoint='https://invalid.example/'").run();
    // The key replacement also deleted the saved consent, so the confirm refuses the send.
    expect((await request('owner',next)).status).toBe(400);
    await unchanged(3); // Both the key replacement and endpoint edit invalidate approvals.
  });
});
