import assert from 'node:assert/strict';
import test from 'node:test';
import {compare, labels, summary} from './web-matched-summary.mjs';
import {createFixture} from './fixture.mjs';

function trials(time) {
  return Array.from({length:20},(_,i)=>({trial:i+1,press:1,release:2,feedbackMs:time+i,usableMs:time+i+1,frames:[0,16.7,50]}));
}

test('replaying saved arms skips warmups and keeps unmatched actions visible',()=>{
  const observations=trials(10).map(row=>({...row,name:'add'}));
  const drag=observations.slice(0,10).map(row=>({...row,name:'drag'}));
  const warmup={name:'add',trial:0,error:'warmup'};
  const report=summary([{observations:[warmup,...observations,...drag]},{observations:drag}]);
  assert.equal(report.add.baseline.n,20);
  assert.equal(report.add.candidate.unmatched,20);
  assert.equal(report.add.usableMs,null);
  assert.equal(report.drag.usableMs.p95.ratio,1);
});

test('pairs all 20 trials and reports frame skips and both tails',()=>{
  const pair=compare(trials(20),trials(10),20);
  assert.deepEqual(pair.candidate.usableMs,{count:20,p50:20.5,p95:29,worst:30});
  assert.equal(pair.candidate.missed,20);
  assert.equal(pair.candidate.slots,60);
  assert.equal(pair.usableMs.p95.delta,-10);
  assert.equal(pair.usableMs.p95.ratio,39/29);
});

test('missing, failed, zero or mismatched samples cannot support a ratio',()=>{
  for(const change of [{error:'offline'},{press:null},{usableMs:null},{trial:2},{usableMs:0},{usableMs:Infinity},{feedbackMs:NaN},{release:null},{release:0},{frames:[]}]){
    const observations=trials(10);
    Object.assign(observations[0],change);
    assert.equal(compare(trials(20),observations,20).usableMs,null);
  }
  assert.equal(compare([],trials(10),20).usableMs,null);
  assert.equal(compare(trials(10),trials(10).slice(1),20).candidate.unmatched,1);
});

test('query checks exact matched paths including deep names, excluding archived choices',()=>{
  const fixture=createFixture({rows:3001,seed:'baseline'});
  assert.deepEqual(labels(fixture.categories,'ren'),['Rent']);
  assert.equal(labels(fixture.categories,'re')[0],'Food / 餐饮 / Café / 朝ごはん / 주말 / Weekend breakfast with family and friends in the neighbourhood');
  assert(!labels(fixture.categories,'').includes('Archived bills'));
});

test('bounded picker readiness rejects a shorter, longer or changed row list', async () => {
  const {BOUNDED_ROWS, boundedLabelsMatch} = await import('./web-matched-observe.mjs');
  const full = Array.from({length: 300}, (_, i) => 'Cat ' + i);
  const expected = full.slice(0, BOUNDED_ROWS);
  assert.equal(boundedLabelsMatch(expected, expected), true);
  assert.equal(boundedLabelsMatch(expected.slice(0, 49), expected), false);
  assert.equal(boundedLabelsMatch(full, expected), false);
  assert.equal(boundedLabelsMatch([...expected.slice(0, 49), 'other'], expected), false);
  assert.equal(boundedLabelsMatch(['a', 'b'], ['a', 'b']), true);
});

test('drag latency begins when the pointer first reaches the inner drop zone',async()=>{
  const {dropResponse}=await import('./web-matched-motion.mjs');
  const sample={press:10,usableMs:110,moves:[{at:10,x:20,y:29},{at:115,x:20,y:30},{at:119,x:20,y:50}]};
  const box={x:10,y:0,width:20,height:100};
  assert.equal(dropResponse(sample,box),5);
  assert.throws(()=>dropResponse(sample,{...box,x:40}));
});
