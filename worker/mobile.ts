import {originalTransaction,transactionErrors} from './transaction-activity';
import {editTransaction,deleteTransaction,restoreTransaction,listDeletedTransactions} from './transaction-overrides';
import {handleCategoryApi} from './category-http';
import type {AiEgressBinding} from './ai-egress';
import { createManualTransaction, listManualMatches, decideManualMatch, manualMatchOffset, ManualTransactionConflict } from './manual-transactions';
import { handleAiApi } from './ai-http';
import { handleBudgetApi } from './budget-http';
import { handlePlanApi } from './recurring-plans-http';
import { nativeCompatibilityResponse } from './client-identity';
import { handleLunchFlowHttp } from './lunchflow-http';
import { PlaidOwnershipConflictError } from './plaid-connection-store';
import { LedgerAccessError, LedgerUnavailableError, isLedgerUnavailableError } from './tenant-context';
import type { D1Database } from './db-types';
import {
  OWNER_SCOPES,
  MobileAuthError,
  assertAccessIdentity,
  resolveMobileIdentity,
  accessSubjectHash,
  assertHttpsCallback,
  assertCaptureEventScope,
  authorizeMobileRoute,
  authenticateOwner,
  authenticateCapture,
  hashSecret,
  isMobileAuthPath,
  revokeGrantByCapability,
  type AccessIdentity,
  type MobileAuthConfig,
  type OwnerScope,
  type PairVerifierContext,
} from './mobile-auth';
import { accountLanguage } from './account-language';
import { readPreferences, updatePreferences, PreferenceRevisionConflictError } from './preferences-store';
import { MobileDeviceError, issueCaptureAuthorization, readDevice, readDevices, replaceDeviceSourceConfig, revokeDevice } from './mobile-device-service';
import {
  approveOwnerLogin,
  exchangeOwnerCode,
  logoutOwnerSession,
  refreshOwnerSession,
  startOwnerLogin,
} from './mobile-owner-auth';
import {
  approvePairing,
  authenticatePairVerifier,
  claimPairing,
  startPairing,
} from './device-pairing';
import { BodyTooLargeError, InvalidJsonBodyError, apiSecurityHeaders, readJsonBody, isSameOriginMutation } from './security';
import { ALERT_EVENT_ID, AlertBatchError, ingestAlertBatch, readCaptureStatus } from './alert-ingestion';
import { MAX_ALERT_BATCH_BYTES } from './alert-store';
import { readOwnerLedgerSnapshot } from './owner-ledger-snapshot';
import { readRequestedReport } from './ledger-reports';
import { readMobileTransactionPage } from './mobile-transactions';
import {
  cancelImportForOwner,
  commitImportForOwner,
  createImportPreviewForOwner,
  decideImportDuplicateForOwner,
  MobileImportError,
  MAX_IMPORT_CHUNK_BYTES,
  stageImportChunkForOwner,
} from './mobile-import';
import { createLedgerExportResponse, MobileExportError } from './mobile-export';
import { ImportStoreError } from './import-store';
import { ConnectionServiceError, createConnectionService } from './connection-service';
import { LunchFlowError } from './lunchflow';
import {
  annotateMobileTransaction,
  applyMobileAlertReview,
  MobileReviewError,
  readMobileAlertPage,
} from './mobile-review';
import {
  classifyMobileRecurring,
  readMobileRecurringDetail,
  readMobileRecurringPage,
  readMobileRecurringSummary,
  RecurringServiceError,
} from './recurring-service';
import { handleWealthApi } from './wealth-http';

export interface MobileRouteEnv {
  DB: D1Database;
  LEDGER_APP_ORIGIN?: string;
  MOBILE_ENVIRONMENT?: string;
  MOBILE_CALLBACK_URL?: string;
  MOBILE_ACCESS_AUTHORIZATION_URL?: string;
  MOBILE_SESSION_ENCRYPTION_KEY?: string;
  MOBILE_APPROVED_ACCESS_ISSUERS?: string;
  MOBILE_APPROVED_ACCESS_AUDIENCES?: string;
  MOBILE_APPROVED_ACCESS_SUBJECTS?: string;
  now?: () => Date;
  fetcher?: typeof fetch;
  PLAID_CLIENT_ID?: string;
  PLAID_SECRET?: string;
  PLAID_ENV?: string;
  AI_CREDENTIAL_ENCRYPTION_KEY?: string;
  PULSE_MERCHANT_SOURCES?: string;
  PULSE_PROVIDER_MODE?: string;
  RECEIPT_AZURE_ENDPOINT?: string;
  RECEIPT_AZURE_KEY?: string;
  WEALTH_CREDENTIAL_ENCRYPTION_KEY?: string;
  AI_ALLOWED_ENDPOINT_HOSTS?: string;
  AI_EGRESS?: AiEgressBinding;
  AI_EGRESS_AUTH_KEY?: string;
  PLAID_ENCRYPTION_KEY?: string;
  PLAID_CLIENT_USER_ID?: string;
  PLAID_WEBHOOK_URL?: string;
  PLAID_ANDROID_PACKAGE_NAME?: string;
  PLAID_ANDROID_REDIRECT_URI?: string;
  LUNCHFLOW_API_KEY?: string;
  LUNCHFLOW_CLIENT_ID?:string;
  LUNCHFLOW_CLIENT_SECRET?:string;
  LUNCHFLOW_REDIRECT_URI?:string;
  LUNCHFLOW_TOKEN_ENCRYPTION_KEY?:string;
  LUNCHFLOW_API_BASE_URL?: string;
  SYNC_QUEUE?: { send(message: unknown): Promise<void> };
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };
const MOBILE_AUTHORIZATION_PATH = '/mobile/authorize';
const MOBILE_CALLBACK_PATH = '/android/auth/callback';
const OWNER_WEALTH_ROOT = '/api/mobile/owner/wealth';
const VERSIONED_WEALTH_ROOT = '/api/mobile/v1/wealth';
const OWNER_WEALTH_ROUTE_RE = /^\/api\/mobile\/owner\/wealth(?:\/|$)/;
const VERSIONED_WEALTH_ROUTE_RE = /^\/api\/mobile\/v1\/wealth(?:\/|$)/;

function wealthHttpEnvironment({ WEALTH_CREDENTIAL_ENCRYPTION_KEY, fetcher = fetch }: Pick<MobileRouteEnv, 'WEALTH_CREDENTIAL_ENCRYPTION_KEY' | 'fetcher'>) {
  return { WEALTH_CREDENTIAL_ENCRYPTION_KEY, fetcher };
}

