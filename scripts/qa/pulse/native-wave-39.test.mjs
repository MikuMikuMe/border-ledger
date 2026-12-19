import assert from 'node:assert/strict';
import test from 'node:test';
import {display,verifyBundle,waveSpec} from './native-wave.mjs';
import {checkTravelEditor,verifyFixture} from './native-wave-39.mjs';

test('task 39 keeps pre-change and candidate proof separate on the same display',()=>{
  for(const mode of ['budget-before','budget','tracking','phone']){
    const pin=mode==='budget-before'?'115':'116';
    const spec=waveSpec('39',mode,pin,'1');
    assert.match(spec.proof.replaceAll('\\','/'),/task-39-pulse-phase-6\/native$/);
    assert.deepEqual(display(39,mode),{night:'yes',scale:'2.0',size:[810,1440]});
  }
  assert.throws(()=>waveSpec('39','budget','115','1'));
  assert.throws(()=>waveSpec('39','budget-before','116','1'));
  assert.throws(()=>waveSpec('39','phone','114','1'));
  assert.throws(()=>waveSpec('39','light','116','1'));
});

test('task 39 rejects paths outside its own cache and a substituted baseline',()=>{
  const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655'};
  const input={Path:'D:/Temp/pulse6-native-w11/index-116.android.bundle',Hash:'b'.repeat(64)};
  verifyBundle([apk,input],116);
  assert.throws(()=>verifyBundle([apk,{...input,Path:input.Path.replace('w11','w10')}],116));
  assert.throws(()=>verifyBundle([apk,{...input,Path:'D:/Temp/pulse6-native-w10/index-115.android.bundle'}],115));
});

test('Budget reaches the actual Travel editor with the verified totals',()=>{
  const labels=['Edit Travel envelope','Spent 250.00','Planned 400.00','150.00','CAD'];
  const ui={seen:pattern=>labels.some(label=>pattern.test(label))};
  checkTravelEditor(ui,false);
  assert.throws(()=>checkTravelEditor(ui,true));
  labels[0]='Edit Travel plan';
  checkTravelEditor(ui,true);
  labels[1]='Spent 249.99';
  assert.throws(()=>checkTravelEditor(ui,true));
  assert.throws(()=>verifyFixture('NativeFinanceModule Harbour Hotel Cinema pass','budget'));
});

test('the return and locale journeys retain matched scale and fail on lost focus',async()=>{
  for (const name of ['en','cn','tw','fr','ja','es']){
    const spec=waveSpec('39','header-'+name,'116','4');
    assert.deepEqual(display(39,spec.mode),{night:'yes',scale:'2.0',size:[810,1440]});
  }
  assert.throws(()=>waveSpec('39','return-before','116','4'));
  const {checkReturn}=await import('./native-wave-39-shell.mjs');
  const node={bounds:'[23,473][789,696]',focused:'true'};
  checkReturn(node,node);
  assert.throws(()=>checkReturn(node,{...node,focused:'false'}));
  assert.throws(()=>checkReturn(node,{...node,bounds:'[23,483][789,706]'}));
});

test('refresh covers only supported modes and counts real read markers without raw logs',async()=>{
  for(const group of ['main','ledger','settings','tools']){
    const mode='refresh-'+group;
    assert.deepEqual(display(39,waveSpec('39',mode,'116','5').mode),{night:'no',scale:'1.0',size:null});
    assert.throws(()=>waveSpec('39',mode,'115','5'));
  }
  const {readDelta}=await import('./native-wave-39-refresh.mjs');
  const log=name=>'ReactNativeJS:I UX_PROBE_READ '+JSON.stringify({name,query:'synthetic'})+'\n';
  assert.deepEqual(readDelta(log('getSnapshot'),log('getSnapshot')+log('refreshSnapshot')),['refreshSnapshot']);
  assert.throws(()=>readDelta(log('getSnapshot'),log('refreshSnapshot')));
  assert.equal(readDelta('',''),null);
});

test('method probes stay on the comparison fixture, preserve calls, and never log inputs',async()=>{
  const {countMethods,decorate}=await import('./native-wave-39-markers.mjs');
  const marker='    initializeServices(data);\n  }\n  function initializeServices(data) {';
  const log=[];
  const state={snapshot:52,readCount(n){return this.snapshot+n;},readMode(){return 'envelope';},setFilter(){}};
  countMethods({Ledger:state},label=>log.push(label));
  assert.equal(state.readCount(10),62);
  assert.equal(state.readMode(),'envelope');
  state.setFilter('private');
  assert.deepEqual(log,['PX_QA_METHOD Ledger.readCount','PX_QA_METHOD Ledger.readMode']);
  assert.match(decorate(marker,false),/comparison-/);
  assert.throws(()=>decorate(marker+marker,false));
  assert.throws(()=>decorate('unreviewed input',false));
  assert.throws(()=>decorate(marker,'yes'));
});

