import {describe,expect,it,vi} from 'vitest';
import {base,read,remember,sharing,usePulseFixture,weekly} from './helpers/pulse-preferences';

const fixture=usePulseFixture();
const {request,install}=fixture;
const preview=(change:unknown)=>({version:1,operation:'preview',change});

describe('Pulse preferences happy',()=>{
  it('opens the correct owner and ledger with no external or reminder grants',async()=>{
    const response=await request('owner',read);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({settings:{userId:'owner',ledgerId:'personal',
      defaultScreen:'chart',revision:1,forgetGeneration:0,learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}});
  });
  it('previews an explicit typed preference without storing it',async()=>{
    const response=await request('web',preview(remember));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({disclosure:remember});
    expect(await fixture.db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:0});
  });
});

describe('Pulse preferences failure',()=>{
  it('refuses to preview a stale deletion generation even at the current revision',async()=>{
    const response=await request('owner',preview({...remember,expectedGeneration:1}));
    expect(response.status).toBe(409);
  });
});

async function approved(client:string,change:{kind:string;[key:string]:unknown}){
  const review=await request(client,preview(change));
  expect(review.status).toBe(200);
  const {proof}=await review.json();
  return {version:1,operation:change.kind,change,proof,consent:true};
}

describe('Pulse preferences failure',()=>{
  it('never transfers sharing to a new credential or another owner',async()=>{
    await install();
    const replaced=await approved('web',{...base,sharing});
    await fixture.db.prepare("UPDATE ai_credentials SET ciphertext='changed'").run();
    expect((await request('web',replaced)).status).toBe(409);
    expect(await (await request('owner',read)).json()).toMatchObject({settings:{revision:2,sharing:[]}});
    const approval=await approved('web',{...base,expectedRevision:2,sharing});
    expect((await request('web',approval)).status).toBe(200);
    expect(await (await request('owner',read)).json()).toMatchObject({settings:{revision:3,sharing:[sharing]}});
    expect(await (await request('second',read)).json()).toMatchObject({settings:{sharing:[],memory:[]}});
    await fixture.db.prepare("UPDATE ai_credentials SET revision='replacement'").run();
    expect(await (await request('web',read)).json()).toMatchObject({settings:{revision:4,sharing:[]}});
    expect((await request('owner',preview({...base,expectedRevision:4,sharing}))).status).toBe(409);
  });
  it('prevents a disconnected edit from resurrecting a cleared record',async()=>{
    const stale=await approved('owner',remember);
    const clear=await approved('web',{kind:'forget',clearAll:true,expectedRevision:1,expectedGeneration:0});
    expect((await request('web',clear)).status).toBe(200);
    expect((await request('owner',stale)).status).toBe(409);
    expect(await (await request('owner',read)).json()).toMatchObject({settings:{memory:[],forgetGeneration:1}});
  });
  it('declines arbitrary chats receipts balances and keys without storing anything',async()=>{
    for(const value of [{...weekly,chat:'message'},{type:'receipt',amount:42},{type:'trend',topic:'secret'},
      {type:'question',period:'month',question:'synthetic-secret'},{type:'summary',frequency:'CAD 123'}]){
      expect((await request('web',preview({...base,remember:{...remember.remember,value}}))).status).toBe(400);
    }
    for(const edit of [{...remember,expectedGeneration:undefined},{...remember,expectedRevision:undefined},
      {...base,remindersDisabled:false,permission:true},{...base,remember:{...remember.remember,expiresAt:1}}]){
      expect((await request('owner',preview(edit))).status).toBe(400);
    }
    const expired=await request('web',preview({...base,remember:{...remember.remember,expiresAt:1}}));
    expect(await expired.json()).toMatchObject({code:'invalid_request',message:'Choose an expiry within one year.'});
    expect(await fixture.db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:0});
  });
  it('rejects replay wrong scope missing consent and reduced authority',async()=>{
    const save=await approved('owner',remember);
    expect((await request('owner',{...save,consent:false})).status).toBe(400);
    expect((await request('capture-owner',save)).status).toBe(401);
    expect((await request('second',save)).status).toBe(409);
    const changes=await Promise.all([request('owner',save),request('owner',save)]);
    expect(changes.map(response=>response.status).sort()).toEqual([200,409]);
    const retry=await approved('owner',{...remember,expectedRevision:2});
    await fixture.db.prepare(`UPDATE owner_session_families SET scope_json='["ledger:read"]' WHERE id='owner-family'`).run();
    expect((await request('owner',retry)).status).toBe(403);
    expect(await fixture.db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:1});
  });
  it('discards a generated response when web Forget wins during dispatch',async()=>{
    const {saveAiConfiguration}=await import('../worker/ai-store');
    await saveAiConfiguration(fixture.db,{userId:'owner',ledgerId:'personal'},
      {provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'synthetic-key'},
      {secret:'ab'.repeat(32),appOrigin:'https://pf.example.com'});
    const save=await approved('owner',remember);
    expect((await request('owner',save)).status).toBe(200);
    const {listAiConfigurations}=await import('../worker/ai-store');
    const [cfg]=await listAiConfigurations(fixture.db,{userId:'owner',ledgerId:'personal'});
    const allow=await approved('web',{kind:'edit',expectedRevision:2,expectedGeneration:0,sharing:{provider:'openai',configurationRevision:cfg.revision,merchantSummary:true,transactionDetails:true}});
    expect((await request('web',allow)).status).toBe(200);
    const clear=await approved('web',{kind:'forget',clearAll:true,expectedRevision:3,expectedGeneration:0});
    const send=await approved('owner',{kind:'text',provider:'openai',from:'2026-10-01',to:'2026-10-31'});
    const payloads:string[]=[];
    vi.stubGlobal('fetch',async(_url:unknown,init:RequestInit)=>{
      payloads.push(String(init.body));
      expect((await request('web',clear)).status).toBe(200);
      return Response.json({choices:[{message:{content:'late generated reply'}}]});
    });
    const response=await request('owner',{...send,operation:'confirm'});
    expect([409,503]).toContain(response.status);
    expect(await response.text()).not.toContain('late generated reply');
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).not.toMatch(/weekly|synthetic-key|memory|preferences/);
    expect(await (await request('owner',read)).json()).toMatchObject({settings:{memory:[]}});
  });
  it('checks deletion generation at the write even if profile revision has not moved',async()=>{
    await fixture.db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES ('personal','owner')").run();
    const save=await approved('web',remember);
    const db=fixture.db;
    fixture.env.DB={prepare:db.prepare.bind(db),async batch(statements){
      await db.prepare('UPDATE pulse_settings SET forget_generation=1').run();
      return db.batch(statements);
    }};
    expect((await request('web',save)).status).toBe(409);
    expect(await db.prepare('SELECT count(*) AS n FROM pulse_memory').first()).toEqual({n:0});
  });
});

describe('Pulse preferences failure',()=>{
  it('refuses a full profile and withholds malformed legacy records',async()=>{
    const {db}=fixture;
    await db.prepare("INSERT INTO pulse_settings(ledger_id,user_id) VALUES ('personal','owner')").run();
    await db.prepare(`WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM n WHERE x<64)
      INSERT INTO pulse_memory(ledger_id,user_id,item_id,kind,origin,value_json,expires_at)
      SELECT 'personal','owner',x,'preference','explicit',?,unixepoch()+3600 FROM n`).bind(JSON.stringify(weekly)).run();
    expect((await request('owner',preview(remember))).status).toBe(409);
    await db.prepare(`UPDATE pulse_memory SET value_json='{"raw":"synthetic-private"}' WHERE item_id='1'`).run();
    const result=await (await request('web',read)).json();
    expect(result.settings.memory).toHaveLength(63);
    expect(JSON.stringify(result)).not.toContain('synthetic-private');
    expect((await request('owner',preview(remember))).status).toBe(409);
  });
});
