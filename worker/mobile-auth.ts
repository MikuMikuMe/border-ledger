import { assertCaptureAuthority, assertCaptureScope, immutableCaptureContext } from './capture-authority';
import { LedgerAccessError, LedgerUnavailableError, isLedgerUnavailableError, resolveActiveLedgerContext, resolveLedgerContextWithEmail, type LedgerContext } from './tenant-context';
import type { D1Database, LedgerId } from './db-types.ts';
import { parseRfc3339Instant } from './mobile-auth-time';

export { normalizeRfc3339Instant, parseRfc3339Instant } from './mobile-auth-time';

export const OWNER_SCOPES = [
  'ledger:read',
  'ledger:review',
  'imports:write',
  'exports:read',
  'recurring:classify',
  'recurring:manage',
  'connections:manage',
  'preferences:write',
  'devices:manage',
  'wealth:read',
  'wealth:write',
] as const;

export type OwnerScope = typeof OWNER_SCOPES[number];
export const CAPTURE_SCOPE = 'alerts:write' as const;
export type CaptureScope = typeof CAPTURE_SCOPE;
export type LedgerScope = LedgerId;

const MOBILE_OWNER_ROUTE_RE = /^\/api\/mobile\/(?:v1\/|owner\/wealth(?:\/|$))/;
const OWNER_RESTRICTED_ROUTE_RE = /^\/api\/mobile\/v1\/(?:auth\/|pairings|status$)/;
const CAPTURE_ROUTE_RE = /^\/api\/mobile\/v1\/(?:status|alerts)$/;
const REVOCATION_ROUTE_RE = /^\/api\/mobile\/v1\/auth\/revocations$/;
const PAIRING_VERIFIER_ROUTE_RE = /^\/api\/mobile\/v1\/pairings\/[^/]+\/claim$/;

export type MobileCredentialType = 'owner' | 'capture' | 'revocation' | 'pair-verifier';
export type RevocationGrantType = 'owner-family' | 'capture-credential';

export interface MobileAuthConfig {
  canonicalOrigin: string;
  callbackUrl: string;
  environment: string;
  accessAuthorizationUrl: string;
  sessionEncryptionKey: string;
  approvedAccessIssuers?: readonly string[];
  approvedAccessAudiences?: readonly string[];
  approvedAccessSubjects?: readonly string[];
  now?: () => Date;
}

export interface AccessIdentity {
  subject: string;
  issuer: string;
  audience: string;
  email?: string | null;
}

export interface OwnerContext extends LedgerContext {
  credentialType: 'owner';
  familyId: string;
  subjectHash: string;
  deviceId: string | null;
  accessGeneration: number;
  scopes: readonly OwnerScope[];
  expiresAt: string;
  environmentHash: string;
}

export interface CaptureInstrumentHint {
  kind: string;
  value: string;
}

export interface CaptureScopeRecord {
  sourceProfileId: string;
  accountId: string;
  currency: string;
  instrumentHint?: CaptureInstrumentHint | null;
}

export interface CaptureContext extends LedgerContext {
  credentialType: 'capture';
  credentialId: string;
  deviceId: string;
  generation: number;
  scope: CaptureScope;
  expiresAt: string;
  sourceConfigRevision:number;
  sourceScopes: readonly CaptureScopeRecord[];
  environmentHash: string;
}

export interface RevocationContext extends LedgerContext {
  credentialType: 'revocation';
  grantType: RevocationGrantType;
  grantId: string;
  generation: number;
  expiresAt: string;
  environmentHash: string;
}

export interface PairVerifierContext {
  credentialType: 'pair-verifier';
  pairingId: string;
  deviceId: string;
  expiresAt: string;
  environmentHash: string;
}

export type MobileContext = OwnerContext | CaptureContext | RevocationContext | PairVerifierContext;

export class MobileAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 401) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'MobileAuthError';
  }
}

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function encoder() {
  return new TextEncoder();
}

