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

export function conversionCoverageLabel(report: ConversionReport, includeProvisional: boolean) {
  const sourceCount = report.currencyTotals.reduce((count, entry) => count + recordCount(entry, includeProvisional), 0);
  const convertedCount = report.reportingCurrency && report.convertedTotals ? recordCount(report.convertedTotals, includeProvisional) : 0;
  return `${convertedCount} of ${sourceCount} record${sourceCount === 1 ? '' : 's'} covered`;
}

export function SourceConversionNote({ report, includeProvisional }: { report: ConversionReport; includeProvisional: boolean }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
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
  const coveredText = covered.length > 0 ? covered.map(formatSource).join(' · ') : 'None yet';
  const missingText = missing.length > 0
    ? `Some entries in ${missing.map((entry) => entry.currency).join(', ')} lack dated rates.`
    : 'All source entries have dated rates.';

  return <aside className="currency-conversion-note" role="note" aria-label={t("Source conversion coverage")}>
    <div className="currency-conversion-heading"><span>{t("Source coverage")}</span><span>{conversionCoverageLabel(report, includeProvisional)}</span></div>
    <p><strong>{t("Covered source amounts")}</strong><span>{coveredText}</span></p>
    <p className={missing.length > 0 ? 'currency-conversion-missing' : 'currency-conversion-complete'}><strong>{missing.length > 0 ? 'Rate gaps' : 'Rates'}</strong><span>{missingText}</span></p>
  </aside>;
}
