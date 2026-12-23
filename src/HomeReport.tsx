import {ArrowUpRight,CircleAlert} from 'lucide-react';
import type {HomeNavigation} from '../shared/pulse-navigation';
import {useWebFormats} from './i18n/web-formats';
import {useWebLanguage} from './i18n/web-language';
import {ChartRangePicker,type ChartRange} from './components/ChartRangePicker';
import {CustomChartNote} from './components/CustomWindowPicker';
import {SourceConversionNote} from './components/SourceConversionNote';
import {reportConversionState} from './domain/reporting';
import type {ReportWindow} from './domain/types';
import type {CurrencyCode} from './domain/currencies';
import type {ChineseBankBand,OverviewReport} from './workspace-report';
import {orderedCurrencies,reportTotals,convertedReportTotal,chartCurrenciesForReport,chartDataForRange,chartEntryLabel,chartPeriodLabel} from './workspace-report-chart';
import {ChartSelection} from './components/PulseControls';

// Summary-only servers can still show their signed table, but cannot provide Pulse comparisons.
function SourceAmountsSection({ report, currencies, totals, includeProvisional }: {
  report: OverviewReport; currencies: string[]; totals: Record<string, number | null>; includeProvisional: boolean;
}) {
  const { t } = useWebLanguage();
  return <div className="spending-source">
    {currencies.length > 0 && <><h2>{t("Source amounts")}</h2><SpendingAmounts currencies={currencies} totals={totals} /></>}
    <details><summary>{t("Rate coverage")}</summary><SourceConversionNote report={report} includeProvisional={includeProvisional} /></details>
  </div>;
}

export function OverviewSpendingTotals({ report, monthReport, selectedWindow, preferredCurrency, includeProvisional }: {
  report: OverviewReport;
  monthReport: OverviewReport;
  selectedWindow: ReportWindow;
  preferredCurrency: CurrencyCode | null;
  includeProvisional: boolean;
}) {
  const { t } = useWebLanguage();
  const summary = reportTotals(report, includeProvisional);
  const reportingCurrency = report.reportingCurrency;
  const conversion = reportConversionState(report, includeProvisional);
  const currencies = orderedCurrencies(Object.keys(summary), preferredCurrency);
  const primaryCurrency = reportingCurrency ?? currencies[0];
  const displayCurrencies = reportingCurrency ? [reportingCurrency] : currencies;
  const displayTotals = reportingCurrency ? { [reportingCurrency]: convertedReportTotal(report, includeProvisional) } : summary;
  return (
    <section className="spending-summary" aria-label={t("Spending summary")}>
      {reportingCurrency && <p className="spending-format">{t("Converted spending")}</p>}
      <SpendingAmounts currencies={displayCurrencies} totals={displayTotals} />
      {conversion && <ConversionStatus conversion={conversion} unavailable={report.fx.unavailableSourceCurrencies} />}
      <p className="spending-basis"><strong>{includeProvisional ? t("Confirmed + provisional") : t("Confirmed only")}</strong><span>{t("Transfers excluded, refunds netted")}</span></p>
      {reportingCurrency && <SourceAmountsSection report={report} currencies={currencies} totals={summary} includeProvisional={includeProvisional} />}
      {selectedWindow.key !== 'month' && primaryCurrency && <MonthSpending report={monthReport} currency={primaryCurrency} includeProvisional={includeProvisional} />}
    </section>
  );
}

function MonthSpending({ report, currency, includeProvisional }: { report: OverviewReport; currency: CurrencyCode; includeProvisional: boolean }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  const amount = report.reportingCurrency ? convertedReportTotal(report, includeProvisional) : reportTotals(report, includeProvisional)[currency];
  if (amount === undefined) return null;
  if (amount === null) return <p className="summary-month">{t("This month: unavailable")}</p>;
  const partial = reportConversionState(report, includeProvisional) === 'partial';
  return <p className="summary-month">{t(partial ? 'This month: {amount} (partial conversion)' : 'This month: {amount}', {amount: formatMoney(amount, currency, { style: 'decimal' }) + ' ' + currency})}</p>;
}

function SpendingAmountRow({ currency, amount }: { currency: string; amount: number | null }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  const label = amount === null ? t("Unavailable") : formatMoney(amount, currency, { style: 'decimal' });
  return <div className="spending-amount-row"><dt>{currency}</dt><dd>{label}</dd></div>;
}

function SpendingAmounts({ currencies, totals }: { currencies: string[]; totals: Record<string, number | null> }) {
  const { t } = useWebLanguage();
  if (currencies.length === 0) return <p className="spending-empty">{t("No spending in this period")}</p>;
  return <dl className="spending-amounts">{currencies.map((currency) => (
    <SpendingAmountRow key={currency} currency={currency} amount={totals[currency]} />
  ))}</dl>;
}

