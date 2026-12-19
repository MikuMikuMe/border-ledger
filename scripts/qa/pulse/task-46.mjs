import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function draftChecks({output,check},cases){
  const report=join(output,'draft.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/mobile-manual-account-state.test.ts',
    '-t',cases.join('|'),'--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:60000,windowsHide:true});
  writeFileSync(join(output,'draft.log'),[JSON.stringify(args),run.stdout,run.stderr,run.error?.message,'exit '+run.status].join('\n'));
  check('Android draft renderer exited successfully',run.status,0);
  const tests=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults);
  for(const name of cases)check(name,tests.filter(test=>test.title.startsWith(name)).map(test=>test.status),['passed']);
}

export const happy=ctx=>draftChecks(ctx,[
  'opens Add in the focused overview window',
  'opens Add in the focused activity window',
  'keeps an editor viewport during rotation',
  'returns from a search to an intact draft',
]);
export const failure=ctx=>draftChecks(ctx,[
  'keeps an editor viewport during rotation',
  'preserves edits made while the scanner is open',
  'keeps edited receipt fields and currency confirmation when a rescan is canceled',
  'drops a scanner result when a new manual form session starts',
]);