function decoder() {
  return new TextDecoder();
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string) {
  if (!BASE64URL_RE.test(value)) throw new MobileAuthError('invalid_credential', 'The mobile credential is not valid.');
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function utf8(value: string) {
  return encoder().encode(value);
}

function digestBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

export async function hashSecret(value: string) {
  const validLength = typeof value === 'string' && value.length > 0 && value.length <= 4096;
  if (!validLength) throw new MobileAuthError('invalid_request', 'The credential input is not valid.', 400);
  return hashBytes(utf8(value));
}

export async function hashBytes(value: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', digestBuffer(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function pkceChallenge(verifier: string) {
  const validLength = typeof verifier === 'string' && verifier.length >= 43 && verifier.length <= 128;
  if (!validLength || !BASE64URL_RE.test(verifier)) {
    throw new MobileAuthError('invalid_request', 'The PKCE verifier is not valid.', 400);
  }
  const digest = await crypto.subtle.digest('SHA-256', digestBuffer(utf8(verifier)));
  return bytesToBase64Url(new Uint8Array(digest));
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, canonicalValue(item)]));
  }
  return value;
}

export async function requestDigest(value: unknown) {
  return hashSecret(JSON.stringify(canonicalValue(value)));
}

export function now(config: Pick<MobileAuthConfig, 'now'>, override?: Date | string) {
  if (override instanceof Date) return new Date(override.getTime());
  if (typeof override === 'string') return new Date(override);
  return new Date(config.now?.() ?? Date.now());
}

export function isoAfter(base: Date, milliseconds: number) {
  return new Date(base.getTime() + milliseconds).toISOString();
}

export function assertEnvironment(environment: string | undefined, config: MobileAuthConfig) {
  if (environment !== config.environment) throw new MobileAuthError('environment_mismatch', 'The mobile environment is not valid.', 400);
  return hashSecret(config.environment);
}

function sameCallbackResource(expected: URL, actual: URL) {
  return expected.pathname === actual.pathname && expected.search === actual.search && expected.hash === actual.hash;
}

function callbackMismatch() {
  return new MobileAuthError('callback_mismatch', 'The callback is not valid.', 400);
}

function httpsCallbackUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw callbackMismatch();
  }
  if (url.protocol !== 'https:') throw callbackMismatch();
  return url;
}

export function assertHttpsCallback(callbackUrl: string | undefined, config: MobileAuthConfig) {
  if (!callbackUrl) throw callbackMismatch();
  const expected = httpsCallbackUrl(config.callbackUrl);
  const actual = httpsCallbackUrl(callbackUrl);
  const sameOrigin = expected.origin === actual.origin && actual.origin === config.canonicalOrigin;
  if (!sameOrigin || !sameCallbackResource(expected, actual)) throw callbackMismatch();
  return { origin: actual.origin, path: actual.pathname };
}

export function assertAccessIdentity(identity: AccessIdentity, config: MobileAuthConfig) {
  const issuerOkay = (config.approvedAccessIssuers ?? []).includes(identity.issuer);
  const audienceOkay = (config.approvedAccessAudiences ?? []).includes(identity.audience);
  const approved = issuerOkay && audienceOkay;
  if (!identity.subject || !approved) throw new MobileAuthError('identity_not_approved', 'The Access identity is not approved for this ledger.', 403);
}

export function validateScope(scope: string): scope is OwnerScope {
  return (OWNER_SCOPES as readonly string[]).includes(scope);
}

export function isMobileCredential(value: string, _config?: Pick<MobileAuthConfig, 'sessionEncryptionKey'>) {
  return typeof value === 'string' && value.startsWith('v1.');
}

function sessionKeyInput(config: MobileAuthConfig) {
  if (!config.sessionEncryptionKey || config.sessionEncryptionKey.length < 16) throw new MobileAuthError('configuration', 'Mobile session encryption is not configured.', 503);
  return utf8(config.sessionEncryptionKey);
}

async function sessionKey(config: MobileAuthConfig) {
  const material = await crypto.subtle.digest('SHA-256', sessionKeyInput(config));
  return crypto.subtle.importKey('raw', material, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

interface SealedValue {
  iv: string;
  ciphertext: string;
}

async function sealValue(value: unknown, config: MobileAuthConfig): Promise<SealedValue> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sessionKey(config), utf8(JSON.stringify(value)));
  return { iv: bytesToBase64Url(iv), ciphertext: bytesToBase64Url(new Uint8Array(encrypted)) };
}

