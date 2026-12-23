import { nextOutstanding } from '../domain/recurring-evidence';
import { systemMessage } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';

import type {PlanOccurrence,RecurringPlan} from '../domain/recurring-plans';
const labels = { expected: 'Expected', matched: 'Matched', pending: 'Pending', ambiguous: 'Review matches', potentially_missing: 'Possibly missing', not_assessable: 'Unable to assess' } as const;
function Occurrence({item}:{item:PlanOccurrence}) {
  const { formatOriginalAmount, formatDate, locale } = useWebFormats();
  const { t, language } = useWebLanguage();
  const date = (value: string) => language === 'en' ? value : formatDate(value, { year: 'numeric' });
  return <p>
    {date(item.date)} · {t(labels[item.status])}
    {item.status === 'matched' && <> · {t('Forecast replaced by the posted payment')}</>}
    {item.status === 'ambiguous' && <> {t('({count} candidates)', { count: item.candidateCount.toLocaleString(locale) })}</>}
    {item.status === 'not_assessable' && <> {t('— sync or statement coverage is insufficient.')}</>}
    {item.status === 'potentially_missing' && <> {t('— a provider update may still be pending.')}</>}
    {item.candidateDetails?.map(candidate => <span key={candidate.id}> · {date(candidate.date)}: {candidate.merchant}, {formatOriginalAmount(candidate.amountMinor, candidate.currency)} ({systemMessage(t, candidate.status)})</span>)}
    {item.candidateCount > 2 && <> {t('· Showing two; search Activity for the payee to review the rest.')}</>}
  </p>;
}
export function RecurringPlanRows({plans,occurrences,today,busy,onEdit,onToggle}:{plans:RecurringPlan[];occurrences:PlanOccurrence[];today:string;busy:boolean;onEdit(plan:RecurringPlan):void;onToggle(plan:RecurringPlan):void}) {
  const { formatDate, formatMoney } = useWebFormats();
  const { t } = useWebLanguage();
  if(!plans.length)return <p>{t("No plans yet. Add a bill or income to see its expected dates.")}</p>;
  return <div className="recurring-stream-list">{plans.map(plan=>{
    const scheduled=occurrences.filter(item=>item.planId===plan.id);
    const next=nextOutstanding(scheduled,today);
    return <div key={plan.id} className="recurring-plan-row">
      <div className="recurring-plan-overview">
        <div className="recurring-plan-date">{next && plan.enabled ? <><time dateTime={next.date}>{formatDate(next.date)}</time><small>{t(labels[next.status])}</small></> : <span>{plan.enabled?t('No upcoming date'):t("Paused")}</span>}</div>
        <div><strong>{plan.merchant}</strong><small>{t(plan.frequency)} · {t(plan.direction)}</small></div>
        <b className="recurring-plan-amount">{formatMoney(plan.amountMinor,plan.currency,{style:'decimal'})} {plan.currency}</b>
      </div>
      <div className="recurring-plan-actions"><button type="button" className="quiet-button" disabled={busy} onClick={()=>onEdit(plan)}>{t("Edit")}</button><button type="button" className="quiet-button" disabled={busy} onClick={()=>onToggle(plan)}>{plan.enabled?t("Pause"):t("Resume")}</button></div>
      {scheduled.length>0 && <details className="recurring-occurrences"><summary>{t("Occurrences and matching")}</summary>{scheduled.map(item=><Occurrence key={item.date} item={item}/>)}</details>}
    </div>;
  })}</div>;
}
