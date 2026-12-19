import { useRecurringFormats } from './RecurringFormats';
import { supportedCurrencyCodes } from '../domain/currencies';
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
  if (!missing) return { amount, key: 'source estimate' as const };
  const observed = summary.observedMonthlyEstimateCurrencies?.includes(currency) ?? Boolean(amount);
  return observed ? { amount, key: 'partial estimate' as const } : { amount: undefined, key: 'estimate unavailable' as const };
}

function SummaryCell({ currency, label, value, actual = false }: { currency: Currency; label: string; value: string; actual?: boolean }) {
  return <div className={'recurring-summary-cell ' + currency.toLowerCase() + (actual ? ' actual' : '')}>
    <span>{currency} · {label}</span>
    <strong>{value}</strong>
  </div>;
}

function SummaryTotals({ summary, currencies }: { summary: RecurringSummary; currencies: readonly Currency[] }) {
  const { t, formatMoney, displayAmount } = useRecurringFormats();
  return <div className="panel recurring-summary-cells">
    {currencies.map((code) => {
      const estimate = monthlyEstimate(summary, code);
      return <SummaryCell key={code + '-monthly'} currency={code} label={t(estimate.key)} value={displayAmount(estimate.amount, code)} />;
    })}
    {currencies.map(code => {
      const estimate = monthlyEstimate(summary, code);
      const amount = estimate.amount === undefined ? undefined : summary.yearlyByCurrency[code];
      const label = estimate.key === 'source estimate' ? t('Expected yearly') : t('Expected yearly') + ' · ' + t(estimate.key);
      return <SummaryCell key={code + '-yearly'} currency={code} label={label} value={displayAmount(amount, code)} />;
    })}
    {currencies.map((code) => {
      const amount = summary.actualCostByCurrency[code];
      return <SummaryCell key={code + '-actual'} currency={code} label={t('Confirmed cost')} value={amount === undefined ? t('Unavailable') : formatMoney(amount, code)} actual />;
    })}
  </div>;
}

export function RecurringSummaryPanel(props: SummaryProps) {
  const { t, formatDate, displayAmount } = useRecurringFormats();
  const { summary, snapshot } = props;
  const currencies = snapshotCurrencies(props);
  const currency = currencies[0] ?? 'CAD';
  const primaryEstimate = summary ? monthlyEstimate(summary, currency) : null;
  return <section className="recurring-summary-grid" aria-label={t("Recurring payment summary")}>
    <div className="panel recurring-summary-lead">
      <div className="section-heading"><h2>{t("Monthly run-rate")}</h2></div>
      <div className="recurring-summary-total">
        <strong>{displayAmount(primaryEstimate?.amount, currency)}</strong>
        {primaryEstimate && <span>{currency} {t(primaryEstimate.key)}</span>}
      </div>
      {snapshot.date && <div className="recurring-summary-meta"><span>{t('Last good snapshot {date}', { date: formatDate(snapshot.date, { year: 'numeric' }) })}</span>{snapshot.partial && <span>{t("Partial history")}</span>}</div>}
    </div>
    {summary && <p className="recurring-cost-note">{t('Confirmed cost includes linked expenses, fees and refunds.')}</p>}
    {summary && <SummaryTotals summary={summary} currencies={currencies} />}
  </section>;
}
