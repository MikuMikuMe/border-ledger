import {translatorFor, type Locale} from './i18n';
import {formatMoney} from '../src/domain/format';

type Change = { category: string; currentMinor: number; previousMinor: number; deltaMinor: number };
export type SpendingComparison = {
  from: string;
  to: string;
  currencies: { currency: string; currentMinor: number; previousMinor: number | null; changes: Change[] }[];
};

const monthFormat = new Intl.DateTimeFormat('en-CA',{month:'short',timeZone:'UTC'});

function englishMonthLabel(start:Date,end:Date,fullMonth:boolean) {
  const month=monthFormat.format(start), year=start.getUTCFullYear();
  if(fullMonth) return month+' '+year;
  const startDay=start.getUTCDate(), endDay=end.getUTCDate();
  const days=startDay===endDay ? String(startDay) : startDay+'–'+endDay;
  return month+' '+days+', '+year;
}

// Chinese and Japanese ranges come out as numbers only, so join the written dates as Overview does.
const joinsDates=(locale:Locale)=>locale === 'ja' || locale.startsWith('zh');
function joinedDates(formatter:Intl.DateTimeFormat,start:Date,end:Date,locale:Locale) {
  if (!periodMonths(start,end).sameMonth) return formatter.format(start) + ' – ' + formatter.format(end);
  return formatter.format(start) + (locale === 'ja' ? '～' : '至') + end.getUTCDate() + '日';
}

function dateRangeLabel(formatter:Intl.DateTimeFormat,start:Date,end:Date,locale:Locale) {
  if (joinsDates(locale)) return joinedDates(formatter,start,end,locale);
  if ('formatRange' in formatter && typeof formatter.formatRange === 'function') return formatter.formatRange(start, end);
  return formatter.format(start) + ' – ' + formatter.format(end);
}

function periodMonths(start:Date,end:Date) {
  const sameMonth = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
  const fullMonth = sameMonth && start.getUTCDate() === 1 && new Date(end.getTime() + 86400000).getUTCDate() === 1;
  return {sameMonth,fullMonth};
}

// A missing or unreadable date shows as given; one odd period must not blank the page.
function unreadableDay(days:readonly string[]){
  return days.find(day=>Number.isNaN(Date.parse(day+'T00:00:00Z')));
}

export function analysisPeriodLabel(from:string,to:string,locale:Locale='en') {
  const start=new Date(from+'T00:00:00Z'), end=new Date(to+'T00:00:00Z');
  const odd=unreadableDay([from,to]);
  if(odd!==undefined)return odd;
  const {sameMonth,fullMonth}=periodMonths(start,end);
  if (locale === 'en' && sameMonth) return englishMonthLabel(start,end,fullMonth);
  const formatter = new Intl.DateTimeFormat(locale === 'en' ? 'en-CA' : locale, {
    year:'numeric', month:'short', day:fullMonth ? undefined : 'numeric', timeZone:'UTC',
  });
  if (fullMonth || from === to) return formatter.format(start);
  return dateRangeLabel(formatter,start,end,locale);
}

function changeText(row:Change,money:(amount:number)=>string,locale:Locale) {
  const rising=row.deltaMinor>0;
  const t=translatorFor('web',locale);
  const amount=money(Math.abs(row.deltaMinor));
  const percent=row.previousMinor>0 ? Math.round(Math.abs(row.deltaMinor)/row.previousMinor*100) : 0;
  return {
    category:row.category,
    amounts:t('{current} vs {previous}', {current:money(row.currentMinor),previous:money(row.previousMinor)}),
    change:t(rising?'Up {amount}':'Down {amount}', {amount:percent>0
      ? new Intl.NumberFormat(locale,{style:'percent'}).format(percent/100) : amount}),
    difference:percent>0 ? t(rising?'{amount} more':'{amount} less',{amount}) : null,
    rising,
  };
}

export function spendingComparisonText(comparison: SpendingComparison,locale:Locale='en') {
  return comparison.currencies.map(({currency,currentMinor,previousMinor,changes})=>{
    const money=(amount:number)=>formatMoney(amount,currency,{currencyDisplay:'narrowSymbol'},locale==='en'?undefined:locale);
    return {
      currency,
      current:money(currentMinor),
      previous:previousMinor===null ? null : money(previousMinor),
      changes:changes.map(change=>changeText(change,money,locale)),
    };
  });
}
