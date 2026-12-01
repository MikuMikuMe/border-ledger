import {formatMoney} from '../src/domain/format';

type Change = { category: string; currentMinor: number; previousMinor: number; deltaMinor: number };
export type SpendingComparison = {
  from: string;
  to: string;
  currencies: { currency: string; currentMinor: number; previousMinor: number | null; changes: Change[] }[];
};

const monthFormat = new Intl.DateTimeFormat('en-CA',{month:'short',timeZone:'UTC'});

export function analysisPeriodLabel(from:string,to:string) {
  const start=new Date(from+'T00:00:00Z'), end=new Date(to+'T00:00:00Z');
  const month=monthFormat.format(start), year=start.getUTCFullYear();
  const startDay=start.getUTCDate(), endDay=end.getUTCDate();
  end.setUTCDate(endDay+1);
  if(startDay===1 && end.getUTCDate()===1) return month+' '+year;
  const days=startDay===endDay ? String(startDay) : startDay+'–'+endDay;
  return month+' '+days+', '+year;
}

function changeText(row:Change,money:(amount:number)=>string) {
  const rising=row.deltaMinor>0;
  const direction=rising?'Up':'Down';
  const amount=money(Math.abs(row.deltaMinor));
  const percent=row.previousMinor>0 ? Math.round(Math.abs(row.deltaMinor)/row.previousMinor*100) : 0;
  return {
    category:row.category,
    amounts:money(row.currentMinor)+' vs '+money(row.previousMinor),
    change:percent>0 ? direction+' '+percent.toLocaleString('en-CA')+'%' : direction+' '+amount,
    difference:percent>0 ? amount+(rising?' more':' less') : null,
    rising,
  };
}

export function spendingComparisonText(comparison: SpendingComparison) {
  return comparison.currencies.map(({currency,currentMinor,previousMinor,changes})=>{
    const money=(amount:number)=>formatMoney(amount,currency,{currencyDisplay:'narrowSymbol'});
    return {
      currency,
      current:money(currentMinor),
      previous:previousMinor===null ? null : money(previousMinor),
      changes:changes.map(change=>changeText(change,money)),
    };
  });
}