test('overlap uses only delayed synthetic sources and rejects early completion',async()=>{
  for(const mode of ['overlap-shop','overlap-sync','overlap-search']){
    const spec=waveSpec('39',mode,'122','12');
    assert.deepEqual(display(39,mode),{night:'no',scale:'1.0',size:null});
    assert.throws(()=>waveSpec('39',mode,'119','12'));
  }
  const {holdEvents}=await import('./native-wave-39-overlap.mjs');
  const begin='ignored\n171.20 I ReactNativeJS: PX_QA_HOLD start\n';
  const complete=begin+'201.20 I ReactNativeJS: PX_QA_HOLD end\n';
  assert.deepEqual(holdEvents(begin,false),['start']);
  assert.deepEqual(holdEvents(complete,true),['start','end']);
  assert.throws(()=>holdEvents(complete,false));
  assert.throws(()=>holdEvents(begin,true));
});

test('picker D requires the new source and overlaps require held replies',()=>{
  assert.throws(()=>waveSpec('39','picker','118','20'));
  assert.throws(()=>waveSpec('39','overlap-sync','124','20'));
  const picker=waveSpec('39','picker','123','20');
  assert.deepEqual(display(39,picker.mode),{night:'yes',scale:'2.0',size:[810,1440]});
  assert.equal(waveSpec('39','overlap-shop','125','20').source,125);
});

test('held refresh starts only after navigation has delivered Activity',async()=>{
  const {delayReplies}=await import('./native-wave-39-markers.mjs');
  const ledger={refreshSnapshot:async()=>42,readTransactions:async()=>['Maple']};
  const events=[];
  const delays=[];
  delayReplies({Ledger:ledger,Analysis:{}},event=>events.push(event),async ms=>delays.push(ms));
  await ledger.refreshSnapshot();
  await ledger.refreshSnapshot();
  assert.deepEqual(events,[]);
  await ledger.readTransactions();
  assert.equal(await ledger.refreshSnapshot(),42);
  assert.deepEqual(events,['PX_QA_HOLD start','PX_QA_HOLD end']);
  assert.deepEqual(delays,[60000]);
});

test('aligns clipped destination before checking exact focus return',async()=>{
  const {alignReturnTap}=await import('./native-wave-39-shell.mjs');
  const owner={bounds:'[0,402][810,1024]'};
  assert.deepEqual(alignReturnTap(owner,{bounds:'[45,783][765,1024]'}),['swipe',405,931,405,713,500]);
  assert.equal(alignReturnTap(owner,{bounds:'[45,563][765,948]'}),null);
  assert.equal(alignReturnTap(owner,null),null);
});

test('retained chart never supplies hidden keyboard targets',async()=>{
  assert.throws(()=>waveSpec('39','tab-focus','127','45'));
  assert.equal(waveSpec('39','tab-focus','129','45').source,129);
  const {checkTab}=await import('./native-wave-39-shell.mjs');
  const focus={focused:'true',enabled:'true',bounds:'[4,40][150,150]',text:'Activity'};
  assert.equal(checkTab([focus],'Activity',true),'Activity');
  assert.throws(()=>checkTab([focus,{text:'Quick look'}],'Activity',true));
  assert.throws(()=>checkTab([{...focus,focused:'false'}],'Activity',true));
  assert.throws(()=>checkTab([focus,{text:'Open activity: Maple Kitchen'}],'Review',true));
});

test('chart surface trials retain full-size typography and match frozen pair',()=>{
  for(const [mode,night] of [['surface-light','no'],['surface-dark','yes']]){
    const baseline=waveSpec('39',mode,'127','48');
    assert.equal(waveSpec('39',mode,'132','49').mode,mode);
    assert.throws(()=>waveSpec('39',mode,'130','50'));
    assert.deepEqual(display(39,baseline.mode),{night,scale:'1.0',size:null});
  }
});

test('changed Ask settings preserve unsent text but never a prior authorization',async()=>{
  assert.equal(waveSpec('39','refresh-ask','135','52').source,135);
  assert.throws(()=>waveSpec('39','refresh-ask','126','52'));
  const {reviewState}=await import('./native-wave-39-ask.mjs');
  const ui=labels=>({seen:pattern=>labels.some(value=>pattern.test(value))});
  reviewState(ui(['Review search']),false);
  reviewState(ui(['Search once']),true);
  assert.throws(()=>reviewState(ui(['Search once','Review search']),false));
  assert.throws(()=>reviewState(ui([]),false));
});
