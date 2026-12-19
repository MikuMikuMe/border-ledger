import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {mixedLedger} from './mixed-ledger.mjs';

const suites={
  happy:{'tests/pulse-rollback.test.ts':'Migration happy','tests/hosted-users-deployment-gate-publication.test.ts':'(Migration|Publication) happy'},
  failure:{'tests/pulse-rollback.test.ts':'Migration failure','tests/hosted-users-deployment-gate-publication.test.ts':'(Migration|Publication) failure'},
};
const counts={happy:[1,4],failure:[2,34]};

function vitest({output,check},scenario){
  Object.entries(suites[scenario]).forEach(([file,pattern],index)=>{
    const name=file.split('/').at(-1).replace('.test.ts','');
    const report=join(output,name+'.json');
    const result=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run',file,'--no-file-parallelism','--maxWorkers=1',
      '-t',pattern,'--reporter=json','--outputFile='+report],{encoding:'utf8',timeout:240_000});
    writeFileSync(join(output,name+'.log'),result.stdout+result.stderr,{flag:'wx'});
    check(name+' runner exits successfully',result.status,0);
    const cases=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(row=>row.assertionResults)
      .filter(test=>new RegExp('^'+pattern+'$').test(test.ancestorTitles[0]));
    check(name+' complete scenario',cases.length,counts[scenario][index]);
    for(const test of cases)check(test.title.slice(0,80).replace(/[^\w -]/g,' '),test.status,'passed');
  });
}

async function rehearse(context,scenario){
  vitest(context,scenario);
  const {phases,observations,assertions}=await mixedLedger({scenario,scratch:context.scratch});
  writeFileSync(join(context.output,'mixed-ledger.json'),JSON.stringify({phases,observations},null,2),{flag:'wx'});
  const {check}=context;
  check('mixed phases recorded',phases.map(row=>row.name),['prior','bridge','migrated','new-client-prior-worker','upgrade',
    'old-client-edit','sync-envelope','sync-tracking','deleted','rollback','re-upgrade']);
  check('corrected export survives rollback and re-upgrade',phases.at(-1).exportSha256,phases.find(row=>row.name==='old-client-edit').exportSha256);
  check('Forget survives recovery',phases.at(-1).forgetGeneration,1);
  check('prior preview rejected for Tracking',observations.legacyPreviewRejected,true);
  check('rollback blocks provider sends',observations.rollbackSend,'maintenance');
  check('no external requests',observations.outbound,0);
  if(scenario==='failure')check('stale old-client writes rejected',[observations.staleEdit,observations.stalePlan],['revision_conflict','budget_conflict']);
  for(const name of assertions)check(name.slice(0,80),true,true);
}

export const happy=context=>rehearse(context,'happy');
export const failure=context=>rehearse(context,'failure');
