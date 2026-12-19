import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSqliteD1Fixture} from '../../../tests/helpers/sqlite-d1.ts';

test('an isolated prior ledger accepts migrations without replacing its history',async()=>{
  const snapshot=createSqliteD1Fixture("CREATE TABLE history (amount INTEGER); INSERT INTO history VALUES (-1234)");
  try {
    const hasPulse=await snapshot.db.prepare("SELECT count(*) FROM sqlite_schema WHERE name='pulse_settings'").first('count(*)');
    assert.equal(hasPulse,0,'snapshot was silently upgraded to the working schema');
    snapshot.exec('ALTER TABLE history ADD COLUMN revision INTEGER DEFAULT 1; CREATE INDEX history_version ON history(revision)');
    const row=await snapshot.db.prepare('SELECT * FROM history').first();
    assert.deepEqual({...row},{amount:-1234,revision:1});
  } finally {snapshot.close();}
});

import {mkdirSync,readdirSync} from 'node:fs';
import {mixedLedger} from './mixed-ledger.mjs';

for(const scenario of ['happy','failure']){
  test(scenario+' keeps the corrected CAD/CNY export and forgotten memory through rollback',async()=>{
    const scratch='.omo/evidence/pulse-phase-6';
    mkdirSync(scratch,{recursive:true});
    const {phases,observations}=await mixedLedger({scenario,scratch});
    const first=phases[0],edited=phases.find(row=>row.name==='old-client-edit');
    const rollback=phases.find(row=>row.name==='rollback'),last=phases.at(-1);
    assert.deepEqual([first.spent,edited.spent,rollback.spent,last.spent],[11482,11582,11582,11582]);
    assert.equal(last.exportSha256,edited.exportSha256);
    assert.equal(last.forgetGeneration,1);
    assert.equal(last.editRevision,3);
    assert.equal(observations.outbound,0);
    assert.equal(observations.legacyPreviewRejected,true);
    assert.equal(readdirSync(scratch).some(name=>name.startsWith('prior-')),false);
  });
}