function conversionDetailText(conversion: 'partial' | 'unavailable', unavailable: string[], t: ReturnType<typeof useWebLanguage>['t']) {
  const reason = unavailable.length > 0
    ? t('Unavailable source currencies: {currencies}.', {currencies: unavailable.join(', ')})
    : t('Some source rates were unavailable.');
  const note = conversion === 'partial'
    ? t("Covered amounts use Frankfurter rates locked to purchase dates.")
    : t("Source totals remain usable.");
  return `${reason} ${note}`;
}

function ConversionStatus({ conversion, unavailable }: { conversion: 'complete' | 'partial' | 'unavailable'; unavailable: string[] }) {
  const { t } = useWebLanguage();
  if (conversion === 'complete') return <p className="spending-format"><strong>{t("Complete conversion")}</strong> · {t('Frankfurter daily rates locked to purchase dates.')}</p>;
  const heading = conversion === 'partial' ? t("Partial conversion") : t("Converted total unavailable");
  return <div className="fx-report-status" role="alert">
    <CircleAlert size={18} aria-hidden="true" />
    <div><strong>{heading}</strong>
      <p>{conversionDetailText(conversion, unavailable, t)}</p>
    </div>
  </div>;
}

export function ChineseBankBandView({ band }: { band: ChineseBankBand }) {
  const { formatMoney } = useWebFormats();
  const lower = formatMoney(band.lowerMinorUnits, band.currency, { signDisplay: 'never' });
  const upper = formatMoney(band.upperMinorUnits, band.currency, { signDisplay: 'never' });
  const base = formatMoney(band.baseMinorUnits, band.currency, { signDisplay: 'never' });
  const { t } = useWebLanguage();
  const estimate = t('±1.5% Chinese bank settlement estimate; CNY spending excluded.');
  return <aside className="fx-band" role="note" aria-label={t('{lower} to {upper} {currency}; {estimate}', {lower, upper, currency: band.currency, estimate})}>
    <div className="fx-band-heading"><span>{t('CHINESE BANK SETTLEMENT RANGE')}</span><span>{t('SERVER ESTIMATE')}</span></div>
    <strong>{lower} – {upper} {band.currency}</strong><p>{estimate}</p><small>{t('Based on {base} of eligible non-CNY Bank of China spending.', {base})}</small>
  </aside>;
}


type OverviewTrendProps = { home: HomeNavigation; showDay(day:string,currency:string):void; report: OverviewReport; includeProvisional: boolean; selectedWindow: ReportWindow; preferredCurrency: CurrencyCode | null };

function TrendLegend({ currencies, currency, range, selectedWindow, onCurrency }: {
  currencies: CurrencyCode[]; currency: CurrencyCode; range: ChartRange; selectedWindow: ReportWindow; onCurrency(code: string): void;
}) {
  const { t, language } = useWebLanguage();
  return <div className="chart-legend">
    {currencies.length > 1 ? <label>{t("Trend currency")} <select value={currency} onChange={(event) => onCurrency(event.target.value)}>
      {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
    </select></label> : <span>{currency}</span>}
    <span className="chart-period">{chartPeriodLabel(range, selectedWindow, language)}</span>
  </div>;
}

export function OverviewTrend({ home, showDay, report, includeProvisional, selectedWindow, preferredCurrency }: OverviewTrendProps) {
  const { t } = useWebLanguage();
  const {grouping:range, currency:chosenCurrency} = home.state;
  const currencies = chartCurrenciesForReport(report, preferredCurrency);
  const currency = chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0];
  const showControls = Boolean(currency) && reportConversionState(report, includeProvisional) !== 'unavailable';
  return <div className="chart-panel">
    <div className="section-heading"><h2>{t("Spending trend")}</h2>{showControls && <ChartRangePicker range={range} onChange={grouping => home.update({grouping,day:undefined})} />}</div>
    {showControls && currency && <TrendLegend currencies={currencies} currency={currency} range={range} selectedWindow={selectedWindow} onCurrency={code => home.update({currency: code})} />}
    <SpendingChart home={home} showDay={showDay} range={range} report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} currency={currency} />
  </div>;
}

function DailyChartSelection({ chartLabel, entries, index, day, currency, home, showDay, bars }: {
  chartLabel: string; entries: ReturnType<typeof chartDataForRange>; index: number; day: string;
  currency: CurrencyCode; home: HomeNavigation; showDay(day: string, currency: string): void; bars: React.ReactNode;
}) {
  const { t } = useWebLanguage();
  return <div data-focus="chart">
    <ChartSelection label={chartLabel} points={entries.map(row=>row.day)} index={index}
      onSelect={next=>home.update({day:entries[next].day})}>{bars}</ChartSelection>
    <button type="button" className="text-button" data-focus="day-activity" onClick={()=>showDay(day,currency)}>
      {t('Transactions')} · {day}<ArrowUpRight size={16}/>
    </button>
  </div>;
}

