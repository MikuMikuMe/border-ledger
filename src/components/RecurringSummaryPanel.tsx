import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import { supportedCurrencyCodes } from '../domain/currencies';
import { formatMoney } from '../domain/format';
import type { RecurringPage, RecurringSummary } from '../domain/recurring';
import type { Currency } from '../domain/types';

type Snapshot = { date: string | null; partial: boolean };
type SummaryProps = {
  summary: RecurringSummary | null;
  page: RecurringPage | null;
  currency: Currency | 'all';
  snapshot: Snapshot;
};

function currenciesWithAmounts(totals: Partial<Record<Currency, number>> = {}) {
  return supportedCurrencyCodes.filter((code) => (totals[code] ?? 0) !== 0);
}

function snapshotCurrencies({ summary, page, currency }: SummaryProps) {
  if (currency !== 'all') return [currency];
  const {
    missingMonthlyEstimateCurrencies = [], observedMonthlyEstimateCurrencies = [], monthlyByCurrency, actualCostByCurrency,
  } = summary ?? {};
  const observed = new Set([
    ...missingMonthlyEstimateCurrencies,
    ...observedMonthlyEstimateCurrencies,
    ...(page?.streams ?? []).map((stream) => stream.currency),
    ...currenciesWithAmounts(monthlyByCurrency),
    ...currenciesWithAmounts(actualCostByCurrency),
  ]);
  const currencies = supportedCurrencyCodes.filter((code) => observed.has(code));
  return currencies.length ? currencies : ['CAD', 'CNY'] as const;
}

function monthlyEstimate(summary: RecurringSummary, currency: Currency) {
  const amount = summary.monthlyByCurrency[currency];
  const missing = summary.missingMonthlyEstimateCurrencies?.includes(currency) ?? (amount === 0 && summary.streamCount > 0);
  if (!missing) return { amount, label: 'source estimate' };
  const observed = summary.observedMonthlyEstimateCurrencies?.includes(currency) ?? Boolean(amount);
  return observed ? { amount, label: 'partial estimate' } : { amount: undefined, label: 'estimate unavailable' };
}

function estimateAmount(amount: number | undefined, currency: Currency) {
  return amount == null ? 'Unavailable' : formatMoney(Math.abs(amount), currency, { signDisplay: 'never' });
}

function SummaryCell({ currency, label, value, actual = false }: { currency: Currency; label: string; value: string; actual?: boolean }) {
  return <div className={'recurring-summary-cell ' + currency.toLowerCase() + (actual ? ' actual' : '')}>
    <span>{currency} · {label}</span>
    <strong>{value}</strong>
  </div>;
}

function SummaryTotals({ summary, currencies }: { summary: RecurringSummary; currencies: readonly Currency[] }) {
  const { formatMoney } = useWebFormats();
  return <div className="panel recurring-summary-cells">
    {currencies.map((code) => {
      const estimate = monthlyEstimate(summary, code);
      return <SummaryCell key={code + '-monthly'} currency={code} label={estimate.label} value={estimateAmount(estimate.amount, code)} />;
    })}
    {currencies.map((code) => {
      const amount = summary.actualCostByCurrency[code];
      return <SummaryCell key={code + '-actual'} currency={code} label="Confirmed cost" value={amount === undefined ? 'Unavailable' : formatMoney(amount, code)} actual />;
    })}
  </div>;
}

export function RecurringSummaryPanel(props: SummaryProps) {
  const { t } = useWebLanguage();
  const { summary, snapshot } = props;
  const currencies = snapshotCurrencies(props);
  const currency = currencies[0] ?? 'CAD';
  const primaryEstimate = summary ? monthlyEstimate(summary, currency) : null;
  return <section className="recurring-summary-grid" aria-label={t("Recurring payment summary")}>
    <div className="panel recurring-summary-lead">
      <div className="section-heading"><h2>{t("Monthly run-rate")}</h2></div>
      <div className="recurring-summary-total">
        <strong>{estimateAmount(primaryEstimate?.amount, currency)}</strong>
        {primaryEstimate && <span>{currency} {primaryEstimate.label}</span>}
      </div>
      {snapshot.date && <div className="recurring-summary-meta"><span>Last good snapshot {snapshot.date}</span>{snapshot.partial && <span>{t("Partial history")}</span>}</div>}
    </div>
    {summary && <SummaryTotals summary={summary} currencies={currencies} />}
  </section>;
}
