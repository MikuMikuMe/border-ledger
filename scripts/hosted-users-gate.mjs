import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const baseline = ['0021-hosted-users.sql', '0022-unbound-auth.sql', '0023-plaid-tenant-connections.sql', '0024-alert-raw-identities.sql', '0025-lunchflow-platform.sql', '0026-lunchflow-connection-mappings.sql', '0027-hosted-users-activation.sql'];
const requiredTables = ['users', 'ledgers', 'user_identities', 'd1_migrations', 'hosted_users_activation'];
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function requireGate(condition, code) { if (!condition) throw new Error(code); }
export function fingerprint(bindings) {
  const tuples = bindings.map(row => [row.issuer, row.subject, row.user_id]);
  tuples.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
  return sha256(JSON.stringify(tuples));
}
export function parseWranglerResults(output) {
  try {
    const parsed = JSON.parse(output);
    requireGate(Array.isArray(parsed) && parsed.length === 1, 'database_read_failed');
    requireGate(parsed[0].success === true && Array.isArray(parsed[0].results), 'database_read_failed');
    return parsed[0].results;
  } catch { throw new Error('database_read_failed'); }
}
export function checkSchema(state) {
  requireGate(requiredTables.every(name => state.tables.includes(name)), 'cutover_required');
  requireGate(baseline.every(name => state.migrations.includes(name)), 'schema_baseline');
}
const featureMigrations = [
  '0036-categories.sql', '0039-category-tree.sql', '0040-ai-provider-consent.sql', '0041-account-language.sql',
  '0042-ai-analysis-preferences.sql', '0043-merchant-aliases.sql', '0044-pulse-storage.sql', '0045-pulse-sharing.sql',
  '0046-pulse-provider-nonces.sql', '0047-pulse-sharing-microsoft.sql', '0048-receipt-items.sql', '0049-receipt-items-search-and-follow.sql',
];
const projections = {
  account_languages: 'user_id,language,revision',
  ai_credentials: 'ledger_id,user_id,provider,endpoint,model,ciphertext,iv,revision,sharing_confirmed',
  ai_analysis_preferences: 'ledger_id,user_id,merchant_summary,transaction_details,revision',
  merchant_aliases: 'ledger_id,alias,alias_key,canonical_key,canonical,source,created_at,updated_at',
  categories: 'ledger_id,name,name_key,archived',
  category_aliases: 'ledger_id,name,target',
  category_tree_state: 'ledger_id,version',
  category_layout: 'ledger_id,name,name_key,parent,position,archived,removal_token,inherited_removed_from',
  category_identities: 'ledger_id,category_id,name,backfill_version',
  category_icon_assets: 'ledger_id,category_id,asset_id,side,alpha_mask',
  category_icons: 'ledger_id,category_id,fallback_key,choice,asset_id,revision',
  pulse_sharing: 'ledger_id,user_id,provider,configuration_revision,merchant_summary,transaction_details',
  pulse_settings: 'ledger_id,user_id,default_screen,learning_paused,reminders_disabled,forget_generation,revision',
  pulse_memory: 'ledger_id,user_id,item_id,kind,origin,value_json,created_at,last_used_at,expires_at,revision',
  pulse_permissions: 'ledger_id,user_id,provider,configuration_revision,purpose,decision_hash,expires_at,consumed_at',
  pulse_provider_nonces: 'ledger_id,user_id,provider,nonce,preview_hash,expires_at,consumed_at',
  payment_receipts: 'ledger_id,transaction_id,request_id,content_digest,shop,shop_key,currency,naming_request_id,naming_until,created_at',
  receipt_items: 'ledger_id,transaction_id,position,printed,printed_key,name,kind,food_group,quantity,unit,amount_minor,currency,name_source,sure',
  receipt_names: 'ledger_id,shop_key,printed_key,name,kind,food_group,source,sure,updated_at',
  receipt_search_counts: 'ledger_id,transaction_id,search_count',
  receipt_search_lines: 'ledger_id,transaction_id,printed_key',
  pulse_review_operations: 'ledger_id,user_id,operation_id,kind,preview_hash,before_revision,after_revision,undo_json,applied_at,undone_at',
};
const featureIndexes = [
  'CREATE INDEX category_layout_parent_order_idx ON category_layout(ledger_id,parent,position,name)',
  'CREATE INDEX ai_analysis_preferences_user_idx ON ai_analysis_preferences(user_id,ledger_id)',
  'CREATE INDEX merchant_aliases_canonical_idx ON merchant_aliases(ledger_id,canonical_key)',
  'CREATE UNIQUE INDEX ledgers_owner_pair_idx ON ledgers(id,user_id)',
  'CREATE UNIQUE INDEX ai_credentials_revision_idx ON ai_credentials(ledger_id,user_id,provider,revision)',
];

