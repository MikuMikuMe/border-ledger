import React from 'react';
import {accountTime} from '../../../../shared/i18n/pulse-accounts';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {systemMessage} from '../../i18n/system-message';
import {useRouteRefresh} from '../../components/ui/RouteRefresh';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {Action,Choices,Copy,DetailModal,FilterDisclosure,LedgerRow,MutationStatus,Status} from './FinanceViews';
import type {Stream,RecurringData,MutationState} from './contracts';
import {dayLabel,formatMoney,frequencyLabel,recurringMessage,type LoadState,signedAmount} from './model';

type Theme={dark:boolean};
const recurringClassifications=['unclassified','subscription','bill','other','excluded'];

type RecurringProps=Theme&{onRouteRefresh?():Promise<void>;state:LoadState<RecurringData>;filters:{currency?:string|null;classification?:string|null};currencies:string[];onRetry():void;onFilter(value:{currency?:string|null;classification?:string|null}):void;onOpen(id:string):void;onLoadMore():void;selected?:Stream|null;onClose?():void;onClassify?(classification:string):void;mutation?:MutationState};
type RecurringRowProps=Theme&{onOpen(id:string):void;onActivate(ref:React.RefObject<React.ComponentRef<typeof View>|null>):void};

type Summary=NonNullable<RecurringData['summary']>;

function summaryAmounts(summary:Summary, {t,language}:ReturnType<typeof useMobileLanguage>){
  const observed=new Set(summary.observedMonthlyEstimateCurrencies);
  const missing=new Set(summary.missingMonthlyEstimateCurrencies);
  const estimates=(values:Summary['monthlyByCurrency'])=>values.flatMap(({currency,amountMinor})=>{
    if(missing.has(currency)&&!observed.has(currency))return [currency+' · '+t('estimate unavailable')];
    if(!observed.has(currency)&&BigInt(amountMinor)===0n)return [];
    const label=missing.has(currency)?' · '+t('partial estimate'):'';
    return [signedAmount(amountMinor,currency,language)+label];
  });
  const amounts=(values:Summary['monthlyByCurrency'])=>values.filter(row=>BigInt(row.amountMinor)!==0n)
    .map(row=>signedAmount(row.amountMinor,row.currency,language));
  // A cost is not money coming in, so it carries no plus.
  const costs=(values:Summary['monthlyByCurrency'])=>values.filter(row=>BigInt(row.amountMinor)!==0n)
    .map(row=>formatMoney(row.amountMinor,row.currency,'code',language));
  return {estimates,amounts,costs};
}

function RecurringMoneySummary({dark,summary}:Theme&{summary:Summary}) {
  const language=useMobileLanguage();
  const {t}=language;
  const p=palette(dark);
  if(['waiting','unavailable'].includes(summary.state))return null;
  if(!summary.checkedAt&&summary.state==='error')return null;
  const {estimates,amounts,costs}=summaryAmounts(summary,language);
  const groups=[
    {label:t('Expected monthly'),lines:estimates(summary.monthlyByCurrency)},
    {label:t('Expected yearly'),lines:estimates(summary.yearlyByCurrency)},
    {label:t('Subscriptions'),lines:amounts(summary.subscriptionByCurrency)},
    {label:t('Actual posted cost'),lines:costs(summary.actualCostByCurrency)},
  ];
  return <View>{groups.map(group=><View key={group.label} style={[styles.moneySummaryRow,{borderColor:p.rule}]}>
    <Text accessibilityRole="header" style={[pulseText.body,{color:p.muted}]}>{group.label}</Text>
    {group.lines.length?group.lines.map(line=><Text key={line} style={[pulseText.amount,{color:p.ink}]}>{line}</Text>):
      <Text style={[pulseText.support,{color:p.muted}]}>{t("No non-zero totals.")}</Text>}
  </View>)}</View>;
}

type Language=ReturnType<typeof useMobileLanguage>;
function nextDate({predictedNextDate}:Stream,{t,language}:Language){
  return predictedNextDate?dayLabel(predictedNextDate,language):t('Date unavailable');
}
function expectedAmount(minor:string|null,{currency}:Stream,{t,language}:Language){
  return minor===null?t('Expected amount unavailable'):formatMoney(minor,currency,'code',language);
}

