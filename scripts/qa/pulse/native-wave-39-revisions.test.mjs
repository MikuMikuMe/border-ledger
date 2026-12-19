import test from 'node:test';
import assert from 'node:assert/strict';
import {decorate} from './native-wave-39-markers.mjs';
import {expected,installRevisions,verifyRevision,withRevisions} from './native-wave-39-revisions.mjs';

test('revisions are confined to the comparison probe after fixture initialization',()=>{
  const input=decorate("function initialize(data){\n    initializeServices(data);\n  }\n  function initializeServices(data) {\n}",false);
  const result=withRevisions(input);
  const start=result.indexOf("if(data.id.startsWith('comparison-'))");
  const script=result.indexOf('function installRevisions');
  assert(start>0&&script>start&&result.indexOf('function countMethods')>script);
  assert.throws(()=>withRevisions(result));
  assert.throws(()=>withRevisions('initializeServices(data)'));
  assert.throws(()=>withRevisions(input+input));
});

test('no unchanged or skipped category stage, reused stale permission or unknown route can pass',()=>{
  assert.equal(Object.keys(expected).length,10);
  verifyRevision('categories',{initial:'Manage Rent R4',pull:'Manage Rent R5',menu:'Manage Rent R6'});
  assert.throws(()=>verifyRevision('categories',{initial:'Rent R4',pull:'Rent R4',menu:'Rent R5'}));
  assert.throws(()=>verifyRevision('categories',{initial:'Rent R1',pull:'Rent R3',menu:'Rent R4'}));
  assert.throws(()=>verifyRevision('unknown',{}));
  const warning='Allow transaction details in provider settings before including them here. Review AI request';
  const refreshed={initial:warning,pull:'Review AI request',menu:warning};
  verifyRevision('ask-your-ledger',refreshed);
  assert.throws(()=>verifyRevision('ask-your-ledger',{...refreshed,pull:warning}));
  assert.throws(()=>verifyRevision('review',{initial:'Sephora R1',pull:'Sephora R1',menu:'Sephora R3'}));
  assert.throws(()=>verifyRevision('review',{initial:'Sephora R1',pull:'Sephora R1 Sephora R2',menu:'Sephora R3'}));
});

test('background tools reads may precede opening a page but cannot be counted as a refresh',()=>{
  const capture={initial:'Waiting to upload · 4',pull:'Waiting to upload · 5',menu:'Waiting to upload · 6'};
  verifyRevision('notification-capture',capture);
  assert.throws(()=>verifyRevision('notification-capture',{...capture,pull:capture.initial}));
  const devices={initial:'My phone R2',pull:'My phone R3',menu:'My phone R4'};
  verifyRevision('connected-devices',devices);
  assert.throws(()=>verifyRevision('connected-devices',{...devices,pull:devices.initial+' '+devices.pull}));
  const accounts={initial:'Everyday CAD R3',pull:'Everyday CAD R4',menu:'Everyday CAD R5'};
  assert.deepEqual(verifyRevision('accounts',accounts),{initial:3,pull:4,menu:5});
  assert.throws(()=>verifyRevision('accounts',{...accounts,pull:accounts.initial}));
  assert.throws(()=>verifyRevision('accounts',{...accounts,pull:accounts.menu}));
  assert.throws(()=>verifyRevision('accounts',{...accounts,pull:accounts.initial+' '+accounts.pull}));
});

function fixtures(){
  const original={merchant:'Maple',accountId:'everyday',amountMinor:'-1295'};
  const funds={cash:[{amountMinor:50000}],history:[{totals:{CAD:80000}}],totalByCurrency:{CAD:80000},revision:1};
  return {
    Review:{readAlerts:async()=>({items:[{sourceEvidence:{merchant:'Sephora'},revision:1}]})},
    Accounts:{readAccounts:async()=>({accounts:[{name:'Everyday CAD'}]})},
    Ledger:{readCategories:async()=>JSON.stringify({categories:[{name:'Rent'},{name:'Lease',parent:'Rent'}]})},
    Budget:{readSettings:async()=>'{"settings":{}}',readModeView:async()=>JSON.stringify({settings:{},summary:{cashMinor:350000,unassignedMinor:315120},balances:[{sourceMinor:350000,amountMinor:350000}]})},
    Files:{readImportRows:async()=>({items:[original]})},
    Preferences:{getSnapshot:async()=>({appearanceMode:'System'})},
    CaptureDevices:{getRuntimeHealth:async()=>({pendingCount:2,storedIntakeCount:2}),readDevices:async()=>[{name:'My phone'}]},
    Analysis:{execute:async action=>action==='settings'?'{"detailedTransactions":false}':'{}'},
    Wealth:{readSnapshot:async()=>JSON.stringify(funds)},
  };
}

test('fixture returns fresh copies, preserves money signs and revises only read responses',async()=>{
  const api=fixtures();
  installRevisions(api);
  for(let n=1;n<=3;n++){
    const files=await api.Files.readImportRows();
    assert.deepEqual(files.items[0],{merchant:'Maple Cafe R'+n,accountId:'everyday',amountMinor:'-1295'});
    assert.equal((await api.Review.readAlerts()).items[0].sourceEvidence.merchant,'Sephora R'+n);
    assert.equal((await api.Accounts.readAccounts()).accounts[0].name,'Everyday CAD R'+n);
    assert.equal((await api.CaptureDevices.readDevices())[0].name,'My phone R'+n);
    assert.equal((await api.CaptureDevices.getRuntimeHealth()).pendingCount,2+n);
    assert.equal((await api.Preferences.getSnapshot()).appearanceMode,['System','Light','Dark'][n-1]);
    assert.equal(JSON.parse(await api.Analysis.execute('settings')).detailedTransactions,n===2);
    assert.equal(JSON.parse(await api.Ledger.readCategories()).categories[1].parent,'Rent R'+n);
    const wealth=JSON.parse(await api.Wealth.readSnapshot());
    assert.equal(wealth.cash[0].amountMinor,50000+n);
    assert.equal(wealth.totalByCurrency.CAD,80000+n);
    assert.equal(wealth.history[0].totals.CAD,80000+n);
    const budget=JSON.parse(await api.Budget.readModeView());
    assert.equal(budget.summary.cashMinor,350000+n);
    assert.equal(budget.summary.unassignedMinor,315120+n);
    assert.equal(budget.settings.revision,JSON.parse(await api.Budget.readSettings()).settings.revision);
  }
});
