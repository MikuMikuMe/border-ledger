import { isLocale, matchLocale } from '../../shared/i18n/locales';
import { type LanguageCache, type LanguagePorts, type LanguageValue } from '../../shared/i18n/sync';
import { ledgerSession, LedgerApiError } from '../domain/api';

const deviceKey = 'border-ledger.device-language';
const accountKey = (user: string) => 'border-ledger.account-language.' + encodeURIComponent(user);
const endpoint = '/api/account/language';

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

function revision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function parseAccount(value: unknown): LanguageValue {
  const row = record(value);
  if (!row || !revision(row.revision)) throw new TypeError('Invalid account language');
  if (row.language !== null && !isLocale(row.language)) throw new TypeError('Invalid account language');
  return { language: row.language, revision: row.revision };
}

function readStored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function loadAccount(user: string): LanguageCache | null {
  try {
    const row = record(JSON.parse(readStored(accountKey(user)) ?? 'null'));
    if (!row) return null;
    const account = parseAccount(row.account);
    const edit = record(row.pending);
    const pending = edit && isLocale(edit.language) && revision(edit.expectedRevision)
      ? { language: edit.language, expectedRevision: edit.expectedRevision } : null;
    return { account, pending };
  } catch { return null; }
}

function boundApi(user: string) {
  if (ledgerSession.snapshot().identity?.userId !== user) throw new Error('Account changed');
  return ledgerSession.bind();
}

const writeAccount: LanguagePorts['write'] = async (user, edit, signal) => {
  try {
    const value = await boundApi(user)(endpoint, { method: 'PATCH', signal, body: JSON.stringify(edit) });
    return { kind: 'saved', value: parseAccount(value) };
  } catch (error) {
    if (!(error instanceof LedgerApiError)) throw error;
    if (error.status !== 409 || error.code === 'session_changed') throw error;
    return { kind: 'conflict', value: parseAccount(error.details) };
  }
};

export function browserLanguagePorts(): LanguagePorts {
  const stored = readStored(deviceKey);
  return {
    deviceLanguage: isLocale(stored) ? stored : matchLocale(typeof navigator === 'undefined' ? [] : navigator.languages),
    saveDevice: language => localStorage.setItem(deviceKey, language),
    loadAccount,
    saveAccount: (user, value) => localStorage.setItem(accountKey(user), JSON.stringify(value)),
    read: async (user, signal) => parseAccount(await boundApi(user)(endpoint, { signal })),
    write: writeAccount,
  };
}
