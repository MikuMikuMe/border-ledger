import assert from 'node:assert/strict';
import test from 'node:test';
import {controls,waveSpec,verifyBundle,visible,previousSize,narrowSize} from '../../scripts/qa/pulse/native-wave.mjs';
import {verifyPayment,verifyOriginal} from '../../scripts/qa/pulse/native-wave-20.mjs';
import {categoryOrder} from '../../scripts/qa/pulse/native-wave-22.mjs';
import {checkAnswer,checkHeading,checkStack} from '../../scripts/qa/pulse/native-wave-30.mjs';
import {checkDay} from '../../scripts/qa/pulse/native-wave-19.mjs';
import {checkPreference} from '../../scripts/qa/pulse/native-wave-18.mjs';
import {verifyManifest,sessionModes} from '../../scripts/qa/pulse/native-wave-report.mjs';
import {verifyScanner,checkLocal,compactDump} from '../../scripts/qa/pulse/native-wave-21.mjs';
import {checkTravel,checkBudgetAnswer} from '../../scripts/qa/pulse/native-wave-23.mjs';
import {checkChange} from '../../scripts/qa/pulse/native-wave-24.mjs';
import {checkValuation,checkPreviewHost} from '../../scripts/qa/pulse/native-wave-25.mjs';
import {verifyAccountsHost,retainedAccount} from '../../scripts/qa/pulse/native-wave-26.mjs';

const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655'};
const bundle={Path:'D:/Temp/pulse6-native-w08/index-2.android.bundle',Hash:'a'.repeat(64)};

test('limits QA runs to a known task, case, candidate and fresh attempt',()=>{
  assert.equal(waveSpec('19','light','2','3').task,19);
  assert.equal(waveSpec('19','reference','2','4').mode,'reference');
  for(const task of ['21','23','24'])assert.equal(waveSpec(task,'light','21','2').task,Number(task));
  assert.equal(waveSpec('23','failure','23','3').mode,'failure');
  assert.equal(waveSpec('18','languages','20','5').mode,'languages');
  assert.throws(()=>waveSpec('21','languages','20','5'));
  assert.equal(waveSpec('21','compact','31','8').mode,'compact');
  assert.throws(()=>waveSpec('19','compact','31','8'));
  for(const mode of ['periods','groups']){
    assert.equal(waveSpec('19',mode,'2','4').mode,mode);
    assert.throws(()=>waveSpec('20',mode,'3','3'));
  }
  assert.throws(()=>waveSpec('20','reference','2','4'));
  assert.throws(()=>waveSpec('19','dark','6','3','unexpected'));
  assert.throws(()=>waveSpec('22','before','1','3'));
  assert.throws(()=>waveSpec('20','failure','2','3'));
  for(const args of [['17','light','2','3'],['19','../x','2','3'],['19','before','2','3'],['18','light','0','2'],['22','dark','6','../3']]){
    assert.throws(()=>waveSpec(...args));
  }
  verifyBundle([apk,bundle],2);
  for(const altered of [[apk,{...bundle,Path:bundle.Path.replace('w08','w07')}],[apk,{...bundle,Hash:'missing'}],[{...apk,Hash:bundle.Hash},bundle],[apk,bundle,bundle]]){
    assert.throws(()=>verifyBundle(altered,2));
  }
  assert.throws(()=>verifyBundle([apk,bundle],3));
});

test('requires a synthetic receipt camera and a fresh approval stub before capture',()=>{
  const stub='Image capture disabled in the synthetic host Unreviewed capture synthetic-revision';
  verifyScanner(stub);
  for(const unsafe of ['','Unreviewed capture',stub+' NativeReceiptScanner',stub+' ReceiptScannerModule',stub+' launchCamera']){
    assert.throws(()=>verifyScanner(unsafe));
  }
  const local='COFFEE SHOP · 2026-11-20 · 12.50 · CAD';
  checkLocal({seen:pattern=>pattern.test(local)});
  for(const altered of [local.replace('CAD','USD'),local.replace('12.50','0.00'),local.replace('2026','2027')]){
    assert.throws(()=>checkLocal({seen:pattern=>pattern.test(altered)}));
  }
});

