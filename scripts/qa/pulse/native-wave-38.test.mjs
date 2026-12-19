import assert from 'node:assert/strict';
import test from 'node:test';
import {waveSpec} from './native-wave.mjs';
import {checkCategory,checkDuplicate,checkProposal,previousLedgerDay,verifyFixture} from './native-wave-38.mjs';

test('description proof uses only pinned synthetic inputs, with the last pre-feature bundle as baseline',()=>{
  const baseline='Image capture disabled in the synthetic host Unreviewed capture synthetic-revision';
  verifyFixture(baseline,'phrase-before');
  const app=baseline+' Describe purchase Purchase description Use details';
  verifyFixture(app,'light');
  assert.throws(()=>verifyFixture(app+' NativeAnalysisModule','phone'));
  assert.throws(()=>verifyFixture(baseline,'failure'));
  for(const mode of ['light','phone','failure','cancel','offline','duplicate','injection','conflict','compact'])assert.equal(waveSpec('38',mode,'112','1').source,112);
  assert.equal(waveSpec('38','phrase-before','111','1').source,111);
  assert.throws(()=>waveSpec('38','phone','111','1'));
  assert.throws(()=>waveSpec('38','phrase-before','112','1'));
});

test('yesterday follows the Toronto day around midnight and spring daylight saving',()=>{
  assert.equal(previousLedgerDay(Date.parse('2026-12-16T04:59:59Z')),'2026-12-14');
  assert.equal(previousLedgerDay(Date.parse('2026-12-16T05:00:00Z')),'2026-12-15');
  assert.equal(previousLedgerDay(Date.parse('2026-03-09T04:01:00Z')),'2026-03-08');
  assert.throws(()=>previousLedgerDay(NaN));
});

test('the local preview shows the whole proposed purchase, without implicit save or provider consent',()=>{
  const proposal='Expense · 23.50 CAD · Metro · 2026-12-14 · Example Bank · Everyday · Dining';
  checkProposal(proposal,'2026-12-14');
  for(const phrase of ['23.50 CAD','Metro','2026-12-14','Everyday','Dining']){
    assert.throws(()=>checkProposal(proposal.replace(phrase,'unknown'),'2026-12-14'));
  }
  for(const label of ['Transaction saved.','Send once to OpenAI','Review what goes to OpenAI']){
    assert.throws(()=>checkProposal(proposal+label,'2026-12-14'));
  }
});

test('a duplicate retains the Save button disabled until acknowledged',()=>{
  const button={class:'android.widget.Button',enabled:'false'};
  checkDuplicate(button,false);
  checkDuplicate({...button,enabled:'true'},true);
  assert.throws(()=>checkDuplicate(button,true));
  assert.throws(()=>checkDuplicate({...button,enabled:'true'},false));
  assert.throws(()=>checkDuplicate(undefined,false));
  assert.throws(()=>checkDuplicate({...button,class:'android.widget.TextView'},false));
});

test('a category target clipped to 57px fails the original 108px minimum',()=>{
  const box=(bottom)=>({bounds:'[45,1000][855,'+bottom+']'});
  assert.throws(()=>checkCategory(box(1057),1217));
  assert.throws(()=>checkCategory(box(1108),1099));
  assert.equal(checkCategory(box(1108),1217).height,108);
});