function wealthRoot(pathname: string): string | null {
  if (OWNER_WEALTH_ROUTE_RE.test(pathname)) return OWNER_WEALTH_ROOT;
  if (VERSIONED_WEALTH_ROUTE_RE.test(pathname)) return VERSIONED_WEALTH_ROOT;
  return null;
}

function wealthScope(request: Request, pathname: string): 'wealth:read' | 'wealth:write' {
  if (request.method === 'GET') return 'wealth:read';
  if (pathname.endsWith('/quotes/search')) return 'wealth:read';
  return 'wealth:write';
}

function isWealthPeriodRequest(request: Request, url: URL, root: string): boolean {
  if (request.method !== 'GET') return false;
  if (url.pathname !== root) return false;
  return ['periodStart', 'periodEnd'].some((key) => url.searchParams.has(key));
}

function json(data: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(data), { ...init, headers: { ...apiSecurityHeaders(), ...JSON_HEADERS, ...init.headers } });
}

function validMobileEndpoint(endpoint: URL, canonical: URL, pathname: string) {
  if (endpoint.protocol !== 'https:' || canonical.protocol !== 'https:') return false;
  if (endpoint.origin !== canonical.origin || endpoint.pathname !== pathname) return false;
  return ![endpoint.search, endpoint.hash, endpoint.username, endpoint.password].some(Boolean);
}

function parseMobileEndpoint(value: string, canonicalOrigin: string, pathname: string) {
  try {
    return validMobileEndpoint(new URL(value), new URL(canonicalOrigin), pathname);
  } catch {
    return false;
  }
}

function mobileConfigurationError() {
  return new MobileAuthError('configuration', 'Mobile authorization is not configured.', 503);
}

function authorizationSettings(env: MobileRouteEnv) {
  const canonicalOrigin = (env.LEDGER_APP_ORIGIN ?? '').split(',')[0].trim();
  const accessAuthorizationUrl = env.MOBILE_ACCESS_AUTHORIZATION_URL ?? '';
  const sessionEncryptionKey = env.MOBILE_SESSION_ENCRYPTION_KEY ?? '';
  if (sessionEncryptionKey.length < 16) throw mobileConfigurationError();
  if (!parseMobileEndpoint(accessAuthorizationUrl, canonicalOrigin, MOBILE_AUTHORIZATION_PATH)) throw mobileConfigurationError();
  return { canonicalOrigin, accessAuthorizationUrl, sessionEncryptionKey };
}

function configFromEnv(env: MobileRouteEnv): MobileAuthConfig {
  const authorization = authorizationSettings(env);
  const callbackUrl = env.MOBILE_CALLBACK_URL ?? `${authorization.canonicalOrigin}${MOBILE_CALLBACK_PATH}`;
  const config = {
    ...authorization,
    callbackUrl,
    environment: env.MOBILE_ENVIRONMENT ?? '',
    approvedAccessIssuers: splitEnv(env.MOBILE_APPROVED_ACCESS_ISSUERS),
    approvedAccessAudiences: splitEnv(env.MOBILE_APPROVED_ACCESS_AUDIENCES),
    approvedAccessSubjects: splitEnv(env.MOBILE_APPROVED_ACCESS_SUBJECTS),
    now: env.now,
  };
  if (!parseMobileEndpoint(callbackUrl, config.canonicalOrigin, MOBILE_CALLBACK_PATH)) throw new Error('invalid mobile callback URL');
  assertHttpsCallback(callbackUrl, config);
  return { ...config, environment: env.MOBILE_ENVIRONMENT ?? 'production' };
}

export function isMobileAuthConfigured(env: MobileRouteEnv) {
  try {
    const config = configFromEnv(env);
    return Boolean(
      config.approvedAccessIssuers?.length
      && config.approvedAccessAudiences?.length
    );
  } catch {
    return false;
  }
}

