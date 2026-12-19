import {afterEach, expect, it, vi} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {seedRouteTenants, routeRequest, callRoute} from './helpers/tenant-routes';
import {appendAnnotationRevision,readLatestAnnotation} from '../worker/annotation-store';
import {readLedgerReport} from '../worker/ledger-reports';
import {OWNER_LEDGER} from './helpers/tenants';
import {connectionPublicationStatements} from '../worker/plaid-connection-store';
import {encryptAccessToken,mapPlaidTransaction} from '../worker/plaid';
import {plaidTransactionStatements,removePlaidTransactionStatement} from '../worker/plaid-transactions';

vi.mock('jose',async(original)=>({...await original<typeof import('jose')>(),
  jwtVerify:async(sub:string)=>({payload:{sub,iss:'https://access.example.com',aud:'tenant-route-audience'}})}));

const fixtures:ReturnType<typeof createSqliteD1Fixture>[]=[];
afterEach(()=>{for(const fixture of fixtures.splice(0))fixture.close();});
const target={transactionId:'owner-tx-1'};
const edit={...target,requestId:'edit-operation-001',accountId:'owner-account',date:'2026-10-25',merchant:'Edited',amount:'12.34',currency:'CAD',category:'Food',kind:'expense',note:'Private note',expectedRevision:0,expectedAnnotationRevision:0};

async function setup(){
  const fixture=createSqliteD1Fixture();fixtures.push(fixture);
  const {db}=fixture;
  const {env,tokens}=await seedRouteTenants(db);
  await db.prepare("UPDATE transactions SET source='plaid',plaid_item_id='item',provider_transaction_id='remote' WHERE id='owner-tx-1'").run();
  const route=(action:string,body?:unknown,user='owner',mobile=false)=>callRoute(env,routeRequest(
    (mobile?'/api/mobile/v1':'/api')+'/transactions'+action,mobile?{token:tokens.get(user)!}:{web:user+'-subject'},body?'POST':'GET',body));
  const mutate=(action:string,revision:number)=>route('/by-id/'+action,{...target,expectedRevision:revision,requestId:action+'-operation-001'});
  const totals=async()=> (await readLedgerReport(db,OWNER_LEDGER,{from:edit.date,to:edit.date,currency:'CAD'})).currencyTotals;
  const age=async(delta:string)=>{
    const prepare=db.prepare.bind(db);
    const frozen='2027-10-24 12:00:00';
    db.prepare=sql=>prepare(sql.replaceAll("julianday('now')","julianday('"+frozen+"')"));
    await db.prepare("UPDATE transaction_overrides SET deleted_at=datetime(?,'-365 days',?) WHERE transaction_id='owner-tx-1'").bind(frozen,delta).run();
  };
  return {route,mutate,totals,age,db};
}

it('keeps original facts stable when an annotation reclassifies a statement on both clients',async()=>{
  const {route,db}=await setup();
  await db.prepare("UPDATE transactions SET source='statement' WHERE id='owner-tx-1'").run();
  const readOriginal=async(mobile:boolean)=>(await route('/original',target,'owner',mobile)).json();
  const before=await readOriginal(false);
  await appendAnnotationRevision(db,OWNER_LEDGER,{...target,id:'annotation-1',revision:1,authorSubjectHash:'synthetic',category:'Travel',note:'Private'});
  for(const mobile of [false,true])expect(await readOriginal(mobile)).toEqual(before);
  expect(before).toEqual({merchant:'owner',date:'2026-10-24',accountId:'owner-account',kind:'expense',currency:'CAD',amountMinor:'-100'});
  expect(await readLatestAnnotation(db,OWNER_LEDGER,target.transactionId)).toMatchObject({category:'Travel',note:'Private',revision:1});
  expect(await (await route('?id=owner-tx-1')).json()).toMatchObject({transactions:[{category:'Travel',note:'Private',annotation_revision:1}]});
  expect(await (await route('',undefined,'owner',true)).json()).toMatchObject({items:expect.arrayContaining([expect.objectContaining({id:target.transactionId,category:'Travel',note:'Private',revision:1})])});
});

