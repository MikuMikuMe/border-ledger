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
  const convertedTotal = convertedReportTotal(report, includeProvisional);
  const currencies = orderedCurrencies(Object.keys(summary), preferredCurrency);
  const primaryCurrency = reportingCurrency ?? currencies[0];
  return (
    <section className="spending-summary" aria-label={t("Spending summary")}>
      {reportingCurrency && <p className="spending-format">{t("Converted spending")}</p>}
      {reportingCurrency
        ? <SpendingAmounts currencies={[reportingCurrency]} totals={{ [reportingCurrency]: convertedTotal }} />
        : <SpendingAmounts currencies={currencies} totals={summary} />}
      {conversion && <ConversionStatus conversion={conversion} unavailable={report.fx.unavailableSourceCurrencies} />}
      <p className="spending-basis"><strong>{includeProvisional ? t("Confirmed + provisional") : t("Confirmed only")}</strong><span>{t("Transfers excluded, refunds netted")}</span></p>
      {reportingCurrency && <div className="spending-source">
        {currencies.length > 0 && <><h2>{t("Source amounts")}</h2><SpendingAmounts currencies={currencies} totals={summary} /></>}
        <details><summary>{t("Rate coverage")}</summary><SourceConversionNote report={report} includeProvisional={includeProvisional} /></details>
      </div>}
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

function SpendingAmounts({ currencies, totals }: { currencies: string[]; totals: Record<string, number | null> }) {
  const { formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  if (currencies.length === 0) return <p className="spending-empty">{t("No spending in this period")}</p>;
  return <dl className="spending-amounts">{currencies.map((currency) => {
    const amount = totals[currency];
    return <div key={currency} className="spending-amount-row">
      <dt>{currency}</dt><dd>{amount === null ? t("Unavailable") : formatMoney(amount, currency, { style: 'decimal' })}</dd>
    </div>;
  })}</dl>;
}

function ConversionStatus({ conversion, unavailable }: { conversion: 'complete' | 'partial' | 'unavailable'; unavailable: string[] }) {
  const { t } = useWebLanguage();
  if (conversion === 'complete') return <p className="spending-format"><strong>{t("Complete conversion")}</strong> · {t('Frankfurter daily rates locked to purchase dates.')}</p>;
  return <div className="fx-report-status" role="alert">
    <CircleAlert size={18} aria-hidden="true" />
    <div><strong>{conversion === 'partial' ? t("Partial conversion") : t("Converted total unavailable")}</strong>
      <p>{unavailable.length > 0 ? t('Unavailable source currencies: {currencies}.', {currencies: unavailable.join(', ')}) : t('Some source rates were unavailable.')} {conversion === 'partial' ? t("Covered amounts use Frankfurter rates locked to purchase dates.") : t("Source totals remain usable.")}</p>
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

export function OverviewTrend({ home, showDay, report, includeProvisional, selectedWindow, preferredCurrency }: OverviewTrendProps) {
  const { t, language } = useWebLanguage();
  const {grouping:range, currency:chosenCurrency} = home.state;
  const currencies = chartCurrenciesForReport(report, preferredCurrency);
  const currency = chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0];
  const unavailable = reportConversionState(report, includeProvisional) === 'unavailable';
  return <div className="chart-panel">
    <div className="section-heading"><h2>{t("Spending trend")}</h2>{currency && !unavailable && <ChartRangePicker range={range} onChange={grouping => home.update({grouping,day:undefined})} />}</div>
    {currency && !unavailable && <div className="chart-legend">
      {currencies.length > 1 ? <label>{t("Trend currency")} <select value={currency} onChange={(event) => home.update({currency:event.target.value})}>
        {currencies.map((code) => <option key={code} value={code}>{code}</option>)}
      </select></label> : <span>{currency}</span>}
      <span className="chart-period">{chartPeriodLabel(range, selectedWindow, language)}</span>
    </div>}
    <SpendingChart home={home} showDay={showDay} range={range} report={report} includeProvisional={includeProvisional} selectedWindow={selectedWindow} currency={currency} />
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
    {range === 'daily' && day ? <div data-focus="chart">
      <ChartSelection label={chartLabel} points={entries.map(row=>row.day)} index={index}
        onSelect={next=>home.update({day:entries[next].day})}>{bars}</ChartSelection>
      <button type="button" className="text-button" data-focus="day-activity" onClick={()=>showDay(day,currency)}>
        {t('Transactions')} · {day}<ArrowUpRight size={16}/>
      </button>
    </div> : bars}
    <CustomChartNote window={selectedWindow} range={range} />
    <SummaryTable entries={entries} chartLabel={chartLabel} range={range} currency={currency}/>
  </>;
}

function SummaryTable({entries,chartLabel,range,currency}:{
  entries:ReturnType<typeof chartDataForRange>;chartLabel:string;range:ChartRange;currency:string;
}){
  const {formatMoney}=useWebFormats();
  const {t,language}=useWebLanguage();
  return (
    <details className="chart-data-details">
      <summary>{t("View spending data table")}</summary>
      <div className="chart-data-scroll"><table className="chart-data-table">
        <caption>{chartLabel}; {t('signed refunds are shown as negative amounts.')}</caption>
        <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Currency")}</th><th scope="col">{t("Amount")}</th><th scope="col">{t("Type")}</th></tr></thead>
        <tbody>{entries.map((entry) => {
          const amount = entry.totals[currency] ?? 0;
          return <tr key={entry.day}><th scope="row">{range === 'daily' && entry.day.length === 10
            ? <time dateTime={entry.day}>{new Intl.DateTimeFormat(language === 'en' ? 'en-CA' : language, {year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'}).format(new Date(entry.day + 'T12:00:00Z'))}</time>
            : chartEntryLabel(entry.day, range, language)}</th><td>{currency}</td><td>{formatMoney(amount, currency)}</td><td>{amount < 0 ? t("Refund") : t("Spending")}</td></tr>;
        })}</tbody>
      </table></div>
    </details>
  );
}

function SummaryBars({entries,range,day,selectedWindow,currency,chartLabel,max}:{
  entries:ReturnType<typeof chartDataForRange>;range:ChartRange;day:string;selectedWindow:ReportWindow;currency:string;chartLabel:string;max:number;
}){
  const {formatMoney}=useWebFormats();
  const {t,language}=useWebLanguage();
  return <div className={`spending-chart${selectedWindow.key === 'custom' && range === 'daily' ? ' custom-daily-chart' : ''}`} role="img" aria-label={chartLabel}>
      <div className="chart-bars">{entries.map((entry) => {
        const amount = entry.totals[currency] ?? 0;
        const direction = amount < 0 ? 'refund' : 'spending';
        return <div className="chart-column" key={entry.day} aria-current={range==='daily' && entry.day===day||undefined}>
          <div className="bar-track"><span className={`bar${amount < 0 ? ' refund-bar' : ''}`} data-direction={direction} title={`${formatMoney(amount, currency)} ${t(amount < 0 ? 'Refund' : 'Spending')}`} style={{ height: `${(Math.abs(amount) / max) * 100}%` }} /></div>
          <span className="bar-label" title={chartEntryLabel(entry.day, range, language)}>{range === 'daily' && selectedWindow.key !== 'custom' ? entry.day.slice(-2) : chartEntryLabel(entry.day, range, language)}</span>
        </div>;
      })}</div>
    </div>;
}