function requiredDefinitions() {
  // pulse_sharing is rebuilt by 0047 (azure providers), so its contract comes
  // from that migration renamed to the final table name, and its triggers from
  // the final set (0044 pulse triggers + the 0047 set, duplicates dropped).
  const sharingFile = readFileSync(new URL('../worker/migrations/0047-pulse-sharing-microsoft.sql', import.meta.url), 'utf8');
  const sharing = sharingFile.match(/^CREATE TABLE pulse_sharing_v46 [^;]+(?=;)/m)?.[0].replace('pulse_sharing_v46', '"pulse_sharing"');
  requireGate(sharing, 'feature_sharing_contract');
  const byName = new Map();
  for (const name of featureMigrations.filter(name => name.includes('-pulse-'))) {
    const text = readFileSync(new URL('../worker/migrations/' + name, import.meta.url), 'utf8');
    for (const trigger of text.matchAll(/^CREATE TRIGGER (\w+) [^\n]+ ON (\w+)\s+[\s\S]*? END(?=;)/gm)) byName.set(trigger[1], trigger);
  }
  const triggers = [...byName.values()];
  requireGate(triggers.length === 13, 'feature_trigger_contract');
  return { triggers, sharing };
}

export async function checkFeatureSchema(query) {
  const migrations = await query('SELECT name FROM d1_migrations');
  requireGate(featureMigrations.every(name => migrations.some(row => row.name === name)), 'feature_migrations');
  // SQLite resolves every field at prepare time. No feature rows can leave D1.
  const probes = Object.entries(projections).map(([table, fields]) =>
    `NOT EXISTS (SELECT ${fields} FROM ${table} LIMIT 0)`);
  const { triggers, sharing } = requiredDefinitions();
  const names = triggers.map(([, name]) => `'${name}'`).join(',');
  const rows = await query(`SELECT type,name,tbl_name,CASE WHEN type!='table' OR name='pulse_sharing' THEN sql END AS definition
    FROM sqlite_master WHERE (type IN ('table','index') OR (type='trigger' AND name IN (${names})))
    AND ${probes.join(' AND ')}`);
  const tables = new Set(rows.filter(row => row.type === 'table').map(row => row.name));
  requireGate(Object.keys(projections).every(name => tables.has(name)), 'feature_tables');
  const normalize = sql => sql.toLowerCase().replace(/\s+/g, '');
  const indexes = new Set(rows.filter(row => row.type === 'index' && row.definition).map(row => normalize(row.definition)));
  requireGate(featureIndexes.every(sql => indexes.has(normalize(sql))), 'feature_indexes');
  checkDefinitions(rows, triggers, sharing);
}

function checkDefinitions(rows, triggers, sharing) {
  // Keep literal case significant, including the purpose checked by Forget.
  const compact = sql => sql.replace(/\s+/g, ' ');
  const table = rows.find(row => row.type === 'table' && row.name === 'pulse_sharing');
  requireGate(compact(table.definition) === compact(sharing), 'feature_sharing');
  const installed = new Map(rows.filter(row => row.type === 'trigger').map(row => [row.name, row]));
  for (const [sql, name, table] of triggers) {
    const trigger = installed.get(name);
    requireGate(trigger?.tbl_name === table && compact(trigger.definition) === compact(sql), 'feature_triggers');
  }
}

