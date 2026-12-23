import { systemMessage, type MessageKey } from '../../shared/i18n';
import { useWebFormats } from '../i18n/web-formats';
import { useWebLanguage } from '../i18n/web-language';
import {useEffect,useRef,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {LedgerApi} from '../domain/api';

import {reportConversionState, type ReportCurrencyTotal} from '../domain/reporting';
import type {Account,Transaction} from '../domain/types';
import {TransactionDetail} from './TransactionDetail';
import {organizerCopy} from '../../shared/category-organizer';
import {useCategorySnapshot} from './useCategorySnapshot';
import {CategoryTile} from './CategoryIcon';
import type {Category} from '../domain/category-tree';
import './category-organizer.css';
type Total={currency:string;confirmedMinorUnits:number;provisionalMinorUnits:number};
type Report={dailyTotals?:(Total&{date:string})[];currencyTotals:Total[];reportingCurrency:string|null;convertedTotals:Omit<ReportCurrencyTotal,'currency'>|null;fx?:{complete:boolean;unavailableSourceCurrencies:string[]}};
type Item=Omit<Transaction,'fingerprint'|'annotationRevision'|'note'>&{note:string|null;revision:number};
type Page={items:Item[];page:{nextCursor:string|null}};
type Props={api:LedgerApi;accounts?:Pick<Account,'id'|'name'|'currency'>[];from:string;to:string;timeZone:string;includeProvisional:boolean;currency?:string|null;reportingCurrency:string|null;/** Read again when this changes. */refreshVersion?:unknown;onChanged?():Promise<void>};
function DailyTotals({report,includeProvisional}:{report:Report;includeProvisional:boolean}){
 const {formatDate,formatMoney}=useWebFormats();
 const copy=organizerCopy(useWebLanguage().language);
 if(!report.dailyTotals?.length)return null;
 return <details className="category-days"><summary>{copy('daily')}</summary>
  {report.dailyTotals.map(row=><div key={row.date+row.currency} className="category-evidence">
   <time dateTime={row.date}>{formatDate(row.date)}</time>
   <strong>{formatMoney(row.confirmedMinorUnits+(includeProvisional?row.provisionalMinorUnits:0),row.currency,{currencyDisplay:'code'})}</strong>
  </div>)}
 </details>;
}
function totalAmount(row:Pick<Total,'confirmedMinorUnits'|'provisionalMinorUnits'>,includeProvisional:boolean){
 return row.confirmedMinorUnits+(includeProvisional?row.provisionalMinorUnits:0);
}
function CategoryTotalRow({total,includeProvisional}:{total:Total;includeProvisional:boolean}){
 const {formatMoney}=useWebFormats();
 return <p><strong className="category-total">{total.currency}: {formatMoney(totalAmount(total,includeProvisional),total.currency)}</strong></p>;
}
function ConvertedSummary({report,includeProvisional}:{report:Report;includeProvisional:boolean}){
 const {formatMoney}=useWebFormats();
 const {t}=useWebLanguage();
 const {convertedTotals:converted,reportingCurrency}=report;
 const state=reportConversionState(report,includeProvisional);
 if(state==='unavailable')return <p>{t("Converted total unavailable.")}</p>;
 if(!converted||!reportingCurrency)return null;
 const label=state==='partial'?t('Partial conversion'):t('Converted');
 return <p>{label}: {formatMoney(totalAmount(converted,includeProvisional),reportingCurrency,{currencyDisplay:'code'})}</p>;
}
function CategoryTotals({report,includeProvisional}:{report:Report;includeProvisional:boolean}) {
  const { t } = useWebLanguage();
 const missing=report.fx?.unavailableSourceCurrencies;
 return <div aria-live="polite">
  {report.currencyTotals.length?report.currencyTotals.map(total=><CategoryTotalRow key={total.currency} total={total} includeProvisional={includeProvisional}/>):<p>{t("No spending in this period.")}</p>}
  <ConvertedSummary report={report} includeProvisional={includeProvisional}/>
  {missing?.length?<p>{t("Excluded entries without rates in")} {missing.join(', ')}.</p>:null}
 </div>;
}
function activitySigned(kind:Transaction['kind'],amountMinor:number){
 return (kind==='income'||kind==='refund'?1:-1)*Math.abs(amountMinor);
}
function CategoryActivityRow({item,category,parent,setSelected}:{item:Item;category?:Category;parent?:Category;setSelected(value:Transaction):void}){
 const {formatDate,formatMoney,formatOriginalAmount}=useWebFormats();
 const {t}=useWebLanguage();
 const status=item.status!=='confirmed'?' · '+systemMessage(t,item.status):'';
 return <li className="category-evidence">{category&&<CategoryTile category={category} parent={parent}/>}<div><button type="button" className="text-button" onClick={()=>setSelected({...item,note:item.note??undefined,fingerprint:'',annotationRevision:item.revision})}>{item.merchant}</button><p>{formatDate(item.date)} · {systemMessage(t,item.kind)}{status}</p></div><strong>{item.kind==='transfer'?'↔ '+formatMoney(Math.abs(item.amountMinor),item.currency,{signDisplay:'never',currencyDisplay:'code'}):formatOriginalAmount(activitySigned(item.kind,item.amountMinor),item.currency)}</strong></li>;
}
function CategoryActivity({items,cursor,busy,load,setSelected,category,parent}:{category?:Category;parent?:Category;items:Item[];cursor:string|null;busy:boolean;load(next:string|null):Promise<void>;setSelected(value:Transaction):void}) {
  const { t } = useWebLanguage();
 return <><p>{t("All activity in this category and period, including items excluded from spending.")}</p><ul>{items.map(item=><CategoryActivityRow key={item.id} item={item} category={category} parent={parent} setSelected={setSelected}/>)}</ul>{cursor?<button type="button" className="outline-button" disabled={busy} onClick={()=>{void load(cursor);}}>{t("Load more")}</button>:null}</>;
}
function SpendingPicker({categories,choice,onChange}:{categories:Category[];choice?:Category;onChange(name:string):void}){
 const {t}=useWebLanguage();
 const prompt=t("Choose a category");
 const label=(item:Category)=>item.archived?t('{name} (archived)',{name:item.name}):item.name;
 return <label>{t("Category")}
  <span className="category-choice">
   <span aria-hidden="true">{choice?label(choice):prompt}</span><ChevronDown aria-hidden="true" size={18}/>
   <select value={choice?.name??''} onChange={event=>onChange(event.target.value)}>
    <option value="">{prompt}</option>
    {categories.map(item=><option key={item.name} value={item.name}>{label(item)}</option>)}
   </select>
  </span>
 </label>;
}
function SpendingReport({report,category,includeProvisional,busy,onView}:{report:Report|null;category:string;includeProvisional:boolean;busy:boolean;onView():void}) {
  const { t } = useWebLanguage();
  if(!category||!report)return null;
  return <><CategoryTotals report={report} includeProvisional={includeProvisional}/><DailyTotals report={report} includeProvisional={includeProvisional}/><button type="button" className="outline-button" disabled={busy} onClick={onView}>{t("View activity")}</button></>;
}
function SpendingError({errorKey,onRetry}:{errorKey:Exclude<MessageKey, `${string}{${string}`>|null;onRetry():void}) {
  const { t } = useWebLanguage();
  if(!errorKey)return null;
  return <div role="alert"><p>{t(errorKey)}</p><button type="button" className="outline-button" onClick={onRetry}>{t("Retry")}</button></div>;
}
export function CategorySpending({api,accounts=[],from,to,timeZone,includeProvisional,currency,reportingCurrency,refreshVersion,onChanged=async()=>{}}:Props) {
  const { t } = useWebLanguage(),{formatDate}=useWebFormats();
 const source=useCategorySnapshot(api);
 const categories=source.snapshot?.categories??[];
 const [category,setCategory]=useState(''),[report,setReport]=useState<Report|null>(null),[items,setItems]=useState<Item[]>([]),[cursor,setCursor]=useState<string|null>(null),[opened,setOpened]=useState(false),[selected,setSelected]=useState<Transaction|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[refresh,setRefresh]=useState(0),[errorKey,setErrorKey]=useState<Exclude<MessageKey, `${string}{${string}`>|null>(null);
 const generation=useRef(0);
 const shown=useRef(refreshVersion);
 // A payment added elsewhere can bring a new category.
 useEffect(()=>{if(shown.current===refreshVersion)return;shown.current=refreshVersion;void source.load(false);},[refreshVersion]);

 useEffect(()=>{const current=++generation.current;setItems([]);setOpened(false);setCursor(null);setReport(null);setBusy(false);setLoading(Boolean(category));setErrorKey(null);if(!category)return;
  const params=new URLSearchParams({from,to,timeZone,category,includeProvisional:String(includeProvisional)});if(currency)params.set('currency',currency);if(reportingCurrency)params.set('reportingCurrency',reportingCurrency);
  void api<Report>(`/api/reports/summary?${params}`).then(value=>{if(current===generation.current){setReport(value);setLoading(false);}}).catch(()=>{if(current===generation.current){setLoading(false);setErrorKey('Could not load category spending.');}});
  return()=>{generation.current++;};
 },[api,category,from,to,timeZone,includeProvisional,currency,reportingCurrency,refresh,refreshVersion]);
 const load=async(next:string|null)=>{const current=generation.current;setBusy(true);setErrorKey(null);try{const params=new URLSearchParams({category,from,to,limit:'50'});if(currency)params.set('currency',currency);if(next)params.set('cursor',next);const page=await api<Page>(`/api/category-activity?${params}`);if(current!==generation.current)return;setItems(previous=>next?[...previous,...page.items]:page.items);setCursor(page.page.nextCursor);setOpened(true);}catch{if(current===generation.current)setErrorKey('Could not load category activity.');}finally{if(current===generation.current)setBusy(false);}};
 const choice=categories.find(item=>item.name===category);
 const parent=categories.find(item=>item.name===choice?.parent);
 const reload=()=>{void source.load();setRefresh(current=>current+1);};
 return <section className="panel category-spending"><h2>{t("Spending by category")}</h2><p>{t('For {from} to {to}, using your report settings.',{from:formatDate(from,{year:'numeric'}),to:formatDate(to,{year:'numeric'})})}</p><div className="category-field">{choice&&<CategoryTile category={choice} parent={parent}/>}<SpendingPicker categories={categories} choice={choice} onChange={setCategory}/></div>{loading?<p role="status">{t("Loading category spending…")}</p>:null}<SpendingReport report={report} category={category} includeProvisional={includeProvisional} busy={busy} onView={()=>{void load(null);}}/>{opened?<CategoryActivity category={choice} parent={parent} items={items} cursor={cursor} busy={busy} load={load} setSelected={setSelected}/>:null}{selected?<TransactionDetail transaction={selected} account={accounts.find(account=>account.id===selected.accountId)} api={api} onChanged={async()=>{await onChanged();reload();}} onClose={()=>setSelected(null)}/>:null}<SpendingError errorKey={source.error?'Could not load categories.':errorKey} onRetry={reload}/></section>;
}
