import { readFile } from 'node:fs/promises';
import {findSafeLoopbackPort,isRetryableBindError} from './loopback-port';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import type { D1Database } from '../../worker/db-types';

const legacyMigrationNames = ['0000-ledger-base.sql', '0001-plaid.sql', '0002-recurring.sql'] as const;
export const task3MigrationNames = ['0003-multicurrency.sql', '0004-mobile-alerts.sql', '0005-native-parity.sql'] as const;
export const task4MigrationNames = [...task3MigrationNames, '0006-mobile-auth-hardening.sql', '0007-mobile-receipt-device-ownership.sql'] as const;
export const task10MigrationNames = [...legacyMigrationNames, ...task4MigrationNames, '0008-statement-reconciliation.sql', '0009-statement-reconciliation-target-uniqueness.sql'] as const;
export const task10PreUniquenessMigrationNames = [...task10MigrationNames.slice(0, -1), '0010-mobile-import-export.sql', '0012-recurring-classification-revision.sql', '0013-mobile-settings-devices.sql', '0014-mobile-capture-scope-instrument-hints.sql', '0015-currency-registry.sql'] as const;
export const task12MigrationNames = [...task10MigrationNames, '0010-mobile-import-export.sql'] as const;
export const task13MigrationNames = [...task12MigrationNames, '0012-recurring-classification-revision.sql'] as const;
export const task15MigrationNames = [...task13MigrationNames, '0013-mobile-settings-devices.sql', '0014-mobile-capture-scope-instrument-hints.sql'] as const;
export const task15CurrencyMigrationNames = [...task15MigrationNames, '0015-currency-registry.sql'] as const;
export const task16MigrationNames = [...task15MigrationNames, '0015-currency-registry.sql', '0016-recurring-currency-registry.sql'] as const;
export const task17MigrationNames = [...task16MigrationNames, '0017-import-duplicate-decisions.sql'] as const;
export const task18MigrationNames = [...task17MigrationNames, '0018-fx-snapshots.sql'] as const;
export const task19MigrationNames = [...task18MigrationNames, '0019-owner-installation-binding.sql'] as const;
export const task20MigrationNames = [...task19MigrationNames, '0020-lunchflow.sql'] as const;
export const task22MigrationNames = [...task20MigrationNames.slice(0, 11), '0011-native-connections.sql', ...task20MigrationNames.slice(11), '0021-hosted-users.sql', '0022-unbound-auth.sql'] as const;

export const task23MigrationNames = [...task22MigrationNames, '0023-plaid-tenant-connections.sql'] as const;

export const task24MigrationNames = [...task23MigrationNames, '0024-alert-raw-identities.sql'] as const;
export const currentMigrationNames = [...task24MigrationNames, '0025-lunchflow-platform.sql', '0026-lunchflow-connection-mappings.sql', '0027-hosted-users-activation.sql', '0028-recurring-plans.sql', '0029-budget.sql', '0030-ai-settings.sql', '0031-budget-tracking.sql', '0032-ai-official-providers.sql', '0033-wealth.sql', '0034-manual-matches.sql', '0035-annotation-projection.sql', '0036-categories.sql', '0037-transaction-overrides.sql', '0038-receipt-ocr-settings.sql', '0039-category-tree.sql', '0040-ai-provider-consent.sql', '0041-account-language.sql', '0042-ai-analysis-preferences.sql', '0043-merchant-aliases.sql', '0044-pulse-storage.sql', '0045-pulse-sharing.sql', '0046-pulse-provider-nonces.sql', '0047-pulse-sharing-microsoft.sql', '0048-receipt-items.sql', '0049-receipt-items-search-and-follow.sql', '0050-manual-match-indexes.sql', '0051-email-allowlist.sql'] as const;

function migrationStatements(sql: string) {
  return sql
    .split(/;\s*(?=\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

export async function applyMigrations(db: D1Database, migrationNames: readonly string[] = legacyMigrationNames) {
  await db.prepare('CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
  for (const name of migrationNames) {
    const applied = await db.prepare('SELECT name FROM __migrations WHERE name = ?').bind(name).all<{ name: string }>();
    if (applied.results.length > 0) continue;
    const sql = await readFile(new URL(`../../worker/migrations/${name}`, import.meta.url), 'utf8');
    const statements = migrationStatements(sql).map((statement) => db.prepare(statement));
    await db.batch([...statements, db.prepare('INSERT INTO __migrations (name) VALUES (?)').bind(name)]);
  }
}

async function initializeSchema(db: D1Database, schema: readonly string[] | 'current-schema') {
  if (schema !== 'current-schema') return applyMigrations(db, schema);
  const sql = await readFile(new URL('../../worker/schema.sql', import.meta.url), 'utf8');
  const { unstable_splitSqlQuery } = await import('wrangler');
  await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
}

async function startMiniflare():Promise<Miniflare> {
 for(let attempt=0;attempt<5;attempt++){
  const port=await findSafeLoopbackPort();
  const miniflare=new Miniflare(convertV4MiniflareOptions({
   host:'127.0.0.1',port,modules:true,script:'export default {}',
   d1Databases:{DB:'border-ledger-recurring-test'},
  }));
  try {await miniflare.ready;return miniflare;}
  catch(error){
   await miniflare.dispose().catch(()=>{});
   if(attempt===4||!isRetryableBindError(error))throw error;
  }
 }
 throw new Error('Unable to start the D1 test transport');
}
export async function createD1Fixture(schema: readonly string[] | 'current-schema' = legacyMigrationNames):Promise<{db:D1Database;url:URL;dispose():Promise<void>}> {
 const miniflare=await startMiniflare();
 try {
  const db=await miniflare.getD1Database('DB') as unknown as D1Database;
  await initializeSchema(db, schema);
  return {db,url:await miniflare.ready,dispose:()=>miniflare.dispose()};
 }catch(error){
  await miniflare.dispose().catch(()=>{});
  throw error;
 }
}
