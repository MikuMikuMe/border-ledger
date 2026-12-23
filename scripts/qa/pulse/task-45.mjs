import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function exchange({check,output},scenario){
  const suite='Chart exchange '+scenario;
  const report=join(output,'exchange.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/mobile-pulse-home.test.ts','-t',suite,
    '--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:60000,windowsHide:true});
  writeFileSync(join(output,'exchange.log'),[JSON.stringify(args),run.stdout,run.stderr,run.error?.message,'exit '+run.status].join('\n'));
  check('Android Home renderer exited successfully',run.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  const tests=testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('All exchange cases ran',tests.length>=3,true);
  for(const test of tests)check(test.title.replace(/[^\w -]/g,'').slice(0,80),test.status,'passed');
}

export const happy=ctx=>exchange(ctx,'happy');
export const failure=ctx=>exchange(ctx,'failure');
