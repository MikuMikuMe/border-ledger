import { isMessageKey, type MessageKey } from '../../../shared/i18n';
import type { useWebLanguage } from '../../i18n/web-language';

export type WealthTranslate = ReturnType<typeof useWebLanguage>['t'];
type StaticMessage = Exclude<MessageKey, `${string}{${string}`>;

function isStaticMessage(text: string): text is StaticMessage {
  return !text.includes('{') && isMessageKey(text);
}

/** Called only for application-authored status or error text, never for ledger contents. */
export function localizedWealthMessage(t: WealthTranslate, message: string | null): string | null {
  if (!message) return message;
  if (isStaticMessage(message)) return t(message);
  const count = /^(\d+) dated values? still need review\.$/.exec(message);
  return count ? t(count[1] === '1' ? '{count} dated value still need review.' : '{count} dated values still need review.', {count: count[1]}) : message;
}
