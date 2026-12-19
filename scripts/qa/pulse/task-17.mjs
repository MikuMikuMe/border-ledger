import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function exercise({output,check},scenario,count) {
  const suite='Housekeeping '+scenario;
  const report=join(output,'housekeeping.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/housekeeping.test.ts',
    '--no-file-parallelism','--maxWorkers=1','-t',suite,'--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:120000});
  writeFileSync(join(output,'housekeeping.log'),[JSON.stringify(args),run.stdout,run.stderr,run.error?.message].join('\n'),{flag:'wx'});
  check('Housekeeping tests completed',run.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  const results=testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('All review scenarios ran',results.length,count);
  for(const test of results) check(test.title,test.status,'passed');
}

export const happy=context=>exercise(context,'happy',6);
export const failure=context=>exercise(context,'failure',14);
