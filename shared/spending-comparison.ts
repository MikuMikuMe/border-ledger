import {formatMoney} from '../src/domain/format';

type Change = { category: string; currentMinor: number; previousMinor: number; deltaMinor: number };
export type SpendingComparison = {
  from: string;
  to: string;
  currencies: { currency: string; currentMinor: number; previousMinor: number | null; changes: Change[] }[];
};

export function spendingComparisonText(comparison: SpendingComparison) {
  return comparison.currencies.map(({currency,currentMinor,previousMinor,changes})=>{
    const money=(amount:number)=>formatMoney(amount,currency,{currencyDisplay:'code'});
    return {
      currency,
      total:previousMinor===null
        ? money(currentMinor)+' · No prior spending recorded'
        : money(currentMinor)+' vs '+money(previousMinor),
      changes:changes.map(change=>{
        const difference=change.deltaMinor;
        const percent=change.previousMinor>0 ? Math.round(Math.abs(difference)/change.previousMinor*100) : null;
        const direction=difference>0?'Up':'Down';
        return {
          category:change.category,
          amounts:money(change.currentMinor)+' vs '+money(change.previousMinor),
          change:direction+' '+money(Math.abs(difference))+(percent===null?'':' ('+percent+'%)'),
        };
      }),
    };
  });
}