function splitEnv(value: string | undefined) {
  return (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
}

function bearer(request: Request) {
  const header = request.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ') || header.length <= 7) throw new MobileAuthError('unauthorized', 'A mobile bearer credential is required.');
  return header.slice(7);
}

function requestId() {
  return crypto.randomUUID();
}

function typedServiceErrorResponse(error: unknown, id: string) {
  if (error instanceof LedgerUnavailableError || isLedgerUnavailableError(error)) {
    console.error('ledger_unavailable', error instanceof Error ? error.name : 'unknown');
    return json({ code: 'ledger_unavailable', message: 'The ledger database is busy right now. Your data is safe. Try again shortly.', requestId: id, retryable: true }, { status: 503 });
  }
  const supported = [ConnectionServiceError, LunchFlowError, LedgerAccessError, PlaidOwnershipConflictError, ManualTransactionConflict].some(type => error instanceof type);
  if (!supported) return null;
  const serviceError = error as ConnectionServiceError | LunchFlowError | LedgerAccessError | PlaidOwnershipConflictError | ManualTransactionConflict;
  return json({ code: serviceError.code, message: serviceError.message, requestId: id, retryable: serviceError.retryable }, { status: serviceError.status });
}

function requestErrorResponse(error: unknown, id: string) {
  if (error instanceof RangeError) return json({ code: 'invalid_request', message: error.message, requestId: id, retryable: false }, { status: 400 });
  if (error instanceof BodyTooLargeError) return json({ code: 'payload_too_large', message: 'The request body is too large.', requestId: id, retryable: false }, { status: 413 });
  if (error instanceof InvalidJsonBodyError) return json({ code: 'invalid_request', message: 'The request body must be valid JSON.', requestId: id, retryable: false }, { status: 400 });
  return null;
}

function revisionErrorResponse(error: unknown, id: string) {
  if (error instanceof PreferenceRevisionConflictError) return json({ code: 'revision_conflict', message: error.message, currentRevision: error.currentRevision, requestId: id, retryable: false }, { status: 409 });
  if (error instanceof MobileReviewError || error instanceof MobileDeviceError) {
    return json({
      code: error.code,
      message: error.message,
      ...(error.currentRevision === undefined ? {} : { currentRevision: error.currentRevision }),
      requestId: id,
      retryable: false,
    }, { status: error.status });
  }
  return null;
}

function ingestionErrorResponse(error: unknown, id: string) {
  if (error instanceof AlertBatchError) return json({ code: error.code, message: error.message, requestId: id, retryable: false }, { status: error.code === 'payload_too_large' ? 413 : 400 });
  if (error instanceof MobileImportError || error instanceof MobileExportError) return transferErrorResponse(error, id);
  if (error instanceof ImportStoreError) return transferErrorResponse(error, id);
  return null;
}

function transferErrorResponse(error: MobileImportError | MobileExportError | ImportStoreError, id: string) {
  return json({ code: error.code, message: error.message, requestId: id, retryable: error.retryable ?? false }, { status: error.status });
}

function authOrRecurringErrorResponse(error: unknown, id: string) {
  if (error instanceof RecurringServiceError) return json({
    code: error.code,
    message: error.message,
    requestId: id,
    retryable: error.retryable,
    ...(error.currentRevision === undefined ? {} : { currentRevision: error.currentRevision }),
  }, { status: error.status });
  if (error instanceof MobileAuthError) return json({ code: error.code, message: error.message, requestId: id, retryable: error.status >= 500 }, { status: error.status });
  return null;
}

function errorResponse(error: unknown) {
  const id = requestId();
  return requestErrorResponse(error, id)
    ?? revisionErrorResponse(error, id)
    ?? ingestionErrorResponse(error, id)
    ?? typedServiceErrorResponse(error, id)
    ?? authOrRecurringErrorResponse(error, id)
    ?? json({ code: 'temporarily_unavailable', message: 'The mobile request could not be completed.', requestId: id, retryable: true }, { status: 500 });
}

function bodyRecord(value: unknown) {
  const isObject = value !== null && typeof value === 'object';
  if (!isObject || Array.isArray(value)) throw new MobileAuthError('invalid_request', 'The request body is not valid.', 400);
  return value as Record<string, unknown>;
}

function stringField(body: Record<string, unknown>, name: string, max: number) {
  const value = body[name];
  if (typeof value === 'string') {
    if (value.length > 0 && value.length <= max) return value;
  }
  throw new MobileAuthError('invalid_request', `The ${name} is not valid.`, 400);
}

function optionalString(body: Record<string, unknown>, name: string, max: number) {
  const value = body[name];
  if (value === undefined || value === null) return undefined;
  return typeof value === 'string' && value.length <= max ? value : (() => { throw new MobileAuthError('invalid_request', `The ${name} is not valid.`, 400); })();
}

function requiredIdempotencyKey(request: Request) {
  const value = request.headers.get('idempotency-key')?.trim();
  if (!value || value.length > 256) throw new MobileAuthError('invalid_request', 'An idempotency key is required.', 400);
  return value;
}

function safeIntegerField(body: Record<string, unknown>, name: string) {
  const value = body[name];
  if (!Number.isSafeInteger(value)) throw new MobileAuthError('invalid_request', `The ${name} is not a safe integer.`, 400);
  return value as number;
}

function pathId(value: string, name: string) {
  try {
    const decoded = decodeURIComponent(value);
    if (!decoded || decoded.length > 256) throw new Error('bounded');
    return decoded;
  } catch {
    throw new MobileAuthError('invalid_request', `The ${name} is not valid.`, 400);
  }
}

function routeRows(body: Record<string, unknown>) {
  if (!Array.isArray(body.rows)) throw new MobileAuthError('invalid_request', 'The chunk rows are required.', 400);
  return body.rows;
}

function sourceScopes(body: Record<string, unknown>) {
  if (!Array.isArray(body.sourceScopes)) throw new MobileAuthError('invalid_request', 'Source scopes are required.', 400);
  return body.sourceScopes as Array<{ sourceProfileId: string; accountId: string; currency: string; hintKind?: string; hintValue?: string }>;
}

async function authorizedLunchFlowOwner(request:Request,env:MobileRouteEnv,config:MobileAuthConfig) {
  const owner=await authenticateOwner(bearer(request),env.DB,config,'connections:manage');
  authorizeMobileRoute(owner,new URL(request.url).pathname,'connections:manage');
  return owner;
}
async function handleLunchFlowMobileRequest(request:Request,env:MobileRouteEnv,config:MobileAuthConfig) {
  if(!new URL(request.url).pathname.startsWith('/api/mobile/v1/lunchflow/'))return null;
  return handleLunchFlowHttp(request,env,await authorizedLunchFlowOwner(request,env,config));
}

type ConnectionRouteContext = {
  request: Request;
  env: MobileRouteEnv;
  config: MobileAuthConfig;
  url: URL;
  service: ReturnType<typeof createConnectionService>;
};

type ConnectionRouteHandler = (context: ConnectionRouteContext) => Promise<Response | null>;

function connectionMode(value: string | null): 'create' | 'update' {
  const mode = value ?? 'create';
  if (!new Set(['create', 'update']).has(mode)) throw new MobileAuthError('invalid_request', 'The connection mode is not valid.', 400);
  return mode as 'create' | 'update';
}

function isProviderAccountId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 1) return false;
  return value.length <= 128;
}

function providerAccountIdList(value: unknown) {
  if (!Array.isArray(value)) throw new MobileAuthError('invalid_request', 'The selected provider accounts are not valid.', 400);
  if (value.length < 1) throw new MobileAuthError('invalid_request', 'The selected provider accounts are not valid.', 400);
  if (value.length > 100) throw new MobileAuthError('invalid_request', 'The selected provider accounts are not valid.', 400);
  return value;
}

function selectedProviderAccountIds(body: Record<string, unknown>) {
  const value = providerAccountIdList(body.accountIds);
  if (!value.every(isProviderAccountId)) throw new MobileAuthError('invalid_request', 'The selected provider accounts are not valid.', 400);
  return value as string[];
}

function accountListLimit(value: string | null) {
  const limit = Number(value ?? '50');
  if (!Number.isSafeInteger(limit)) throw new MobileAuthError('invalid_request', 'The account limit is not valid.', 400);
  if (limit < 1) throw new MobileAuthError('invalid_request', 'The account limit is not valid.', 400);
  if (limit > 100) throw new MobileAuthError('invalid_request', 'The account limit is not valid.', 400);
  return limit;
}

async function handleConnectionLinkToken(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'POST') return null;
  if (url.pathname !== '/api/mobile/v1/connections/link-tokens') return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  const mode = connectionMode(url.searchParams.get('mode'));
  const connectionId = url.searchParams.get('connectionId') ?? undefined;
  return json(await service.createLinkToken(owner, { mode, connectionId }), { status: 200 });
}

async function handleConnectionExchange(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'POST') return null;
  if (url.pathname !== '/api/mobile/v1/connections/exchanges') return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const mode = connectionMode(request.headers.get('x-connection-mode'));
  return json(await service.exchangePublicToken(owner, {
    publicToken: stringField(body, 'publicToken', 4096),
    idempotencyKey: requiredIdempotencyKey(request),
    mode,
    connectionId: request.headers.get('x-connection-id') ?? undefined,
  }), { status: 200 });
}

async function handleConnectionSync(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'POST') return null;
  if (url.pathname !== '/api/mobile/v1/connections/sync') return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  return json(await service.requestSync(owner, requiredIdempotencyKey(request)), { status: 202 });
}

