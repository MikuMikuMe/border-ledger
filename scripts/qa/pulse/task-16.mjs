import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function run({output,check},scenario,expected) {
  const suite='Pulse tools '+scenario;
  const report=join(output,'tools.json');
  const result=spawnSync(process.execPath,[
    'node_modules/vitest/vitest.mjs','run','tests/pulse-tools.test.ts','-t',suite,
    '--reporter=json','--outputFile='+report,
  ],{encoding:'utf8',timeout:120000});
  writeFileSync(join(output,'tools.log'),result.stdout+result.stderr,{flag:'wx'});
  check('Tool test process completed',result.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  const cases=testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('All provider scenarios ran',cases.length,expected);
  for(const test of cases) check(test.title,test.status,'passed');
}
export const happy=context=>run(context,'happy',5);
export const failure=context=>run(context,'failure',46);
