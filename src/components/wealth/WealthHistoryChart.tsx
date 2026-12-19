import {wealthLabel} from '../../../shared/i18n/wealth-pulse';
import { useWebFormats } from '../../i18n/web-formats';
import { useWebLanguage } from '../../i18n/web-language';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { WealthCurrency } from '../../domain/wealth-types';

import type { WealthHistoryPoint } from './wealth-utils';

import { translatePlural, type Locale } from '../../../shared/i18n';

type Translate = ReturnType<typeof useWebLanguage>['t'];

interface WealthHistoryChartProps {
  history: WealthHistoryPoint[];
  showCadEstimate: boolean;
  preferredCurrency: WealthCurrency | null;
}

interface BarGeometryInput {
  amount: number | null;
  maximum: number;
  signed: boolean;
}

interface BarClassInput extends BarGeometryInput {
  point: WealthHistoryPoint;
}

interface HistoryQuery {
  history: WealthHistoryPoint[];
  showCadEstimate: boolean;
  currency: string;
}

interface ChartLabelInput {
  title: string;
  hasIncomplete: boolean;
  hasNegative: boolean;
}

interface ChartNoteInput {
  showCadEstimate: boolean;
  currency: string;
  allComplete: boolean;
  hasNegative: boolean;
}

interface ChartNoteCopy {
  lane: string;
  status: string;
}

function historyCurrencies(history: WealthHistoryPoint[]): string[] {
  return [...new Set(history.flatMap((point) => Object.keys(point.totals)))].sort((left, right) => left === 'CAD' ? -1 : right === 'CAD' ? 1 : left.localeCompare(right));
}

function historyMaximum(history: WealthHistoryPoint[], showCadEstimate: boolean, currency: string): number {
  const values = showCadEstimate ? history.map((point) => point.convertedCadMinor).filter((value): value is number => value !== null) : history.map((point) => point.totals[currency]).filter((value): value is number => value !== undefined);
  return Math.max(...values.map((value) => Math.abs(value)), 1);
}

function historyAmount(point: WealthHistoryPoint, showCadEstimate: boolean, currency: string): number | null {
  return showCadEstimate ? point.convertedCadMinor : point.totals[currency] ?? null;
}

function coverageLabel(t: Translate, language: Locale, point: WealthHistoryPoint, converted: boolean): string {
  if (converted && point.convertedCadMinor == null) return t("CAD estimate unavailable · conversion coverage incomplete");
  if (!point.complete) {
    const missingCount = point.missingData.length;
    const subtotal = t("Incomplete · known subtotal");
    return missingCount ? subtotal + " · " + translatePlural(language, {one: "{count} dated observation missing", other: "{count} dated observations missing"}, missingCount) : subtotal;
  }
  return point.stale ? t("Stale observation") : t("Complete");
}

function historyBarHeight({ amount, maximum, signed }: BarGeometryInput): number {
  if (amount === null) return 0;
  const scale = signed ? 50 : 100;
  return amount === 0 ? 0 : Math.max(1, Math.round((Math.abs(amount) / maximum) * scale));
}

function historyBarDirection({ amount, signed }: Pick<BarGeometryInput, 'amount' | 'signed'>): string {
  if (!signed) return '';
  if (amount === null) return '';
  if (amount >= 0) return '';
  return 'is-negative';
}

function historyBarClasses({ point, amount, signed }: BarClassInput): string {
  const classes = ['wealth-history-bar'];
  if (!point.complete) classes.push('is-incomplete');
  const direction = historyBarDirection({ amount, signed });
  if (direction) classes.push(direction);
  if (amount === null) classes.push('is-unavailable');
  return classes.join(' ');
}

function historyBarStyle({ amount, height, signed }: { amount: number | null; height: number; signed: boolean }): CSSProperties {
  if (!signed) return { height: `${height}%` };
  return amount !== null && amount < 0 ? { height: `${height}%`, top: '50%' } : { height: `${height}%`, bottom: '50%' };
}

function HistoryBar({ point, showCadEstimate, barCurrency, maximum, signed }: { point: WealthHistoryPoint; showCadEstimate: boolean; barCurrency: string; maximum: number; signed: boolean }) {
  const formats = useWebFormats();
  const amount = historyAmount(point, showCadEstimate, barCurrency);
  const geometry = { amount, maximum, signed };
  const height = historyBarHeight(geometry);
  const classes = historyBarClasses({ point, ...geometry });
  const style = historyBarStyle({ amount, height, signed });
  return <div className="wealth-history-column"><div className={`wealth-history-track${signed ? ' is-signed' : ''}`}><span className={classes} style={style} aria-hidden="true" /></div><span className="wealth-history-date">{formats.formatDate(point.date)}</span></div>;
}

