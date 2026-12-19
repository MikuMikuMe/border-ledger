import {seedHousekeeping} from './fixtures/housekeeping';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import worker from '../worker/index';
import type {HousekeepingProposal,ReviewChoice,ReviewDisclosure,ReviewHistory} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';
import {readAiLedgerSummary} from '../worker/ai-summary';
import {readBudgetActivity} from '../worker/budget-activity';
import {purgeExpiredTransactionOverrides} from '../worker/transaction-overrides';

const origin='https://pf.example.com';
let fixture:ReturnType<typeof createSqliteD1Fixture>;
beforeEach(async()=>{
  fixture=createSqliteD1Fixture();
  const {db}=fixture;
  await provisionWebOwner(db);
  await seedHousekeeping(db);
});
afterEach(()=>fixture.close());

async function call(input:unknown) {
  const request=new ClientRequest(origin+'/api/analysis/pulse',{method:'POST',headers:{...VERIFIED_WEB_HEADERS,origin,'content-type':'application/json'},body:JSON.stringify(input)});
  return worker.fetch(request,{DB:fixture.db,...VERIFIED_WEB_ENV,LEDGER_APP_ORIGIN:origin,MOBILE_SESSION_ENCRYPTION_KEY:'synthetic-session'} as never);
}
const base={version:1,operation:'housekeeping'};
describe('Housekeeping happy',()=>{
  it('lists independent proposals with no selection',async()=>{
    const result=await call({...base,action:'list'});
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({proposals:expect.arrayContaining([
      expect.objectContaining({kind:'alias',alias:'Metro Inc',canonical:'Metro',selected:false}),
      expect.objectContaining({kind:'duplicate',manualId:'m',bankId:'p',selected:false}),
      expect.objectContaining({kind:'category',category:'Skin Care',selected:false}),
    ])});
  });
});

