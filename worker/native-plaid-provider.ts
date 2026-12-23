import { getCurrencyMeta, type CurrencyCode } from '../src/domain/currencies';
import { buildPlaidRequest, getPlaidEnvironment } from './plaid';
import { plaidClientUserId } from './plaid-connection-store';
import type { LedgerContext } from './tenant-context';
import { isRecord } from './input-bounds';
import { selectPlaidAccounts } from './validation';

export interface PlaidProviderEnv {
  PLAID_CLIENT_ID?: string;
  PLAID_SECRET?: string;
  PLAID_ENV?: string;
  PLAID_CLIENT_USER_ID?: string;
  PLAID_WEBHOOK_URL?: string;
  PLAID_ANDROID_PACKAGE_NAME?: string;
  PLAID_ANDROID_REDIRECT_URI?: string;
  LEDGER_APP_ORIGIN?: string;
}

export interface NativePlaidAccount {
  account_id: string;
  name: string;
  official_name?: string | null;
  type: string;
  subtype?: string | null;
  mask?: string | null;
  balances?: {
    iso_currency_code?: string | null;
    unofficial_currency_code?: string | null;
  };
}

export interface NativeConnectionAccount {
  providerAccountId: string;
  name: string;
  mask: string | null;
  subtype: string | null;
  currency: CurrencyCode;
  kind: 'chequing' | 'savings' | 'credit';
}

export interface PlaidProvider {
  createLinkToken(payload: Record<string, unknown>): Promise<{ link_token: string }>;
  exchangePublicToken(publicToken: string): Promise<{ access_token: string; item_id: string }>;
  getItem(accessToken: string): Promise<{ item?: { item_id: string; institution_id?: string | null; institution_name?: string | null } }>;
  getAccounts(accessToken: string): Promise<{ accounts: NativePlaidAccount[] }>;
  removeItem(accessToken: string): Promise<void>;
}

export class ConnectionServiceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly retryable = false,
  ) {
    super(message);
  }
}

function plaidConfig(env: PlaidProviderEnv) {
  if (!env.PLAID_CLIENT_ID || !env.PLAID_SECRET) throw new ConnectionServiceError('configuration', 'Plaid credentials are not configured.', 503, true);
  return { environment: getPlaidEnvironment(env.PLAID_ENV), clientId: env.PLAID_CLIENT_ID, secret: env.PLAID_SECRET };
}

function isPlaidWebhookUrl(url: URL, ledgerOrigins: string | undefined) {
  if (url.protocol !== 'https:' || url.pathname !== '/api/webhooks/plaid') return false;
  if (url.search || url.hash) return false;
  return !ledgerOrigins || url.origin === new URL(ledgerOrigins.split(',')[0]).origin;
}

function webhook(env: Pick<PlaidProviderEnv, 'PLAID_WEBHOOK_URL' | 'LEDGER_APP_ORIGIN'>) {
  if (!env.PLAID_WEBHOOK_URL) {
    throw new ConnectionServiceError('configuration', 'The Plaid webhook URL is not configured.', 503, true);
  }
  try {
    const url = new URL(env.PLAID_WEBHOOK_URL);
    if (!isPlaidWebhookUrl(url, env.LEDGER_APP_ORIGIN)) throw new Error('invalid');
    return url.toString();
  } catch {
    throw new ConnectionServiceError('configuration', 'The Plaid webhook URL is not valid.', 503, true);
  }
}

function linkTokenWebhookUrl(env: Pick<PlaidProviderEnv, 'PLAID_ENV' | 'PLAID_WEBHOOK_URL' | 'LEDGER_APP_ORIGIN'>) {
  if (env.PLAID_ENV === 'sandbox' && !env.PLAID_WEBHOOK_URL) return undefined;
  return webhook(env);
}