function RecurringRow({dark,stream,support,onOpen,onActivate}:RecurringRowProps&{stream:Stream;support?:string}) {
  const language=useMobileLanguage(),{t}=language;
  const merchant=stream.merchantName??t('Merchant unavailable');
  const value=stream.lastAmountMinor??stream.predictedAmountMinor??stream.averageAmountMinor;
  const amount=value==null?t('Expected amount unavailable'):signedAmount(value,stream.currency,language.language);
  const details=[
    [nextDate(stream,language),frequencyLabel(stream.frequency,t),frequencyLabel(stream.classification,t)].join(' · '),
    support??frequencyLabel(stream.sourceStatus,t),
  ];
  return <LedgerRow dark={dark} label={t('Open recurring: {value1}',{value1:merchant})} title={merchant} amount={amount} details={details} onActivate={onActivate} onPress={()=>onOpen(stream.id)}/>;
}

function NextPayment({dark,item,onOpen,onActivate}:RecurringRowProps&{item:Summary['upcoming'][number]}) {
  const language=useMobileLanguage(),{t}=language;
  const p=palette(dark);
  const trigger=React.useRef<React.ComponentRef<typeof View>>(null);
  const {stream,nextExpectedAmountMinor}=item;
  const name=stream.merchantName??t('Merchant unavailable');
  const date=nextDate(stream,language),amount=expectedAmount(nextExpectedAmountMinor,stream,language);
  return <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={[t('Open recurring: {value1}',{value1:name}),amount,date].join(' · ')}
    android_ripple={{color:p.ripple}} onPress={()=>{onActivate(trigger);onOpen(stream.id);}} style={{gap:8,paddingVertical:12}}>
    <Text style={[pulseText.body,{color:p.muted}]}>{t('Next expected')} · {date}</Text>
    <Text style={[pulseText.section,{color:p.ink}]}>{name}</Text>
    {nextExpectedAmountMinor===null?<Copy dark={dark}>{amount}</Copy>:
      <View style={{flexDirection:'row',alignItems:'baseline',flexWrap:'wrap',columnGap:8}}>
        <Text style={[pulseText.hero,{color:p.ink}]}>{amount.replace(stream.currency,'').trim().replace(/^([-−])\s+/,'$1')}</Text>
        <Text style={[pulseText.section,{color:p.muted}]}>{stream.currency}</Text>
      </View>}
    <Text style={[pulseText.support,{color:p.accent}]}>{t('Payment history')} ›</Text>
  </Pressable>;
}

function ChangedPayments({summary,...props}:RecurringRowProps&{summary:Summary}){
  const {t}=useMobileLanguage();
  if(!summary.latestPaymentChanges.length)return null;
  return <View style={{backgroundColor:palette(props.dark).selection,borderRadius:20,padding:16}}>
    <Copy dark={props.dark} heading>{t('Latest payment changes')}</Copy>
    {summary.latestPaymentChanges.map(stream=><RecurringRow key={stream.id} {...props} stream={stream} support={t('Compare charges')+' ›'}/>)}
  </View>;
}

function RecurringHighlights({summary,...props}:RecurringRowProps&{summary:Summary}) {
  const {t}=useMobileLanguage();
  const [first,...others]=[...summary.upcoming].sort((a,b)=>(a.stream.predictedNextDate??'9999').localeCompare(b.stream.predictedNextDate??'9999'));
  return <>
    {first?<NextPayment {...props} item={first}/>:null}
    <ChangedPayments {...props} summary={summary}/>
    {others.length?<Copy dark={props.dark} heading>{t('Upcoming · next 30 days')}</Copy>:null}
    {others.map(({stream,nextExpectedAmountMinor})=><RecurringRow key={stream.id} {...props} stream={stream}
      support={nextExpectedAmountMinor===null?t('Expected amount unavailable'):t('Expected')}/>)}
  </>;
}

function RecurringFilters({dark,filters,currencies,onFilter}:Pick<RecurringProps,'dark'|'filters'|'currencies'|'onFilter'>) {
  const {t:translateUi}=useMobileLanguage();

  const {currency=null,classification=null}=filters;
  return <FilterDisclosure dark={dark} modal label={translateUi("Recurring filters")} summary={`${currency??translateUi("All currencies")} / ${classification??translateUi("All classifications")}`}>
    <Choices dark={dark} label={translateUi("Recurring currency")} values={currencies} value={currency} onChange={value=>onFilter({...filters,currency:value})}/>
    <Choices dark={dark} label={translateUi("Classification")} values={recurringClassifications} value={classification} onChange={value=>onFilter({...filters,classification:value})}/>
  </FilterDisclosure>;
}

