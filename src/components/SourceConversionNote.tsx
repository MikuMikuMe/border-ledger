import { translatePlural, type Locale } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import type { CurrencyCode } from '../domain/currencies';

import type { ReportCurrencyTotal } from '../domain/reporting';

type RecordCounts = Pick<ReportCurrencyTotal, 'confirmedCount' | 'provisionalCount'>;

type ConversionReport = {
  currencyTotals: readonly ReportCurrencyTotal[];
  reportingCurrency: CurrencyCode | null;
  convertedTotals: RecordCounts | null;
  fx: { unavailableSourceCurrencies: readonly string[] };
};

function recordCount(entry: RecordCounts, includeProvisional: boolean) {
  return entry.confirmedCount + (includeProvisional ? entry.provisionalCount : 0);
}

export function conversionCoverageLabel(report: ConversionReport, includeProvisional: boolean, language: Locale = 'en') {
  const sourceCount = report.currencyTotals.reduce((count, entry) => count + recordCount(entry, includeProvisional), 0);
  const convertedCount = report.reportingCurrency && report.convertedTotals ? recordCount(report.convertedTotals, includeProvisional) : 0;
  return translatePlural(language, { one: '{covered} of {count} record covered', other: '{covered} of {count} records covered' }, sourceCount, { covered: new Intl.NumberFormat(language).format(convertedCount) });
}

export function SourceConversionNote({ report, includeProvisional }: { report: ConversionReport; includeProvisional: boolean }) {
  const { formatMoney } = useWebFormats();
  const { t, language } = useWebLanguage();
  const unavailable = new Set(report.fx.unavailableSourceCurrencies);
  const sourceLines = report.currencyTotals
    .filter((entry) => recordCount(entry, includeProvisional) > 0)
    .map((entry) => ({
      currency: entry.currency,
      amount: entry.confirmedMinorUnits + (includeProvisional ? entry.provisionalMinorUnits : 0),
    }));
  const covered = sourceLines.filter((entry) => entry.currency !== report.reportingCurrency && !unavailable.has(entry.currency));
  const missing = sourceLines.filter((entry) => unavailable.has(entry.currency));
  const formatSource = ({ currency, amount }: { currency: string; amount: number }) => `${currency} ${formatMoney(amount, currency)}`;
  const coveredText = covered.length > 0 ? covered.map(formatSource).join(' · ') : t('None yet');
  const missingText = missing.length > 0
    ? t('Some entries in {currencies} lack dated rates.', { currencies: missing.map((entry) => entry.currency).join(', ') })
    : t('All source entries have dated rates.');

  return <aside className="currency-conversion-note" role="note" aria-label={t("Source conversion coverage")}>
    <div className="currency-conversion-heading"><span>{t("Source coverage")}</span><span>{conversionCoverageLabel(report, includeProvisional, language)}</span></div>
    <p><strong>{t("Covered source amounts")}</strong><span>{coveredText}</span></p>
    <p className={missing.length > 0 ? 'currency-conversion-missing' : 'currency-conversion-complete'}><strong>{t(missing.length > 0 ? 'Rate gaps' : 'Rates')}</strong><span>{missingText}</span></p>
  </aside>;
}
