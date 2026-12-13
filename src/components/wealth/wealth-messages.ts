import { systemMessage } from '../../../shared/i18n';
import type { useWebLanguage } from '../../i18n/web-language';

export type WealthTranslate = ReturnType<typeof useWebLanguage>['t'];

/** Called only for application-authored status or error text, never for ledger contents. */
export function localizedWealthMessage(t: WealthTranslate, message: string | null): string | null {
  if (!message) return message;
  const count = /^(\d+) dated values? still need review\.$/.exec(message);
  return count ? t(count[1] === '1' ? '{count} dated value still need review.' : '{count} dated values still need review.', {count: count[1]}) : systemMessage(t, message);
}
