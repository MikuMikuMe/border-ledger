import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {checkWorkspace,collect,regressions} from '../localization-copy.mjs';

const locales=['en','zh-Hans','zh-Hant','ja','fr','es'];

function render({output,check},cases){
  const report=join(output,'rendered.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/pulse-localization.test.ts',
    '-t',cases.join('|'),'--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:60000,windowsHide:true});
  writeFileSync(join(output,'rendered.log'),[JSON.stringify(args),run.stdout,run.stderr,run.error?.message,'exit '+run.status].join('\n'));
  check('Localization renderer completed',run.status,0);
  const results=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults);
  for(const name of cases)check(name,results.filter(test=>test.title.startsWith(name)).map(test=>test.status),['passed']);
}

export function happy(ctx){
  ctx.check('Production presentation matches the approved inventory',checkWorkspace(),[]);
  render(ctx,locales.map(locale=>'shows the verified shop model in '+locale+' on both clients'));
}

export function failure(ctx){
  const file='src/Example.tsx';
  const source='<button aria-label="Save">Save</button>';
  ctx.check('A repeated untranslated label fails the inventory',
    regressions({[file]:collect(file,source)},{[file]:{Save:1}}),[file+' — "Save"']);
  render(ctx,[...locales.map(locale=>'localizes stale budgets and missing accounts in '+locale+' without a write'),
    'distinguishes notification denial from a failed phone check in French']);
}
