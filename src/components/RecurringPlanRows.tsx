import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';

import type {PlanOccurrence,RecurringPlan} from '../domain/recurring-plans';
const labels: Record<PlanOccurrence['status'], string> = { expected: 'Expected', matched: 'Matched', pending: 'Pending', ambiguous: 'Review matches', potentially_missing: 'Possibly missing', not_assessable: 'Unable to assess' };
function Occurrence({item}:{item:PlanOccurrence}) {
  const { formatMoney } = useWebFormats();
  return <p>{item.date} · {labels[item.status]}{item.status==='ambiguous'?` (${item.candidateCount} candidates)`:''}{item.status==='not_assessable'?' — sync or statement coverage is insufficient.':''}{item.status==='potentially_missing'?' — a provider update may still be pending.':''}{item.candidateDetails?.map(candidate=><span key={candidate.id}> · {candidate.date}: {candidate.merchant}, {formatMoney(candidate.amountMinor,candidate.currency)} ({candidate.status})</span>)}{item.candidateCount>2?' · Showing two; search Activity for the payee to review the rest.':''}</p>;
}
export function RecurringPlanRows({plans,occurrences,today,busy,onEdit,onToggle}:{plans:RecurringPlan[];occurrences:PlanOccurrence[];today:string;busy:boolean;onEdit(plan:RecurringPlan):void;onToggle(plan:RecurringPlan):void}) {
  const { formatDate, formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  if(!plans.length)return <p>{t("No plans yet. Add a bill or income to see its expected dates.")}</p>;
  return <div className="recurring-stream-list">{plans.map(plan=>{
    const scheduled=occurrences.filter(item=>item.planId===plan.id);
    const next=scheduled.filter(item=>item.date>=today && item.status!=='matched').sort((left,right)=>left.date.localeCompare(right.date))[0];
    return <div key={plan.id} className="recurring-plan-row">
      <div className="recurring-plan-overview">
        <div className="recurring-plan-date">{next && plan.enabled ? <><time dateTime={next.date}>{formatDate(next.date)}</time><small>{labels[next.status]}</small></> : <span>{plan.enabled?'No upcoming date':t("Paused")}</span>}</div>
        <div><strong>{plan.merchant}</strong><small>{plan.frequency} · {plan.direction}</small></div>
        <b className="recurring-plan-amount">{formatMoney(plan.amountMinor,plan.currency,{style:'decimal'})} {plan.currency}</b>
      </div>
      <div className="recurring-plan-actions"><button type="button" className="quiet-button" onClick={()=>onEdit(plan)}>{t("Edit")}</button><button type="button" className="quiet-button" disabled={busy} onClick={()=>onToggle(plan)}>{plan.enabled?t("Pause"):t("Resume")}</button></div>
      {scheduled.length>0 && <details className="recurring-occurrences"><summary>{t("Occurrences and matching")}</summary>{scheduled.map(item=><Occurrence key={item.date} item={item}/>)}</details>}
    </div>;
  })}</div>;
}