const period={from:'2026-10-01',to:'2026-10-31',currency:'CAD'};
const owner={userId:'owner',ledgerId:'personal'};
const summary=()=>readAiLedgerSummary(fixture.db,owner,{...period,detail:true,includeMerchants:true});
const records=()=>readBudgetActivity(fixture.db,owner,period);
async function ok<T>(body:object):Promise<T> {
  const result=await call({...base,...body});
  if(result.status!==200){
    const route={db:fixture.db,context:owner,root:'/api/analysis',web:true,sessionKey:'synthetic-session',env:{secret:'',origin,providerMode:'active'}};
    const {readEvidence,proposals}=await import('../worker/housekeeping-evidence');
    let diag='';
    try{const ev=await readEvidence(route as never);await proposals(ev);diag='readEvidence+proposals succeeded';}
    catch(err){diag=err instanceof Error?(err.stack??err.message):String(err);}
    expect(result.status,`status ${result.status}; diag: ${diag}`).toBe(200);
  }
  return await result.json() as T;
}
const list=async()=>(await ok<{proposals:HousekeepingProposal[]}>({action:'list'})).proposals;
const history=async()=>(await ok<{history:ReviewHistory[]}>({action:'history'})).history;
async function preview(choice:ReviewChoice){
  const {proof,disclosure}=await ok<{proof:PulseProof;disclosure:ReviewDisclosure}>({action:'preview',choice});
  return {apply:{...base,action:'apply',choice,proof,consent:true},disclosure};
}
async function review(kind:HousekeepingProposal['kind'],decision:Exclude<ReviewChoice['decision'],'undo'>){
  const proposal=(await list()).find(row=>row.kind===kind);
  if(!proposal) throw new Error('Missing proposal '+kind);
  return preview({decision,proposalId:proposal.id});
}
async function undo(operationId:string){
  const {apply}=await preview({decision:'undo',operationId});
  expect(await ok(apply)).toMatchObject({operationId,undone:true});
}
describe('Housekeeping happy',()=>{
  it('groups Metro CAD 80 keeps Transit and undoes after a separate link',async()=>{
    const {apply,disclosure}=await review('alias','selected');
    expect(disclosure.proposal.rows.map(row=>row.id)).toEqual(['a','b']);
    expect(disclosure.budget.spendingDeltaMinor).toEqual(0);
    const saved=await ok<{operationId:string}>(apply);
    expect(await ok(apply)).toEqual(saved);
    expect(await history()).toHaveLength(1);
    const groups=await summary();
    expect(groups.merchants?.[0].topSpending).toContainEqual({merchant:'Metro',amountMinor:8000,payments:2});
    expect(groups.groups).toContainEqual({category:'Groceries',currency:'CAD',kind:'expense',amountMinor:8000,count:2});
    expect(groups.transactions?.map(row=>row.merchant)).toContain('Metro Transit');
    expect((await fixture.db.prepare("SELECT merchant FROM transactions WHERE id='b'").first('merchant'))).toEqual('Metro Inc');
    expect(await records()).toHaveLength(7);
    const link=await review('duplicate','link');
    expect(link.disclosure.budget.spendingDeltaMinor).toBe(-750);
    const duplicate=await ok<{operationId:string}>(link.apply);
    expect(await records()).toHaveLength(6);
    expect((await summary()).groups).toContainEqual({category:'Books',currency:'CAD',kind:'expense',amountMinor:750,count:1});
    expect(await fixture.db.prepare('SELECT COUNT(*) AS n FROM transactions').first('n')).toBe(7);
    await undo(saved.operationId);
    expect((await summary()).transactions?.some(row=>row.merchant==='Metro Inc')).toBe(true);
    await undo(duplicate.operationId);
    expect(await records()).toHaveLength(7);
    expect((await history()).every(row=>row.undoneAt!==null)).toBe(true);
  });

  it('previews a category move and restores the note and category',async()=>{
    await fixture.db.prepare("UPDATE transactions SET note='lotion' WHERE id='s'").run();
    const change=await review('category','selected');
    expect(change.disclosure.budget).toMatchObject({fromCategory:'Uncategorized',toCategory:'Skin Care',spendingDeltaMinor:0,currency:'CAD'});
    expect(change.disclosure.proposal.rows).toMatchObject([{id:'s',amountMinor:-3300,date:'2026-10-05'}]);
    const result=await ok<{operationId:string}>(change.apply);
    expect((await summary()).groups).toContainEqual({category:'Skin Care',currency:'CAD',kind:'expense',count:2,amountMinor:5500});
    await undo(result.operationId);
    expect(await fixture.db.prepare("SELECT category,note FROM effective_transactions WHERE id='s'").first()).toEqual({category:'Uncategorized',note:'lotion'});
  });

  it('limits future names to explicit opt in and undoes without deleting payments',async()=>{
    const {apply}=await review('alias','future');
    const result=await ok<{operationId:string}>(apply);
    await fixture.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('new','a','2026-10-14','Metro Inc',-100,'CAD','Groceries','expense','confirmed','statement','new','personal')").run();
    expect((await summary()).merchants?.[0].topSpending).toContainEqual({merchant:'Metro',amountMinor:8100,payments:3});
    await undo(result.operationId);
    expect((await summary()).transactions?.filter(row=>row.merchant==='Metro Inc')).toHaveLength(2);
  });
});