async function openValue<T>(sealed: SealedValue, config: MobileAuthConfig): Promise<T> {
  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64UrlToBytes(sealed.iv) }, await sessionKey(config), base64UrlToBytes(sealed.ciphertext));
    return JSON.parse(decoder().decode(plaintext)) as T;
  } catch {
    throw new MobileAuthError('invalid_credential', 'The mobile credential is not valid.');
  }
}

export async function createOpaqueCredential(payload: Record<string, unknown>, config: MobileAuthConfig) {
  const sealed = await sealValue({ version: 1, ...payload }, config);
  return `v1.${sealed.iv}.${sealed.ciphertext}`;
}

export async function readOpaqueCredential<T extends Record<string, unknown>>(credential: string, config: MobileAuthConfig) {
  const parts = credential.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new MobileAuthError('invalid_credential', 'The mobile credential is not valid.');
  const payload = await openValue<T>({ iv: parts[1], ciphertext: parts[2] }, config);
  if (payload.version !== 1) throw new MobileAuthError('invalid_credential', 'The mobile credential is not valid.');
  return payload;
}

export async function encryptReplayResponse(value: unknown, config: MobileAuthConfig) {
  return sealValue(value, config);
}

export async function decryptReplayResponse<T>(sealed: SealedValue, config: MobileAuthConfig) {
  return openValue<T>(sealed, config);
}

function bearer(value: Request | string) {
  if (typeof value === 'string') return value;
  const header = value.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ') || header.length <= 7) throw new MobileAuthError('unauthorized', 'A mobile bearer credential is required.');
  return header.slice(7);
}

function validExpiry(expiresAt: string, current: Date) {
  const expiry = parseRfc3339Instant(expiresAt);
  if (!expiry || expiry.getTime() <= current.getTime()) throw new MobileAuthError('expired', 'The mobile credential has expired.', 401);
}

function storedCaptureInstrumentHint(kind: string, value: string): CaptureInstrumentHint | null {
  if (kind === 'none' && value === '') return null;
  return { kind, value };
}

interface CredentialLifetime {
  generation: number;
  expiresAt: string;
  environmentHash: string;
}

function hasCredentialLifetime(payload: Record<string, unknown>): payload is Record<string, unknown> & CredentialLifetime {
  return typeof payload.generation === 'number' && typeof payload.expiresAt === 'string' && typeof payload.environmentHash === 'string';
}

function validateCredentialLifetime(payload: CredentialLifetime, current: Date, config: MobileAuthConfig) {
  validExpiry(payload.expiresAt, current);
  return matchCredentialEnvironment(payload.environmentHash, config);
}

async function matchCredentialEnvironment(environmentHash: string, config: MobileAuthConfig) {
  const expectedEnvironmentHash = await hashSecret(config.environment);
  if (!constantTimeEqual(environmentHash, expectedEnvironmentHash)) throw new MobileAuthError('environment_mismatch', 'The mobile environment is not valid.', 401);
  return expectedEnvironmentHash;
}

async function readOwnerAccess(raw: string, config: MobileAuthConfig) {
  const payload = await readOpaqueCredential(raw, config);
  const isOwner = payload.kind === 'owner-access' && typeof payload.familyId === 'string';
  if (!isOwner || !hasCredentialLifetime(payload)) throw new MobileAuthError('wrong_credential_type', 'An owner credential is required.', 403);
  const { familyId, generation, expiresAt, environmentHash } = payload;
  return { familyId, generation, expiresAt, environmentHash };
}

function ownerScopes(scopeJson: string) {
  let scopes: OwnerScope[];
  try {
    scopes = JSON.parse(scopeJson) as OwnerScope[];
  } catch {
    throw new MobileAuthError('invalid_session', 'The owner session is not valid.', 401);
  }
  if (!scopes.every(validateScope)) throw new MobileAuthError('invalid_session', 'The owner session is not valid.', 401);
  return scopes;
}

function assertOwnerScope(scopes: readonly OwnerScope[], requiredScope?: OwnerScope) {
  if (requiredScope && !scopes.includes(requiredScope)) throw new MobileAuthError('forbidden', 'The owner session lacks the required scope.', 403);
}