it('edits imported activity and restores just inside 365 days with equal client totals and unchanged source',async()=>{
  const {route,mutate,age,totals}=await setup();
  expect((await route('/by-id/edit',edit)).status).toBe(200);
  for(const mobile of [false,true]){
    const original=await route('/original',target,'owner',mobile);
    expect(original.status).toBe(200);
    expect(await original.json()).toEqual({merchant:'owner',date:'2026-10-24',accountId:'owner-account',kind:'expense',currency:'CAD',amountMinor:'-100'});
  }
  expect(await totals()).toMatchObject([{confirmedMinorUnits:1234}]);
  expect((await mutate('delete',1)).status).toBe(200);
  expect(await totals()).toEqual([]);
  expect((await route('/original',target)).status).toBe(404);
  await age('+1 seconds');
  expect(await (await route('/deleted')).json()).toMatchObject({items:[{merchant:'Edited',revision:2}]});
  expect((await mutate('restore',2)).status).toBe(200);
  expect(await totals()).toMatchObject([{confirmedMinorUnits:1234}]);
  expect(await (await route('')).json()).toMatchObject({transactions:expect.arrayContaining([expect.objectContaining({merchant:'Edited',amount_minor:-1234,override_revision:3})])});
  expect(await (await route('',undefined,'owner',true)).json()).toMatchObject({items:expect.arrayContaining([expect.objectContaining({merchant:'Edited',amountMinor:-1234,editRevision:3})])});
});

it.each(['+0 seconds','-1 seconds'])('rejects expiry at 365 days and later %s and never revives after a sync retry',async delta=>{
  const {mutate,age,route,db}=await setup();
  expect((await mutate('delete',0)).status).toBe(200);
  await age(delta);
  expect(await (await route('/deleted')).json()).toEqual({items:[]});
  expect((await mutate('restore',1)).status).toBe(409);
  await removePlaidTransactionStatement(db,OWNER_LEDGER,'item','remote').run();
  const publication=await connectionPublicationStatements(db,OWNER_LEDGER,{providerItemId:'activity-provider',institution:'Example',
    ...await encryptAccessToken('synthetic','AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'),
    accounts:[{providerAccountId:'activity-account',name:'Bank',currency:'CAD',kind:'chequing',mask:null,subtype:null}]});
  await db.batch(publication.statements);
  await db.prepare("UPDATE transactions SET plaid_item_id=?,account_id='plaid-activity-account' WHERE id='owner-tx-1'").bind(publication.itemId).run();
  const mapped=mapPlaidTransaction({transaction_id:'remote',account_id:'activity-account',amount:12,iso_currency_code:'CAD',date:'2026-10-24',name:'Duplicate',pending:false},
    {accountId:'plaid-activity-account',itemId:publication.itemId})!;
  for(let i=0;i<2;i++)await db.batch((await plaidTransactionStatements(db,OWNER_LEDGER,mapped)).statements);
  expect(await db.prepare("SELECT id FROM effective_transactions WHERE provider_transaction_id='remote'").first()).toBeNull();
  expect(await db.prepare("SELECT id FROM effective_transactions WHERE id='owner-tx-1'").first()).toBeNull();
  expect(await db.prepare("SELECT revision FROM transaction_overrides WHERE transaction_id='owner-tx-1'").first()).toEqual({revision:1});
});

it('isolates originals, rejects malformed ids, cross-ledger writes and competing edits',async()=>{
  const {route}=await setup();
  for(const mobile of [false,true]){
    expect((await route('/original',target,'second',mobile)).status).toBe(404);
    expect((await route('/original',{transactionId:[]},'owner',mobile)).status).toBe(400);
  }
  expect((await route('/by-id/edit',edit,'second')).status).toBe(409);
  expect((await route('?offset=-1')).status).toBe(400);
  expect(await (await route('?id=second-tx-1')).json()).toEqual({transactions:[]});
  expect((await route('/by-id/edit',edit)).status).toBe(200);
  expect((await route('/by-id/edit',{...edit,merchant:'Stale',requestId:'competing-edit-001'})).status).toBe(409);
});
