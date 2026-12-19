import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function exercise({ output, check }, scenario, count) {
  const suite = 'Category identity ' + scenario;
  const report = join(output, 'identity.json');
  const args = ['node_modules/vitest/vitest.mjs', 'run', 'tests/category-identity.test.ts',
    '--no-file-parallelism', '--maxWorkers=1', '-t', suite, '--reporter=json', '--outputFile=' + report];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 180_000 });
  writeFileSync(join(output, 'identity.log'), [JSON.stringify(args), run.stdout, run.stderr, run.error?.message].join('\n'), { flag: 'wx' });
  check('category tests completed', run.status, 0);
  const { testResults } = JSON.parse(readFileSync(report, 'utf8'));
  const cases = testResults.flatMap(file => file.assertionResults).filter(test => test.ancestorTitles.includes(suite));
  check('all identity cases collected', cases.length, count);
  for (const test of cases) check(test.title, test.status, 'passed');
}

export const happy = context => exercise(context, 'happy', 3);
export const failure = context => exercise(context, 'failure', 6);