function HistoryBars({ history, showCadEstimate, barCurrency, maximum, signed }: { history: WealthHistoryPoint[]; showCadEstimate: boolean; barCurrency: string; maximum: number; signed: boolean }) {
  return <div className="wealth-history-bars">{history.map((point) => <HistoryBar key={point.date} point={point} showCadEstimate={showCadEstimate} barCurrency={barCurrency} maximum={maximum} signed={signed} />)}</div>;
}

function HistoryDataTable({ history, showCadEstimate, currencies, title, children }: { children: ReactNode; history: WealthHistoryPoint[]; showCadEstimate: boolean; currencies: string[]; title: string }) {
  const formats = useWebFormats();
  const { t, language } = useWebLanguage();
  return <details className="wealth-data-details"><summary>{t("View history data table")}</summary>{children}<div className="wealth-table-wrap"><table aria-label={t("Net worth history")}><caption>{t("{title}. Values are dated observations and never backfilled.", {title})}</caption><thead><tr><th scope="col">{t("Date")}</th>{showCadEstimate ? <th scope="col">{t("CAD estimate")}</th> : currencies.map((currency) => <th scope="col" key={currency}>{currency}</th>)}<th scope="col">{t("Coverage")}</th></tr></thead><tbody>{history.map((point) => <tr key={point.date}><th scope="row">{formats.formatDate(point.date)}</th>{showCadEstimate ? <td>{formats.formatWealthMoney(point.convertedCadMinor, 'CAD')}</td> : currencies.map((currency) => <td key={currency}>{formats.formatWealthMoney(point.totals[currency], currency)}</td>)}<td>{coverageLabel(t, language, point, showCadEstimate)}</td></tr>)}</tbody></table></div></details>;
}

function historyHasNegative({ history, showCadEstimate, currency }: HistoryQuery): boolean {
  return history.some((point) => { const amount = historyAmount(point, showCadEstimate, currency); return amount !== null && amount < 0; });
}

function chartTitle(t: Translate, { showCadEstimate, currency }: Pick<HistoryQuery, 'showCadEstimate' | 'currency'>): string {
  return showCadEstimate ? t("Dated net worth estimates in Canadian dollars") : t("Dated net worth in {currency}; the table keeps every source currency", {currency});
}

function chartLabel(t: Translate, { title, hasIncomplete, hasNegative }: ChartLabelInput): string {
  const notes = [title];
  if (hasIncomplete) notes.push(t("Some points are incomplete known subtotals; open the history data table for coverage."));
  if (hasNegative) notes.push(t("Negative values extend below zero."));
  return notes.join(' ');
}

function chartNote(t: Translate, { showCadEstimate, currency, allComplete, hasNegative }: ChartNoteInput): ChartNoteCopy {
  const lane = showCadEstimate ? t("server-converted CAD") : t("{currency} source", {currency});
  const coverage = allComplete ? '' :  " " + t("Patterned bars mark incomplete points; values are known subtotals.");
  const sign = hasNegative ? " " + t("Negative values extend below zero.") : '';
  return { lane, status: `${coverage}${sign}` };
}

export function WealthHistoryChart({ history, showCadEstimate, preferredCurrency }: WealthHistoryChartProps) {
  const { t, language } = useWebLanguage();
  const [selected, setSelected] = useState<string | null>(null);
  const currencies = useMemo(() => historyCurrencies(history), [history]);
  const source = selected ?? preferredCurrency;
  const barCurrency = showCadEstimate ? 'CAD' : source && currencies.includes(source) ? source : currencies[0] ?? 'CAD';
  const maximum = historyMaximum(history, showCadEstimate, barCurrency);
  const title = chartTitle(t, { showCadEstimate, currency: barCurrency });
  const hasIncomplete = history.some((point) => !point.complete);
  const hasNegative = historyHasNegative({ history, showCadEstimate, currency: barCurrency });
  const accessibleLabel = chartLabel(t, { title, hasIncomplete, hasNegative });
  const note = chartNote(t, { showCadEstimate, currency: barCurrency, allComplete: !hasIncomplete, hasNegative });
  if (history.length === 0) return <div className="wealth-empty-copy"><strong>{t("No dated net worth history yet.")}</strong><span>{t("Save an account value or valuation to build this timeline. Unknown history is left unavailable.")}</span></div>;
  return <>
    {!showCadEstimate && currencies.length > 1 &&
      <select className="wealth-history-currency" aria-label={wealthLabel(language,'historyCurrency')} value={barCurrency}
        onChange={event=>setSelected(event.target.value)}>
        {currencies.map(code=><option key={code}>{code}</option>)}
      </select>}
    <ObservationChart history={history} showCadEstimate={showCadEstimate} currency={barCurrency} label={accessibleLabel}/>
    <HistoryDataTable history={history} showCadEstimate={showCadEstimate} currencies={currencies} title={title}>
      <div className="wealth-history-chart" aria-hidden="true">
        <HistoryBars history={history} showCadEstimate={showCadEstimate} barCurrency={barCurrency} maximum={maximum} signed={hasNegative}/>
      </div>
      <p className="wealth-chart-note"><ArrowUpRight size={14}/> {t("Bars show the {lane} lane.", {lane: note.lane})} <ArrowDownRight size={14}/> {t("Other currencies and debt direction stay visible in the table.")}{note.status}</p>
    </HistoryDataTable>
  </>;
}