test('retains only the current probe hierarchy for a compact receipt screen',()=>{
  const pkg='com.lofuyu.borderledger.probe';
  const tree='<hierarchy rotation="0"><node package="'+pkg+'" text="12.50"/></hierarchy>';
  const read=(data,packages=[pkg,pkg])=>compactDump({pkg,shell:()=> 'mCurrentFocus=Window{a u0 '+packages.shift()+'/MainActivity}',adb:()=>data});
  assert.equal(read('unstructured prefix'+tree+'discarded tail'),tree);
  assert.throws(()=>read(tree,['foreign',pkg]));
  assert.throws(()=>read(tree,[pkg,'foreign']));
  assert.throws(()=>read(tree.replace(pkg,'foreign')));
  assert.throws(()=>read('ERROR: could not get idle state.'));
});

test('distinguishes available Travel funds from the full plan or currency gap',()=>{
  const verify=labels=>checkTravel({seen:pattern=>labels.some(value=>pattern.test(value))});
  const base=['Edit Travel envelope','Spent 250.00','Planned 400.00'];
  verify([...base,'150.00 CAD']);
  assert.throws(()=>verify([...base,'400.00 CAD']));
  assert.throws(()=>verify([...base,'150.00 CNY']));
});

test('requires the expected spent, assigned and available amounts for the active budget mode',()=>{
  const verify=(id,value)=>checkBudgetAnswer({seen:pattern=>pattern.test(value)},id);
  const first='You’ve spent 250.00 CAD of the 400.00 CAD you assigned. You have 150.00 CAD left in this envelope.';
  const second='You’ve spent 250.00 CAD of your 400.00 CAD plan. You have 150.00 CAD left in your plan.';
  verify('envelope',first);
  verify('tracking',second);
  assert.throws(()=>verify('tracking',first));
  assert.throws(()=>verify('envelope',second));
  for(const change of ['250.00','400.00','150.00','CAD'])assert.throws(()=>verify('envelope',first.replace(change,'stale')));
});

test('checks a dated change against both signed CAD payments rather than a forecast alone',()=>{
  const verify=labels=>checkChange({seen:pattern=>labels.some(value=>pattern.test(value))});
  const values=['Cinema pass','+CAD 3.00','2026-12-15 · -CAD 15.00','2026-11-15 · -CAD 12.00'];
  verify(values);
  assert.throws(()=>verify(values.slice(1)));
  assert.throws(()=>verify([...values.slice(0,3),'2026-11-15 · -CNY 12.00']));
  assert.throws(()=>verify(['Cinema pass','+CAD 13.00',...values.slice(2)]));
});

test('restricts disconnect to the synthetic adapter, with retained account history after confirmation',()=>{
  const markers=["Object.assign(Accounts, data.id.startsWith('comparison-') ?",'"./connections-pulse").connectionProbe)(complete)',
    'function connectionProbe(complete)',"return complete(operationId, 'disconnect')","balanceMinor: '72514'",'Unknown fixture connection',
    '"../../../services").Accounts;','active = false;'];
  verifyAccountsHost(markers.join(' '));
  markers.forEach(marker=>assert.throws(()=>verifyAccountsHost(markers.filter(other=>other!==marker).join(' '))));
  assert.equal(waveSpec('26','light','40','1').task,26);
  const verify=labels=>retainedAccount({seen:pattern=>labels.some(value=>pattern.test(value))});
  const values=['Open account Everyday CAD','Previous balance','Statement imports','No active bank connections are available.'];
  verify(values);
  for(const label of values)assert.throws(()=>verify(values.filter(value=>value!==label)));
  assert.throws(()=>verify([...values,'Disconnect Fixture Bank']));
});

