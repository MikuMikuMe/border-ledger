import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {FlatList,TextInput,Text,View} from 'react-native';
import {DetailModal} from '../../components/ui/DetailModal';
import {palette} from '../../components/ui/palette';
import {useContext} from 'react';
import {CategoryServicesContext,parseCategorySnapshot,type CategoryServices,type Category} from './categoryServices';
import type {Report,Transaction} from './contracts';
import {errorState,formatMoney,mergeRows,shortDate} from './model';
import {reportConversionState} from '../../../../src/domain/reporting';
import {ReportActivityRow} from './DayActivity';
import {Action,Card,Copy} from './FinanceViews';
import {CategoryTile} from './CategoryIcon';
import {organizerCopy} from '../../../../shared/category-organizer';
import {pulseText} from '../../components/ui/typography';
import {categoryRows} from '../../../../src/domain/category-tree';
import {useAccessibilityReturnFocus,type FocusTarget} from './accessibilityFocus';
type Props={onRemember?(ref:FocusTarget):void;onLocked?():void;dark:boolean;from:string;to:string;timeZone:string;includeProvisional:boolean;currency:string|null;reportingCurrency:string|null;onOpen?(item:Transaction):void;refreshVersion?:number};
function sum(confirmed:string,provisional:string,include:boolean){return (BigInt(confirmed)+(include?BigInt(provisional):0n)).toString();}
type TotalsProps={dark:boolean;report:Report;includeProvisional:boolean};
function ConvertedTotal({dark,report,includeProvisional}:TotalsProps) {
 const {t,language}=useMobileLanguage();
 const {convertedTotals:converted,reportingCurrency,currencyTotals}=report;
 const state=reportConversionState(report,includeProvisional);
 if(state==='unavailable')return <Copy dark={dark}>{t("Converted total unavailable.")}</Copy>;
 const sameCurrency=currencyTotals.length===1&&currencyTotals[0].currency===reportingCurrency;
 if(!converted||!reportingCurrency)return null;
 if(sameCurrency)return null;
 const label=state==='partial'?t('Partial conversion'):t('Converted');
 return <Copy dark={dark}>{label}: {formatMoney(sum(converted.confirmedMinorUnits,converted.provisionalMinorUnits,includeProvisional),reportingCurrency,'code',language)}</Copy>;
}
function CategoryTotals({dark,report,includeProvisional}:TotalsProps) {
  const {t:translateUi,language:locale}=useMobileLanguage();

 const missing=report.fx.unavailableSourceCurrencies;
 return <View accessibilityLiveRegion="polite">
  {report.currencyTotals.length?report.currencyTotals.map(total=><Text key={total.currency} style={{...pulseText.section,textAlign:'right',color:palette(dark).ink}}>{formatMoney(sum(total.confirmedMinorUnits,total.provisionalMinorUnits,includeProvisional),total.currency,'code',locale)}</Text>):<Copy dark={dark}>{translateUi("No spending in this period.")}</Copy>}
  <ConvertedTotal dark={dark} report={report} includeProvisional={includeProvisional}/>
  {missing?.length?<Copy dark={dark}>{translateUi("Excluded entries without rates in")} {missing.join(', ')}.</Copy>:null}

 </View>;
}
function DailyTotals({dark,report,includeProvisional}:{dark:boolean;report:Report;includeProvisional:boolean}){
 const [open,setOpen]=useState(false);
 const {language}=useMobileLanguage(),colors=palette(dark);
 if(!report.dailyTotals?.length)return null;
 return <View>
  <Action dark={dark} variant="disclosure" label={organizerCopy(language)('daily')} expanded={open} onPress={()=>setOpen(!open)}/>
  {open&&report.dailyTotals.map(day=><View key={day.date+day.currency} style={{flexDirection:'row',flexWrap:'wrap',gap:8,paddingVertical:8}}>
   <Text style={{...pulseText.body,color:colors.muted}}>{shortDate(day.date,language)}</Text>
   <Text style={{...pulseText.amount,color:colors.ink,marginLeft:'auto'}}>{formatMoney(sum(day.confirmedMinorUnits,day.provisionalMinorUnits,includeProvisional),day.currency,'code',language)}</Text>
  </View>)}
 </View>;
}
function CategoryReport({category,report,dark,includeProvisional}:{category:string;report:Report|null;dark:boolean;includeProvisional:boolean}) {
 if(!category||!report)return null;
 return <><CategoryTotals dark={dark} report={report} includeProvisional={includeProvisional}/><DailyTotals dark={dark} report={report} includeProvisional={includeProvisional}/></>;
}
function CategoryActivity({timeZone,dark,items,cursor,busy,load,onOpen,onRemember,includeProvisional}:{timeZone:string;includeProvisional:boolean;onRemember?(ref:FocusTarget):void;dark:boolean;items:Transaction[];cursor:string|null;busy:boolean;load(next:string|null):Promise<void>;onOpen?(item:Transaction):void}) {
 const {t}=useMobileLanguage();
 return <View>{items.map(item=><ReportActivityRow key={item.id} dateZone={timeZone} item={item} dark={dark} includeProvisional={includeProvisional} onRemember={onRemember} onOpen={record=>onOpen?.(record)}/>)}{cursor?<Action dark={dark} label={t('Load more category activity')} disabled={busy} onPress={()=>{void load(cursor);}}/>:null}</View>;
}
function categoryOptions(categories:Category[],archived:string){
 const active=categoryRows(categories).map(row=>({category:row.category,name:row.category.name,label:row.path.join(' › ')}));
 return [...active,...categories.filter(item=>item.archived).map(item=>({category:item,name:item.name,label:item.name+' · '+archived}))];
}
type CategoryOption=ReturnType<typeof categoryOptions>[number];
function SpendingCategoryOptions({dark,options,value,choose,close}:{dark:boolean;value:string;options:CategoryOption[];choose(name:string):void;close():void}) {
 const {t}=useMobileLanguage(),p=palette(dark),[search,setSearch]=useState('');
 const visible=options.filter(item=>item.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
 return <DetailModal dark={dark} title={t('Spending categories')} fullScreen compactClose onClose={close} childStep={<View style={{flex:1,gap:8}}>
  <TextInput autoFocus accessibilityLabel={t('Search spending categories')} placeholderTextColor={p.muted} placeholder={t('Search categories')} value={search} onChangeText={setSearch} style={{minHeight:48,paddingHorizontal:12,color:p.text,borderColor:p.inputBorder,borderWidth:1,borderRadius:8}}/>
  <FlatList data={visible} keyboardShouldPersistTaps="handled" keyExtractor={item=>item.name} contentContainerStyle={{paddingBottom:32}} ListEmptyComponent={<View accessibilityLiveRegion="polite"><Copy dark={dark}>{t('No matching categories.')}</Copy></View>} renderItem={({item})=><View style={{flexDirection:'row',gap:12,alignItems:'center'}}><CategoryTile dark={dark} category={item.category} parent={options.find(row=>row.name===item.category.parent)?.category}/><View style={{flex:1}}><Action variant="row" radio selected={item.name===value} dark={dark} label={item.name} text={item.label} onPress={()=>choose(item.name)}/></View></View>}/>
 </View>}>{null}</DetailModal>;
}
function CategoryField({dark,categories,category,setCategory}:{dark:boolean;categories:Category[];category:string;setCategory(value:string):void}){
 const {t,language}=useMobileLanguage(),[open,setOpen]=useState(false);
 const options=React.useMemo(()=>categoryOptions(categories,organizerCopy(language)('archived')),[categories,language]);
 const selected=options.find(item=>item.name===category);
 const {remember}=useAccessibilityReturnFocus(open);
 return <>
  <View style={{flexDirection:'row',alignItems:'center',gap:12}}>{selected&&<CategoryTile dark={dark} category={selected.category} parent={categories.find(item=>item.name===selected.category.parent)}/>}<View style={{flex:1}}><Action variant="disclosure" dark={dark} label={t('Choose spending category')} value={category||t('No category selected')} expanded={open} text={selected?.label||category||t('Choose a category')} onActivate={remember} onPress={()=>setOpen(!open)}/></View></View>
  {open?<SpendingCategoryOptions dark={dark} value={category} options={options} choose={name=>{setCategory(name);setOpen(false);}} close={()=>setOpen(false)}/>:null}
 </>;
}
function useCategories(service:CategoryServices,refresh:number,refreshVersion:number|undefined,setError:(value:string)=>void) {
  const {t:translateUi}=useMobileLanguage();

 const [categories,setCategories]=useState<Category[]>([]);
 useEffect(()=>{let active=true;void (async()=>{try{const value=parseCategorySnapshot(await service.readCategories());if(active)setCategories(value.categories);}catch{if(active)setError(translateUi("Could not load categories."));}})();return()=>{active=false;};},[service,refresh,refreshVersion,setError]);
 return categories;
}
function reportCategoryFailure(error:unknown,message:string,setError:(message:string)=>void,onLocked?:()=>void){
 if(errorState(error).phase==='locked')onLocked?.();
 setError(message);
}
export function CategorySpending({dark,from,to,timeZone,includeProvisional,currency,reportingCurrency,onOpen,refreshVersion,onLocked,onRemember}:Props) {
  const {t:translateUi}=useMobileLanguage();

 const service=useContext(CategoryServicesContext);
 const [category,setCategory]=useState(''),[report,setReport]=useState<Report|null>(null),[items,setItems]=useState<Transaction[]>([]),[cursor,setCursor]=useState<string|null>(null),[opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[refresh,setRefresh]=useState(0),[error,setError]=useState('');
 const categories=useCategories(service,refresh,refreshVersion,setError);
 const generation=useRef(0);
 const fail=(err:unknown,message:string)=>reportCategoryFailure(err,message,setError,onLocked);
 const scope=JSON.stringify([category,from,to,timeZone,includeProvisional,currency,reportingCurrency]);
 const previousScope=useRef<string|null>(null);
 useLayoutEffect(()=>{
  const current=++generation.current;
  if(previousScope.current!==scope){
   setItems([]);setOpened(false);setCursor(null);setReport(null);
   previousScope.current=scope;
  }
  setBusy(false);setLoading(Boolean(category));setError('');
  if(!category)return;
  void load(null);
  void service.readReport({startDate:from,endDate:to,timeZone,includeProvisional,currency,reportingCurrency,category}).then(value=>{if(current===generation.current){setReport(value);setLoading(false);}}).catch(err=>{if(current===generation.current){setLoading(false);fail(err,translateUi("Could not load category spending."));}});
  return()=>{generation.current++;};
 },[scope,category,from,to,timeZone,includeProvisional,currency,reportingCurrency,service,refresh,refreshVersion]);
 const load=async(next:string|null)=>{const current=generation.current;setBusy(true);setError('');try{const page=await service.readTransactions({cursor:next,limit:50,query:null,currency,status:null,source:null,category,from,to});if(current!==generation.current)return;setItems(previous=>next?mergeRows(previous,page.items):page.items);setCursor(page.nextCursor);setOpened(true);}catch(err){if(current===generation.current)fail(err,translateUi("Could not load category activity."));}finally{if(current===generation.current)setBusy(false);}};
 return <Card dark={dark}><Copy dark={dark} heading>{translateUi("Spending by category")}</Copy><CategoryField dark={dark} categories={categories} category={category} setCategory={setCategory}/>{loading?<View accessibilityLiveRegion="polite"><Copy dark={dark}>{translateUi("Loading category spending…")}</Copy></View>:null}<CategoryReport category={category} dark={dark} report={report} includeProvisional={includeProvisional}/>{opened?<CategoryActivity timeZone={timeZone} includeProvisional={includeProvisional} onRemember={onRemember} dark={dark} items={items} cursor={cursor} busy={busy} load={load} onOpen={onOpen}/>:null}{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy><Action dark={dark} label={translateUi("Retry category spending")} onPress={()=>setRefresh(current=>current+1)}/></View>:null}</Card>;
}