async function handlePendingSelection(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'POST') return null;
  const match = url.pathname.match(/^\/api\/mobile\/v1\/connections\/pending\/([^/]+)\/account-selection$/);
  if (!match) return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const accountIds = selectedProviderAccountIds(body);
  return json(await service.selectPendingAccounts(owner, {
    pendingConnectionId: pathId(match[1], 'pendingConnectionId'),
    accountIds,
    idempotencyKey: requiredIdempotencyKey(request),
  }), { status: 200 });
}

async function handleConnectionDeleteRoutes(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'DELETE') return null;
  const pendingMatch = url.pathname.match(/^\/api\/mobile\/v1\/connections\/pending\/([^/]+)$/);
  if (pendingMatch) {
    const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
    authorizeMobileRoute(owner, url.pathname, 'connections:manage');
    const pendingId = pathId(pendingMatch[1], 'pendingConnectionId');
    await service.cancelPending(owner, pendingId, request.headers.get('idempotency-key')?.trim() || `cancel:${pendingId}`);
    return new Response(null, { status: 204, headers: apiSecurityHeaders() });
  }
  const connectionMatch = url.pathname.match(/^\/api\/mobile\/v1\/connections\/([^/]+)$/);
  if (!connectionMatch) return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  const connectionId = pathId(connectionMatch[1], 'connectionId');
  const confirmed = request.headers.get('x-confirm-disconnect') === 'true';
  await service.disconnect(owner, connectionId, request.headers.get('idempotency-key')?.trim() || `disconnect:${connectionId}`, confirmed);
  return new Response(null, { status: 204, headers: apiSecurityHeaders() });
}

