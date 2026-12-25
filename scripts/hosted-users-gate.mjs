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
function hasRequiredTables(state) { return requiredTables.every(name => state.tables.includes(name)); }
function hasBaselineMigrations(state) { return baseline.every(name => state.migrations.includes(name)); }
function missingRequiredTable(state) { return !hasRequiredTables(state); }
function missingBaselineMigration(state) { return !hasBaselineMigrations(state); }
export function checkSchema(state) {
  requireGate(hasRequiredTables(state), 'cutover_required');
  requireGate(hasBaselineMigrations(state), 'schema_baseline');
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

function hasFeatureMigrations(migrations) { return featureMigrations.every(name => migrations.some(row => row.name === name)); }
function featureProbes() {
  return Object.entries(projections).map(([table, fields]) => `NOT EXISTS (SELECT ${fields} FROM ${table} LIMIT 0)`);
}
function triggerNameList(triggers) { return triggers.map(([, name]) => `'${name}'`).join(','); }
function hasAllTables(rows) {
  const tables = new Set(rows.filter(row => row.type === 'table').map(row => row.name));
  return Object.keys(projections).every(name => tables.has(name));
}
function hasAllIndexes(rows) {
  const indexes = new Set(rows.filter(row => row.type === 'index' && row.definition).map(row => normalizedSql(row.definition)));
  return featureIndexes.every(sql => indexes.has(normalizedSql(sql)));
}
function featureSchemaSql(triggers, probes) {
  const names = triggerNameList(triggers);
  return `SELECT type,name,tbl_name,CASE WHEN type!='table' OR name='pulse_sharing' THEN sql END AS definition
    FROM sqlite_master WHERE (type IN ('table','index') OR (type='trigger' AND name IN (${names})))
    AND ${probes.join(' AND ')}`;
}
async function featureRows(query, triggers) {
  // SQLite resolves every field at prepare time. No feature rows can leave D1.
  return query(featureSchemaSql(triggers, featureProbes()));
}
function checkFeatureRows(rows, triggers, sharing) {
  requireGate(hasAllTables(rows), 'feature_tables');
  requireGate(hasAllIndexes(rows), 'feature_indexes');
  checkDefinitions(rows, triggers, sharing);
}
export async function checkFeatureSchema(query) {
  const migrations = await query('SELECT name FROM d1_migrations');
  requireGate(hasFeatureMigrations(migrations), 'feature_migrations');
  const { triggers, sharing } = requiredDefinitions();
  const rows = await featureRows(query, triggers);
  checkFeatureRows(rows, triggers, sharing);
}

function compactSql(sql) { return sql.replace(/\s+/g, ' '); }
function normalizedSql(sql) { return sql.toLowerCase().replace(/\s+/g, ''); }
function sharingTable(rows) { return rows.find(row => row.type === 'table' && row.name === 'pulse_sharing'); }
function installedTriggers(rows) { return new Map(rows.filter(row => row.type === 'trigger').map(row => [row.name, row])); }
function sharingMatches(rows, sharing) { return compactSql(sharingTable(rows).definition) === compactSql(sharing); }
function triggerMatches(installed, triggerEntry) {
  const [sql, name, table] = triggerEntry;
  const trigger = installed.get(name);
  return trigger?.tbl_name === table && compactSql(trigger.definition) === compactSql(sql);
}
function checkDefinitions(rows, triggers, sharing) {
  // Keep literal case significant, including the purpose checked by Forget.
  requireGate(sharingMatches(rows, sharing), 'feature_sharing');
  const installed = installedTriggers(rows);
  for (const triggerEntry of triggers) requireGate(triggerMatches(installed, triggerEntry), 'feature_triggers');
}

export function checkOwner(state, expectedHash, initial = false) {
  const owner = state.owner[0];
  requireGate(state.owner.length === 1 && owner.id === 'owner' && owner.status === 'active' && owner.ledger_id === 'personal', 'owner_mapping');
  requireGate(state.bindings.length > 0 && validHash(expectedHash) && fingerprint(state.bindings) === expectedHash, 'owner_bindings');
  if (initial) requireGate(state.users === 1 && state.ledgers === 1, 'initial_owner_only');
}
function isActivationContract(receipt) { return receipt?.contract_version === 1 && receipt.singleton === 1; }
function isActivationTarget(receipt, target) { return receipt.environment === target.environment && receipt.database_id === target.databaseId; }
function isActivationManifest(receipt, target) { return validHash(target.manifestSha256) && receipt.manifest_sha256 === target.manifestSha256; }
function hasGitRevision(revision) { return /^[a-f0-9]{40}$/.test(revision); }
function isLatestBaseline(receipt) { return receipt.baseline === baseline.at(-1); }
function isActivationBaseline(receipt) { return isLatestBaseline(receipt) && hasGitRevision(receipt.revision); }
function hasMaintenanceRun(receipt) { return typeof receipt.maintenance_run_id === 'string' && receipt.maintenance_run_id.length > 0; }
function hasPreparedTimestamp(receipt) { return Number.isFinite(Date.parse(receipt.prepared_at)); }
function isActivationRecord(receipt) { return hasMaintenanceRun(receipt) && hasPreparedTimestamp(receipt); }
function checkReceipt(receipt, target) {
  requireGate(isActivationContract(receipt), 'activation_contract');
  requireGate(isActivationTarget(receipt, target), 'activation_target');
  requireGate(isActivationManifest(receipt, target), 'activation_manifest');
  requireGate(isActivationBaseline(receipt), 'activation_baseline');
  requireGate(isActivationRecord(receipt), 'activation_record');
}
function isBootstrapMode(mode) { return mode === 'bootstrap'; }
function isBootstrapReceipt(receipt, target) { return receipt.phase === 'prepared' && receipt.revision === target.revision; }
function isActiveReceipt(receipt, mode) { return mode === 'normal' && receipt.phase === 'active' && validHash(receipt.completion_sha256) && Number.isFinite(Date.parse(receipt.activated_at)); }
function checkBootstrapDeployment(state, target, mode, receipt) {
  checkOwner(state, receipt.owner_bindings_sha256, true);
  requireGate(isBootstrapReceipt(receipt, target), 'bootstrap_revision_or_phase');
}
function checkNormalDeployment(state, target, mode, receipt) {
  checkOwner(state, receipt.owner_bindings_sha256, false);
  requireGate(isActiveReceipt(receipt, mode), 'activation_incomplete');
}
function checkPreparedDeployment(state, target, mode, receipt) {
  isBootstrapMode(mode) ? checkBootstrapDeployment(state, target, mode, receipt) : checkNormalDeployment(state, target, mode, receipt);
}
export function checkDeployment(state, target, mode = 'normal') {
  checkSchema(state);
  requireGate(state.receipts.length === 1, 'activation_required');
  const receipt = state.receipts[0];
  checkReceipt(receipt, target);
  checkPreparedDeployment(state, target, mode, receipt);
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

function isApiService(health) { return health?.ok === true && health.service === 'border-ledger-api'; }
function isMobileConfigured(health) { return health.mobileAuthConfigured === true && health.mobileProtocol === 2; }
function hasDeploymentRevision(health) { return typeof health.deploymentRevision === 'string' && /^[a-f0-9]{40}$/.test(health.deploymentRevision); }
function compatibleBackend(health) {
  return isApiService(health) && isMobileConfigured(health) && hasDeploymentRevision(health);
}
function isBridgeMode(health) { return health.pulseMode === 'bridge'; }
function isBridgeRevision(health, bridgeRevision) { return health.deploymentRevision === bridgeRevision; }
function hasSharingMigration(state) { return state.migrations.includes('0045-pulse-sharing.sql'); }
function hasNonceMigration(state) { return state.migrations.includes('0046-pulse-provider-nonces.sql'); }
function hasMicrosoftMigration(state) { return state.migrations.includes('0047-pulse-sharing-microsoft.sql'); }
function hasReceiptItemsMigration(state) { return state.migrations.includes('0048-receipt-items.sql'); }
function hasSearchMigration(state) { return state.migrations.includes('0049-receipt-items-search-and-follow.sql'); }
function isWriterMode(health) { return ['active', 'recovery'].includes(health.pulseMode); }
function hasWriterMigrations(state, health) {
  return hasSharingMigration(state) && hasNonceMigration(state) && hasMicrosoftMigration(state)
    && hasReceiptItemsMigration(state) && hasSearchMigration(state) && isWriterMode(health);
}
function checkBridgeWriter(health, bridgeRevision) { requireGate(isBridgeRevision(health, bridgeRevision), 'writer_unreviewed'); }
function checkDirectWriter(state, health) { requireGate(hasWriterMigrations(state, health), 'writer_incompatible'); }
function checkWriterMode(state, health, bridgeRevision) {
  isBridgeMode(health) ? checkBridgeWriter(health, bridgeRevision) : checkDirectWriter(state, health);
}
export function checkMigrationWriter(state, health, bridgeRevision) {
  requireGate(compatibleBackend(health), 'writer_unavailable');
  checkWriterMode(state, health, bridgeRevision);
}

export function checkAndroidPublication(state, target, health, deployedIsDescendant = false) {
  checkDeployment(state, target);
  requireGate(compatibleBackend(health) && health.pulseMode === 'active' && (health.deploymentRevision === target.revision || (deployedIsDescendant === true && hasDeploymentRevision(health))), 'android_backend_incompatible');
}
