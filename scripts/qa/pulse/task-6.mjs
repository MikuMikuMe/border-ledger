import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function exercise({ output, check }, scenario, expected) {
  const report = join(output, 'storage.json');
  const suite = `Pulse storage ${scenario}`;
  const result = spawnSync(process.execPath, [
    'node_modules/vitest/vitest.mjs', 'run', 'tests/pulse-storage.test.ts',
    '--no-file-parallelism', '--maxWorkers=1', '-t', suite, '--reporter=json', `--outputFile=${report}`,
  ], { encoding: 'utf8', timeout: 180_000 });
  writeFileSync(join(output, 'storage.log'), result.stdout + result.stderr, { flag: 'wx' });
  check('storage runner exits successfully', result.status, 0);
  const { testResults } = JSON.parse(readFileSync(report, 'utf8'));
  const cases = testResults.flatMap(file => file.assertionResults).filter(test => test.ancestorTitles.includes(suite));
  check('complete storage scenario', cases.length, expected);
  for (const test of cases) check(test.title, test.status, 'passed');
}

export const happy = context => exercise(context, 'happy', 3);
export const failure = context => exercise(context, 'failure', 8);