async function handleAccountsList(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'GET') return null;
  if (url.pathname !== '/api/mobile/v1/accounts') return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'ledger:read');
  authorizeMobileRoute(owner, url.pathname, 'ledger:read');
  const limit = accountListLimit(url.searchParams.get('limit'));
  return json(await service.listAccounts(owner,limit, url.searchParams.get('cursor') ?? undefined), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleConnectionsList(context: ConnectionRouteContext) {
  const { request, env, config, url, service } = context;
  if (request.method !== 'GET') return null;
  if (url.pathname !== '/api/mobile/v1/connections') return null;
  const owner = await authenticateOwner(bearer(request), env.DB, config, 'connections:manage');
  authorizeMobileRoute(owner, url.pathname, 'connections:manage');
  return json({ connections: await service.readConnections(owner) }, { status: 200, headers: { 'cache-control': 'no-store' } });
}

const connectionRouteHandlers: readonly ConnectionRouteHandler[] = [
  handleConnectionLinkToken,
  handleConnectionExchange,
  handleConnectionSync,
  handlePendingSelection,
  handleConnectionDeleteRoutes,
  handleAccountsList,
  handleConnectionsList,
];

async function handleConnectionMobileRequest(
  request: Request,
  env: MobileRouteEnv,
  config: MobileAuthConfig,
  url: URL,
): Promise<Response | null> {
  const context: ConnectionRouteContext = { request, env, config, url, service: createConnectionService(env) };
  for (const handler of connectionRouteHandlers) {
    const response = await handler(context);
    if (response) return response;
  }
  return null;
}

async function handleMobileCategories(request:Request,env:MobileRouteEnv,config:MobileAuthConfig,url:URL) {
  const root='/api/mobile/v1/categories';
  if(url.pathname!==root&&!url.pathname.startsWith(`${root}/`))return null;
  const scope=request.method==='GET'?'ledger:read':'ledger:review';
  const owner=await authenticateOwner(bearer(request),env.DB,config,scope);
  authorizeMobileRoute(owner,url.pathname,scope);
  return handleCategoryApi(request,env.DB,owner,{root,sessionKey:config.sessionEncryptionKey});
}

async function handleMobileBudgetRequest(request:Request,env:MobileRouteEnv,config:MobileAuthConfig,url:URL) {
  const root='/api/mobile/v1/budget';
  if(url.pathname!==root && !url.pathname.startsWith(`${root}/`)) return null;
  const scope=request.method==='GET' ? 'ledger:read' : 'preferences:write';
  const owner=await authenticateOwner(bearer(request),env.DB,config,scope);
  authorizeMobileRoute(owner,url.pathname,scope);
  return handleBudgetApi(request,env.DB,owner,root);
}
function analysisScope(method:string,path:string):OwnerScope {
  if(method==='GET') return 'ledger:read';
  if(method!=='POST' || path==='/consent') return 'preferences:write';
  if(path==='/preview' || path==='/pulse') return 'ledger:read';
  return 'ledger:review';
}

async function handleMobileAiRequest(request:Request,env:MobileRouteEnv,config:MobileAuthConfig,url:URL) {
  const root='/api/mobile/v1/analysis';
  if(url.pathname!==root && !url.pathname.startsWith(`${root}/`)) return null;
  const scope=analysisScope(request.method,url.pathname.slice(root.length));
  const owner=await authenticateOwner(bearer(request),env.DB,config,scope);
  authorizeMobileRoute(owner,url.pathname,scope);
  return handleAiApi(request,{db:env.DB,context:owner,root,sessionKey:config.sessionEncryptionKey,env:{secret:env.AI_CREDENTIAL_ENCRYPTION_KEY??'',origin:env.LEDGER_APP_ORIGIN??'',allowedHosts:env.AI_ALLOWED_ENDPOINT_HOSTS,merchantSources:env.PULSE_MERCHANT_SOURCES,providerMode:env.PULSE_PROVIDER_MODE,egress:env.AI_EGRESS,egressSecret:env.AI_EGRESS_AUTH_KEY,azureEndpoint:env.RECEIPT_AZURE_ENDPOINT,azureKey:env.RECEIPT_AZURE_KEY}});
}
async function handleMobilePlanRequest(request: Request, env: MobileRouteEnv, config: MobileAuthConfig, url: URL) {
  const root = '/api/mobile/v1/recurring-plans';
  if (url.pathname !== root && !url.pathname.startsWith(`${root}/`)) return null;
  const scope = request.method === 'GET' ? 'ledger:read' : 'recurring:manage';
  const owner = await authenticateOwner(bearer(request), env.DB, config, scope);
  authorizeMobileRoute(owner, url.pathname, scope);
  return handlePlanApi(request, env.DB, owner, root);
}

async function handleMobileWealthRequest(request: Request, env: MobileRouteEnv, config: MobileAuthConfig, url: URL) {
  const root = wealthRoot(url.pathname);
  if (!root) return null;
  const scope = wealthScope(request, url.pathname);
  const owner = await authenticateOwner(bearer(request), env.DB, config, scope);
  authorizeMobileRoute(owner, url.pathname, scope);
  if (isWealthPeriodRequest(request, url, root)) {
    const reportUrl = new URL(request.url); reportUrl.pathname = `${root}/report`;
    return handleWealthApi(new Request(reportUrl, request), env.DB, owner, { root, env: wealthHttpEnvironment(env) });
  }
  return handleWealthApi(request, env.DB, owner, { root, env: wealthHttpEnvironment(env) });
}

async function handleMobileManualTransactions(request: Request, env: MobileRouteEnv, config: MobileAuthConfig, url: URL) {
  const route = `${request.method} ${url.pathname}`;
  if(route==='POST /api/mobile/v1/transactions/original'){
    const owner=await authenticateOwner(bearer(request),env.DB,config,'ledger:read');
    authorizeMobileRoute(owner,url.pathname,'ledger:read');
    const row=await originalTransaction(env.DB,owner,await readJsonBody<unknown>(request,2048));
    return row?json(row):json({error:transactionErrors.notFound},{status:404});
  }
  if (!['POST /api/mobile/v1/transactions', 'GET /api/mobile/v1/transactions/manual-matches', 'POST /api/mobile/v1/transactions/manual-matches'].includes(route)) return null;
  const isCreate = route === 'POST /api/mobile/v1/transactions';
  const scope = request.method === 'GET' ? 'ledger:read' : 'ledger:review';
  const owner = await authenticateOwner(bearer(request), env.DB, config, scope);
  authorizeMobileRoute(owner, url.pathname, scope);
  if (request.method === 'GET') return json({matches:await listManualMatches(env.DB, owner, manualMatchOffset(url.searchParams))});
  const body = await readJsonBody<unknown>(request, 16 * 1024);
  return isCreate ? json(await createManualTransaction(env.DB, owner, body), {status:201}) : json(await decideManualMatch(env.DB, owner, body));
}

async function executeMobileTransactionOverride(request:Request,db:D1Database,owner:Awaited<ReturnType<typeof authenticateOwner>>,match:RegExpExecArray) {
  const input=bodyRecord(await readJsonBody<unknown>(request,16*1024));
  const id=match[1]==='by-id'&&typeof input.transactionId==='string'?input.transactionId:decodeURIComponent(match[1]);
  const target={id,revision:safeIntegerField(input,'expectedRevision'),requestId:stringField(input,'requestId',128)};
  const actions={edit:()=>editTransaction(db,owner,target,input),delete:()=>deleteTransaction(db,owner,target),restore:()=>restoreTransaction(db,owner,target)};
  return json(await actions[match[2] as keyof typeof actions]());
}
async function handleMobileTransactionOverrides(request:Request,env:MobileRouteEnv,config:MobileAuthConfig,url:URL) {
  const list=request.method==='GET' && url.pathname==='/api/mobile/v1/transactions/deleted';
  const match=request.method==='POST' ? /^\/api\/mobile\/v1\/transactions\/([^/]+)\/(edit|delete|restore)$/.exec(url.pathname) : null;
  if(!list && !match)return null;
  const scope=list?'ledger:read':'ledger:review';
  const owner=await authenticateOwner(bearer(request),env.DB,config,scope);
  authorizeMobileRoute(owner,url.pathname,scope);
  if(list)return json({items:await listDeletedTransactions(env.DB,owner)});
  return executeMobileTransactionOverride(request,env.DB,owner,match!);
}

async function handleMobileFeatureRoutes(request: Request, env: MobileRouteEnv, config: MobileAuthConfig, url: URL): Promise<Response | null> {
  const wealthResponse = await handleMobileWealthRequest(request, env, config, url);
  if (wealthResponse) return wealthResponse;
  const lunchFlowResponse = await handleLunchFlowMobileRequest(request, env, config);
  if (lunchFlowResponse) return lunchFlowResponse;
  const connectionResponse = await handleMobileTransactionOverrides(request, env, config, url) ?? await handleMobileManualTransactions(request, env, config, url) ?? await handleMobileCategories(request, env, config, url) ?? await handleMobileBudgetRequest(request, env, config, url) ?? await handleMobileAiRequest(request, env, config, url) ?? await handleMobilePlanRequest(request, env, config, url) ?? await handleConnectionMobileRequest(request, env, config, url);
  return connectionResponse;
}

type MobileRoute = {
  request: Request;
  env: MobileRouteEnv;
  config: MobileAuthConfig;
  url: URL;
};

type MobileRouteHandler = (route: MobileRoute) => Promise<Response | null>;

async function ownerForRoute({ request, env, config, url }: MobileRoute, scope: OwnerScope) {
  const owner = await authenticateOwner(bearer(request), env.DB, config, scope);
  authorizeMobileRoute(owner, url.pathname, scope);
  return owner;
}

function approvalPath(pathname: string) {
  const login = /^\/api\/mobile-auth\/requests\/([^/]+)\/approval$/.exec(pathname);
  if (login) return { kind: 'login' as const, id: login[1] };
  const pairing = /^\/api\/device-pairings\/([^/]+)\/approval$/.exec(pathname);
  return pairing ? { kind: 'pairing' as const, id: pairing[1] } : null;
}

function mobileNotFound() {
  return json({ code: 'not_found', message: 'Not found.', requestId: requestId(), retryable: false }, { status: 404 });
}

async function handleLoginApproval({ env, config }: MobileRoute, identity: AccessIdentity, encodedId: string) {
  const result = await approveOwnerLogin(env.DB, {
    requestId: decodeURIComponent(encodedId),
    identity,
    consent: true,
    environment: config.environment,
    callbackUrl: config.callbackUrl,
  }, config);
  return json({ approved: true, expiresAt: result.expiresAt, code: result.code, callbackUrl: result.callbackUrl }, { status: 200 });
}

async function handlePairingApproval({ request, env, config }: MobileRoute, identity: AccessIdentity, encodedId: string) {
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const subjectHash = await accessSubjectHash(identity);
  const owner = {
    ...await resolveMobileIdentity(env.DB, identity, config),
    subjectHash,
    environmentHash: await hashSecret(config.environment),
    consent: true as const,
  };
  await approvePairing(env.DB, {
    pairingId: decodeURIComponent(encodedId),
    owner,
    environment: config.environment,
    sourceScopes: sourceScopes(body),
  }, config);
  return json({ approved: true }, { status: 200 });
}

async function handleAccessApproval(route: MobileRoute, accessIdentity: AccessIdentity | null) {
  const { request, env, config, url } = route;
  const approval = approvalPath(url.pathname);
  if (!approval) return null;
  if (request.method !== 'POST') return mobileNotFound();
  if (!isSameOriginMutation(request, env.LEDGER_APP_ORIGIN)) return json({ code: 'forbidden', message: 'A same-origin request is required.', requestId: requestId(), retryable: false }, { status: 403 });
  if (!accessIdentity) throw new MobileAuthError('unauthorized', 'An approved Access identity is required.');
  assertAccessIdentity(accessIdentity, config);
  if (approval.kind === 'login') return handleLoginApproval(route, accessIdentity, approval.id);
  return handlePairingApproval(route, accessIdentity, approval.id);
}

async function handleOwnerLoginStart({ request, env, config }: MobileRoute) {
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  const result = await startOwnerLogin(env.DB, {
    codeChallenge: stringField(body, 'codeChallenge', 128),
    state: stringField(body, 'state', 128),
    deviceId: optionalString(body, 'deviceId', 128) ?? null,
    environment: config.environment,
    callbackUrl: config.callbackUrl,
  }, config);
  return json({ requestId: result.requestId, authorizationUrl: result.authorizationUrl, expiresAt: result.expiresAt }, { status: 201 });
}

async function handleOwnerLoginExchange({ request, env, config }: MobileRoute) {
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const result = await exchangeOwnerCode(env.DB, {
    requestId: stringField(body, 'requestId', 128),
    code: stringField(body, 'code', 256),
    verifier: stringField(body, 'verifier', 128),
    state: stringField(body, 'state', 128),
    deviceId: optionalString(body, 'deviceId', 128) ?? null,
    environment: config.environment,
    callbackUrl: config.callbackUrl,
    idempotencyKey: request.headers.get('idempotency-key') ?? undefined,
    staySignedIn: body.staySignedIn === true,
  }, config);
  return json(result, { status: 200 });
}

async function handleOwnerSessionRefresh({ request, env, config }: MobileRoute) {
  const result = await refreshOwnerSession(env.DB, {
    refreshToken: bearer(request),
    environment: config.environment,
    idempotencyKey: request.headers.get('idempotency-key') ?? (() => { throw new MobileAuthError('invalid_request', 'An idempotency key is required.', 400); })(),
  }, config);
  return json(result, { status: 200 });
}

async function handleOwnerLogout({ request, env, config }: MobileRoute) {
  await logoutOwnerSession(env.DB, { accessToken: bearer(request) }, config);
  return new Response(null, { status: 204, headers: apiSecurityHeaders() });
}

async function handleGrantRevocation({ request, env, config }: MobileRoute) {
  await revokeGrantByCapability(bearer(request), env.DB, config);
  return new Response(null, { status: 204, headers: apiSecurityHeaders() });
}

async function handlePairingStart({ request, env, config }: MobileRoute) {
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  const result = await startPairing(env.DB, {
    deviceName: stringField(body, 'deviceName', 80),
    platform: optionalString(body, 'platform', 64) ?? 'android',
    verifierChallenge: stringField(body, 'verifierChallenge', 128),
    environment: config.environment,
  }, config);
  return json(result, { status: 201 });
}

async function handleAccountLanguage(route: MobileRoute) {
  const scope = route.request.method === 'GET' ? 'ledger:read' : 'preferences:write';
  const owner = await ownerForRoute(route, scope);
  return accountLanguage(route.request, route.env.DB, owner);
}

async function handlePreferencesRead(route: MobileRoute) {
  const { env } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readPreferences(env.DB, owner), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handlePreferencesUpdate(route: MobileRoute) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'preferences:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  const preferredCurrency = body.preferredCurrency === null ? null : stringField(body, 'preferredCurrency', 12);
  return json(await updatePreferences(env.DB, owner, safeIntegerField(body, 'expectedRevision'), {
    reportingTimezone: stringField(body, 'reportingTimezone', 128),
    weekStart: safeIntegerField(body, 'weekStart'),
    preferredCurrency,
  }), { status: 200 });
}

async function handleDeviceList(route: MobileRoute) {
  const { env } = route;
  const owner = await ownerForRoute(route, 'devices:manage');
  return json({ devices: await readDevices(env.DB, owner) }, { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleDeviceSourceConfig(route: MobileRoute) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'devices:manage');
  if (!owner.deviceId) throw new MobileDeviceError('device_required', 'The owner session is not bound to a device.', 403);
  return json(await replaceDeviceSourceConfig(env.DB, owner, owner.deviceId, await readJsonBody<unknown>(request, 32 * 1024)), { status: 200 });
}

async function handleCaptureAuthorization(route: MobileRoute) {
  const { request, env, config } = route;
  const owner = await ownerForRoute(route, 'devices:manage');
  return json(await issueCaptureAuthorization(env.DB, owner, await readJsonBody<unknown>(request, 32 * 1024), config), { status: 200 });
}

async function handleImportPreview(route: MobileRoute) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'imports:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const format = body.format;
  if (format !== 'csv' && format !== 'verified_boc') throw new MobileAuthError('invalid_request', 'The import format is not valid.', 400);
  const result = await createImportPreviewForOwner(env.DB, owner, {
    accountId: stringField(body, 'accountId', 128),
    fileName: stringField(body, 'fileName', 255),
    fileSizeBytes: safeIntegerField(body, 'fileSizeBytes'),
    fileSha256: stringField(body, 'fileSha256', 128),
    format,
    rowCount: safeIntegerField(body, 'rowCount'),
    idempotencyKey: requiredIdempotencyKey(request),
  });
  return json(result, { status: 201 });
}

async function handleTransactionExport(route: MobileRoute) {
  const { env, config, url } = route;
  const owner = await ownerForRoute(route, 'exports:read');
  const selection = url.searchParams.get('selection');
  if (selection !== 'all' && selection !== 'current_filter') throw new MobileAuthError('invalid_request', 'The export selection is not valid.', 400);
  return await createLedgerExportResponse(env.DB, owner, config, {
    selection,
    filters: {
      currency: url.searchParams.get('currency') ?? undefined,
      startDate: url.searchParams.get('startDate') ?? undefined,
      endDate: url.searchParams.get('endDate') ?? undefined,
    },
  });
}

async function handleLedgerSnapshot(route: MobileRoute) {
  const { env } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readOwnerLedgerSnapshot(env.DB, owner), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleTransactionList(route: MobileRoute) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readMobileTransactionPage(env.DB, owner, url.searchParams), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleRecurringList(route: MobileRoute) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readMobileRecurringPage(env.DB, owner, url.searchParams), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleRecurringSummary(route: MobileRoute) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readMobileRecurringSummary(env.DB, owner, url.searchParams), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleReportSummary(route: MobileRoute) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  const startDate = url.searchParams.get('startDate');
  const endDate = url.searchParams.get('endDate');
  if (!startDate || !endDate) throw new MobileAuthError('invalid_request', 'startDate and endDate are required.', 400);
  const report = await readRequestedReport(env.DB, owner, {
    evidence: url.searchParams.getAll('evidence'),
    from: startDate,
    to: endDate,
    includeProvisional: url.searchParams.get('includeProvisional') === 'true',
    currency: url.searchParams.get('currency'),
    reportingCurrency: url.searchParams.get('reportingCurrency'),
    category: url.searchParams.get('category'), timeZone: url.searchParams.get('timeZone') ?? undefined,
  }, { now: env.now });
  return json({
    startDate: report.from,
    endDate: report.to,
    confirmedByCurrency: Object.fromEntries(report.currencyTotals.map((row) => [row.currency, row.confirmedMinorUnits])),
    provisionalByCurrency: Object.fromEntries(report.currencyTotals.map((row) => [row.currency, row.provisionalMinorUnits])),
    checkedAt: report.asOf,
    timeBasis: report.timeBasis,
    timeZone: report.timeZone,
    dailyTotals: report.dailyTotals,
    reviewCount: report.reviewCount,
    excludedCount: report.excludedCount,
    sourceCoverage: report.sourceCoverage,
    reportingCurrency: report.reportingCurrency,
    convertedTotals: report.convertedTotals,
    convertedDailyTotals: report.convertedDailyTotals,
    fx: report.fx,
    coverageWarnings: report.reviewCount > 0 ? ['Some records need owner review and are not included in confirmed totals.'] : [],
    report,
  }, { status: 200 });
}

async function handleAlertList(route: MobileRoute) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readMobileAlertPage(env.DB, owner, url.searchParams), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleCaptureStatus({ request, env, config, url }: MobileRoute) {
  const capture = await authenticateCapture(bearer(request), env.DB, config);
  authorizeMobileRoute(capture, url.pathname, 'alerts:write');
  const eventId = url.searchParams.get('eventId');
  if (eventId !== null && !ALERT_EVENT_ID.test(eventId)) throw new MobileAuthError('invalid_request', 'The event ID is not valid.', 400);
  return json(await readCaptureStatus(env.DB, capture, eventId), { status: 200 });
}

async function handleCaptureBatch({ request, env, config, url }: MobileRoute) {
  const capture = await authenticateCapture(bearer(request), env.DB, config);
  authorizeMobileRoute(capture, url.pathname, 'alerts:write');
  const body = await readJsonBody<unknown>(request, MAX_ALERT_BATCH_BYTES);
  return json(await ingestAlertBatch(env.DB, capture, body), { status: 200 });
}

async function handleDeviceRead(route: MobileRoute, match: RegExpMatchArray) {
  const { env } = route;
  const owner = await ownerForRoute(route, 'devices:manage');
  return json(await readDevice(env.DB, owner, pathId(match[1], 'deviceId')), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleDeviceRevoke(route: MobileRoute, match: RegExpMatchArray) {
  const { env, config } = route;
  const owner = await ownerForRoute(route, 'devices:manage');
  await revokeDevice(env.DB, owner, pathId(match[1], 'deviceId'), config);
  return new Response(null, { status: 204, headers: apiSecurityHeaders() });
}

async function handlePairingClaim(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env, config, url } = route;
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  const pairingId = decodeURIComponent(match[1]);
  const pairVerifier = await authenticatePairVerifier(bearer(request), env.DB, pairingId, config);
  authorizeMobileRoute(pairVerifier, url.pathname);
  const result = await claimPairing(env.DB, {
    pairingId,
    verifier: bearer(request),
    credentialHash: stringField(body, 'credentialHash', 64),
    environment: config.environment,
  }, config);
  return json(result, { status: result.state === 'pending' ? 202 : 200 });
}

async function handleImportChunk(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'imports:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, MAX_IMPORT_CHUNK_BYTES));
  const chunkIndex = Number(match[2]);
  if (!Number.isSafeInteger(chunkIndex)) throw new MobileAuthError('invalid_request', 'The chunk index is not valid.', 400);
  if (chunkIndex < 0 || chunkIndex > 159) throw new MobileAuthError('invalid_request', 'The chunk index is not valid.', 400);
  const rows = routeRows(body);
  return json(await stageImportChunkForOwner(env.DB, owner, {
    previewId: pathId(match[1], 'previewId'),
    chunkIndex,
    operationId: requiredIdempotencyKey(request),
    rowStart: safeIntegerField(body, 'rowStart'),
    rows,
  }), { status: 200 });
}

async function handleImportDuplicateDecision(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'imports:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  const decision = body.decision;
  if (decision !== 'resolve' && decision !== 'keep_separate') throw new MobileAuthError('invalid_request', 'The duplicate decision is not supported.', 400);
  requiredIdempotencyKey(request);
  return json(await decideImportDuplicateForOwner(env.DB, owner, {
    previewId: pathId(match[1], 'previewId'),
    candidateId: pathId(match[2], 'candidateId'),
    expectedRevision: safeIntegerField(body, 'expectedRevision'),
    decision,
  }), { status: 200 });
}

function isImportRowId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return value.length > 0 && value.length <= 160;
}

function selectedImportRows(value: unknown): string[] {
  if (Array.isArray(value)) {
    const isAllowedCount = value.length > 0 && value.length <= 500;
    if (isAllowedCount && value.every(isImportRowId)) return value;
  }
  throw new MobileAuthError('invalid_request', 'The selected import rows are not valid.', 400);
}

async function handleImportCommit(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'imports:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, 32 * 1024));
  const rowIds = selectedImportRows(body.rowIds);
  return json(await commitImportForOwner(env.DB, owner, {
    previewId: pathId(match[1], 'previewId'),
    expectedRevision: safeIntegerField(body, 'expectedRevision'),
    rowIds,
    operationId: requiredIdempotencyKey(request),
  }), { status: 200 });
}

async function handleImportCancel(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'imports:write');
  const body = bodyRecord(await readJsonBody<unknown>(request, 16 * 1024));
  return json(await cancelImportForOwner(env.DB, owner, {
    previewId: pathId(match[1], 'previewId'),
    expectedRevision: safeIntegerField(body, 'expectedRevision'),
  }), { status: 200 });
}