export function checkOwner(state, expectedHash, initial = false) {
  const owner = state.owner[0];
  requireGate(state.owner.length === 1 && owner.id === 'owner' && owner.status === 'active' && owner.ledger_id === 'personal', 'owner_mapping');
  requireGate(state.bindings.length > 0 && validHash(expectedHash) && fingerprint(state.bindings) === expectedHash, 'owner_bindings');
  if (initial) requireGate(state.users === 1 && state.ledgers === 1, 'initial_owner_only');
}
function checkReceipt(receipt, target) {
  requireGate(receipt?.contract_version === 1 && receipt.singleton === 1, 'activation_contract');
  requireGate(receipt.environment === target.environment && receipt.database_id === target.databaseId, 'activation_target');
  requireGate(validHash(target.manifestSha256) && receipt.manifest_sha256 === target.manifestSha256, 'activation_manifest');
  requireGate(receipt.baseline === baseline.at(-1) && /^[a-f0-9]{40}$/.test(receipt.revision), 'activation_baseline');
  requireGate(typeof receipt.maintenance_run_id === 'string' && receipt.maintenance_run_id.length > 0 && Number.isFinite(Date.parse(receipt.prepared_at)), 'activation_record');
}
export function checkDeployment(state, target, mode = 'normal') {
  checkSchema(state);
  requireGate(state.receipts.length === 1, 'activation_required');
  const receipt = state.receipts[0];
  checkReceipt(receipt, target);
  checkOwner(state, receipt.owner_bindings_sha256, mode === 'bootstrap');
  if (mode === 'bootstrap') {
    requireGate(receipt.phase === 'prepared' && receipt.revision === target.revision, 'bootstrap_revision_or_phase');
    return;
  }
  requireGate(mode === 'normal' && receipt.phase === 'active' && validHash(receipt.completion_sha256) && Number.isFinite(Date.parse(receipt.activated_at)), 'activation_incomplete');
}
export async function readState(query) {
  const tables = (await query("SELECT name FROM sqlite_master WHERE type='table'")).map(row => row.name);
  requireGate(requiredTables.every(name => tables.includes(name)), 'cutover_required');
  const migrations = (await query('SELECT name FROM d1_migrations')).map(row => row.name);
  const owner = await query("SELECT u.id,u.status,l.id AS ledger_id FROM users u JOIN ledgers l ON l.user_id=u.id WHERE u.id='owner'");
  const bindings = await query("SELECT issuer,subject,user_id FROM user_identities WHERE user_id='owner'");
  const receipts = await query('SELECT * FROM hosted_users_activation');
  const users = (await query('SELECT COUNT(*) AS n FROM users'))[0].n;
  const ledgers = (await query('SELECT COUNT(*) AS n FROM ledgers'))[0].n;
  const unrevokedSessions = (await query("SELECT COUNT(*) AS n FROM owner_session_families WHERE revoked_at IS NULL"))[0].n;
  const legacyPending = (await query("SELECT COUNT(*) AS n FROM mobile_auth_requests WHERE consumed_at IS NULL AND revoked_at IS NULL"))[0].n;
  const legacyPairings = (await query("SELECT COUNT(*) AS n FROM device_pairings WHERE status IN ('pending','approved')"))[0].n;
  const replays = (await query('SELECT COUNT(*) AS n FROM owner_replay_records'))[0].n;
  return { tables, migrations, owner, bindings, receipts, users, ledgers, unrevokedSessions, legacyPending, legacyPairings, replays };
}

// Stable financial measures intentionally exclude session resets and newly introduced metadata.
export const financialTables = ['accounts', 'transactions', 'imports', 'transaction_source_records', 'recurring_streams', 'recurring_stream_transactions', 'import_previews', 'import_chunks', 'alert_events', 'alert_projections', 'alert_projection_provenance', 'annotation_revisions', 'alert_event_links'];
export async function financialSnapshot(query) {
  const counts = {};
  for (const table of financialTables) counts[table] = (await query(`SELECT COUNT(*) AS n FROM ${table}`))[0].n;
  const totals = await query('SELECT account_id,currency,COUNT(*) AS count,SUM(amount_minor) AS amount_minor FROM transactions GROUP BY account_id,currency ORDER BY account_id,currency');
  const foreignKeys = await query('PRAGMA foreign_key_check');
  return { counts, totals, foreignKeys };
}

function compatibleBackend(health) {
  return health?.ok === true && health.service === 'border-ledger-api'
    && health.mobileAuthConfigured === true && health.mobileProtocol === 2
    && typeof health.deploymentRevision === 'string' && /^[a-f0-9]{40}$/.test(health.deploymentRevision);
}

export function checkMigrationWriter(state, health, bridgeRevision) {
  requireGate(compatibleBackend(health), 'writer_unavailable');
  if (health.pulseMode === 'bridge') {
    requireGate(health.deploymentRevision === bridgeRevision, 'writer_unreviewed');
    return;
  }
  requireGate(state.migrations.includes('0045-pulse-sharing.sql') && state.migrations.includes('0046-pulse-provider-nonces.sql')
    && state.migrations.includes('0047-pulse-sharing-microsoft.sql') && state.migrations.includes('0048-receipt-items.sql')
    && state.migrations.includes('0049-receipt-items-search-and-follow.sql')
    && ['active', 'recovery'].includes(health.pulseMode), 'writer_incompatible');
}

export function checkAndroidPublication(state, target, health) {
  checkDeployment(state, target);
  requireGate(compatibleBackend(health) && health.pulseMode === 'active'
    && health.deploymentRevision === target.revision, 'android_backend_incompatible');
}
