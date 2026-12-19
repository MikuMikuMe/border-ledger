import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hash=value=>createHash('sha256').update(value).digest('hex');
const rows=async(db,sql)=>(await db.prepare(sql).all()).results.map(row=>({...row}));
const alias={alias:'Metro Inc',canonical:'Metro',source:'user'};

async function checkHistory(db,api,editRevision){
  const original=await rows(db,'SELECT id,merchant,amount_minor,currency FROM transactions ORDER BY id');
  assert.deepEqual(original.map(row=>Object.values(row)),[
    ['owner-tx-1','Metro Inc',-10000,'CAD'],['owner-tx-2','owner',-8800,'CNY'],['owner-tx-3','Refund',1000,'CNY'],
    ['second-tx-1','second',-900,'CAD'],['second-tx-2','second',-900,'CAD'],
  ]);
  const history=await rows(db,'SELECT transaction_id,revision FROM transaction_override_operations ORDER BY revision');
  assert.deepEqual(history,Array.from({length:editRevision},(_,i)=>({transaction_id:'owner-tx-1',revision:i+1})));
  const override=await db.prepare("SELECT revision FROM transaction_overrides WHERE transaction_id='owner-tx-1'").first();
  assert.equal(override?.revision??0,editRevision);
  const snapshot=await api('/ledger/snapshot');
  const entries=snapshot.transactions.map(t=>[t.id,t.currency,t.signedMinorUnits]).sort();
  const expected=[['owner-tx-2','CNY',8800],['owner-tx-3','CNY',-1000]];
  if(editRevision!==2)expected.unshift(['owner-tx-1','CAD',editRevision?10100:10000]);
  assert.deepEqual(entries,expected);
  assert.equal(snapshot.timeZone,'Asia/Shanghai');
  assert.deepEqual(await rows(db,'PRAGMA foreign_key_check'),[]);
  return {originalSha256:hash(JSON.stringify(original)),editRevision:override?.revision??0,entries};
}

async function checkExport(api,revision){
  const csv=await api('/exports/transactions?selection=all');
  const lines=[
    'Id,AccountId,Date,Merchant,Category,Kind,Status,Source,AmountMinor,Currency,Note,Fingerprint,BankReference',
    'owner-tx-2,owner-account,2026-10-24,owner,Food,expense,confirmed,manual,-8800,CNY,,owner-fp-2,',
    'owner-tx-3,owner-account,2026-10-24,Refund,Food,refund,confirmed,manual,1000,CNY,,owner-fp-3,',
  ];
  if(revision!==2)lines.splice(1,0,revision
    ?'owner-tx-1,owner-account,2026-10-24,Metro corrected,Food,expense,confirmed,manual,-10100,CAD,corrected,owner-fp-1,'
    :'owner-tx-1,owner-account,2026-10-24,Metro Inc,Food,expense,confirmed,manual,-10000,CAD,,owner-fp-1,');
  assert.equal(csv,lines.join('\n')+'\n');
  return {exportSha256:hash(csv),exported:lines.length-1};
}

async function checkBudget(api,{revision,mode,editRevision}){
  const tracking=await api('/budget/view?month=2026-10&mode=tracking');
  const envelope=await api('/budget/view?month=2026-10&mode=envelope');
  assert.deepEqual([tracking.mode,envelope.mode],['tracking','envelope']);
  for(const view of [tracking,envelope]){
    assert.deepEqual([view.settings.preferredMode,view.settings.revision,view.settings.currency],[mode,revision,'CAD']);
    const foreign=view.activity.filter(row=>row.sourceCurrency==='CNY');
    assert.deepEqual(foreign.map(row=>[row.id,row.rateDate,row.activityMinor]),[
      ['owner-tx-2','2026-10-24',-1672],['owner-tx-3','2026-10-24',190],
    ]);
  }
  const food=envelope.summary.categories.find(category=>category.category==='Food');
  const spent=tracking.summary.actualExpenseMinor;
  assert.equal(spent,[11482,11582,1482,11582][editRevision]);
  assert.deepEqual([tracking.summary.plannedExpenseMinor,food.assignedMinor,food.availableMinor],[50000,7500,7500-spent]);
  return {spent,mode:tracking.settings.preferredMode,budgetRevision:tracking.settings.revision,
    tracking:tracking.summary.plannedExpenseMinor,envelope:food.assignedMinor};
}

async function checkSettings(db,api,{decoder,personalized}){
  if(personalized){
    assert.deepEqual((await api('/analysis/merchants')).aliases,[alias]);
    assert.deepEqual(await api('/analysis/preferences'),{merchantSummary:true,transactionDetails:false,revision:2});
  }
  const settings=await api('/preferences');
  assert.deepEqual([settings.preferredCurrency,settings.reportingTimezone,settings.weekStart,settings.revision],['CAD','Asia/Shanghai',0,1]);
  const parsed=decoder(JSON.stringify(await api('/categories')));
  assert.deepEqual(parsed.categories.map(row=>row.name).sort(),['Food','Skin Care']);
  const stored=await rows(db,`SELECT c.name,a.sharing_confirmed,l.reporting_timezone FROM categories c
    JOIN ai_credentials a USING(ledger_id) JOIN ledger_preferences l USING(ledger_id)
    WHERE c.ledger_id='personal' AND c.name='Skin Care' AND a.user_id='owner'`);
  assert.deepEqual(stored.map(row=>Object.values(row)),[['Skin Care',0,'Asia/Shanghai']]);
  if(!personalized)return stored[0];
  const learned=await rows(db,`SELECT m.alias,m.canonical,p.merchant_summary,p.transaction_details,p.revision FROM merchant_aliases m
    JOIN ai_analysis_preferences p USING(ledger_id) WHERE m.ledger_id='personal' AND p.user_id='owner'`);
  assert.deepEqual(learned.map(row=>Object.values(row)),[['Metro Inc','Metro',1,0,2]]);
  return {...stored[0],...learned[0]};
}

async function pulseState(db,forgotten){
  const counts=await db.prepare(`SELECT (SELECT count(*) FROM pulse_permissions) AS permits,
    (SELECT count(*) FROM pulse_sharing) AS sharing,(SELECT count(*) FROM pulse_memory) AS memories`).first();
  assert.deepEqual({...counts},{permits:0,sharing:0,memories:0});
  const profile=await db.prepare("SELECT revision,forget_generation FROM pulse_settings WHERE ledger_id='personal' AND user_id='owner'").first();
  assert.deepEqual(profile&&[profile.revision,profile.forget_generation],forgotten?[3,1]:null);
  return {...counts,profileRevision:profile?.revision??null,forgetGeneration:profile?.forget_generation??null};
}

export async function ledgerState(db,api,state){
  return {name:state.name,...await checkHistory(db,api,state.editRevision),...await checkExport(api,state.editRevision),
    ...await checkBudget(api,state),settings:await checkSettings(db,api,state),
    ...state.migrated?await pulseState(db,state.forgotten):{}};
}
