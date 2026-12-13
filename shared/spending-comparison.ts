import {translatorFor, type Locale} from './i18n';
import {formatMoney} from '../src/domain/format';

type Change = { category: string; currentMinor: number; previousMinor: number; deltaMinor: number };
export type SpendingComparison = {
  from: string;
  to: string;
  currencies: { currency: string; currentMinor: number; previousMinor: number | null; changes: Change[] }[];
};

const monthFormat = new Intl.DateTimeFormat('en-CA',{month:'short',timeZone:'UTC'});

export function analysisPeriodLabel(from:string,to:string,locale:Locale='en') {
  const start=new Date(from+'T00:00:00Z'), end=new Date(to+'T00:00:00Z');
  const sameMonth = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
  if (locale !== 'en' || !sameMonth) {
    const fullMonth = sameMonth && start.getUTCDate() === 1 && new Date(end.getTime() + 86400000).getUTCDate() === 1;
    const formatter = new Intl.DateTimeFormat(locale === 'en' ? 'en-CA' : locale, {
      year:'numeric', month:'short', day:fullMonth ? undefined : 'numeric', timeZone:'UTC',
    });
    if (fullMonth || from === to) return formatter.format(start);
    if ('formatRange' in formatter && typeof formatter.formatRange === 'function') return formatter.formatRange(start, end);
    return formatter.format(start) + ' – ' + formatter.format(end);
  }
  const month=monthFormat.format(start), year=start.getUTCFullYear();
  const startDay=start.getUTCDate(), endDay=end.getUTCDate();
  end.setUTCDate(endDay+1);
  if(startDay===1 && end.getUTCDate()===1) return month+' '+year;
  const days=startDay===endDay ? String(startDay) : startDay+'–'+endDay;
  return month+' '+days+', '+year;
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
    const money=(amount:number)=>formatMoney(amount,currency,{currencyDisplay:'narrowSymbol'},undefined,locale==='en'?undefined:locale);
    return {
      currency,
      current:money(currentMinor),
      previous:previousMinor===null ? null : money(previousMinor),
      changes:changes.map(change=>changeText(change,money,locale)),
    };
  });
}
