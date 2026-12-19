import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {display,waveSpec} from './native-wave.mjs';
import {categoryStore} from '../../../mobile/qa/categoryStore.js';
import {seedLedger} from '../../../mobile/qa/seed.mjs';

test('isolates the archive journeys from earlier category evidence',()=>{
  for(const mode of ['rent','restore','purge','purge-large','purge-stale']){
    const spec=waveSpec('22',mode,'61','1');
    assert.equal(spec.proof,resolve('.omo/evidence/pulse-phase-6/run1/purge/native'));
    assert.equal(display(22,mode).scale,mode==='purge-large'?'2.0':'1.0');
    assert.throws(()=>waveSpec('21',mode,'61','1'));
  }
  assert.equal(waveSpec('22','light','17','10').proof,resolve('.omo/evidence/pulse-phase-6/run1/task-22-pulse-phase-6'));
});

test('the synthetic archive requires a matching reviewed target and explicit confirmation',async()=>{
  const store=categoryStore(seedLedger(50,'2026-12-15'));
  const read=async()=>JSON.parse(await store.readCategories());
  const call=async(action,body)=>JSON.parse(await store.categoryAction(action,JSON.stringify(body)));
  const before=await read();
  const target={name:'Archived bills',categoryId:'archived-bills',treeVersion:before.treeVersion};
  const review=await call('purge-preview',target);
  assert.equal(review.retained,false);
  assert.equal(review.transactions,0);
  const input={...target,version:review.version,confirm:true};
  for(const invalid of [{confirm:false},{name:'Rent'},{categoryId:'wrong'},{treeVersion:'stale'},{version:'wrong'}]){
    await assert.rejects(call('purge',{...input,...invalid}));
  }
  assert.deepEqual(await read(),before);
  assert.deepEqual(await call('purge',input),{ok:true});
  const after=await read();
  assert.deepEqual(after.categories,before.categories.filter(row=>row.name!==target.name));
  assert.notEqual(after.treeVersion,before.treeVersion);
  await assert.rejects(call('purge',input));
});

test('a concurrent move invalidates a reviewed deletion without removing the archive',async()=>{
  const seed=seedLedger(50,'2026-12-15');
  seed.concurrentMove={name:'Transport',parent:'Food'};
  const store=categoryStore(seed);
  const target={name:'Archived bills',categoryId:'archived-bills',treeVersion:'1'};
  const review=JSON.parse(await store.categoryAction('purge-preview',JSON.stringify(target)));
  const body=JSON.stringify({...target,version:review.version,confirm:true});
  await assert.rejects(store.categoryAction('purge',body),{code:'revision_conflict'});
  const snapshot=JSON.parse(await store.readCategories());
  assert.equal(snapshot.treeVersion,'2');
  assert(snapshot.categories.find(row=>row.name===target.name).archived);
  assert.equal(snapshot.categories.find(row=>row.name==='Transport').parent,'Food');
});
