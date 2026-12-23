import { useMemo } from 'react';
import { formatDecimal, formatMoney, formatOriginalAmount, formatDate } from '../domain/format';
import { formatReportingDay, type ReportingTimezone } from '../domain/reporting';
import { useWebLanguage } from './web-language';

export function useWebFormats() {
  const { language, t } = useWebLanguage();
  return useMemo(() => {
    const locale = language === 'en' ? 'en-CA' : language;
    const amount = (value: number, currency: string, options?: Intl.NumberFormatOptions) =>
      formatMoney(value, currency, options, locale);
    return {
      locale,
      unavailable: t('Unavailable'),
      formatMoney: amount,
      formatWealthMoney: (value: number | null | undefined, currency: string, options?: Intl.NumberFormatOptions) =>
        value == null ? t('Unavailable') : amount(value, currency, options),
      formatWealthPercent: (value: number | null | undefined) => value == null || !Number.isFinite(value) ? t('Unavailable')
        : new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value),
      formatQuantity: (value: string | number) => {
        if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$/.test(value)) return value;
        return formatDecimal(new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }), value);
      },
      formatTimestamp: (value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) =>
        new Intl.DateTimeFormat(locale, options).format(new Date(value)),
      formatOriginalAmount: (value: number, currency: string) => formatOriginalAmount(value, currency, locale),
      formatDate: (value: string, options?: Intl.DateTimeFormatOptions) => formatDate(value, options, locale),
      formatReportingDay: (value: string, zone?: ReportingTimezone) => formatReportingDay(value, zone, locale),
      money: (value: number | null, currency: string) => value === null ? t('Unavailable') : amount(value, currency, {style: 'decimal'}) + ' ' + currency,
    };
  }, [language, t]);
}

export type WebFormats = ReturnType<typeof useWebFormats>;
