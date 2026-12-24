import {seedHousekeeping} from './fixtures/housekeeping';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {provisionWebOwner,VERIFIED_WEB_ENV,VERIFIED_WEB_HEADERS} from './helpers/web-identity';
import {ClientRequest} from './helpers/client-request';
import worker from '../worker/index';
import type {HousekeepingProposal,ReviewChoice,ReviewDisclosure,ReviewHistory,ReviewSelection} from '../shared/housekeeping';
import type {PulseProof} from '../shared/pulse-operations';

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
async function ok<T>(body:object):Promise<T> {
  const result=await call({...base,...body});
  expect(result.status).toBe(200);
  return await result.json() as T;
}
const list=async()=>(await ok<{proposals:HousekeepingProposal[]}>({action:'list'})).proposals;
const history=async()=>(await ok<{history:ReviewHistory[]}>({action:'history'})).history;
const many=(proposalIds:string[]):ReviewSelection=>({decision:'selected_many',proposalIds});
const undoMany=(operationIds:string[]):ReviewSelection=>({decision:'undo_many',operationIds});
type PreviewResult={proof:PulseProof;disclosure:ReviewDisclosure;disclosures?:ReviewDisclosure[]};
type ApplyResult={operationId:string;undone:boolean;operationIds?:string[]};

async function preview(choice:ReviewSelection){
  const reply=await ok<PreviewResult>({action:'preview',choice});
  return {...reply,apply:{...base,action:'apply',choice,proof:reply.proof,consent:true}};
}
async function undo(operationId:string){
  const {apply}=await preview({decision:'undo',operationId});
  expect(await ok(apply)).toMatchObject({operationId,undone:true});
}
type Correction={id:string;merchant:string;category:string;untouchedMinor:number;correctedMinor:number};
async function addCorrection(correction:Correction){
  const {id,merchant,category,untouchedMinor,correctedMinor}=correction;
  await fixture.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
    VALUES(?,'a','2026-10-05',?,?,'CAD','Uncategorized','expense','confirmed','statement',?,'personal')`).bind(id,merchant,untouchedMinor,id).run();
  await fixture.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
    VALUES(?,'a','2026-10-06',?,?,'CAD',?,'expense','confirmed','statement',?,'personal')`).bind(id+'-r',merchant,correctedMinor,category,id+'-r').run();
  await fixture.db.prepare(`INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note)
    VALUES(?,'personal',?,'owner',1,?,NULL)`).bind('choice-'+id,id+'-r',category).run();
}
const merchant=async(id:string)=>fixture.db.prepare('SELECT merchant FROM effective_transactions WHERE id=?').bind(id).first<string>('merchant');
const category=async(id:string)=>fixture.db.prepare('SELECT category FROM effective_transactions WHERE id=?').bind(id).first<string>('category');
const count=async(table:string)=>fixture.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>('n');
const journal=()=>count('pulse_review_operations');
const matches=async()=>fixture.db.prepare(`SELECT manual_id AS manualId,bank_id AS bankId,decision,revision
  FROM manual_transaction_matches ORDER BY manual_id,bank_id`).all<Record<string,unknown>>().then(result=>result.results);
const overrides=async()=>fixture.db.prepare(`SELECT transaction_id AS transactionId,merchant,revision
  FROM transaction_overrides ORDER BY transaction_id`).all<Record<string,unknown>>().then(result=>result.results);