describe('Housekeeping failure',()=>{
  it('refuses suffix only ambiguity and mixed currency pairs',async()=>{
    await fixture.db.prepare("UPDATE transactions SET category='Uncategorized' WHERE id IN ('b','a')").run();
    await fixture.db.prepare("INSERT INTO account_currencies(ledger_id,account_id,currency) VALUES('personal','a','USD')").run();
    await fixture.db.prepare("UPDATE transactions SET currency='USD' WHERE id='p'").run();
    expect((await list()).map(row=>row.kind)).toEqual(['category']);
  });
  it('rejects unreviewed decisions tampering and missing consent',async()=>{
    const {apply}=await review('alias','selected');
    expect((await call({...apply,consent:false})).status).toBe(400);
    expect((await call({...apply,choice:{...apply.choice,decision:'future'}})).status).toBe(409);
    expect((await call({...apply,choice:{...apply.choice,sql:"DROP TABLE transactions"}})).status).toBe(400);
    expect(await history()).toEqual([]);
  });
  it('keeps rejected pairs separate until explicit undo',async()=>{
    const {apply}=await review('alias','keep_separate');
    const saved=await ok<{operationId:string}>(apply);
    expect((await list()).some(row=>row.kind==='alias')).toBe(false);
    expect((await summary()).transactions?.map(row=>row.merchant)).toContain('Metro Inc');
    await undo(saved.operationId);
    expect((await list()).some(row=>row.kind==='alias')).toBe(true);
  });
  it('requires a new preview on budget changes',async()=>{
    const {apply}=await review('duplicate','link');
    await fixture.db.prepare("UPDATE budget_planning_state SET revision=revision+1 WHERE ledger_id='personal'").run();
    expect((await call(apply)).status).toBe(409);
    expect(await records()).toHaveLength(7);
    expect((await call((await review('duplicate','link')).apply)).status).toBe(200);
    expect(await records()).toHaveLength(6);
  });
  it('never overwrites newer corrections and refuses conflicting undo',async()=>{
    const preview=await review('category','selected');
    const alias=await review('alias','selected');
    const saved=await ok<{operationId:string}>(alias.apply);
    await fixture.db.prepare("INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note) VALUES('manual','personal','s','owner',1,'Other',NULL)").run();
    expect((await call(preview.apply)).status).toBe(409);
    expect((await list()).some(row=>row.kind==='category')).toBe(false);
    const restore=await ok<{proof:PulseProof}>({action:'preview',choice:{decision:'undo',operationId:saved.operationId}});
    await fixture.db.prepare("UPDATE transaction_overrides SET merchant='My shop',revision=revision+1 WHERE transaction_id='b'").run();
    const choice={decision:'undo',operationId:saved.operationId};
    expect((await call({...base,action:'apply',choice,proof:restore.proof,consent:true})).status).toBe(409);
    expect((await call({...base,action:'preview',choice})).status).toBe(409);
    expect(await fixture.db.prepare("SELECT merchant FROM effective_transactions WHERE id='b'").first('merchant')).toBe('My shop');
  });
  it('rolls back interrupted publication and resumes exactly once',async()=>{
    const {apply}=await review('alias','selected');
    await fixture.db.prepare("CREATE TRIGGER interruption BEFORE INSERT ON pulse_review_operations BEGIN SELECT RAISE(ABORT,'interrupted'); END").run();
    for(let i=0;i<2;i++){
      expect((await call(apply)).status).toBeGreaterThanOrEqual(400);
      expect(await fixture.db.prepare('SELECT COUNT(*) AS n FROM transaction_overrides').first('n')).toBe(0);
      expect(await history()).toEqual([]);
    }
    await fixture.db.prepare('DROP TRIGGER interruption').run();
    expect(await ok(apply)).toEqual(await ok(apply));
    expect(await history()).toHaveLength(1);
  });
});

describe('Housekeeping happy',()=>{
  it('previews only selected alias rows and leaves excluded payments unchanged',async()=>{
    await fixture.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('x','a','2026-10-14','Metro Inc',-100,'CAD','Groceries','expense','confirmed','statement','x','personal')").run();
    const proposal=(await list()).find(row=>row.kind==='alias');
    const choice={decision:'selected',proposalId:proposal?.id,rowIds:['b']};
    const {proof,disclosure}=await ok<{proof:PulseProof;disclosure:ReviewDisclosure}>({action:'preview',choice});
    expect(disclosure.proposal.rows.map(row=>row.id)).toEqual(['a','b']);
    const result=await ok<{operationId:string}>({action:'apply',choice,proof,consent:true});
    expect((await summary()).merchants?.[0].topSpending).toContainEqual({merchant:'Metro',amountMinor:8000,payments:2});
    expect(await fixture.db.prepare("SELECT merchant FROM effective_transactions WHERE id='x'").first('merchant')).toBe('Metro Inc');
    await undo(result.operationId);
    expect((await summary()).transactions?.filter(row=>row.merchant==='Metro Inc')).toHaveLength(2);
  });
});
describe('Housekeeping failure',()=>{
  it('limits optional ranking to eligible proposals and rejects malicious row IDs',async()=>{
    const original=await list();
    const duplicate=original.find(row=>row.kind==='duplicate');
    const ranked=await ok<{proposals:HousekeepingProposal[]}>({action:'list',suggestionIds:[duplicate?.id,'a'.repeat(64)]});
    expect(ranked.proposals).toHaveLength(original.length);
    expect(ranked.proposals[0]).toEqual(duplicate);
    const proposal=original.find(row=>row.kind==='alias');
    const choice={decision:'selected',proposalId:proposal?.id,rowIds:['x OR 1=1']};
    expect((await call({...base,action:'preview',choice})).status).toBe(400);
    expect(await history()).toEqual([]);
  });
  it('rejects stale proofs and alias scope broadened to unchecked refunds',async()=>{
    const {apply}=await review('alias','future');
    await fixture.db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('refund','a','2026-10-14','Metro Inc',100,'CAD','Groceries','refund','confirmed','statement','refund','personal')").run();
    expect((await call(apply)).status).toBe(409);
    expect((await call({...base,action:'preview',choice:apply.choice})).status).toBe(409);
    expect(await history()).toEqual([]);
  });
  it('does not undo a new link after a later manual review',async()=>{
    const {apply}=await review('duplicate','link');
    const result=await ok<{operationId:string}>(apply);
    await fixture.db.prepare("UPDATE manual_transaction_matches SET decision='dismissed',revision=2 WHERE manual_id='m'").run();
    const choice={decision:'undo',operationId:result.operationId};
    expect((await call({...base,action:'preview',choice})).status).toBe(409);
    expect(await records()).toHaveLength(7);
  });
});

