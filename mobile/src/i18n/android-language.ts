import {isLocale, matchLocale, type Locale} from '../../../shared/i18n/locales';
import {LanguageSync, type LanguageCache, type LanguageValue, type LanguageWrite} from '../../../shared/i18n/sync';
import type {AccountLanguageResponse, Spec} from '../native/specs/NativePreferences';

type Bridge = Pick<Spec, 'getDeviceLocales' | 'writeLanguageCache' | 'readLanguageCache' | 'readAccountLanguage' | 'patchAccountLanguage'>;
const validRevision = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function pair(v: {language: unknown; revision: unknown}): LanguageValue {
  if (v.language !== null && !isLocale(v.language)) throw Error('Invalid account language response');
  if (!validRevision(v.revision)) throw Error('Invalid account language response');
  return {language: v.language, revision: v.revision};
}

function cached(raw: string | null): LanguageCache | null {
  if (raw === null) return null;
  // Discard malformed local data only. Bridge failures and invalid server responses still surface.
  try {
    const {account, pending} = JSON.parse(raw);
    const edit = pending && isLocale(pending.language) && validRevision(pending.expectedRevision)
      ? {language: pending.language, expectedRevision: pending.expectedRevision} : null;
    return {account: pair(account), pending: edit};
  } catch {
    return null;
  }
}

function languageWrite(result: AccountLanguageResponse): LanguageWrite {
  if (result.status !== 200 && result.status !== 409) throw Error('Account language write failed');
  return {kind: result.status === 409 ? 'conflict' : 'saved', value: pair(result)};
}

// The controller token is the native session epoch. Native storage independently keys by user.
export async function androidLanguage(bridge: Bridge) {
  const tags = await bridge.getDeviceLocales().catch(() => []);
  return new LanguageSync({
    deviceLanguage: matchLocale(tags),
    saveDevice: (language: Locale) => bridge.writeLanguageCache('', language),
    loadAccount: async epoch => cached(await bridge.readLanguageCache(epoch)),
    saveAccount: (epoch, cache) => bridge.writeLanguageCache(epoch, JSON.stringify(cache)),
    read: async (epoch, signal) => {
      if (signal.aborted) throw Error('Inactive language session');
      const result = await bridge.readAccountLanguage(epoch);
      if (result.status !== 200) throw Error('Account language read failed');
      return pair(result);
    },
    write: async (epoch, edit, signal) => {
      if (signal.aborted) throw Error('Inactive language session');
      const result = await bridge.patchAccountLanguage(epoch, edit.language, edit.expectedRevision);
      return languageWrite(result);
    },
  });
}
