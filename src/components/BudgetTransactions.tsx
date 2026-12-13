import { systemMessage } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import type {BudgetActivity} from './BudgetTypes';

function CountedTransaction({item,currency}:{item:BudgetActivity;currency:string}) {
  const { t } = useWebLanguage();
  const { money } = useWebFormats();
 return <div className="budget-balance"><div><strong>{item.category} · {item.date}</strong><p>{item.kind && systemMessage(t,item.kind)}</p><p>{t("Original")} {money(item.sourceMinor,item.sourceCurrency)}{item.sourceCurrency!==currency?<> {t('· Approx. rate')} {item.rate??t('unavailable')} · {t('Rate date')} {item.rateDate??t('unavailable')}</>:''}</p></div><strong>{money(item.activityMinor,currency)}</strong></div>;
}
export function BudgetTransactions({activity,currency,tracking=false}:{activity:BudgetActivity[];currency:string;tracking?:boolean}) {
  const { t } = useWebLanguage();
 return <details className="budget-section"><summary>{t("View counted transactions")}</summary><p>{tracking?t('Confirmed income, spending, fees and refunds for this month.'):t('Confirmed spending and refunds since the budget started.')} {t('Converted amounts use the transaction’s stored date.')}</p>{activity.length?activity.map(item=><CountedTransaction key={item.id} item={item} currency={currency}/>):<p>{t("No confirmed budget activity in this period.")}</p>}</details>;
}
