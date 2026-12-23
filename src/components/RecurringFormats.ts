import { systemMessage } from '../../shared/i18n';
import type { RecurringStream } from '../domain/recurring';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';

export function useRecurringFormats() {
  const { formatDate, formatMoney, formatOriginalAmount, unavailable } = useWebFormats();
  const { t } = useWebLanguage();
  return {
    formatDate,
    formatMoney,
    formatOriginalAmount,
    t,
    displayAmount: (amount: number | null | undefined, currency: string, fallback = unavailable) =>
      amount == null ? fallback : formatMoney(Math.abs(amount), currency, { signDisplay: 'never' }),
    frequency: (stream: RecurringStream) => systemMessage(t,
      stream.frequency === 'UNKNOWN' ? stream.sourceFrequency : stream.frequency.replace('_', ' ')),
    sourceStatus: (stream: RecurringStream) => systemMessage(t, stream.sourceStatus.replace('_', ' ')),
  };
}