export function buildNativePlaidLinkTokenPayload(env: Pick<PlaidProviderEnv, 'PLAID_CLIENT_USER_ID' | 'PLAID_ENV' | 'PLAID_ANDROID_PACKAGE_NAME' | 'PLAID_ANDROID_REDIRECT_URI' | 'PLAID_WEBHOOK_URL' | 'LEDGER_APP_ORIGIN'>, context: LedgerContext, accessToken?: string) {
  const webhookUrl = linkTokenWebhookUrl(env);
  const payload: Record<string, unknown> = {
    client_name: 'Border Ledger',
    user: { client_user_id: plaidClientUserId(context,env.PLAID_CLIENT_USER_ID) },
    products: ['transactions'],
    transactions: { days_requested: 730 },
    country_codes: ['CA'],
    language: 'en',
    account_filters: {
      depository: { account_subtypes: ['checking', 'savings'] },
      credit: { account_subtypes: ['credit card'] },
    },
  };
  if (webhookUrl) payload.webhook = webhookUrl;
  if (env.PLAID_ANDROID_PACKAGE_NAME) payload.android_package_name = env.PLAID_ANDROID_PACKAGE_NAME;
  if (env.PLAID_ANDROID_REDIRECT_URI) payload.redirect_uri = env.PLAID_ANDROID_REDIRECT_URI;
  if (accessToken) payload.access_token = accessToken;
  return payload;
}

function accountCurrency(account: NativePlaidAccount): CurrencyCode | null {
  const value = (account.balances?.iso_currency_code ?? account.balances?.unofficial_currency_code ?? '').toUpperCase();
  return getCurrencyMeta(value)?.code ?? null;
}

function accountKind(account: NativePlaidAccount): NativeConnectionAccount['kind'] {
  if (account.type === 'credit' || account.subtype?.toLowerCase().includes('credit')) return 'credit';
  if (account.subtype?.toLowerCase().includes('saving')) return 'savings';
  return 'chequing';
}

export function selectVerifiedPlaidAccounts(accounts: NativePlaidAccount[], selectedIds: string[]) {
  return selectPlaidAccounts(accounts, selectedIds);
}

export function normalizeAccounts(accounts: NativePlaidAccount[]) {
  return accounts.flatMap((account) => {
    const currency = accountCurrency(account);
    if (!currency) return [];
    return [{
      providerAccountId: account.account_id,
      name: account.name,
      mask: account.mask ?? null,
      subtype: account.subtype ?? null,
      currency,
      kind: accountKind(account),
    } satisfies NativeConnectionAccount];
  });
}

function providerRequest(env:PlaidProviderEnv,path:string,body:Record<string,unknown>){
  const config=plaidConfig(env);
  return buildPlaidRequest(config.environment,path,{...body,client_id:config.clientId,secret:config.secret});
}

function removalConfirmed(result: Record<string, unknown>) {
  if ('removed' in result && result.removed !== true) return false;
  if ('status' in result && result.status !== 'removed') return false;
  return !result.pending && !result.error_code && !result.error;
}

// Plaid's documented reply for an Item that is already gone, for example when an earlier removal answer was lost.
function alreadyRemoved(status: number, result: Record<string, unknown>) {
  return status === 400 && result.error_type === 'ITEM_ERROR' && result.error_code === 'ITEM_NOT_FOUND';
}

export async function removePlaidItem(env: PlaidProviderEnv, accessToken: string) {
  const response = await fetch(providerRequest(env, '/item/remove', { access_token: accessToken }));
  const result: unknown = await response.json().catch(() => null);
  if (!isRecord(result)) throw new Error('provider_revoke_failed');
  if (alreadyRemoved(response.status, result)) return;
  if (response.status !== 200 || !removalConfirmed(result)) throw new Error('provider_revoke_failed');
}

export function createPlaidProvider(env: PlaidProviderEnv): PlaidProvider {
  const call = async <T>(path: string, body: Record<string, unknown>) => {
    const response = await fetch(providerRequest(env,path,body));
    let payload: Record<string, unknown>;
    try {
      payload = await response.json() as Record<string, unknown>;
    } catch {
      payload = {};
    }
    if (!response.ok) throw new Error(typeof payload.error_message === 'string' ? payload.error_message : `Plaid request failed (${response.status}).`);
    return payload as T;
  };
  return {
    createLinkToken: (payload) => call('/link/token/create', payload),
    exchangePublicToken: (publicToken) => call('/item/public_token/exchange', { public_token: publicToken }),
    getItem: (accessToken) => call('/item/get', { access_token: accessToken }),
    getAccounts: (accessToken) => call('/accounts/get', { access_token: accessToken }),
    removeItem: accessToken=>removePlaidItem(env,accessToken),
  };
}
