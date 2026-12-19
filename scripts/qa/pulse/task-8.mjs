import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function exercise({output,check},scenario,expected) {
  const report=join(output,'authority.json');
  const suite='Pulse authority '+scenario;
  const run=spawnSync(process.execPath,[
    'node_modules/vitest/vitest.mjs','run','tests/pulse-authority.test.ts','tests/pulse-disclosure.test.ts',
    '--no-file-parallelism','--maxWorkers=1','-t',suite,'--reporter=json','--outputFile='+report,
  ],{encoding:'utf8',timeout:180000});
  writeFileSync(join(output,'authority.log'),run.stdout+run.stderr,{flag:'wx'});
  check('authority runner exits successfully',run.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  const cases=testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('complete authority scenario',cases.length,expected);
  for(const test of cases) check(test.title,test.status,'passed');
}
export const happy=context=>exercise(context,'happy',3);
export const failure=context=>exercise(context,'failure',16);