test('keeps a dated valuation separate from the latest total and rejects non-fixture file access',()=>{
  assert.equal(waveSpec('25','failure','36','2').task,25);
  const rows=['Dec 12, 2026 · Complete observation','CAD 787.50'];
  const verify=values=>checkValuation({seen:pattern=>values.some(value=>pattern.test(value))});
  verify(rows);
  assert.throws(()=>verify([rows[0],'CAD 800.00']));
  assert.throws(()=>verify(['Dec 12, 2026 · Known subtotal',rows[1]]));
  assert.throws(()=>checkPreviewHost('real file picker'));
});

test('rejects hidden, stale, off-screen and mixed-package evidence',()=>{
  const screen={width:900,height:2000};
  const node='<node package="com.lofuyu.borderledger.probe" text="Through Dec 12" bounds="[0,100][450,210]" visible-to-user="true"/>';
  const has=tree=>visible(tree,screen,/^Through Dec 12$/);
  assert(has(node));
  for(const stale of [node.replace('12','13'),node.replace('true','false'),node.replace('[0,100][450,210]','[0,2000][450,2120]')])assert(!has(stale));
  assert.throws(()=>has(node+node.replace('probe','foreign')));
});

test('permits small controls only in a legacy baseline, and checks the actual pattern',()=>{
  const tree='<node package="com.lofuyu.borderledger.probe" content-desc="Activity" clickable="true" enabled="true" bounds="[0,10][80,90]"/>';
  const screen={width:900,height:2000,density:'Override density: 360'};
  const old=controls({tree,screen,mode:'before'});
  assert.equal(old.find(/^Activity$/)['content-desc'],'Activity');
  assert.throws(()=>old.find(/^Pulse$/));
  assert.throws(()=>controls({tree,screen,mode:'light'}).find(/^Activity$/));
});

test('binds the current payment to merchant, search, currency and source amount',()=>{
  const row='Open activity: Juniper Bakery20 · −3.25 CNY · Everyday';
  const tree='<node package="com.lofuyu.borderledger.probe" text="Juniper"/>';
  const current={tree,screen:{},mode:'light'};
  const verify=label=>verifyPayment(current,{find:()=>({'content-desc':label})},true);
  verify(row);
  for(const bad of [row.replace('20',''),row.replace('CNY','CAD'),row.replace('3.25','3.26'),row.replace('−','+'),row.replace('3.25','13.25')])assert.throws(()=>verify(bad));
  current.tree=tree.replace('Juniper','');
  assert.throws(()=>verify(row));
});

test('keeps the live category separate from original transaction facts',()=>{
  const verify=labels=>verifyOriginal({seen:regex=>labels.some(value=>regex.test(value))});
  const original=['Juniper Bakery20','Food','Juniper Bakery · -CNY 3.25','2026-12-15 · Everyday · Expense'];
  verify(original);
  assert.throws(()=>verify([...original.slice(0,3),'2026-12-15 · Everyday · Food · Expense']));
  assert.throws(()=>verify(original.slice(1)));
  assert.throws(()=>verify(original.filter(value=>value!=='Food')));
});

test('keeps Ask totals, changes and ledger-preserving scenarios distinct',()=>{
  const ui=labels=>({seen:pattern=>labels.some(label=>pattern.test(label))});
  const result=['Actual spending','846.20 CAD','+120.00 CAD · Compared with Nov 1–15'];
  const scenario=['Scenario · Ledger unchanged','666.20 CAD','−40.00 CAD · Compared with Nov 1–15'];
  checkAnswer(ui(result),false);
  checkAnswer(ui(scenario),true);
  assert.throws(()=>checkAnswer(ui(scenario),false));
  assert.throws(()=>checkAnswer(ui(result),true));
  assert.throws(()=>checkAnswer(ui([...scenario.slice(0,2),'+40.00 CAD']),true));
});

test('requires one native Ask title and separate vertical space for the large payment amount',()=>{
  const node='<node package="com.lofuyu.borderledger.probe" text="Ask your ledger" bounds="[45,192][804,315]"/>';
  checkHeading(node);
  assert.throws(()=>checkHeading(node+node));
  const verify=top=>checkStack({seen:re=>re.test('2026-12-01 · Groceries')?{bounds:'[145,535][626,697]'}:{bounds:'[45,'+top+'][855,815]'}});
  verify(721);
  assert.throws(()=>verify(688));
});

