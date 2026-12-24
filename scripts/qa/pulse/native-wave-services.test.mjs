import assert from 'node:assert/strict';
import test from 'node:test';
import {waveSpec} from './native-wave.mjs';
import {retainedAccount} from './native-wave-26.mjs';

test('accepts only the exact account name followed by its accessible details',()=>{
  const verify=name=>retainedAccount({seen:pattern=>[name,'Previous balance','Statement imports',
    'No active bank connections are available.'].some(value=>pattern.test(value))});
  verify('Open account Everyday CAD · CAD 725.14 · Fixture Bank');
  assert.throws(()=>verify('Open account Everyday CAD 2 · CAD 725.14 · Fixture Bank'));
});

test('permits only the registered service journeys',()=>{
  for(const task of ['27','28','29','32']){
    for(const mode of ['light','dark','failure'])assert.equal(waveSpec(task,mode,'66','1').task,Number(task));
    assert.throws(()=>waveSpec(task,'purge','66','1'));
  }
});

test('selects the required 360 by 640 dp receipt viewport with enlarged text at 360 dpi',async()=>{
  const {display,narrowSize}=await import('./native-wave.mjs');
  const spec=waveSpec('21','phone','31','10');
  const prefs=display(spec.task,spec.mode);
  assert.deepEqual(prefs,{night:'yes',scale:'2.0',size:[810,1440]});
  assert.equal(narrowSize('Physical size: 720x1600','810x1440'),'810x1440');
  assert.throws(()=>waveSpec('22','phone','31','10'));
});

test('refuses a live native module or an absent synthetic bridge in either QA route',async()=>{
  const {verifyFixture:files}=await import('./native-wave-27.mjs');
  const {verifyFixture:review}=await import('./native-wave-28.mjs');
  const port='"./files-pulse").filesProbe)(data, complete) '+"kind === 'import_commit' ? 'sample-27' : null startExport: unsupported";
  const queue='"./review-pulse").reviewProbe)(data, complete, reviewItems) '+"missing ? 'Metro Market' : 'Sephora Canada' missing && current.revision === 7";
  for(const [guard,source,live] of [[files,port,'NativeFilesModule'],[review,queue,'NativeReviewModule']]){
    guard(source);
    assert.throws(()=>guard(source+live));
    assert.throws(()=>guard(''));
  }
});

test('limits capture baseline checks to task 29',()=>{
  assert.equal(waveSpec('29','capture-before','68','1').task,29);
  assert.throws(()=>waveSpec('28','capture-before','68','1'));
});

test('swipes within the measured draft scroll view, above the fixed Save footer',async()=>{
  const {scrollSwipe}=await import('./native-wave.mjs');
  const owner='<node package="com.lofuyu.borderledger.probe" class="android.widget.ScrollView" scrollable="true" bounds="[0,333][810,1237]"/>';
  assert.deepEqual(scrollSwipe(owner),['swipe',405,1101,405,469,410]);
  assert.deepEqual(scrollSwipe(owner.replace('333','243').replace('1237','1024')),['swipe',405,907,405,360,410]);
  assert.throws(()=>scrollSwipe(owner.replace('true','false')));
  assert.throws(()=>scrollSwipe(owner.replace('probe','another')));
});

test('requires all current service proof modes in the active AVD session',async()=>{
  const {sessionModes}=await import('./native-wave-report.mjs');
  for(const task of ['27','28','29','32'])assert.deepEqual(sessionModes(task,4),['light','dark','failure']);
  assert.throws(()=>sessionModes('28',3));
});

test('capture and icon checks reject absent or live service ports',async()=>{
  const capture=await import('./native-wave-29.mjs');
  const icon=await import('./native-wave-32.mjs');
  for(const route of [capture,icon]){
    assert.throws(()=>route.verifyFixture('','light'));
    assert.throws(()=>route.verifyFixture('NativeCaptureDevicesModule NativeAnalysisModule','failure'));
  }
});

test('draft return scroll reverses the same measured gesture',async()=>{
  const {scrollSwipe}=await import('./native-wave.mjs');
  const owner='<node package="com.lofuyu.borderledger.probe" class="android.widget.ScrollView" scrollable="true" bounds="[0,333][810,1237]"/>';
  assert.deepEqual(scrollSwipe(owner,true),['swipe',405,469,405,1101,410]);
});

test('requires the invalid valuation details as well as the summary',async()=>{
  const {checkRowError}=await import('./native-wave-25.mjs');
  const row='Row 1 · 2026-12-15 · valuation · 120 CAD · Error: Invalid price';
  checkRowError({seen:pattern=>pattern.test(row)});
  assert.throws(()=>checkRowError({seen:pattern=>pattern.test('1 row error found.')}));
  const stale='Saved. Refreshing server-calculated Wealth…';
  assert.throws(()=>checkRowError({seen:pattern=>[row,stale].some(value=>pattern.test(value))}));
});

test('scales English and French shell headers and rejects a clipped title',async()=>{
  const {display}=await import('./native-wave.mjs');
  for(const mode of ['header','header-fr']){
    const spec=waveSpec('31',mode,'80','1');
    assert.deepEqual(display(spec.task,spec.mode),{night:'yes',scale:'2.0',size:[810,1440]});
    assert.throws(()=>waveSpec('21',mode,'80','1'));
  }
  const {checkHeader}=await import('./native-wave-31.mjs');
  const menu={bounds:'[657,140][765,248]'},back={bounds:'[45,140][185,248]'};
  checkHeader({bounds:'[45,260][765,428]'},back,menu);
  assert.throws(()=>checkHeader({bounds:'[188,140][656,350]'},back,menu));
});

test('stage names cannot overwrite the run receipt or display restoration',async()=>{
  const {checkStage}=await import('./native-wave.mjs');
  for(const id of ['launch','fixture','provenance','result','restored','../escape']){
    assert.throws(()=>checkStage([],id));
  }
  checkStage([],'house-returned');
  assert.throws(()=>checkStage([{id:'used'}],'used'));
});

test('a closed generation review shows the exact request before approval',async()=>{
  const {checkRequest}=await import('./native-wave-32.mjs');
  const words=['OpenAI may charge for this request. Access is unverified.',
    'gpt-6-luna · gpt-image-2.5-flare','No reference image','Exact prompt',
    'Draw one centered monochrome outline icon with round joins and wide gaps on transparent background. No words, brands, gradients or shadows. Concept: House'];
  const check=values=>checkRequest({seen:pattern=>values.some(value=>pattern.test(value))},'House');
  check(words);
  assert.throws(()=>check(words.slice(1)));
  assert.throws(()=>check(words.slice(0,-1)));
  assert.throws(()=>check([...words,'Output limit · 4096 tokens']));
});