function RecurringSelection({dark,selected,mutation,onClose,onClassify}:Pick<RecurringProps,'dark'|'mutation'|'onClose'|'onClassify'>&{selected:Stream}) {
  const {t:translateUi}=useMobileLanguage();

  const disabled=(mutation?.blocked??true)||mutation?.status==='revision_conflict';
  const close=()=>{if(mutation?.status!=='saving')onClose?.();};
  return <DetailModal dark={dark} title={selected.merchantName??translateUi("Merchant unavailable")} onClose={close} dismissOutside compactClose closeLabel={translateUi("Close recurring selection")}>
    <Copy dark={dark}>{selected.currency} · {frequencyLabel(selected.classification,translateUi)} {translateUi("· Revision")} {selected.revision}</Copy>
    <Copy dark={dark}>{translateUi("Classification")}</Copy>
    <View style={styles.wrap}>
      {recurringClassifications.map(classification=><Action key={classification} dark={dark} label={translateUi("Classify as {value1}", {value1: String(classification)})} selected={selected.classification===classification} disabled={disabled} onPress={()=>onClassify?.(classification)}/>)}
    </View>
    {mutation?<MutationStatus dark={dark} mutation={mutation}/>:null}
  </DetailModal>;
}

function recurringStates({page,summary}:RecurringData) {
  const {state:pageState,items=[]}=page??{};
  const summaryState=summary?.state;
  const pageHasResults=pageState==='ready'&&items.length>0;
  const summaryNeedsNotice=summaryState!=='ready'&&summaryState!==pageState;
  return [pageHasResults?undefined:pageState,summaryNeedsNotice?summaryState:undefined].filter(state=>state!==undefined);
}

function RecurringNotices({dark,data}:Theme&{data:RecurringData}) {
  const {t:translateUi}=useMobileLanguage();

  const sources=[data.page,data.summary].filter(source=>source!=null);
  const warnings=[...new Set(sources.flatMap(source=>source.coverageWarnings??[]))];
  const errors=[...new Set(sources.map(source=>source.lastError).filter(Boolean))];
  return <>
    {recurringStates(data).map(state=><Copy key={state} dark={dark}>{systemMessage(translateUi,recurringMessage(state))}</Copy>)}
    {warnings.map(warning=><Copy key={warning} dark={dark}>{warning}</Copy>)}
    {errors.map(error=><Copy key={error} dark={dark} error>{translateUi("Source error:")} {error}</Copy>)}
  </>;
}

function RecurringPage({page,loading,onLoadMore,...rowProps}:RecurringRowProps&{page:RecurringData['page'];loading:boolean;onLoadMore():void}) {
  const {t:translateUi,language}=useMobileLanguage();

  const {dark}=rowProps;
  const time=(value:string|null|undefined)=>accountTime(value,language)??translateUi('unavailable');
  return <>
    {page.items.map(stream=><RecurringRow key={stream.id} {...rowProps} stream={stream}/>)}
    {page.checkedAt||page.sourceUpdatedAt?<Copy dark={dark}>{translateUi("Checked")} {time(page.checkedAt)} {translateUi("· Source updated")} {time(page.sourceUpdatedAt)}</Copy>:null}
    {page.nextCursor?<Action dark={dark} label={translateUi("Load more Recurring")} disabled={loading} onPress={onLoadMore}/>:null}
  </>;
}

export function RecurringView({dark,onRouteRefresh,state,filters,currencies,onRetry,onFilter,onOpen,onLoadMore,selected,onClose,onClassify,mutation}:RecurringProps) {
  const {t:translateUi}=useMobileLanguage();

  const {data}=state;
  const registered=useRouteRefresh(onRouteRefresh);
  const page=data?.page,summary=data?.summary;
  const {remember:rememberRecurring}=useAccessibilityReturnFocus(Boolean(selected));
  const rowProps={dark,onOpen,onActivate:rememberRecurring};
  return <View style={styles.section}>
    <Status showReadyRefresh={!registered} dark={dark} state={state} onRetry={onRetry} label={translateUi("Recurring")}/>
    {data?<RecurringNotices dark={dark} data={data}/>:null}
    {summary?<RecurringHighlights {...rowProps} summary={summary}/>:null}
    {summary?<RecurringMoneySummary dark={dark} summary={summary}/>:null}
    <Copy dark={dark} heading>{translateUi("Detected payments")}</Copy>
    <RecurringFilters dark={dark} filters={filters} currencies={currencies} onFilter={onFilter}/>
    {page?<RecurringPage {...rowProps} page={page} loading={state.phase==='loading'} onLoadMore={onLoadMore}/>:null}
    {selected?<RecurringSelection dark={dark} selected={selected} mutation={mutation} onClassify={onClassify} onClose={onClose}/>:null}
  </View>;
}

const styles=StyleSheet.create({
  moneySummaryRow:{paddingVertical:16,gap:8,borderBottomWidth:1},
  section:{gap:12,marginTop:16},
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
});
