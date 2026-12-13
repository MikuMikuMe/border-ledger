import type {Locale} from '../../../../shared/i18n/locales';
import {validDateRange} from '../../../../src/domain/reporting';
import type {Report} from './contracts';
import {periodDate,shortDate} from './model';

const dateBases = new Map([
  ['accounting_date','Accounting date'],
  ['purchase_date','Purchase date'],
  ['posted_date','Posted date'],
]);
const sourceNames = new Map([
  ['alert','Bank alert'],
  ['lunchflow','Lunch Flow'],
  ['manual','Manual entry'],
  ['plaid','Plaid'],
  ['statement','Bank statement'],
]);
const providerNames = new Map([['frankfurter','Frankfurter']]);

function readableName(value:string,names:ReadonlyMap<string,string>,fallback:string) {
  const label = value.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  return names.get(value.trim().toLowerCase()) ?? (label ? label[0].toUpperCase() + label.slice(1) : fallback);
}

export const dateBasisLabel = (value: Report['timeBasis']) => readableName(value,dateBases,'Unknown date basis');
export const reportSourceLabel = (value: Report['sourceCoverage'][number]['source']) => readableName(value,sourceNames,'Unknown source');
export const reportRateProvider = (value: Report['fx']['provider']) => readableName(value,providerNames,'');

export function reportPeriodLabel({from,to}:Pick<Report,'from'|'to'>, locale?: Locale) {
  if (from && !validDateRange(from,from)) return 'Unavailable';
  if (to && !validDateRange(to,to)) return 'Unavailable';
  return periodDate(from,to, locale);
}

function dateOnlyLabel(value: Report['fx']['earliest'], locale?: Locale) {
  return value && validDateRange(value,value) ? shortDate(value, locale) : null;
}

export function reportRateDateEvidence({earliest,latest}:Report['fx'], locale?: Locale) {
  const first = dateOnlyLabel(earliest, locale);
  const last = dateOnlyLabel(latest, locale);
  if (first && last) return first === last
    ? {label:'Effective rate date',value:first}
    : {label:'Effective rate dates',value:`${first} – ${last}`};
  if (first) return {label:'Earliest known rate date',value:first};
  if (last) return {label:'Latest known rate date',value:last};
  return null;
}

function timestampFormat(timeZone:NonNullable<Report['timeZone']>, locale?: Locale) {
  return new Intl.DateTimeFormat(locale,{
    year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short',timeZone,
  });
}

export function reportTimestamp(value:Report['asOf'],timeZone:Report['timeZone'], locale?: Locale) {
  if (!value) return 'Unavailable';
  const dateOnly = dateOnlyLabel(value, locale);
  if (dateOnly) return dateOnly;
  const datePart = value.slice(0,10);
  if (!validDateRange(datePart,datePart) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)) return 'Unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  try {
    return timestampFormat(timeZone ?? 'UTC', locale).format(date);
  } catch {
    return timestampFormat('UTC', locale).format(date);
  }
}
