import type {ChartLane} from './model';
import type {Spec as Ledger} from '../../native/specs/NativeLedger';
import type {Grouping} from '../../../../shared/spending-periods';
import {readSelectedChart} from '../../../../shared/spending-series';
import {isRecord, type ChartSelection} from '../../../../shared/chart-evidence';
export {spendingGrouping, previousChartPeriod} from '../../../../shared/spending-periods';
export {compareCharts} from '../../../../shared/chart-comparison';

type EvidenceLedger = Pick<Ledger, 'readReportEvidence'>;

export function readMobileChart(ledger:EvidenceLedger, selection:ChartSelection) {
  return readSelectedChart(selection, pinned => mobileEvidence(ledger, pinned));
}

async function mobileEvidence(ledger:EvidenceLedger, selection:ChartSelection) {
  const {from:startDate, to:endDate, timeZone, reportingCurrency, filters, lens} = selection;
  const json = await ledger.readReportEvidence({
    startDate, endDate, timeZone, reportingCurrency, currency:filters.currency, category:filters.category,
    includeProvisional:lens === 'with_provisional',
  });
  try {
    const payload:unknown = JSON.parse(json);
    return isRecord(payload) ? payload.report : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export type SpendingGroup={date:string;end:string;amount:string|null};
export function spendingGroups(grouping:Grouping,lane:ChartLane,missingRates:ReadonlySet<string>) {
  const totals=new Map<number,bigint>(),gaps=new Set<number>();
  for(const point of lane.points){
    if(point.amount===null)continue;
    const index=grouping.index(point.date);
    totals.set(index,(totals.get(index)??0n)+BigInt(point.amount));
  }
  for(const date of missingRates)gaps.add(grouping.index(date));
  return (index:number):SpendingGroup=>{
    const total=totals.get(index);
    return {...grouping.bounds(index),amount:total?.toString()??(gaps.has(index)?null:'0')};
  };
}
