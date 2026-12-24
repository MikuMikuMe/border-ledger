import {drawing} from './helpers/icon-drawing';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {callRoute,routeRequest,seedRouteTenants} from './helpers/tenant-routes';
import {handleCategoryApi} from '../worker/category-http';
import {OWNER_LEDGER} from './helpers/tenants';

const config={provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'gpt-6-luna',credential:'synthetic-key'};
let fixture:ReturnType<typeof createSqliteD1Fixture>;
let tenant:Awaited<ReturnType<typeof seedRouteTenants>>;
const outgoing=vi.fn(async(_url:unknown,_init?:RequestInit)=>Response.json({}));
const root='/api/mobile/v1';
function call(path:string,body?:unknown,user='owner'){
  const env={...tenant.env,AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)};
  const method=path.endsWith('configuration')?'PUT':body?'POST':'GET';
  return callRoute(env,routeRequest(root+path,{token:tenant.tokens.get(user)!},method,body));
}
const pulse=(body:unknown)=>call('/analysis/pulse',body);
const icon=(body:unknown,user?:string)=>call('/categories/icon',body,user);
const category=async()=>(await (await call('/categories')).json()).categories.find((row:any)=>row.name==='Rent');
const image=(result:string)=>({type:'image_generation_call',status:'completed',result});
const message=(text:string,type='output_text')=>({type:'message',role:'assistant',status:'completed',content:[{type,text}]});
const reply=(...output:unknown[])=>Response.json({object:'response',model:config.model,status:'completed',output});
const assets=()=>fixture.db.prepare('SELECT COUNT(*) AS n FROM category_icon_assets').first<number>('n');
let target:{categoryId:string;revision:number};
async function approve(tool='image_generation'){
  const change={kind:'tool',tool,provider:'openai',target,concept:'cottage'};
  const response=await pulse({version:1,operation:'preview',change});
  expect(response.status).toBe(200);
  const {proof,disclosure}=await response.json();
  expect(disclosure).toMatchObject({...change,mayCharge:true,model:config.model,endpoint:'https://api.openai.com/v1/responses'});
  return {version:1,operation:'confirm',consent:true,proof,change};
}
async function generate(){
  const request=await approve();
  outgoing.mockResolvedValueOnce(reply(image(drawing())));
  const response=await pulse(request);
  expect(response.status).toBe(200);
  const {result}=await response.json();
  expect(result).toMatchObject({tool:'image_generation',format:'alpha48',approval:{signature:expect.any(String)}});
  expect(result.draft).toMatch(/^[A-Za-z0-9+/]{3072}$/);
  return {request,custom:{draft:result.draft,approval:result.approval}};
}
beforeEach(async()=>{
  fixture=createSqliteD1Fixture();
  tenant=await seedRouteTenants(fixture.db);
  vi.stubGlobal('fetch',outgoing);outgoing.mockReset();
  expect((await call('/analysis/configuration',config)).status).toBe(200);
  // The saved one-time consent for this provider (the preview also confirms it).
  await fixture.db.prepare("INSERT OR IGNORE INTO pulse_settings(ledger_id,user_id) SELECT DISTINCT ledger_id,user_id FROM ai_credentials").run();
  await fixture.db.prepare("INSERT OR REPLACE INTO pulse_sharing SELECT ledger_id,user_id,provider,revision,1,1 FROM ai_credentials").run();
  expect((await call('/categories',{name:'Rent'})).status).toBe(201);
  target={categoryId:(await category()).categoryId,revision:0};
});
afterEach(()=>{fixture.close();vi.unstubAllGlobals();vi.restoreAllMocks();});
describe('Generated icons happy',()=>{
  it('requires approval once and keeps the draft off disk until chosen',async()=>{
    expect(outgoing).not.toHaveBeenCalled();
    const {request,custom}=await generate();
    expect(await assets()).toBe(0);
    expect((await pulse(request)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledTimes(1);
    const sent=String(outgoing.mock.calls[0][1]?.body);
    expect(sent).toContain('transparent background');
    expect(sent).not.toMatch(/owner|Rent|personal|merchant|receipt|amount|categoryId|revision|synthetic-key/);
    expect((await icon({...target,key:'house',custom})).status).toBe(200);
    expect(await assets()).toBe(1);
    const row=await category();
    expect(row.icon).toMatchObject({choice:'custom',fallbackKey:'house',revision:1});
    expect(JSON.stringify(row)).not.toContain(custom.draft);
    const read={...target,revision:1,readAsset:row.icon.assetId};
    const web=await handleCategoryApi(new Request('https://example.test/api/categories/icon',{method:'POST',body:JSON.stringify(read),
      headers:{'content-type':'application/json'}}),fixture.db,OWNER_LEDGER,'/api/categories');
    expect(await web!.json()).toEqual({draft:custom.draft});
    expect((await icon(read,'second')).status).not.toBe(200);
    expect((await icon({...target,key:'house',custom})).status).toBe(409);
    expect((await icon({...target,key:null,revision:1})).status).toBe(200);
    expect(await assets()).toBe(0);
    expect((await icon(read)).status).not.toBe(200);
    expect((await category()).icon).toMatchObject({choice:'suggested',revision:2});
  });
  it('keeps a finished icon when the provider also lists a call it never finished',async()=>{
    const request=await approve();
    outgoing.mockResolvedValueOnce(reply(image(drawing()),{type:'image_generation_call',status:'generating'},message('')));
    expect((await pulse(request)).status).toBe(200);
  });
  it('limits preset replies to the catalog and does not overwrite a manual choice',async()=>{
    expect((await icon({...target,key:'heart'})).status).toBe(200);target.revision++;
    const request=await approve('icon_suggestion');
    expect(outgoing).not.toHaveBeenCalled();
    outgoing.mockResolvedValueOnce(reply(message('{"key":"house","reason":"A cottage is a home."}')));
    expect(await (await pulse(request)).json()).toMatchObject({result:{key:'house',reason:'A cottage is a home.'}});
    expect(JSON.parse(String(outgoing.mock.calls[0][1]?.body))).not.toHaveProperty('tools');
    expect((await category()).icon.fallbackKey).toBe('heart');
  });
});
describe('Generated icons failure',()=>{
  it('rejects a changed owner target receipt or mask before storage',async()=>{
    const {custom}=await generate();
    const body={...target,key:'house',custom};
    expect((await icon(body,'second')).status).not.toBe(200);
    expect((await icon({...body,custom:{...custom,draft:'A'.repeat(3072)}})).status).not.toBe(200);
    expect((await icon({...body,custom:{...custom,approval:{...custom.approval,signature:'a'.repeat(64)}}})).status).not.toBe(200);
    await fixture.db.prepare("UPDATE ai_credentials SET revision='changed'").run();
    expect((await icon(body)).status).not.toBe(200);
    expect(await assets()).toBe(0);
    expect((await category()).icon).toBeUndefined();
  });
  it.each(['before save','inside batch'])('rejects changed device binding %s',async timing=>{
    const {custom}=await generate();
    const {db}=fixture;
    const revoke=()=>db.prepare("UPDATE owner_session_families SET device_id=NULL WHERE id='owner-family'").run();
    if(timing==='before save')await revoke();
    else{
      const batch=db.batch.bind(db);
      vi.spyOn(db,'batch').mockImplementationOnce(async statements=>{await revoke();return batch(statements);});
    }
    const response=await icon({...target,key:'house',custom});
    expect([400,409]).toContain(response.status);
    expect(await assets()).toBe(0);
    expect((await category()).icon).toBeUndefined();
  });
  it('withholds a draft if permission is revoked while signing',async()=>{
    const request=await approve();
    const sign=crypto.subtle.sign.bind(crypto.subtle);
    outgoing.mockImplementationOnce(async()=>{
      vi.spyOn(crypto.subtle,'sign').mockImplementationOnce(async(...args)=>{
        await fixture.db.prepare("UPDATE owner_session_families SET revoked_at=CURRENT_TIMESTAMP WHERE id='owner-family'").run();
        return sign(...args);
      });
      return reply(image(drawing()));
    });
    const response=await pulse(request);
    expect(outgoing).toHaveBeenCalledOnce();
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty('result');
    expect(await assets()).toBe(0);
  });
  it('rechecks the category before and after provider work',async()=>{
    const stale=await approve();
    await icon({...target,key:'key'});target.revision++;
    expect((await pulse(stale)).status).toBe(409);
    expect(outgoing).not.toHaveBeenCalled();
    const request=await approve();
    outgoing.mockImplementationOnce(async()=>{await icon({...target,key:'heart'});return reply(image(drawing()));});
    expect((await pulse(request)).status).toBe(409);
    expect((await category()).icon.fallbackKey).toBe('heart');
    expect(await assets()).toBe(0);
  });
  it.each(['opaque','dense','clipped','active','oversized','refused','text only','wrong key'])('rejects %s',async kind=>{
    const request=await approve(kind==='wrong key'?'icon_suggestion':'image_generation');
    const bad:Record<string,()=>unknown>={
      'wrong key':()=>message('{"key":"__proto__","reason":"wrong"}'),
      'text only':()=>message('a house'),refused:()=>message('no','refusal'),
      active:()=>image(btoa('<svg onload="bad()"/>')),oversized:()=>image('A'.repeat(6*1024*1024+4)),
    };
    outgoing.mockResolvedValueOnce(reply(bad[kind]?.()??image(drawing(kind))));
    expect(await (await pulse(request)).json()).toMatchObject({code:kind==='refused'?'refused':'invalid_result'});
    expect(outgoing).toHaveBeenCalledTimes(1);
    expect(await assets()).toBe(0);
  });
});