async function handleRecurringClassification(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'recurring:classify');
  const body = await readJsonBody<unknown>(request, 16 * 1024);
  return json(await classifyMobileRecurring(env.DB, owner, pathId(match[1], 'recurringId'), body), { status: 200 });
}

async function handleRecurringDetail(route: MobileRoute, match: RegExpMatchArray) {
  const { env, url } = route;
  const owner = await ownerForRoute(route, 'ledger:read');
  return json(await readMobileRecurringDetail(env.DB, owner, pathId(match[1], 'recurringId'), url.searchParams), { status: 200, headers: { 'cache-control': 'no-store' } });
}

async function handleAlertReview(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'ledger:review');
  const body = await readJsonBody<unknown>(request, 16 * 1024);
  return json(await applyMobileAlertReview(env.DB, owner, pathId(match[1], 'eventId'), body), { status: 200 });
}

async function handleTransactionAnnotation(route: MobileRoute, match: RegExpMatchArray) {
  const { request, env } = route;
  const owner = await ownerForRoute(route, 'ledger:review');
  const body = await readJsonBody<unknown>(request, 16 * 1024);
  return json(await annotateMobileTransaction(env.DB, owner, pathId(match[1], 'transactionId'), body), { status: 200 });
}

const initialMobileRoutes: ReadonlyMap<string, MobileRouteHandler> = new Map([
  ['POST /api/mobile/v1/auth/requests', handleOwnerLoginStart],
  ['POST /api/mobile/v1/auth/exchanges', handleOwnerLoginExchange],
  ['POST /api/mobile/v1/auth/refresh', handleOwnerSessionRefresh],
  ['POST /api/mobile/v1/auth/logout', handleOwnerLogout],
  ['POST /api/mobile/v1/auth/revocations', handleGrantRevocation],
  ['POST /api/mobile/v1/pairings', handlePairingStart],
  ['GET /api/mobile/v1/account/language', handleAccountLanguage],
  ['PATCH /api/mobile/v1/account/language', handleAccountLanguage],
  ['GET /api/mobile/v1/preferences', handlePreferencesRead],
  ['PATCH /api/mobile/v1/preferences', handlePreferencesUpdate],
  ['GET /api/mobile/v1/devices', handleDeviceList],
  ['PUT /api/mobile/v1/devices/self/source-config', handleDeviceSourceConfig],
  ['POST /api/mobile/v1/devices/self/capture-authorization', handleCaptureAuthorization],
  ['POST /api/mobile/v1/imports/previews', handleImportPreview],
  ['GET /api/mobile/v1/exports/transactions', handleTransactionExport],
  ['GET /api/mobile/v1/ledger/snapshot', handleLedgerSnapshot],
]);