function SpendingChart({ home, showDay, range, report, includeProvisional, selectedWindow, currency }: Omit<OverviewTrendProps, 'preferredCurrency'> & { range: ChartRange; currency: CurrencyCode | undefined }) {
  const {t}=useWebLanguage();
  if (reportConversionState(report, includeProvisional) === 'unavailable') {
    return <p className="chart-message">{t("Chart unavailable because no dated rates were available.")}</p>;
  }
  if (!currency) return <p className="chart-message">{t("No spending to chart for this period.")}</p>;
  const entries = chartDataForRange(range, report, includeProvisional, {...selectedWindow, key:'custom'});
  const max = Math.max(...entries.map((entry) => Math.abs(entry.totals[currency] ?? 0)), 1);
  const captions = { daily: 'Bar chart showing daily spending in {currency}', weekly: 'Bar chart showing weekly spending in {currency}', monthly: 'Bar chart showing monthly spending in {currency}' } as const;
  const chartLabel = t(captions[range], { currency });
  const index=Math.max(0,entries.findIndex(row=>row.day===home.state.day));
  const day=entries[index]?.day;
  const bars=<SummaryBars {...{entries,range,day,selectedWindow,currency,chartLabel,max}}/>;
  return <>
    {range === 'daily' && day ? <DailyChartSelection {...{chartLabel, entries, index, day, currency, home, showDay, bars}} /> : bars}
    <CustomChartNote window={selectedWindow} range={range} />
    <SummaryTable entries={entries} chartLabel={chartLabel} range={range} currency={currency}/>
  </>;
}

function SummaryDateCell({ day, range, language }: { day: string; range: ChartRange; language: ReturnType<typeof useWebLanguage>['language'] }) {
  const parsed = new Date(day.length === 10 ? day + 'T12:00:00Z' : NaN);
  if (range === 'daily' && !Number.isNaN(parsed.valueOf())) {
    const locale = language === 'en' ? 'en-CA' : language;
    const formatted = new Intl.DateTimeFormat(locale, {year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'}).format(parsed);
    return <time dateTime={day}>{formatted}</time>;
  }
  return <>{chartEntryLabel(day, range, language)}</>;
}

function SummaryRow({ entry, range, currency }: { entry: ReturnType<typeof chartDataForRange>[number]; range: ChartRange; currency: string }) {
  const {formatMoney}=useWebFormats();
  const {t,language}=useWebLanguage();
  const amount = entry.totals[currency] ?? 0;
  return <tr>
    <th scope="row"><SummaryDateCell day={entry.day} range={range} language={language} /></th>
    <td>{currency}</td>
    <td>{formatMoney(amount, currency)}</td>
    <td>{amount < 0 ? t("Refund") : t("Spending")}</td>
  </tr>;
}

function SummaryTable({entries,chartLabel,range,currency}:{
  entries:ReturnType<typeof chartDataForRange>;chartLabel:string;range:ChartRange;currency:string;
}){
  const {t}=useWebLanguage();
  return (
    <details className="chart-data-details">
      <summary>{t("View spending data table")}</summary>
      <div className="chart-data-scroll"><table className="chart-data-table">
        <caption>{chartLabel}; {t('signed refunds are shown as negative amounts.')}</caption>
        <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Currency")}</th><th scope="col">{t("Amount")}</th><th scope="col">{t("Type")}</th></tr></thead>
        <tbody>{entries.map((entry) => <SummaryRow key={entry.day} entry={entry} range={range} currency={currency} />)}</tbody>
      </table></div>
    </details>
  );
}

function SummaryBarColumn({ entry, range, day, isCustom, currency, max }: {
  entry: ReturnType<typeof chartDataForRange>[number]; range: ChartRange; day: string; isCustom: boolean; currency: string; max: number;
}) {
  const {formatMoney}=useWebFormats();
  const {t,language}=useWebLanguage();
  const amount = entry.totals[currency] ?? 0;
  const isRefund = amount < 0;
  const direction = isRefund ? 'refund' : 'spending';
  const isCurrent = range === 'daily' && entry.day === day ? true : undefined;
  const fullLabel = chartEntryLabel(entry.day, range, language);
  const shortLabel = range === 'daily' && !isCustom ? entry.day.slice(-2) : fullLabel;
  return <div className="chart-column" aria-current={isCurrent}>
    <div className="bar-track"><span className={`bar${isRefund ? ' refund-bar' : ''}`} data-direction={direction} title={`${formatMoney(amount, currency)} ${t(isRefund ? 'Refund' : 'Spending')}`} style={{ height: `${(Math.abs(amount) / max) * 100}%` }} /></div>
    <span className="bar-label" title={fullLabel}>{shortLabel}</span>
  </div>;
}

function SummaryBars({entries,range,day,selectedWindow,currency,chartLabel,max}:{
  entries:ReturnType<typeof chartDataForRange>;range:ChartRange;day:string;selectedWindow:ReportWindow;currency:string;chartLabel:string;max:number;
}){
  const isCustom = selectedWindow.key === 'custom';
  const chartClass = isCustom && range === 'daily' ? 'spending-chart custom-daily-chart' : 'spending-chart';
  return <div className={chartClass} role="img" aria-label={chartLabel}>
      <div className="chart-bars">{entries.map((entry) => (
        <SummaryBarColumn key={entry.day} entry={entry} range={range} day={day} isCustom={isCustom} currency={currency} max={max} />
      ))}</div>
    </div>;
}