function observationScale({history,showCadEstimate,currency}: HistoryQuery) {
  const amounts = history.map(row=>historyAmount(row, showCadEstimate, currency));
  const values = amounts.filter((value): value is number => value != null);
  const low = Math.min(...values), high = Math.max(...values);
  const x = (i: number) => history.length === 1 ? 300 : 600*i/(history.length-1);
  const y = (value: number) => low === high ? 80 : 12+136*(high-value)/(high-low);
  return {amounts,x,y,zero:low < 0 && high >= 0 ? y(0) : null};
}

function ObservationTrace({history,amounts,x,y}: Pick<ReturnType<typeof observationScale>,'amounts'|'x'|'y'> & {history: WealthHistoryPoint[]}) {
  const complete = history.map(point=>point.complete && !point.stale);
  return amounts.map((amount,i)=>{
    if (amount==null) return null;
    const prev = amounts[i-1];
    const solid = complete[i];
    return <g key={history[i].date}>
      {solid && prev!=null && complete[i-1] &&
        <line x1={x(i-1)} x2={x(i)} y1={y(prev)} y2={y(amount)} stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>}
      <circle cx={x(i)} cy={y(amount)} r={solid?3:5} stroke={solid?'currentColor':'var(--review)'} strokeWidth="2" fill={solid?'currentColor':'var(--canvas)'}/>
    </g>;
  });
}

function ObservationChart({history, showCadEstimate, currency, label}: HistoryQuery & {label: string}) {
  const [date, setDate] = useState('');
  const {t, language} = useWebLanguage();
  const formats = useWebFormats();
  const selected = history.findIndex(row=>row.date === date);
  const index = selected < 0 ? history.length-1 : selected;
  const point = history[index];
  const {amounts,x,y,zero} = observationScale({history,showCadEstimate,currency});
  const value = amounts[index];
  const formatted = formats.formatWealthMoney(value, currency);
  const coverage = value==null && !showCadEstimate ? t('Unavailable') : coverageLabel(t,language,point,showCadEstimate);
  return <div className="wealth-trace">
    <div className="wealth-observation"><strong>{formatted} {currency}</strong><time dateTime={point.date}>{point.date}</time><span>{coverage}</span></div>
    <div className="wealth-plot">
      <svg viewBox="0 0 600 160" preserveAspectRatio="none" role="img" aria-label={label}>
        {[12,80,148].map(top=><line key={top} x1="0" x2="600" y1={top} y2={top} stroke="var(--deep-rule)" strokeDasharray="3 5" opacity=".55"/>)}
        {zero != null && <line x2="600" y1={zero} y2={zero} stroke="var(--ink)"/>}
        <ObservationTrace history={history} amounts={amounts} x={x} y={y}/>
        <line x1={x(index)} x2={x(index)} y1="0" y2="160" stroke="currentColor" opacity=".5"/>
      </svg>
      {value!=null && <span className="wealth-marker" style={{left:x(index)/6+'%',top:y(value)/1.6+'%'}}/>}
      {history.length>1 && <input type="range" min={0} max={history.length-1} step={1} value={index}
        aria-label={wealthLabel(language,'date')} aria-valuetext={[point.date,currency,formatted,coverage].join(' · ')}
        onChange={event=>setDate(history[event.target.valueAsNumber].date)}/>}
    </div>
    <div className="wealth-axis"><span>{history[0].date}</span>{history.length>1 && <span>{history[history.length-1].date}</span>}</div>
  </div>;
}