interface OwnerFamily {
  id: string;
  ledger_id: LedgerId;
  subject_hash: string;
  device_id: string | null;
  access_generation: number;
  access_expires_at: string;
  revoked_at: string | null;
  scope_json: string;
  environment_hash: string;
}

function matchesOwnerAccess(family: OwnerFamily, payload: CredentialLifetime) {
  return !family.revoked_at && family.access_generation === payload.generation && family.environment_hash === payload.environmentHash;
}

export async function authenticateOwner(credential: Request | string, db: D1Database, config: MobileAuthConfig, requiredScope?: OwnerScope): Promise<OwnerContext> {
  const payload = await readOwnerAccess(bearer(credential), config);
  const current = now(config);
  const expectedEnvironmentHash = await validateCredentialLifetime(payload, current, config);
  const family = await db.prepare(`SELECT id, ledger_id, subject_hash, device_id, access_generation, access_expires_at,
      revoked_at, scope_json, environment_hash
    FROM owner_session_families WHERE id = ?`).bind(payload.familyId).first<OwnerFamily>();
  if (!family || !matchesOwnerAccess(family, payload)) {
    throw new MobileAuthError('revoked', 'The owner session is not active.', 401);
  }
  validExpiry(family.access_expires_at, current);
  const scopes = ownerScopes(family.scope_json);
  assertOwnerScope(scopes, requiredScope);
  return {
    credentialType: 'owner',
    ...await activeMobileLedger(db, family.ledger_id),
    familyId: family.id,
    subjectHash: family.subject_hash,
    deviceId: family.device_id,
    accessGeneration: family.access_generation,
    scopes,
    expiresAt: family.access_expires_at,
    environmentHash: expectedEnvironmentHash,
  };
}

interface CaptureGrant {
  id: string;
  device_id: string;
  credential_type: string;
  scope: string;
  generation: number;
  expires_at: string;
  revoked_at: string | null;
  environment_hash: string;
  ledger_id: LedgerId;
  status: string;
  source_config_revision: number;
}

function matchesCaptureScope(row: CaptureGrant, environmentHash: string) {
  return row.credential_type === 'capture' && row.scope === CAPTURE_SCOPE && row.environment_hash === environmentHash;
}

function assertActiveCapture(row: CaptureGrant | null, validation: { environmentHash: string; current: Date }): asserts row is CaptureGrant {
  const { environmentHash, current } = validation;
  if (!row || !matchesCaptureScope(row, environmentHash)) throw new MobileAuthError('unauthorized', 'The capture credential is not valid.');
  validExpiry(row.expires_at, current);
  if (row.revoked_at || row.status === 'revoked') throw new MobileAuthError('revoked', 'The capture credential is revoked.', 401);
}

async function readCaptureSourceScopes(db: D1Database, row: CaptureGrant, current: Date) {
  const scopes = await db.prepare(`SELECT source_profile_id AS sourceProfileId, account_id AS accountId, currency,
      instrument_hint_kind AS instrumentHintKind, instrument_hint_value AS instrumentHintValue
    FROM device_source_scopes WHERE ledger_id = ? AND device_id = ? AND status = 'approved'
      AND (expires_at IS NULL OR expires_at > ?)
    ORDER BY source_profile_id, account_id, instrument_hint_kind, instrument_hint_value, currency`).bind(row.ledger_id, row.device_id, current.toISOString()).all<{
      sourceProfileId: string;
      accountId: string;
      currency: string;
      instrumentHintKind: string;
      instrumentHintValue: string;
    }>();
  return scopes.results.map((scope) => ({
    sourceProfileId: scope.sourceProfileId,
    accountId: scope.accountId,
    currency: scope.currency,
    instrumentHint: storedCaptureInstrumentHint(scope.instrumentHintKind, scope.instrumentHintValue),
  }));
}