test('checks visible row order rather than source order and ignores clipped organizer children',()=>{
  const row=(name,y,end=y+105)=>'<node package="com.lofuyu.borderledger.probe" content-desc="Manage '+name+'" bounds="[12,'+y+'][752,'+end+']"/>';
  const screen={width:900,height:2000};
  const tree=row('Transport',800)+row('Food',200)+row('Rent',500)+row('Invalid',1700,1680);
  assert.deepEqual(categoryOrder({screen,tree}),['Food','Rent','Transport']);
  assert.throws(()=>categoryOrder({screen,tree:tree.replace('probe','remote')}));
});

test('distinguishes daily spending from the cumulative amount after a scrub',()=>{
  const label='Spending, Through Dec 10 · 576.20 CAD, Dec 10 only · 180.00 CAD';
  checkDay(label,'Dec 10');
  for(const stale of [label.replace('576.20','846.20'),label.replace('180.00','30.00'),label.replace('Dec 10','Dec 9'),label.replace('CAD','CNY')]){
    assert.throws(()=>checkDay(stale,'Dec 10'));
  }
});

test('requires a unique checked radio rather than its visible label',()=>{
  const ui=(chart,quick)=>({find:pattern=>({checked:pattern.test('Chart')?chart:quick})});
  checkPreference(ui('true','false'),false);
  checkPreference(ui('false','true'),true);
  for(const states of [['true','false'],['true','true'],['false','false'],[undefined,'true']]){
    assert.throws(()=>checkPreference(ui(...states),true));
  }
});

test('requires a complete, fresh file triplet for each observed stage',()=>{
  const stage={id:'home'};
  const artifacts=['png','xml','json'].map(ext=>({file:'native-2/home.'+ext,sha256:'a'.repeat(64)}));
  const check=list=>verifyManifest('native-2',[stage],list);
  check(artifacts);
  for(const file of ['native-1/home.png','native-2/../foreign.png','native-2/missing.png','native-2/home.xml']){
    assert.throws(()=>check([{...artifacts[0],file},...artifacts.slice(1)]));
  }
  assert.throws(()=>check(artifacts.slice(0,2)));
  assert.throws(()=>check([{...artifacts[0],sha256:'stale'},...artifacts.slice(1)]));
  assert.throws(()=>verifyManifest('native-2',[stage,stage],[...artifacts,...artifacts]));
});

test('does not reuse older or different journeys as the new repair session',()=>{
  assert.deepEqual(sessionModes('22',2),['light','dark','narrow','edge']);
  assert.deepEqual(sessionModes('22',3),['light','conflict']);
  assert.deepEqual(sessionModes('18',3),['light','dark','languages']);
  assert.deepEqual(sessionModes('23',3),['light','dark','failure']);
  for(const args of [['19',3],['23',2],['30',0],['22','../3']])assert.throws(()=>sessionModes(...args));
});

test('limits narrow overrides to the category probe and restores the exact earlier display',()=>{
  assert.equal(waveSpec('22','narrow','16','8').mode,'narrow');
  assert.equal(waveSpec('22','edge','16','9').mode,'edge');
  assert.throws(()=>waveSpec('19','edge','16','9'));
  assert.throws(()=>waveSpec('20','narrow','16','8'));
  assert.equal(previousSize('Physical size: 1080x2400'),'reset');
  assert.equal(narrowSize('Physical size: 720x1600\nOverride size: 900x2000'),'reset');
  assert.equal(narrowSize('Physical size: 1080x2400'),'720x1600');
  assert.equal(narrowSize('Physical size: 720x1600','810x1800'),'810x1800');
  assert.throws(()=>narrowSize('Physical size: 720x1600','1080x1920'));
  assert.equal(previousSize('Physical size: 1080x2400\r\nOverride size: 900x2000'),'900x2000');
  for(const bad of ['Override size: 900x2000','Physical size: 900x2000\nForeign response','Physical size: 900x2000\nOverride size: auto']){
    assert.throws(()=>previousSize(bad));
  }
});
