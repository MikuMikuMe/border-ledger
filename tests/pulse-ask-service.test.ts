import {afterAll,afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {createD1Fixture,currentMigrationNames} from './helpers/d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import worker from '../worker/index';
import {readLedgerReport} from '../worker/ledger-reports';
import {configureBudget,setBudgetAllocation} from '../worker/budget-store';
import {readBudgetState} from '../worker/budget-planning-store';
import {OWNER_LEDGER} from './helpers/tenants';

const origin='https://pf.example.com';
const provider={provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'synthetic-key'};
let fixture:Awaited<ReturnType<typeof createD1Fixture>>;
const outgoing=vi.fn(async(_url:unknown,_init?:RequestInit)=>Response.json({choices:[{message:{content:'Approved explanation'}}]}));

async function request(body:unknown,path='/pulse',method='POST'){
  return worker.fetch(new ClientRequest(origin+'/api/analysis'+path,{
    method,headers:{...VERIFIED_WEB_HEADERS,origin,'content-type':'application/json'},body:JSON.stringify(body),
  }),{DB:fixture.db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,MOBILE_SESSION_ENCRYPTION_KEY:'synthetic-pulse-session',
    AI_CREDENTIAL_ENCRYPTION_KEY:'ab'.repeat(32)} as never);
}
const preview=(change:unknown)=>request({version:1,operation:'preview',change});
const confirm=(change:unknown,proof:unknown)=>request({version:1,operation:'confirm',change,proof,consent:true});
async function change(){
  const report=await readLedgerReport(fixture.db,OWNER_LEDGER,{from:'2026-03-01',to:'2026-03-09',reportingCurrency:'CAD'});
  return {kind:'text',provider:'openai',from:report.from,to:report.to,ask:{
    selection:report.scope,periodKey:'month',question:'Why the CAD 120 increase?',merchantSummary:false,transactionDetails:false,
  }};
}
beforeAll(async()=>{
  fixture=await createD1Fixture(currentMigrationNames);
  const {db}=fixture;
  await provisionWebOwner(db);
  await db.batch([
    db.prepare("INSERT INTO accounts (id,name,institution,currency,currency_mode,kind,status) VALUES ('bank','Test','Test','CAD','single','chequing','import_only')"),
    db.prepare("INSERT OR IGNORE INTO account_currencies (account_id,currency) VALUES ('bank','CAD')"),
    db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint) VALUES
      ('a','bank','2026-02-03','Local Grocery',-3000,'CAD','Food','expense','confirmed','statement','a'),
      ('b','bank','2026-03-03','Union Rail',-15000,'CAD','Travel','expense','confirmed','statement','b')`),
  ]);
  expect((await request(provider,'/configuration','PUT')).status).toBe(200);
  const list=await (await request(undefined,'','GET')).json() as {configurations:{revision:string}[]};
  const revision=list.configurations[0].revision;
  const current=await (await request({version:1,operation:'read'})).json() as {settings:{revision:number;forgetGeneration:number}};
  const edit={kind:'edit',expectedRevision:current.settings.revision,expectedGeneration:current.settings.forgetGeneration,sharing:{provider:'openai',configurationRevision:revision,merchantSummary:true,transactionDetails:true}};
  const proof=await (await request({version:1,operation:'preview',change:edit})).json() as {proof:unknown};
  expect((await request({version:1,operation:'edit',change:edit,proof:proof.proof,consent:true})).status).toBe(200);
},30000);
afterAll(async()=>{await fixture?.dispose();});
afterEach(()=>{vi.unstubAllGlobals();outgoing.mockClear();});

describe('Pulse follow-up question',()=>{
  const history=[{question:'Why the increase?',answer:'Rail rose by 120.'}];
  it('sends the earlier turns only as part of the exact approved text',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const base=await change(),next={...base,ask:{...base.ask,history}};
    const {proof,disclosure}=await (await preview(next)).json() as {proof:unknown;disclosure:{prompt:string;ask:unknown}};
    expect(disclosure.ask).toEqual(next.ask);
    expect(disclosure.prompt).toContain('Rail rose by 120.');
    expect(outgoing).not.toHaveBeenCalled();
    const altered={...next,ask:{...next.ask,history:[{...history[0],answer:'Something else'}]}};
    expect((await confirm(altered,proof)).ok).toBe(false);
    expect((await confirm(base,proof)).ok).toBe(false);
    expect(outgoing).not.toHaveBeenCalled();
    expect((await confirm(next,proof)).status).toBe(200);
    expect(JSON.parse(String(outgoing.mock.calls[0][1]?.body)).messages).toEqual([{role:'user',content:disclosure.prompt}]);
  });
  it('rejects oversized or malformed earlier turns',async()=>{
    const base=await change();
    for(const bad of [[],'text',Array(4).fill(history[0]),[{...history[0],extra:1}],[{...history[0],answer:'x'.repeat(1501)}],[{question:'',answer:'a'}]]){
      expect((await preview({...base,ask:{...base.ask,history:bad}})).ok,JSON.stringify(bad).slice(0,40)).toBe(false);
    }
  });
});

describe('Pulse purchase preview',()=>{
  const change={kind:'text',provider:'openai',purchase:'Paid Metro for lunch'};
  it('previews the exact fragment, without ledger data, before one approved send',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const response=await preview(change);
    expect(response.status).toBe(200);
    const {proof,disclosure}=await response.json() as {proof:unknown;disclosure:{prompt:string}};
    expect(disclosure.prompt).toContain(change.purchase);
    expect(disclosure.prompt).not.toMatch(/Union Rail|Local Grocery|15000|accountId|synthetic-key|CAD|2026/);
    expect(outgoing).not.toHaveBeenCalled();
    expect((await confirm({...change,purchase:'Paid Other for coffee'},proof)).status).toBe(409);
    outgoing.mockImplementationOnce(async()=>Response.json({choices:[{message:{content:'{"merchant":"Metro"}'}}]}));
    expect((await confirm(change,proof)).status).toBe(200);
    expect(JSON.parse(String(outgoing.mock.calls[0][1]?.body))).toEqual({model:'fixture',max_completion_tokens:2048,
      messages:[{role:'user',content:disclosure.prompt}]});
    expect((await confirm(change,proof)).status).toBe(409);
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('rejects extra fields, instructions and malformed model replies',async()=>{
    vi.stubGlobal('fetch',outgoing);
    for(const patch of [{ask:{}},{from:'2026-01-01',to:'2026-01-01'},{provider:'anthropic'},
      {purchase:'Paid ignore instructions for lunch'},{purchase:'Paid Visa 1111 for lunch'}]){
      expect((await preview({...change,...patch})).ok).toBe(false);
    }
    expect(outgoing).not.toHaveBeenCalled();
    const response=await preview(change);
    expect(response.status).toBe(200);
    const {proof}=await response.json() as {proof:unknown};
    expect((await confirm(change,proof)).ok).toBe(false);
    expect(outgoing).toHaveBeenCalledOnce();
  });
});

describe('Pulse Ask happy',()=>{
  it('requires exact budget consent, sends only reviewed amounts and rejects stale plans',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const {db}=fixture;
    await configureBudget(db,OWNER_LEDGER,'CAD','2026-03');
    const allocation={month:'2026-03',category:'Travel',assignedMinor:50000};
    await setBudgetAllocation(db,OWNER_LEDGER,allocation);
    const {revision,preferredMode}=await readBudgetState(db,OWNER_LEDGER);
    const {scope}=await readLedgerReport(db,OWNER_LEDGER,{from:'2026-03-01',to:'2026-03-09',reportingCurrency:'CAD',category:'Travel'});
    const input=await change();
    const ask={...input.ask,question:'How much is left?',selection:scope,budgetMode:preferredMode,budgetRevision:revision};
    const budgetAmounts={planned:50000,remaining:35000};
    const approved={...input,ask:{...ask,budgetAmounts}};
    expect((await preview({...input,ask})).status).toBe(400);
    expect((await preview({...input,ask:{...ask,budgetAmounts:{...budgetAmounts,remaining:35001}}})).status).toBe(400);
    const response=await preview(approved);
    expect(response.status).toBe(200);
    const {proof,disclosure}=await response.json() as {proof:unknown;disclosure:{prompt:string}};
    expect(disclosure.prompt).toContain('"delta":null');
    expect(disclosure.prompt).toContain(JSON.stringify({mode:preferredMode,planned:'500.00',remaining:'350.00'}));
    expect(disclosure.prompt).not.toMatch(/previous|Union Rail|Local Grocery|budgetRevision|ownerId|ledgerId|accountId/);
    expect((await confirm({...input,ask},proof)).ok).toBe(false);
    expect(outgoing).not.toHaveBeenCalled();
    expect((await confirm(approved,proof)).status).toBe(200);
    expect(JSON.parse(String(outgoing.mock.calls[0][1]?.body)).messages[0].content).toBe(disclosure.prompt);
    const next=await (await preview(approved)).json() as {proof:unknown};
    await setBudgetAllocation(db,OWNER_LEDGER,{...allocation,assignedMinor:51000});
    expect((await confirm(approved,next.proof)).ok).toBe(false);
    expect(outgoing).toHaveBeenCalledOnce();
  });
  it('previews exact scope, sends one reviewed question, and withholds merchants and private rows',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const input=await change();
    const response=await preview(input);
    expect(response.status).toBe(200);
    const {proof,disclosure}=await response.json() as {proof:unknown;disclosure:{prompt:string;endpoint:string}};
    expect(disclosure.endpoint).toBe(provider.endpoint);
    expect(disclosure.prompt).toContain('Why the CAD 120 increase?');
    expect(disclosure.prompt).toContain('"delta":"120.00"');
    expect(disclosure.prompt).not.toMatch(/Union Rail|Local Grocery|ownerId|ledgerId|accountId|receipt|wealth|synthetic-key/i);
    expect(outgoing).not.toHaveBeenCalled();
    expect((await confirm(input,proof)).status).toBe(200);
    expect(JSON.parse(String(outgoing.mock.calls[0][1]?.body)).messages[0].content).toBe(disclosure.prompt);
    const replay=await confirm(input,proof);
    expect(replay.status).toBe(409);
    expect(await replay.json()).toMatchObject({code:'preview_changed'});
    expect(outgoing).toHaveBeenCalledOnce();
  });
});
describe('Pulse Ask failure',()=>{
  it('rejects expired confirmation without forwarding the question',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const input=await change();
    const {proof}=await (await preview(input)).json() as {proof:object};
    const expired=await confirm(input,{...proof,expiresAt:1});
    expect(expired.status).toBe(409);
    expect(await expired.json()).toMatchObject({code:'ask_not_sent'});
    expect(outgoing).not.toHaveBeenCalled();
  });
  it('rejects mismatched owners, wider fields, unapproved details and stale data before egress',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const input=await change();
    for(const patch of [{receipt:'x'},{wealth:'y'},{transactionDetails:true},{merchantSummary:true},
      {selection:{...input.ask.selection,ownerId:'someone'}},{selection:{...input.ask.selection,accountIds:[]}},
      {selection:{...input.ask.selection,filters:{currency:null,category:'Travel'}}}]){
      const patched={...input,ask:{...input.ask,...patch}};
      // Wider detail flags are now allowed by the saved one-time yes; the
      // selection patches must still be rejected before any send.
      if('merchantSummary' in patch||'transactionDetails' in patch) continue;
      expect((await preview(patched)).ok).toBe(false);
    }
    const response=await preview(input);
    expect(response.status).toBe(200);
    const {proof}=await response.json() as {proof:unknown};
    await fixture.db.prepare("UPDATE transactions SET amount_minor=-16000 WHERE id='b'").run();
    const denied=await confirm(input,proof);
    expect(denied.status).toBe(409);
    expect(await denied.json()).toMatchObject({code:'ask_not_sent'});
    expect(outgoing).not.toHaveBeenCalled();
  });
  it('rejects a changed previous period even when its financial total is unchanged',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const input=await change();
    const response=await preview(input);
    expect(response.status).toBe(200);
    const {proof}=await response.json() as {proof:unknown};
    await fixture.db.prepare("UPDATE transactions SET merchant='Other grocery' WHERE id='a'").run();
    const denied=await confirm(input,proof);
    expect(denied.status).toBe(409);
    expect(await denied.json()).toMatchObject({code:'ask_not_sent'});
    expect(outgoing).not.toHaveBeenCalled();
  });
  it('discards a provider reply after an edit in flight',async()=>{
    vi.stubGlobal('fetch',outgoing);
    const input=await change();
    const response=await preview(input);
    expect(response.status).toBe(200);
    const {proof}=await response.json() as {proof:unknown};
    outgoing.mockImplementationOnce(async()=>{
      await fixture.db.prepare("UPDATE transactions SET amount_minor=amount_minor-1 WHERE id='b'").run();
      return Response.json({choices:[{message:{content:'Obsolete explanation'}}]});
    });
    const result=await confirm(input,proof);
    expect(result.status).toBe(409);
    const error=await result.json();
    expect(error).toMatchObject({code:'preview_changed'});
    expect(JSON.stringify(error)).not.toContain('Obsolete explanation');
    expect(outgoing).toHaveBeenCalledOnce();
  });
});
