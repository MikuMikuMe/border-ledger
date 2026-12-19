import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createServer,normalizePath} from 'vite';
import {createSqliteD1Fixture} from '../../../tests/helpers/sqlite-d1.ts';
import {ledgerState} from './mixed-ledger-state.mjs';

const baseline='7d4eaa5bcf30b796fc53f2fb1dd86a5cd9d3efa4';
const read=path=>readFileSync(path,'utf8');

function unpackBaseline(root){
  const input=execFileSync('git',['archive',baseline,'worker','src/domain','shared','contracts',
    'mobile/src/features/finance/categoryServices.ts','mobile/src/features/finance/transactionDraft.ts',
    'tests/helpers/tenant-routes.ts','tests/helpers/tenants.ts'],{maxBuffer:16*1024*1024});
  execFileSync('tar',['-xf','-','-C',root],{input});
  const bridge='worker/pulse-bridge.ts';
  copyFileSync(bridge,join(root,bridge));
}

const month='2026-10';
const day=month+'-24';
const selection={provider:'openai',mode:'budget',from:month+'-01',to:month+'-31',detail:false};
const alias={alias:'Metro Inc',canonical:'Metro',source:'user'};
const byId='/transactions/by-id/';

function client(worker,{env,tokens},routeRequest){
  return async (path,method='GET',body,status=200)=>{
    const request=routeRequest('/api/mobile/v1'+path,{token:tokens.get('owner')},method,body);
    const response=await worker.fetch(request,env);
    assert.equal(response.status,status,method+' '+path+' returned '+response.status+(response.status===status?'':' '+await response.clone().text()));
    return response.headers.get('content-type')?.startsWith('text/csv')?response.text():response.json();
  };
}

async function seedHistory(snapshot,prior){
  const {warmFxSnapshot}=await prior('worker/ledger-reports.ts');
  snapshot.exec(`
    INSERT INTO account_currencies(account_id,currency,ledger_id) VALUES('owner-account','CNY','personal');
    UPDATE transactions SET amount_minor=-10000,merchant='Metro Inc' WHERE id='owner-tx-1';
    UPDATE transactions SET amount_minor=-8800,currency='CNY' WHERE id='owner-tx-2';
    INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
    VALUES ('owner-tx-3','personal','owner-account','2026-10-24','Refund',1000,'CNY','Food','refund','confirmed','manual','owner-fp-3');
  `);
  await warmFxSnapshot(snapshot.db,day,{fetcher:async()=>Response.json([
    {date:day,base:'EUR',quote:'CNY',rate:10},{date:day,base:'EUR',quote:'CAD',rate:1.9},
  ])});
}

