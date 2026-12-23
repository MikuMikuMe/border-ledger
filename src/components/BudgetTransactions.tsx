import { homeCopy } from '../../shared/i18n/pulse-home';
import { systemMessage } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import type {BudgetActivity} from './BudgetTypes';
import type {PlanView} from '../../shared/budget-pulse';

const activityKey=(category:string,income:boolean)=>(income?'income:':'expense:')+category;
export function categoryActivity(index:Map<string,BudgetActivity[]>,category:string,income:boolean){
  return index.get(activityKey(category,income))??[];
}
export function monthlyActivity(view:PlanView){
  const index=new Map<string,BudgetActivity[]>();
  for(const item of view.activity){
    if(!item.date.startsWith(view.summary.month+'-'))continue;
    const key=activityKey(item.category,item.kind==='income');
    const items=index.get(key)??[];
    items.push(item);
    index.set(key,items);
  }
  return index;
}

function countedDetail({merchant,category,kind}:BudgetActivity,t:ReturnType<typeof useWebLanguage>['t']){
  return [merchant&&category,kind&&systemMessage(t,kind)].filter(Boolean).join(' · ');
}
function CountedTransaction({item,currency}:{item:BudgetActivity;currency:string}) {
  const { t, language } = useWebLanguage();
  const { formatOriginalAmount, unavailable } = useWebFormats();
  const conversion=item.rate
    ? <> {t('· Approx. rate')} {item.rate} · {t('Rate date')} {item.rateDate??t('unavailable')}</>
    : ' · '+homeCopy(language).text('gap');
 return <div className="budget-balance"><div><strong><bdi>{item.merchant||item.category}</bdi> · {item.date}</strong><p>{countedDetail(item,t)}</p><p>{t("Original")} {formatOriginalAmount(item.sourceMinor,item.sourceCurrency)}{item.sourceCurrency!==currency&&conversion}</p></div><strong>{item.activityMinor===null?unavailable:formatOriginalAmount(item.activityMinor,currency)}</strong></div>;
}
export function BudgetTransactions({activity,currency,tracking=false,category=false}:{activity:BudgetActivity[];currency:string;tracking?:boolean;category?:boolean}) {
  const { t } = useWebLanguage();
 return <details className="budget-section"><summary>{t("View counted transactions")}</summary><p>{category?null:tracking?t('Confirmed income, spending, fees and refunds for this month.'):t('Confirmed spending and refunds since the budget started.')} {t('Converted amounts use the transaction’s stored date.')}</p>{activity.length?activity.map(item=><CountedTransaction key={item.id} item={item} currency={currency}/>):<p>{t("No confirmed budget activity in this period.")}</p>}</details>;
}
