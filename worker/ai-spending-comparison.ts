import {hasExcludedConversion} from '../shared/analysis-currency';
import type {SpendingComparison} from '../shared/spending-comparison';
import type {readAiLedgerSummary} from './ai-summary';

type Period = Awaited<ReturnType<typeof readAiLedgerSummary>>;
type Totals = Map<string, Map<string, number>>;

function checkedAmount(amount: number) {
  if (!Number.isSafeInteger(amount)) throw new RangeError('Analysis amount exceeds safe range');
  return amount;
}

const spendingKinds = new Set(['expense','fee','refund']);

function amounts(period: Period): Totals {
  const totals: Totals = new Map();
  for (const {kind,currency,category,amountMinor} of period.groups) {
    if (!spendingKinds.has(kind)) continue;
    const categories = totals.get(currency) ?? new Map<string, number>();
    const signed = kind === 'refund' ? -amountMinor : amountMinor;
    categories.set(category, checkedAmount((categories.get(category) ?? 0) + signed));
    totals.set(currency, categories);
  }
  return totals;
}

function total(categories: Map<string, number>) {
  const sum = [...categories.values()].reduce((amount,value)=>amount+BigInt(value),0n);
  return checkedAmount(Number(sum));
}

function categoryChanges(current: Map<string, number>, previous: Map<string, number>) {
  return [...new Set([...current.keys(),...previous.keys()])]
    .map(category=>({category,currentMinor:current.get(category)??0,previousMinor:previous.get(category)??0}))
    .map(row=>({...row,deltaMinor:checkedAmount(row.currentMinor-row.previousMinor)}))
    .filter(row=>row.deltaMinor!==0)
    .sort((a,b)=>Number(b.deltaMinor>0)-Number(a.deltaMinor>0) || Math.abs(b.deltaMinor)-Math.abs(a.deltaMinor))
    .slice(0,3);
}

export function compareSpending(current: Period, previous: Period): SpendingComparison {
  const now = amounts(current), before = amounts(previous);
  const comparable = !hasExcludedConversion([...current.fx,...previous.fx]);
  const currencies = [...new Set([...now.keys(),...before.keys()])].sort().map(currency=>{
    const currentCategories = now.get(currency) ?? new Map<string, number>();
    const previousCategories = before.get(currency);
    return {
      currency,
      currentMinor: total(currentCategories),
      previousMinor: previousCategories ? total(previousCategories) : null,
      changes: previousCategories && comparable ? categoryChanges(currentCategories,previousCategories) : [],
    };
  });
  return {from:previous.from,to:previous.to,currencies};
}