describe('Housekeeping failure',()=>{
  it('prevents preview reuse after correction and explicit undo conflict',async()=>{
    const {apply}=await review('category','selected');
    await fixture.db.prepare("INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note) VALUES('changed','personal','s','owner',1,'New choice',NULL)").run();
    expect((await call(apply)).status).toBe(409);
    expect(await fixture.db.prepare("SELECT category FROM effective_transactions WHERE id='s'").first('category')).toBe('New choice');
    expect(await history()).toEqual([]);
  });
  it('allows no false success after a budget write races publication',async()=>{
    const {apply}=await review('category','selected');
    const {db}=fixture, batch=db.batch.bind(db);
    db.batch=async statements=>{
      await db.prepare("UPDATE budget_planning_state SET revision=revision+1 WHERE ledger_id='personal'").run();
      return batch(statements);
    };
    expect((await call(apply)).status).toBe(409);
    expect(await db.prepare("SELECT category FROM effective_transactions WHERE id='s'").first('category')).toBe('Uncategorized');
    expect(await history()).toEqual([]);
  });
  it('keeps an existing edit even when its spelling matches the source',async()=>{
    await fixture.db.prepare("INSERT INTO transaction_overrides(ledger_id,transaction_id,revision,merchant) VALUES('personal','b',2,'Metro Inc')").run();
    expect((await list()).some(row=>row.kind==='alias')).toBe(false);
  });
  it('preserves a replacement alias and genuine creation timestamps',async()=>{
    const {apply}=await review('alias','future');
    const {operationId}=await ok<{operationId:string}>(apply);
    const {db}=fixture;
    expect(await db.prepare("SELECT datetime(created_at) AS created FROM merchant_aliases").first('created')).toBeTruthy();
    await db.prepare("DELETE FROM merchant_aliases").run();
    await db.prepare("INSERT INTO merchant_aliases(ledger_id,alias_key,alias,canonical_key,canonical) VALUES('personal','metro inc','Metro Inc','metro','Metro')").run();
    expect((await call({...base,action:'preview',choice:{decision:'undo',operationId}})).status).toBe(409);
  });
});

describe('Housekeeping happy',()=>{
  it('binds review scope and permits undo after the ledger grows',async()=>{
    const {apply,disclosure}=await review('alias','selected');
    expect(disclosure).toMatchObject({userId:'owner',ledgerId:'personal',reportingTimezone:'America/Toronto'});
    const {operationId}=await ok<{operationId:string}>(apply);
    await fixture.db.prepare(`WITH RECURSIVE series(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM series WHERE n<4001)
      INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
      SELECT 'later-'||n,'a','2026-10-06','Ordinary shop',-10,'CAD','Groceries','expense','confirmed','statement','later-'||n,'personal' FROM series`).run();
    await undo(operationId);
    expect(await fixture.db.prepare("SELECT merchant FROM effective_transactions WHERE id='b'").first('merchant')).toBe('Metro Inc');
  });
});