async function seedPlan(api){
  await api('/preferences','PATCH',{expectedRevision:0,reportingTimezone:'Asia/Shanghai',weekStart:0,preferredCurrency:'CAD'});
  await api('/categories','POST',{name:'Skin Care'},201);
  await api('/budget/settings','PUT',{currency:'CAD',startMonth:month});
  await api('/budget/allocations','PUT',{month,category:'Food',assignedMinor:7500});
  await api('/budget/tracking-plans','PUT',{month,category:'Food',direction:'expense',plannedMinor:50000,expectedRevision:1,operationId:'tracking-plan'});
  await api('/budget/mode','PUT',{mode:'tracking',expectedRevision:2,operationId:'select-tracking'});
  await api('/analysis/configuration','PUT',{provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',model:'fixture',credential:'synthetic-key'});
}

async function personalize(api){
  await api('/analysis/preferences','PUT',{merchantSummary:true,transactionDetails:false,expectedRevision:1});
  await api('/analysis/merchants','PUT',alias);
}

async function mixedClients({prior,current},snapshot){
  const old=await prior('tests/helpers/tenant-routes.ts');
  const modern=await current('tests/helpers/tenant-routes.ts');
  const tenants=await old.seedRouteTenants(snapshot.db);
  tenants.env.AI_CREDENTIAL_ENCRYPTION_KEY='ab'.repeat(32);
  const previous=(await prior('worker/index.ts')).default;
  const bridge=(await prior('worker/pulse-bridge.ts')).default;
  const candidate=(await current('worker/index.ts')).default;
  assert.notEqual(previous.fetch,candidate.fetch);
  const paused={...tenants,env:{...tenants.env,PULSE_PROVIDER_MODE:'paused'}};
  return {
    original:client(previous,tenants,old.routeRequest),legacy:client(previous,tenants,modern.routeRequest),
    bridge:client(bridge,tenants,modern.routeRequest),upgrade:client(candidate,tenants,old.routeRequest),
    active:client(candidate,tenants,modern.routeRequest),rollback:client(candidate,paused,modern.routeRequest),
  };
}

async function verifyPreview({legacy,active},current){
  const {requireBudgetPreview}=await current('shared/analysis-compatibility.ts');
  const old=await legacy('/analysis/preview','POST',selection);
  const preview=await active('/analysis/preview','POST',selection);
  const envelope=old.summary.budget.summary.categories.find(row=>row.category==='Food');
  assert.equal(envelope.assignedMinor,7500);
  assert.equal(old.budgetRevision,undefined);
  assert.throws(()=>requireBudgetPreview(selection.mode,old),/updated server/);
  requireBudgetPreview(selection.mode,preview);
  assert.equal(preview.summary.budget.mode,'tracking');
  assert.equal(preview.summary.budget.summary.plannedExpenseMinor,50000);
  assert.equal(preview.budgetRevision,3);
  const missing=await legacy('/analysis/pulse','POST',{version:1,operation:'read'},404);
  assert.equal(missing.code,'not_found');
  return {legacyPreviewRejected:true,legacyAssigned:envelope.assignedMinor,trackingPlan:preview.summary.budget.summary.plannedExpenseMinor,
    legacyPulse:missing.code,selectedRevision:preview.budgetRevision};
}

async function forgetPreference(api,current){
  const {mobilePulsePreferences}=await current('mobile/src/features/pulse/preferences.ts');
  const session=mobilePulsePreferences({executePulse:async input=>JSON.stringify(await api('/analysis/pulse','POST',JSON.parse(input)))});
  try {
    const initial=await session.read();
    assert.deepEqual([initial.revision,initial.forgetGeneration,initial.memory.length],[1,0,0]);
    const review=await session.review({remember:{origin:'explicit',expiresAt:Math.floor(Date.now()/1000)+3600,value:{type:'summary',frequency:'weekly'}}});
    const saved=await review.approve();
    assert.deepEqual([saved.revision,saved.memory.length],[2,1]);
    const cleared=await (await session.review({clearAll:true})).approve();
    assert.deepEqual([cleared.revision,cleared.forgetGeneration,cleared.memory.length],[3,1,0]);
  } finally {session.close();}
}

async function oldClientEdit(api,prior){
  const {transactionDraft}=await prior('mobile/src/features/finance/transactionDraft.ts');
  const row=(await api('/transactions')).items.find(item=>item.id==='owner-tx-1');
  const draft=transactionDraft({...row,occurredAt:row.date,sourceAmountMinor:String(row.amountMinor)});
  assert.equal(draft.amount,'100.00');
  const edit={...draft,transactionId:row.id,requestId:'old-client-correction',expectedRevision:row.editRevision,
    expectedAnnotationRevision:row.revision,merchant:'Metro corrected',amount:'101.00',note:'corrected'};
  assert.equal((await api(byId+'edit','POST',edit)).revision,1);
  assert.equal((await api(byId+'edit','POST',edit)).revision,1);
  return edit;
}

export async function withMixedWorkers(scratch,run){
  const root=mkdtempSync(join(resolve(scratch),'prior-'));
  try {
    unpackBaseline(root);
    const schema=read(join(root,'worker/schema.sql'));
    const migrations=readdirSync('worker/migrations').filter(name=>name.endsWith('.sql')&&!existsSync(join(root,'worker/migrations',name))).sort();
    assert.deepEqual(migrations.slice(0,2),['0042-ai-analysis-preferences.sql','0043-merchant-aliases.sql']);
    const fixture=()=>createSqliteD1Fixture(schema);
    const migrate=snapshot=>{
      for(const name of migrations)snapshot.exec('BEGIN;\n'+read('worker/migrations/'+name)+'\nCOMMIT;');
    };
    const vite=await createServer({configFile:false,envDir:false,cacheDir:join(root,'.cache'),
      server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
    try {
      const prior=file=>vite.ssrLoadModule('/@fs/'+normalizePath(join(root,file)));
      const current=file=>vite.ssrLoadModule('/'+file);
      return await run({prior,current,fixture,migrate,baseline});
    } finally {await vite.close();}
  } finally {rmSync(root,{recursive:true,force:true});}
}

async function rejectStale(api,edit){
  const conflict=await api(byId+'edit','POST',{...edit,amount:'2.00',requestId:'stale-client-retry'},409);
  const mode=await api('/budget/mode','PUT',{mode:'envelope',expectedRevision:3,operationId:'obsolete-mode'},409);
  assert.equal(mode.code,'budget_conflict');
  assert.equal(conflict.code,'revision_conflict');
  return {stalePlan:mode.code,staleEdit:conflict.code};
}

async function recover({active,rollback},capture){
  const transactionId='owner-tx-1';
  await active(byId+'delete','POST',{transactionId,requestId:'mixed-delete-request',expectedRevision:1});
  await capture('deleted',rollback,{revision:7,editRevision:2});
  const {items}=await rollback('/transactions/deleted');
  assert.deepEqual(items.map(row=>[row.id,row.amountMinor,row.revision]),[[transactionId,-10100,2]]);
  const preview=await rollback('/analysis/preview','POST',selection);
  const blocked=await rollback('/analysis/run','POST',{...selection,configurationRevision:preview.configurationRevision,
    budgetRevision:preview.budgetRevision,confirmed:true},503);
  assert.equal(blocked.code,'maintenance');
  await rollback(byId+'restore','POST',{transactionId,requestId:'mixed-restore-request',expectedRevision:2});
  await capture('rollback',rollback,{revision:8,editRevision:3});
  assert.deepEqual((await active('/transactions/deleted')).items,[]);
  await capture('re-upgrade',active,{revision:8,editRevision:3});
  return {rollbackSend:blocked.code,restored:items[0].id};
}

async function exercise(versions,snapshot,scenario){
  const clients=await mixedClients(versions,snapshot);
  const {original,bridge,legacy,upgrade,active}=clients;
  const category='mobile/src/features/finance/categoryServices.ts';
  const oldDecoder=(await versions.prior(category)).parseCategorySnapshot;
  const decoder=(await versions.current(category)).parseCategorySnapshot;
  const phases=[];
  const state={decoder,revision:3,editRevision:0,mode:'tracking',migrated:false,personalized:false,forgotten:false};
  const capture=async(name,api,changes={})=>phases.push(await ledgerState(snapshot.db,api,{...state,name,...changes}));
  await seedHistory(snapshot,versions.prior);
  await seedPlan(original);
  await capture('prior',original,{decoder:oldDecoder});
  await capture('bridge',bridge);
  versions.migrate(snapshot);
  state.migrated=true;
  await capture('migrated',bridge);
  await capture('new-client-prior-worker',legacy);
  const preview=await verifyPreview(clients,versions.current);
  await personalize(active);
  state.personalized=true;
  await capture('upgrade',upgrade,{decoder:oldDecoder});
  await forgetPreference(active,versions.current);
  state.forgotten=true;
  const edit=await oldClientEdit(upgrade,versions.prior);
  const rejected=scenario==='failure'?await rejectStale(active,edit):{};
  state.editRevision=1;
  await capture('old-client-edit',active,{revision:4});
  await upgrade('/budget/mode','PUT',{mode:'envelope',expectedRevision:4,operationId:'show-envelope'});
  await capture('sync-envelope',active,{revision:5,mode:'envelope'});
  await active('/budget/mode','PUT',{mode:'tracking',expectedRevision:5,operationId:'show-tracking'});
  await capture('sync-tracking',upgrade,{revision:6,decoder:oldDecoder});
  const recovery=await recover(clients,capture);
  assert.equal(phases.at(-1).exportSha256,phases.find(row=>row.name==='old-client-edit').exportSha256);
  return {baseline,phases,observations:{...preview,...rejected,...recovery},assertions:[
    'Pinned prior Worker and compatible bridge preserve authenticated ledger history',
    'Prior preview rejected and current preview uses the selected Tracking revision',
    'Both synced budget modes reconcile dated CAD and CNY amounts and refund',
    'Alias category preferences and sharing permissions survive each transition',
    'Recovery preserves Forget and restores the exact corrected export',
  ]};
}

export async function mixedLedger({scenario,scratch}){
  assert.ok(['happy','failure'].includes(scenario));
  return withMixedWorkers(scratch,async versions=>{
    const snapshot=versions.fixture();
    const fetch=globalThis.fetch;
    let outbound=0;
    globalThis.fetch=async()=>{outbound++;assert.fail('Unexpected external request');};
    try {
      const result=await exercise(versions,snapshot,scenario);
      assert.equal(outbound,0);
      result.observations.outbound=outbound;
      return result;
    } finally {
      globalThis.fetch=fetch;
      snapshot.close();
    }
  });
}