export async function authenticateCapture(credential: Request | string, db: D1Database, config: MobileAuthConfig): Promise<CaptureContext> {
  const raw = bearer(credential);
  if (isMobileCredential(raw)) throw new MobileAuthError('wrong_credential_type', 'A capture credential is required.', 403);
  const credentialHash = await hashSecret(raw);
  const current = now(config);
  const row = await db.prepare(`SELECT c.id, c.device_id, c.credential_type, c.scope, c.generation, c.expires_at, c.revoked_at, c.environment_hash,
      d.ledger_id, d.status, d.source_config_revision
    FROM capture_credentials c JOIN mobile_devices d ON d.id = c.device_id AND d.ledger_id = c.ledger_id
    WHERE c.credential_hash = ?`).bind(credentialHash).first<CaptureGrant>();
  const environmentHash = await hashSecret(config.environment);
  assertActiveCapture(row, { environmentHash, current });
  const sourceScopes = await readCaptureSourceScopes(db, row, current);
  const context:CaptureContext = {
    sourceConfigRevision:row.source_config_revision,
    credentialType: 'capture',
    ...await activeMobileLedger(db, row.ledger_id),
    credentialId: row.id,
    deviceId: row.device_id,
    generation: row.generation,
    scope: CAPTURE_SCOPE,
    expiresAt: row.expires_at,
    sourceScopes,
    environmentHash,
  };
  await assertCaptureAuthority(db,context);
  return immutableCaptureContext(context);
}

interface RevocationGrant extends CredentialLifetime {
  grantType: RevocationGrantType;
  grantId: string;
}

async function readRevocationGrant(raw: string, config: MobileAuthConfig): Promise<RevocationGrant> {
  const payload = await readOpaqueCredential(raw, config);
  const { grantType, grantId } = payload;
  const isRevocation = payload.kind === 'revocation' && typeof grantId === 'string';
  const validGrantType = grantType === 'owner-family' || grantType === 'capture-credential';
  const validGrant = isRevocation && validGrantType;
  if (!validGrant || !hasCredentialLifetime(payload)) throw new MobileAuthError('wrong_credential_type', 'A revocation capability is required.', 403);
  const { generation, expiresAt, environmentHash } = payload;
  return { grantType, grantId, generation, expiresAt, environmentHash };
}

async function readCurrentRevocationLedger(db: D1Database, payload: RevocationGrant, capabilityHash: string) {
  const sql = payload.grantType === 'owner-family'
    ? 'SELECT ledger_id, revocation_generation AS generation, revocation_capability_hash FROM owner_session_families WHERE id = ?'
    : 'SELECT ledger_id, generation, revocation_capability_hash FROM capture_credentials WHERE id = ?';
  const grant = await db.prepare(sql).bind(payload.grantId).first<{ ledger_id: string; generation: number; revocation_capability_hash: string }>();
  const matchesGrant = grant?.generation === payload.generation && constantTimeEqual(grant.revocation_capability_hash, capabilityHash);
  if (!grant || !matchesGrant) throw new MobileAuthError('revocation_not_current', 'The revocation capability is no longer current.', 409);
  return grant.ledger_id;
}

export async function authenticateRevocation(credential: Request | string, db: D1Database, config: MobileAuthConfig): Promise<RevocationContext> {
  const raw = bearer(credential);
  const payload = await readRevocationGrant(raw, config);
  const environmentHash = await validateCredentialLifetime(payload, now(config), config);
  const ledgerId = await readCurrentRevocationLedger(db, payload, await hashSecret(raw));
  return {
    credentialType: 'revocation',
    ...await activeMobileLedger(db, ledgerId),
    grantType: payload.grantType,
    grantId: payload.grantId,
    generation: payload.generation,
    expiresAt: payload.expiresAt,
    environmentHash,
  };
}

export async function revokeGrantByCapability(credential: string, db: D1Database, config: MobileAuthConfig) {
  const context = await authenticateRevocation(credential, db, config);
  const revokedAt = now(config).toISOString();
  if (context.grantType === 'owner-family') {
    await db.prepare(`UPDATE owner_session_families SET revoked_at = COALESCE(revoked_at, ?), updated_at = CURRENT_TIMESTAMP
      WHERE ledger_id = ? AND id = ? AND revocation_generation = ?`).bind(revokedAt, context.ledgerId, context.grantId, context.generation).run();
  } else {
    await db.prepare(`UPDATE capture_credentials SET revoked_at = COALESCE(revoked_at, ?)
      WHERE ledger_id = ? AND id = ? AND generation = ?`).bind(revokedAt, context.ledgerId, context.grantId, context.generation).run();
  }
}