describe('Housekeeping failure',()=>{
  it('purges only expired review snapshots atomically at day 365',async()=>{
    const {db}=fixture;
    const {operationId}=await ok<{operationId:string}>((await review('alias','selected')).apply);
    await ok((await review('duplicate','keep_separate')).apply);
    await db.prepare("INSERT INTO users(id) VALUES('second')").run();
    await db.prepare("INSERT INTO ledgers(id,user_id) VALUES('second','second')").run();
    await db.prepare(`INSERT INTO pulse_review_operations(ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json)
      SELECT 'second','second',operation_id,kind,preview_hash,before_revision,after_revision,undo_json
      FROM pulse_review_operations WHERE ledger_id='personal' AND operation_id=?`).bind(operationId).run();
    const payload=(ledger:string)=>db.prepare("SELECT undo_json FROM pulse_review_operations WHERE ledger_id=? AND operation_id=?").bind(ledger,operationId).first<string>('undo_json');
    const original=await payload('personal');
    expect(original).toContain('Metro Inc');
    expect(original).not.toContain('originalMerchant');
    expect(original).not.toContain('userId');
    expect((await history()).find(item=>item.operationId===operationId)?.disclosure.proposal.rows[1].originalMerchant).toBe('Metro Inc');
    await db.prepare("UPDATE transaction_overrides SET deleted_at='2025-01-01 00:00:00' WHERE transaction_id='b'").run();
    await purgeExpiredTransactionOverrides(db,'2025-12-31T23:59:59Z');
    expect(await payload('personal')).toBe(original);
    await db.prepare("CREATE TRIGGER fail_scrub BEFORE UPDATE OF merchant ON transactions WHEN OLD.id='b' BEGIN SELECT RAISE(ABORT,'fixture failure'); END").run();
    await expect(purgeExpiredTransactionOverrides(db,'2026-01-01T00:00:00Z')).rejects.toThrow('fixture failure');
    expect(await payload('personal')).toBe(original);
    await db.prepare('DROP TRIGGER fail_scrub').run();
    await purgeExpiredTransactionOverrides(db,'2026-01-01T00:00:00Z');
    expect(await payload('personal')).not.toContain('Metro');
    expect(await payload('second')).toBe(original);
    expect((await history()).map(item=>item.disclosure.proposal.kind)).toEqual(['duplicate']);
    expect((await call({...base,action:'preview',choice:{decision:'undo',operationId}})).status).toBe(409);
  });
});

describe('Housekeeping name editing',()=>{
  it('can group by the second spelling with the same two originals and reverse only the proposed rows',async()=>{
    const proposal=(await list()).find(row=>row.kind==='alias')!;
    const choice={decision:'selected',proposalId:proposal.id,rowIds:['a'],reverse:true};
    const {proof,disclosure}=await ok<{proof:PulseProof;disclosure:ReviewDisclosure}>({action:'preview',choice});
    expect(disclosure.proposal).toMatchObject({canonical:'Metro Inc',alias:'Metro'});
    const apply={action:'apply',consent:true,proof,choice};
    expect((await call({...base,...apply,choice:{...choice,reverse:false}})).status).toBe(400);
    const {operationId}=await ok<{operationId:string}>(apply);
    expect((await summary()).merchants?.[0].topSpending).toContainEqual({merchant:'Metro Inc',amountMinor:8000,payments:2});
    await undo(operationId);
    expect((await summary()).transactions?.map(row=>row.merchant)).toEqual(expect.arrayContaining(['Metro','Metro Inc','Metro Transit']));
  });

  it('does not accept direction edits on a payment link or rejection',async()=>{
    const duplicate=(await list()).find(row=>row.kind==='duplicate')!;
    for(const decision of ['link','selected','keep_separate']){
      const choice={decision,proposalId:duplicate.id,reverse:true};
      expect((await call({...base,action:'preview',choice})).status).toBe(400);
    }
    expect(await history()).toEqual([]);
  });
});
