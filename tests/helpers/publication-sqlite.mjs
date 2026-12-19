import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('fixture.sqlite', { readOnly: true });
childProcess.execFileSync = (file, args) => {
  if (file === 'git' && args.join(' ') === 'rev-parse HEAD') return process.env.SOURCE_SHA;
  if (file !== process.execPath || args.slice(1, -1).join(' ') !== 'd1 execute test-db --remote --env production --json --command') throw Error();
  const results = db.prepare(args.at(-1)).all();
  if (JSON.stringify(results).includes('private-fixture')) throw Error();
  return JSON.stringify([{ success: true, results }]);
};
syncBuiltinESMExports();
globalThis.fetch = async () => Response.json({
  ok: true, service: 'border-ledger-api', mobileAuthConfigured: true, mobileProtocol: 2, deploymentRevision: process.env.DEPLOYED,
  pulseMode: process.env.PULSE_MODE,
});
