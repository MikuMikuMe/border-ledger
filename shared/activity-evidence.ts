import type {EvidenceScope,HomeNavigation} from './pulse-navigation';
import type {ReportEvidenceRow} from './report-evidence';
import type {ChartSeries} from './spending-series';

export type ActivityRows=Map<string,ReportEvidenceRow>|null|'loading'|'failed'|undefined;

export function authorizedSelection(identity:HomeNavigation['identity'],scope?:EvidenceScope){
  const selection=scope?.selection;
  if(!selection)return undefined;
  if(!identity||identity.userId!==selection.ownerId||identity.ledgerId!==selection.ledgerId)return null;
  return selection;
}

export function activityRows(chart:ChartSeries|null,{day,throughDay=day}:EvidenceScope={}){
  if(!chart)return null;
  if(!day&&throughDay)return null;
  const rows=new Map<string,ReportEvidenceRow>();
  for(const lane of chart.lanes){
    const point=day?lane.range(day,throughDay!):lane;
    if(!point)return null;
    for(const row of point.rows)rows.set(row.id,row);
  }
  return rows;
}

type Match={id:string;accountId:string|null;date:string;currency:string;merchant:string|null;category:string|null;
  amountMinor:string|number|null|undefined;editRevision?:number|null;annotationRevision?:number;kind:string;status:string};
export function matchesPayment(row:Match,rows:ActivityRows){
  if(rows===undefined)return true;
  if(!(rows instanceof Map))return false;
  const item=rows.get(row.id);
  if(!item)return false;
  // Not the shop name: the report shows the group a person saved, Activity the name on the payment. An edit changes the revision.
  const keys=['accountId','date','currency','category','kind','status','annotationRevision'] as const;
  return keys.every(key=>row[key]===item[key])&&row.editRevision===item.revision&&String(row.amountMinor)===String(item.sourceMinorUnits);
}
