import assert from 'node:assert/strict';
import test from 'node:test';
import {focusId,incident} from '../../scripts/qa/pulse/native-symbol-repeat.mjs';

const pkg='com.lofuyu.borderledger.probe';
const focus='  mCurrentFocus=Window{123abc u0 '+pkg+'/com.example.ReactActivity}';

test('records only the focused probe window token',()=>{
  assert.equal(focusId(focus,pkg),'123abc');
  for(const row of ['mCurrentFocus=null',focus.replace(pkg,'unknown.app'),focus.replace(pkg,pkg+'extra')]){
    assert.throws(()=>focusId(row,pkg),/foreground/);
  }
});

test('bounds skipped-frame and ANR reporting to an attributed process and fixed fields',()=>{
  const logs='1000.200 123 123 I Choreographer: Skipped 519 frames! arbitrary\n1001.002 123 123 I Choreographer: Skipped 62 frames!';
  const state='ANR in '+pkg+' (pid 123)\nReason: Input dispatching timed out (arbitrary)';
  const capture=anr=>incident(pkg,logs,anr,{processId:'123',startedAt:1001000,baseline:''});
  const report=capture(state);
  assert.deepEqual(report.events,[{epoch:1001002,skipped:62}]);
  assert(report.attributed&&report.inputTimeout);
  assert(!capture(state.replace(pkg,pkg+'other')).attributed);
  assert(!capture(state.replace('pid 123','pid 1234')).attributed);
  assert(!incident(pkg,logs,state,{processId:'123',startedAt:0,baseline:report.fingerprint}).attributed);
  assert(!JSON.stringify(report).includes('arbitrary'));
});