const ledgerAndCaptureRoutes: ReadonlyMap<string, MobileRouteHandler> = new Map([
  ['GET /api/mobile/v1/transactions', handleTransactionList],
  ['GET /api/mobile/v1/recurring', handleRecurringList],
  ['GET /api/mobile/v1/recurring/summary', handleRecurringSummary],
  ['GET /api/mobile/v1/reports/summary', handleReportSummary],
  ['GET /api/mobile/v1/alerts', handleAlertList],
  ['GET /api/mobile/v1/status', handleCaptureStatus],
  ['POST /api/mobile/v1/alerts', handleCaptureBatch],
]);

function exactMobileRoute(routes: ReadonlyMap<string, MobileRouteHandler>, route: MobileRoute) {
  return routes.get(`${route.request.method} ${route.url.pathname}`)?.(route) ?? null;
}

function handleDeviceAndPairingRoutes(route: MobileRoute) {
  const { method } = route.request;
  const { pathname } = route.url;
  const device = /^\/api\/mobile\/v1\/devices\/([^/]+)$/.exec(pathname);
  if (device && method === 'GET') return handleDeviceRead(route, device);
  if (device && method === 'DELETE') return handleDeviceRevoke(route, device);
  const claim = /^\/api\/mobile\/v1\/pairings\/([^/]+)\/claim$/.exec(pathname);
  if (claim && method === 'POST') return handlePairingClaim(route, claim);
  return null;
}