function byKind(proposals:HousekeepingProposal[],kind:HousekeepingProposal['kind']){
  const found=proposals.find(proposal=>proposal.kind===kind);
  if(!found) throw new Error('Missing proposal '+kind);
  return found;
}
const PROPOSAL_KEYS:Record<HousekeepingProposal['kind'],string[]>={
  alias:['alias','canonical','id','kind','reason','rows','selected'],
  category:['category','categoryId','id','kind','reason','rows','selected'],
  duplicate:['bankId','id','kind','manualId','reason','rows','selected'],
};
const ROW_KEYS=['accountId','amountMinor','annotationRevision','category','currency','date','id','merchant','originalMerchant','revision','source'];
const ENTRY_KEYS=['appliedAt','disclosure','operationId','undoneAt'];
const DISCLOSURE_KEYS=['budget','choice','ledgerId','proposal','reportingTimezone','revision','userId'];
const BUDGET_KEYS=['currency','currencyCovered','fromCategory','mode','revision','spendingDeltaMinor','startMonth','toCategory'];
function expectProposalShape(proposal:HousekeepingProposal){
  expect(Object.keys(proposal).sort()).toEqual(PROPOSAL_KEYS[proposal.kind]);
  expect(proposal.selected).toBe(false);
  expect(proposal.rows.length).toBeGreaterThan(0);
  for(const row of proposal.rows) expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
}
function shapeOf(value:unknown):unknown{
  if(Array.isArray(value)) return value.map(shapeOf);
  if(value && typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,shapeOf((value as Record<string,unknown>)[key])]));
  return value===null?'null':typeof value;
}
function expectEntryKeyShapes(entry:ReviewHistory,singleEntry:ReviewHistory){
  expect(Object.keys(entry).sort()).toEqual(ENTRY_KEYS);
  expect(ENTRY_KEYS).toEqual(Object.keys(singleEntry).sort());
  expect(Object.keys(entry.disclosure).sort()).toEqual(DISCLOSURE_KEYS);
  expect(DISCLOSURE_KEYS).toEqual(Object.keys(singleEntry.disclosure).sort());
  expect(Object.keys(entry.disclosure.budget).sort()).toEqual(BUDGET_KEYS);
  expect(BUDGET_KEYS).toEqual(Object.keys(singleEntry.disclosure.budget).sort());
  expect(Object.keys(entry.disclosure.choice).sort()).toEqual(['decision','proposalId']);
  expect(Object.keys(entry.disclosure.proposal).sort()).toEqual(PROPOSAL_KEYS[entry.disclosure.proposal.kind]);
  if(entry.disclosure.proposal.kind==='alias')
    expect(Object.keys(entry.disclosure.proposal).sort()).toEqual(Object.keys(singleEntry.disclosure.proposal).sort());
}
type CreatedEntryCheck={singleEntry:ReviewHistory;originals:Map<string,HousekeepingProposal>};
function expectCreatedEntryMatchesOriginal(entry:ReviewHistory,{singleEntry,originals}:CreatedEntryCheck){
  const chosen=entry.disclosure.choice as Exclude<ReviewChoice,{decision:'undo'}>;
  const original=originals.get(chosen.proposalId);
  expect(original).toBeDefined();
  expect(entry.disclosure.proposal).toEqual(original);
  const expectedDecision=entry.disclosure.proposal.kind==='duplicate'?'link':'selected';
  expect(entry.disclosure.choice).toEqual({decision:expectedDecision,proposalId:original!.id});
  expect(entry.undoneAt).toBeNull();
}
function expectCreatedEntryFields(entry:ReviewHistory,singleEntry:ReviewHistory){
  expect(entry.appliedAt).toEqual(expect.any(Number));
  expect(typeof entry.appliedAt).toBe(typeof singleEntry.appliedAt);
  expect(typeof entry.undoneAt).toBe(typeof singleEntry.undoneAt);
  expect(entry.disclosure.userId).toBe(singleEntry.disclosure.userId);
  expect(entry.disclosure.ledgerId).toBe(singleEntry.disclosure.ledgerId);
  expect(entry.disclosure.reportingTimezone).toBe(singleEntry.disclosure.reportingTimezone);
  expect(typeof entry.disclosure.revision).toBe(typeof singleEntry.disclosure.revision);
  for(const row of entry.disclosure.proposal.rows){
    expect(Object.keys(row).sort()).toEqual(ROW_KEYS);
    for(const key of ROW_KEYS as (keyof typeof row)[]) expect(typeof row[key]).toBe(typeof singleEntry.disclosure.proposal.rows[0][key]);
  }
  expect(entry.disclosure.budget.currencyCovered).toBe(entry.disclosure.budget.currency===entry.disclosure.proposal.rows[0].currency);
  expect(typeof entry.disclosure.budget.revision).toBe(typeof singleEntry.disclosure.budget.revision);
  expect(entry.disclosure.budget.startMonth).toBe(singleEntry.disclosure.budget.startMonth);
  expect(entry.disclosure.budget.mode).toBe(singleEntry.disclosure.budget.mode);
  expect(entry.disclosure.budget.currency).toBe(singleEntry.disclosure.budget.currency);
}

