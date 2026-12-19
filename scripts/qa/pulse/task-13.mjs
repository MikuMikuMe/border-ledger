import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function exercise({output,check},scenario,expected){
  const suite='Pulse preferences '+scenario;
  const report=join(output,'preferences.json');
  const run=spawnSync(process.execPath,[
    'node_modules/vitest/vitest.mjs','run','tests/pulse-preferences.test.ts','tests/pulse-preference-session.test.ts',
    '--no-file-parallelism','--maxWorkers=1','-t',suite,'--reporter=json','--outputFile='+report,
  ],{encoding:'utf8',timeout:120000});
  writeFileSync(join(output,'preferences.log'),run.stdout+run.stderr,{flag:'wx'});
  check('Preferences tests exited successfully',run.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  const cases=testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('All preference scenarios ran',cases.length,expected);
  for(const test of cases) check(test.title,test.status,'passed');
}
export const happy=context=>exercise(context,'happy',5);
export const failure=context=>exercise(context,'failure',18);