type MobilePathHandler = (route: MobileRoute, match: RegExpMatchArray) => Promise<Response>;

function matchMobilePath(route: MobileRoute, pattern: RegExp, handle: MobilePathHandler) {
  const match = pattern.exec(route.url.pathname);
  return match ? handle(route, match) : null;
}

function handleImportItemRoutes(route: MobileRoute) {
  const chunk = /^\/api\/mobile\/v1\/imports\/([^/]+)\/chunks\/(\d+)$/;
  switch (route.request.method) {
    case 'PUT':
      return matchMobilePath(route, chunk, handleImportChunk);
    case 'POST':
      return matchMobilePath(route, chunk, handleImportChunk)
        ?? matchMobilePath(route, /^\/api\/mobile\/v1\/imports\/([^/]+)\/commit$/, handleImportCommit);
    case 'PATCH':
      return matchMobilePath(route, /^\/api\/mobile\/v1\/imports\/([^/]+)\/duplicates\/([^/]+)$/, handleImportDuplicateDecision);
    case 'DELETE':
      return matchMobilePath(route, /^\/api\/mobile\/v1\/imports\/([^/]+)$/, handleImportCancel);
    default:
      return null;
  }
}

function handleLedgerItemRead(route: MobileRoute) {
  if (route.request.method !== 'GET') return null;
  return matchMobilePath(route, /^\/api\/mobile\/v1\/recurring\/([^/]+)$/, handleRecurringDetail);
}

function handleLedgerItemUpdate(route: MobileRoute) {
  if (route.request.method !== 'PATCH') return null;
  return matchMobilePath(route, /^\/api\/mobile\/v1\/recurring\/([^/]+)\/classification$/, handleRecurringClassification)
    ?? matchMobilePath(route, /^\/api\/mobile\/v1\/alerts\/([^/]+)\/review$/, handleAlertReview)
    ?? matchMobilePath(route, /^\/api\/mobile\/v1\/transactions\/([^/]+)\/annotation$/, handleTransactionAnnotation);
}

export async function handleMobileRequest(request: Request, env: MobileRouteEnv, accessIdentity: AccessIdentity | null = null): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isMobileAuthPath(url.pathname)) return null;
  const compatibility = nativeCompatibilityResponse(request);
  if (compatibility) return compatibility;
  const config = configFromEnv(env);
  const route = { request, env, config, url };
  try {
    return await handleAccessApproval(route, accessIdentity)
      ?? await exactMobileRoute(initialMobileRoutes, route)
      ?? await handleDeviceAndPairingRoutes(route)
      ?? await handleImportItemRoutes(route)
      ?? await handleMobileFeatureRoutes(request, env, config, url)
      ?? await exactMobileRoute(ledgerAndCaptureRoutes, route)
      ?? await handleLedgerItemRead(route)
      ?? await handleLedgerItemUpdate(route)
      ?? mobileNotFound();
  } catch (error) {
    return errorResponse(error);
  }
}