describe('Housekeeping many',()=>{
  it('a. saves three category suggestions at once',async()=>{
    await addCorrection({id:'bakery',merchant:'Bakery',category:'Restaurants',untouchedMinor:-1200,correctedMinor:-900});
    await addCorrection({id:'pharmacy',merchant:'Pharmacy',category:'Health',untouchedMinor:-800,correctedMinor:-600});
    const categories=(await list()).filter((proposal):proposal is Extract<HousekeepingProposal,{kind:'category'}>=>proposal.kind==='category');
    expect(categories.map(proposal=>proposal.category).sort()).toEqual(['Health','Restaurants','Skin Care']);
    const chosen=['Skin Care','Restaurants','Health'].map(name=>categories.find(proposal=>proposal.category===name)!.id);
    const choice=many(chosen);
    const {proof,disclosure,disclosures,apply}=await preview(choice);
    expect(disclosures).toHaveLength(3);
    expect(disclosures?.map(item=>item.proposal.kind)).toEqual(['category','category','category']);
    expect(disclosures?.map(item=>item.proposal.rows[0].id)).toEqual(['s','bakery','pharmacy']);
    expect(disclosures?.map(item=>item.choice)).toEqual(chosen.map(proposalId=>({decision:'selected',proposalId})));
    expect(disclosure).toEqual(disclosures?.[0]);
    const saved=await ok<ApplyResult>(apply);
    expect(saved.operationIds).toHaveLength(3);
    expect(await category('s')).toBe('Skin Care');
    expect(await category('bakery')).toBe('Restaurants');
    expect(await category('pharmacy')).toBe('Health');
    expect(await count('annotation_revisions')).toBe(6);
    expect(await overrides()).toEqual([]);
    expect(await matches()).toEqual([]);
    const entries=await history();
    expect(entries).toHaveLength(3);
    expect(new Set(entries.map(entry=>entry.operationId))).toEqual(new Set(saved.operationIds));
    expect(entries.map(entry=>entry.disclosure.proposal).map(proposal=>proposal.kind==='category'?proposal.category:'').sort())
      .toEqual(['Health','Restaurants','Skin Care']);
    expect(entries.every(entry=>entry.disclosure.choice.decision==='selected')).toBe(true);
  });

  it('b. saves one category, one name and one double payment together',async()=>{
    const proposals=await list();
    const alias=byKind(proposals,'alias'),categoryProposal=byKind(proposals,'category'),duplicate=byKind(proposals,'duplicate');
    const chosen=[alias.id,categoryProposal.id,duplicate.id];
    const choice=many(chosen);
    const {disclosures,apply}=await preview(choice);
    expect(disclosures?.map(item=>[item.proposal.kind,item.choice.decision])).toEqual([
      ['alias','selected'],['category','selected'],['duplicate','link'],
    ]);
    expect(disclosures?.map(item=>item.choice)).toEqual([
      {decision:'selected',proposalId:alias.id},
      {decision:'selected',proposalId:categoryProposal.id},
      {decision:'link',proposalId:duplicate.id},
    ]);
    const saved=await ok<ApplyResult>(apply);
    expect(saved.operationIds).toHaveLength(3);
    expect(await merchant('a')).toBe('Metro');
    expect(await merchant('b')).toBe('Metro');
    expect(await category('s')).toBe('Skin Care');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    expect(await overrides()).toEqual([{transactionId:'b',merchant:'Metro',revision:1}]);
    expect(await count('annotation_revisions')).toBe(2);
    const entries=await history();
    expect(entries).toHaveLength(3);
    expect(new Set(entries.map(entry=>entry.operationId))).toEqual(new Set(saved.operationIds));
    expect(entries.map(entry=>entry.disclosure.proposal.kind).sort()).toEqual(['alias','category','duplicate']);
    expect(entries.find(entry=>entry.disclosure.proposal.kind==='duplicate')?.disclosure.choice)
      .toEqual({decision:'link',proposalId:duplicate.id});
  });

  it('c. saves nothing when one of three suggestions is out of date, checked in the database',async()=>{
    const proposals=await list();
    const chosen=[byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id];
    const choice=many(chosen);
    const {proof}=await preview(choice);
    await fixture.db.prepare("UPDATE transactions SET amount_minor=-5100 WHERE id='b'").run();
    const result=await call({...base,action:'apply',choice,proof,consent:true});
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({code:'preview_changed'});
    expect(await overrides()).toEqual([]);
    expect(await matches()).toEqual([]);
    expect(await journal()).toBe(0);
    expect(await count('annotation_revisions')).toBe(1);
    expect(await category('s')).toBe('Uncategorized');
    expect(await merchant('b')).toBe('Metro Inc');
    expect(await fixture.db.prepare("SELECT amount_minor AS amount FROM effective_transactions WHERE id='b'").first('amount')).toBe(-5100);
    expect(await history()).toEqual([]);
  });

  it('c2. writes every change and journal entry in one database batch, all or none',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const {apply}=await preview(choice);
    const {db}=fixture,batch=db.batch.bind(db);
    let calls=0;
    db.batch=async statements=>{calls++;return batch(statements);};
    await db.prepare(`CREATE TRIGGER interruption BEFORE INSERT ON pulse_review_operations
      WHEN (SELECT COUNT(*) FROM pulse_review_operations)>=1 BEGIN SELECT RAISE(ABORT,'interrupted'); END`).run();
    expect((await call(apply)).status).toBeGreaterThanOrEqual(400);
    expect(calls).toBe(1);
    expect(await overrides()).toEqual([]);
    expect(await matches()).toEqual([]);
    expect(await journal()).toBe(0);
    expect(await count('annotation_revisions')).toBe(1);
    expect(await category('s')).toBe('Uncategorized');
    expect(await merchant('a')).toBe('Metro');
    expect(await history()).toEqual([]);
    await db.prepare('DROP TRIGGER interruption').run();
    const first=await ok<ApplyResult>(apply);
    expect(await ok<ApplyResult>(apply)).toEqual(first);
    expect(calls).toBe(2);
    expect(await journal()).toBe(3);
    expect(await category('s')).toBe('Skin Care');
    expect(await merchant('b')).toBe('Metro');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    db.batch=batch;
  });

  it('d. saves once and returns the same answer when the same apply is sent twice',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const {proof,apply}=await preview(choice);
    const first=await call(apply);
    expect(first.status).toBe(200);
    const firstBody=await first.json() as ApplyResult;
    const second=await call(apply);
    expect(second.status).toBe(200);
    const secondBody=await second.json() as ApplyResult;
    expect(secondBody).toEqual(firstBody);
    expect(firstBody).toMatchObject({version:1,operation:'housekeeping',action:'apply',operationId:proof.nonce,undone:false});
    expect(firstBody.operationIds).toHaveLength(3);
    expect(await journal()).toBe(3);
    expect(await overrides()).toEqual([{transactionId:'b',merchant:'Metro',revision:1}]);
    expect(await count('annotation_revisions')).toBe(2);
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    expect(await history()).toHaveLength(3);
  });

  it('e. refuses the same payment in two suggestions and saves nothing',async()=>{
    await fixture.db.prepare(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
      VALUES('mi','a','2026-10-07','Bookshop Inc',-500,'CAD','Books','expense','confirmed','statement','mi','personal')`).run();
    const proposals=await list();
    const named=proposals.find((proposal):proposal is Extract<HousekeepingProposal,{kind:'alias'}>=>proposal.kind==='alias' && proposal.alias==='Bookshop Inc');
    const duplicate=byKind(proposals,'duplicate'),categoryProposal=byKind(proposals,'category');
    expect(named).toBeDefined();
    expect(named?.rows.map(row=>row.id).sort()).toEqual(['m','mi','p']);
    expect(duplicate.rows.map(row=>row.id).sort()).toEqual(['m','p']);
    // A non-overlapping pair of the same kind of choice is accepted first.
    const control=await call({...base,action:'preview',choice:many([categoryProposal.id,named!.id])});
    expect(control.status).toBe(200);
    const choice=many([named!.id,duplicate.id]);
    const refused=await call({...base,action:'preview',choice});
    expect(refused.status).toBe(400);
    const save=await call({...base,action:'apply',choice,proof:{nonce:crypto.randomUUID(),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)},consent:true});
    expect(save.status).toBe(400);
    expect(await journal()).toBe(0);
    expect(await overrides()).toEqual([]);
    expect(await matches()).toEqual([]);
    expect(await count('annotation_revisions')).toBe(1);
    expect(await history()).toEqual([]);
  });

  it('f. refuses a suggestion id that does not exist for this owner',async()=>{
    const proposals=await list();
    const alias=byKind(proposals,'alias'),categoryProposal=byKind(proposals,'category');
    const control=await call({...base,action:'preview',choice:many([alias.id,categoryProposal.id])});
    expect(control.status).toBe(200);
    const {proof}=await control.json() as PreviewResult;
    const missing='f'.repeat(64);
    expect(proposals.some(proposal=>proposal.id===missing)).toBe(false);
    const choice=many([alias.id,categoryProposal.id,missing]);
    const refusedPreview=await call({...base,action:'preview',choice});
    expect(refusedPreview.status).toBe(409);
    expect(await refusedPreview.json()).toMatchObject({code:'preview_changed'});
    const refusedApply=await call({...base,action:'apply',choice,proof,consent:true});
    expect(refusedApply.status).toBe(409);
    expect(await journal()).toBe(0);
    expect(await overrides()).toEqual([]);
    expect(await matches()).toEqual([]);
    expect(await count('annotation_revisions')).toBe(1);
    expect(await history()).toEqual([]);
  });

  it('g. refuses 1 id and 21 ids, and accepts 20 ids in the request check',async()=>{
    const proposals=await list();
    const alias=byKind(proposals,'alias'),categoryProposal=byKind(proposals,'category');
    const control=await call({...base,action:'preview',choice:many([alias.id,categoryProposal.id])});
    expect(control.status).toBe(200);
    const one=await call({...base,action:'preview',choice:many([alias.id])});
    expect(one.status).toBe(400);
    const hex=(index:number)=>index.toString(16).padStart(64,'0');
    const twenty=Array.from({length:20},(_,index)=>hex(index+1));
    const twentyReply=await call({...base,action:'preview',choice:many(twenty)});
    expect(twentyReply.status).toBe(409);
    const twentyOne=Array.from({length:21},(_,index)=>hex(index+1));
    const tooMany=await call({...base,action:'preview',choice:many(twentyOne)});
    expect(tooMany.status).toBe(400);
    const tooManyApply=await call({...base,action:'apply',choice:many(twentyOne),proof:{nonce:crypto.randomUUID(),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)},consent:true});
    expect(tooManyApply.status).toBe(400);
    expect(await journal()).toBe(0);
    expect(await history()).toEqual([]);
  });

  it('j. undoes all three together in one batch',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const {apply}=await preview(choice);
    const saved=await ok<ApplyResult>(apply);
    const ids=saved.operationIds!;
    expect(ids).toHaveLength(3);
    const undoChoice=undoMany(ids);
    const {proof,disclosures}=await preview(undoChoice);
    expect(disclosures).toHaveLength(3);
    expect(disclosures?.map(item=>item.choice.decision)).toEqual(['selected','selected','link']);
    const {db}=fixture,batch=db.batch.bind(db);
    let calls=0;
    db.batch=async statements=>{calls++;return batch(statements);};
    const undone=await ok<ApplyResult>({action:'apply',choice:undoChoice,proof,consent:true});
    expect(undone.operationIds).toEqual(ids);
    expect(undone.undone).toBe(true);
    expect(calls).toBe(1);
    db.batch=batch;
    expect(await merchant('b')).toBe('Metro Inc');
    expect(await category('s')).toBe('Uncategorized');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'dismissed',revision:2}]);
    const entries=await history();
    expect(entries.every(entry=>entry.undoneAt!==null)).toBe(true);
    // Sent again, the same undo returns the same answer and writes nothing twice.
    expect(await ok<ApplyResult>({action:'apply',choice:undoChoice,proof,consent:true})).toEqual(undone);
  });

  it('k. refuses undo of all when one payment changed since, and changes nothing',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const {apply}=await preview(choice);
    const saved=await ok<ApplyResult>(apply);
    const ids=saved.operationIds!;
    await fixture.db.prepare("UPDATE transaction_overrides SET merchant='My shop',revision=revision+1 WHERE transaction_id='b'").run();
    const undoChoice=undoMany(ids);
    const refused=await call({...base,action:'preview',choice:undoChoice});
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({code:'preview_changed'});
    const refusedApply=await call({...base,action:'apply',choice:undoChoice,proof:{nonce:crypto.randomUUID(),expiresAt:Math.floor(Date.now()/1000)+300,previewHash:'a'.repeat(64)},consent:true});
    expect(refusedApply.status).toBe(409);
    expect(await category('s')).toBe('Skin Care');
    expect(await merchant('b')).toBe('My shop');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    expect((await history()).every(entry=>entry.undoneAt===null)).toBe(true);
  });

  it('k2. refuses undo of all when a preview goes stale before apply, and changes nothing',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const saved=await ok<ApplyResult>((await preview(choice)).apply);
    const ids=saved.operationIds!;
    const undoChoice=undoMany(ids);
    const {proof}=await preview(undoChoice);
    await fixture.db.prepare("UPDATE transactions SET amount_minor=-5100 WHERE id='b'").run();
    const result=await call({...base,action:'apply',choice:undoChoice,proof,consent:true});
    expect(result.status).toBe(409);
    expect(await category('s')).toBe('Skin Care');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    expect((await history()).every(entry=>entry.undoneAt===null)).toBe(true);
  });

  it('l. refuses undo_many with 1 id, 21 ids, duplicates and another owner id',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const saved=await ok<ApplyResult>((await preview(choice)).apply);
    const ids=saved.operationIds!;
    const one=await call({...base,action:'preview',choice:undoMany([ids[0]])});
    expect(one.status).toBe(400);
    const dup=await call({...base,action:'preview',choice:undoMany([ids[0],ids[0]])});
    expect(dup.status).toBe(400);
    const uuid=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
    const tooMany=await call({...base,action:'preview',choice:undoMany(Array.from({length:21},(_,i)=>uuid(i+1)))});
    expect(tooMany.status).toBe(400);
    const missing=uuid(99);
    expect((await history()).some(entry=>entry.operationId===missing)).toBe(false);
    const foreign=await call({...base,action:'preview',choice:undoMany([ids[0],missing])});
    expect(foreign.status).toBe(409);
    expect(await foreign.json()).toMatchObject({code:'preview_changed'});
    expect((await history()).every(entry=>entry.undoneAt===null)).toBe(true);
    expect(await category('s')).toBe('Skin Care');
  });

  it('m. sends the whole set as one batch under the statement limit, verified by counting',async()=>{
    await addCorrection({id:'bakery',merchant:'Bakery',category:'Restaurants',untouchedMinor:-1200,correctedMinor:-900});
    await addCorrection({id:'pharmacy',merchant:'Pharmacy',category:'Health',untouchedMinor:-800,correctedMinor:-600});
    const categories=(await list()).filter((proposal):proposal is Extract<HousekeepingProposal,{kind:'category'}>=>proposal.kind==='category');
    const chosen=['Skin Care','Restaurants','Health'].map(name=>categories.find(proposal=>proposal.category===name)!.id);
    const {apply}=await preview(many(chosen));
    const {db}=fixture,batch=db.batch.bind(db);
    let calls=0,largest=0;
    db.batch=async statements=>{calls++;largest=Math.max(largest,statements.length);return batch(statements);};
    // Each category fix writes 2 statements per row plus one journal entry; the
    // whole set must arrive as a single batch. If the worker split it or looped
    // over single applies, calls would exceed 1.
    const saved=await ok<ApplyResult>(apply);
    expect(saved.operationIds).toHaveLength(3);
    expect(calls).toBe(1);
    expect(largest).toBeGreaterThan(3);
    expect(largest).toBeLessThanOrEqual(200);
    db.batch=batch;
    expect(await category('s')).toBe('Skin Care');
    expect(await category('bakery')).toBe('Restaurants');
    expect(await category('pharmacy')).toBe('Health');
  });

  it('m2. refuses a single suggestion whose checkpoint is too large, and saves nothing',async()=>{
    const proposals=await list();
    const alias=byKind(proposals,'alias');
    // Pad one payment merchant so its checkpoint JSON exceeds 65400 bytes.
    await fixture.db.prepare("UPDATE transactions SET merchant=? WHERE id='b'").bind('x'.repeat(70000)).run();
    const choice:ReviewSelection={decision:'selected',proposalId:alias.id};
    const previewed=await call({...base,action:'preview',choice});
    // Preview may succeed; apply must refuse through assertCheckpointSize.
    if(previewed.status===200){
      const {proof}=await previewed.json() as PreviewResult;
      const applied=await call({...base,action:'apply',choice,proof,consent:true});
      expect(applied.status).toBe(400);
    }else{
      expect(previewed.status).toBeGreaterThanOrEqual(400);
    }
    expect(await journal()).toBe(0);
    expect(await overrides()).toEqual([]);
  });

  it('h. undoes each saved entry alone',async()=>{
    const proposals=await list();
    const choice=many([byKind(proposals,'alias').id,byKind(proposals,'category').id,byKind(proposals,'duplicate').id]);
    const {apply}=await preview(choice);
    const saved=await ok<ApplyResult>(apply);
    const [aliasId,categoryId,duplicateId]=saved.operationIds!;
    expect([aliasId,categoryId,duplicateId]).toHaveLength(3);
    expect(new Set([aliasId,categoryId,duplicateId]).size).toBe(3);
    await undo(aliasId);
    expect(await merchant('b')).toBe('Metro Inc');
    expect(await category('s')).toBe('Skin Care');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    const afterFirst=await history();
    const state=(entries:ReviewHistory[])=>new Map(entries.map(entry=>[entry.operationId,entry.undoneAt]));
    expect(state(afterFirst).get(aliasId)).not.toBeNull();
    expect(state(afterFirst).get(categoryId)).toBeNull();
    expect(state(afterFirst).get(duplicateId)).toBeNull();
    await undo(categoryId);
    expect(await category('s')).toBe('Uncategorized');
    expect(await merchant('b')).toBe('Metro Inc');
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'confirmed',revision:1}]);
    const afterSecond=await history();
    expect(state(afterSecond).get(categoryId)).not.toBeNull();
    expect(state(afterSecond).get(duplicateId)).toBeNull();
    await undo(duplicateId);
    expect(await matches()).toEqual([{manualId:'m',bankId:'p',decision:'dismissed',revision:2}]);
    const afterThird=await history();
    expect(afterThird).toHaveLength(3);
    expect(afterThird.every(entry=>entry.undoneAt!==null)).toBe(true);
  });

  it('i. keeps the list and history for an old client in today\'s form, compared field by field',async()=>{
    await addCorrection({id:'bakery',merchant:'Bakery',category:'Restaurants',untouchedMinor:-1200,correctedMinor:-900});
    const listReply=await ok<Record<string,unknown>>({action:'list'});
    expect(Object.keys(listReply).sort()).toEqual(['action','operation','proposals','version']);
    const baselineList=await list();
    const baselineBakery=baselineList.find(proposal=>proposal.kind==='category' && proposal.category==='Restaurants');
    expect(baselineBakery).toBeDefined();
    baselineList.forEach(expectProposalShape);
    const alias=byKind(baselineList,'alias'),categoryProposal=byKind(baselineList,'category'),duplicate=byKind(baselineList,'duplicate');
    const singleChoice:ReviewChoice={decision:'selected',proposalId:alias.id};
    const singlePreviewReply=await call({...base,action:'preview',choice:singleChoice});
    expect(singlePreviewReply.status).toBe(200);
    const singlePreviewBody=await singlePreviewReply.json() as Record<string,unknown>;
    expect(Object.keys(singlePreviewBody).sort()).toEqual(['action','disclosure','operation','proof','version']);
    expect(singlePreviewBody).not.toHaveProperty('disclosures');
    const single=singlePreviewBody as unknown as PreviewResult;
    const singleApplyReply=await call({...base,action:'apply',choice:singleChoice,proof:single.proof,consent:true});
    expect(singleApplyReply.status).toBe(200);
    const singleSaved=await singleApplyReply.json() as ApplyResult;
    expect(Object.keys(singleSaved).sort()).toEqual(['action','operation','operationId','undone','version']);
    expect(singleSaved).toEqual({version:1,operation:'housekeeping',action:'apply',operationId:single.proof.nonce,undone:false});
    expect(singleSaved).not.toHaveProperty('operationIds');
    const firstHistory=await ok<Record<string,unknown>>({action:'history'});
    expect(Object.keys(firstHistory).sort()).toEqual(['action','history','operation','version']);
    const singleEntry=(await history()).find(entry=>entry.operationId===singleSaved.operationId)!;
    expect(Object.keys(singleEntry).sort()).toEqual(ENTRY_KEYS);
    expect(Object.keys(singleEntry.disclosure).sort()).toEqual(DISCLOSURE_KEYS);
    expect(Object.keys(singleEntry.disclosure.budget).sort()).toEqual(BUDGET_KEYS);
    expect(Object.keys(singleEntry.disclosure.choice).sort()).toEqual(['decision','proposalId']);
    expect(singleEntry.disclosure.choice).toEqual(singleChoice);
    await undo(singleSaved.operationId);
    const afterUndoList=await list();
    expect(afterUndoList.map(proposal=>proposal.id)).toEqual(baselineList.map(proposal=>proposal.id));
    expect(shapeOf(afterUndoList)).toEqual(shapeOf(baselineList));

    const remaining=baselineList.find(proposal=>proposal.kind==='category' && proposal.id!==categoryProposal.id);
    expect(remaining).toBeDefined();
    const manyChoice=many([alias.id,categoryProposal.id,duplicate.id]);
    const {apply}=await preview(manyChoice);
    const saved=await ok<ApplyResult>(apply);
    const afterManyList=await list();
    expect(afterManyList).toEqual([remaining]);
    expect(Object.keys(await ok<Record<string,unknown>>({action:'list'})).sort()).toEqual(['action','operation','proposals','version']);
    afterManyList.forEach(expectProposalShape);
    const historyReply=await ok<Record<string,unknown>>({action:'history'});
    expect(Object.keys(historyReply).sort()).toEqual(['action','history','operation','version']);
    const entries=await history();
    const created=entries.filter(entry=>saved.operationIds!.includes(entry.operationId));
    expect(created).toHaveLength(3);
    for(const entry of entries) expectEntryKeyShapes(entry,singleEntry);
    const originals=new Map(afterUndoList.map(proposal=>[proposal.id,proposal]));
    for(const entry of created) expectCreatedEntryMatchesOriginal(entry,{singleEntry,originals});
    // Every row of every saved entry is in the same form as a single entry, field for field.
    for(const entry of created) expectCreatedEntryFields(entry,singleEntry);
  });
});
