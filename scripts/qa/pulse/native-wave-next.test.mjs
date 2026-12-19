import test from 'node:test';
import assert from 'node:assert/strict';
import {waveSpec,display} from './native-wave.mjs';
import {verifyFixture} from './native-wave-37.mjs';
import {verifyFixture as checkHousekeeping} from './native-wave-33.mjs';
import {verifyFixture as checkCoach,checkForecast} from './native-wave-34.mjs';
import {verifyFixture as checkDiscovery} from './native-wave-35.mjs';

test('blocks missing or live service ports in the new comparison journeys',()=>{
  for(const [check,port,live] of [
    [checkHousekeeping,'housekeepingProbe','NativeReviewModule'],
    [checkCoach,'Cinema pass Harbour Hotel Leave out one purchase','NativeFinanceModule'],
    [checkDiscovery,'discoverySeed discoverySaved addDiscoveryPayment','NativeAnalysisModule'],
  ]){
    assert.doesNotThrow(()=>check(port,'light'));
    assert.throws(()=>check(port,'baseline'));
    assert.throws(()=>check('','phone'));
    assert.throws(()=>check(port+' '+live,'light'));
  }
  assert.throws(()=>checkDiscovery('discoverySeed addDiscoveryPayment','light'));
});

test('requires the isolated reminder port and excludes native reminders',()=>{
  const port="var token = 'synthetic-reminder'; resetReminderProbe";
  assert.doesNotThrow(()=>verifyFixture(port,'phone'));
  assert.throws(()=>verifyFixture('', 'light'));
  assert.throws(()=>verifyFixture(port+' NativeReminders','failure'));
  assert.throws(()=>verifyFixture(port,'baseline'));
});

test('keeps archived source 84 baselines distinct from wave 9 candidates',()=>{
  for(const task of ['31','33','34','35','37']){
    assert.equal(waveSpec(task,'baseline','84','1').source,84);
    assert.throws(()=>waveSpec(task,'baseline','85','1'));
    assert.throws(()=>waveSpec(task,'phone','84','1'));
    const spec=waveSpec(task,'phone','85','2');
    assert.deepEqual(display(spec.task,spec.mode),{night:'yes',scale:'2.0',size:[810,1440]});
  }
  assert.throws(()=>waveSpec('36','phone','85','2'));
  for(const mode of ['compact','baseline-compact'])assert.deepEqual(display(31,mode),{night:'yes',scale:'2.0',size:[720,1600]});
  assert.deepEqual(display(31,'draft'),{night:'no',scale:'1.0',size:null});
});

test('denial resets on each synthetic reminder launch without opening Android settings',async()=>{
  const {default:port,resetReminderProbe}=await import('../../../mobile/qa/reminder-pulse.js');
  resetReminderProbe(true);
  assert.equal(await port.request(),null);
  resetReminderProbe(false);
  assert.equal(await port.activate(await port.request()),true);
  resetReminderProbe(false);
  assert.equal(await port.read(),false);
});

test('a draft scenario must not inherit the preceding mode switch confirmation',()=>{
  const forecast=labels=>({seen:pattern=>labels.some(label=>pattern.test(label))});
  assert.throws(()=>checkForecast(forecast(['Saved','What if…'])));
  assert.doesNotThrow(()=>checkForecast(forecast(['What if…','Discard scenario'])));
});