export async function assertCaptureEventScope(db:D1Database,context:CaptureContext,scope:CaptureScopeRecord,config?:Pick<MobileAuthConfig,'now'>) {
  await assertCaptureScope(db,context,scope,config?now(config).toISOString():undefined);
}

function assertMobileRoute(allowed: boolean, message: string) {
  if (!allowed) throw new MobileAuthError('forbidden', message, 403);
}

function assertCaptureRoute(pathname: string, requiredScope?: OwnerScope | CaptureScope) {
  assertMobileRoute(CAPTURE_ROUTE_RE.test(pathname), 'The capture credential cannot access this route.');
  const scopeAllowed = requiredScope === undefined || requiredScope === CAPTURE_SCOPE;
  assertMobileRoute(scopeAllowed, 'The capture credential cannot access this scope.');
}

export function authorizeMobileRoute(context: MobileContext, pathname: string, requiredScope?: OwnerScope | CaptureScope) {
  assertMobileRoute(MOBILE_OWNER_ROUTE_RE.test(pathname), 'The credential cannot access this route.');
  switch (context.credentialType) {
    case 'owner':
      assertMobileRoute(!OWNER_RESTRICTED_ROUTE_RE.test(pathname), 'The owner credential cannot access this route.');
      assertOwnerScope(context.scopes, requiredScope as OwnerScope | undefined);
      break;
    case 'capture':
      assertCaptureRoute(pathname, requiredScope);
      break;
    case 'revocation':
      assertMobileRoute(REVOCATION_ROUTE_RE.test(pathname), 'The revocation capability cannot access this route.');
      break;
    default:
      assertMobileRoute(PAIRING_VERIFIER_ROUTE_RE.test(pathname), 'The pairing verifier cannot access this route.');
  }
  return context;
}

export function requireRecentOwnerApproval(approvedAt: string, config: Pick<MobileAuthConfig, 'now'>) {
  const current = now(config).getTime();
  const approval = Date.parse(approvedAt);
  const outsideWindow = approval > current || current - approval > 10 * 60 * 1000;
  if (!Number.isFinite(approval) || outsideWindow) throw new MobileAuthError('recent_approval_required', 'A recent owner approval is required.', 403);
}

export function isAllowedMobileOrigin(request: Request, config: Pick<MobileAuthConfig, 'canonicalOrigin'>) {
  try {
    const url = new URL(request.url);
    return url.protocol === 'https:' && url.origin === config.canonicalOrigin;
  } catch {
    return false;
  }
}

export function isMobileAuthPath(pathname: string) {
  return pathname === '/api/mobile/v1' || pathname.startsWith('/api/mobile/v1/') || pathname === '/api/mobile/owner/wealth' || pathname.startsWith('/api/mobile/owner/wealth/') || pathname.startsWith('/api/mobile-auth/') || pathname.startsWith('/api/device-pairings/');
}

export { constantTimeEqual };

export async function activeMobileLedger(db: D1Database, ledgerId: string): Promise<LedgerContext> {
  try { return await resolveActiveLedgerContext(db, ledgerId); }
  catch (error) {
    if (isLedgerUnavailableError(error)) throw new LedgerUnavailableError();
    if (error instanceof LedgerAccessError) throw new MobileAuthError('access_not_enabled', 'Access is not enabled', 403);
    throw new MobileAuthError('access_not_enabled', 'Access is not enabled', 403);
  }
}

export async function resolveMobileIdentity(db: D1Database, identity: AccessIdentity, config: MobileAuthConfig) {
  assertAccessIdentity(identity, config);
  try { return await resolveLedgerContextWithEmail(db, identity); }
  catch (error) {
    if (isLedgerUnavailableError(error)) throw new LedgerUnavailableError();
    throw new MobileAuthError('access_not_enabled', 'Access is not enabled', 403);
  }
}

export function accessSubjectHash(identity: AccessIdentity) {
  return requestDigest({ issuer: identity.issuer, subject: identity.subject });
}
