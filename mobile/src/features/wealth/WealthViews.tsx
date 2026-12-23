import { translatePlural } from '../../../../shared/i18n';
import { portfolioIssues } from '../../../../shared/wealth-import-issues';
import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {useAccessibilityReturnFocus,type FocusTarget} from '../finance/accessibilityFocus';
import { ReducedMotionContext } from '../auth/presentationPolicy';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import type { WealthBankAccount, WealthBankTransaction, WealthCashFlowRow, WealthCsvMapping, WealthEventRow, WealthInvestmentDetail, WealthView, WealthWireSnapshot } from './contracts';
import { parseMoneyMinor } from '../../../../src/domain/currencies';
import type { CanonicalInstrument } from '../../../../src/domain/wealth-types';
import { createSecureIdentifier } from './identity';
import {wealthLabel} from '../../../../shared/i18n/wealth-pulse';
import {pulseText} from '../../components/ui/typography';
import { palette } from '../../components/ui/palette';
import { DateField } from '../../components/ui/DatePicker';
import { amountWithCode, dayLabel, signedAmount, transactionStatusLabel } from '../finance/model';

const money = (value: number | null | undefined, currency: string, locale?: string) =>
  value == null || !Number.isSafeInteger(value) ? 'Unavailable' : amountWithCode(String(value), currency, locale);

const parseMinor = (value: string, currency: string): number | null => {
  const input = value.trim();
  if (!input) return null;
  try { return parseMoneyMinor(input, currency); } catch { return null; }
};
const parseInteger = (value: string): number | null => {
  const input = value.trim();
  if (!input || !/^-?\d+$/.test(input)) return null;
  const parsed = Number(input);
  return Number.isSafeInteger(parsed) ? parsed : null;
};
const isIsoDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const todayIsoDate = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const parseQuantity = (value: string): string | null => {
  const input = value.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/.test(input) || !/[1-9]/.test(input)) return null;
  return input;
};
const titleForAction: Record<string, string> = {
  account: 'Save account', instrument: 'Save instrument', valuation: 'Save dated value', event: 'Save event', correction: 'Save correction', reversal: 'Reverse event',
  'quote-save': 'Save quote key', 'quote-remove': 'Remove quote key', 'quote-refresh': 'Refresh dated prices', 'csv-preview': 'Preview CSV', 'csv-commit': 'Commit CSV', 'csv-export': 'Export CSV',
};
const operationGroups = [
  { label: 'Accounts and holdings', actions: ['account', 'instrument', 'valuation'] },
  { label: 'Transactions', actions: ['event', 'correction', 'reversal'] },
  { label: 'Prices', actions: ['quote-save', 'quote-remove', 'quote-refresh'] },
  { label: 'CSV files', actions: ['csv-preview', 'csv-commit', 'csv-export'] },
];
const eventKinds = ['opening_cash', 'opening_position', 'buy', 'sell', 'dividend', 'withholding', 'fee', 'contribution', 'withdrawal', 'split', 'transfer'];
const instrumentEventKinds = new Set(['opening_position', 'buy', 'sell', 'dividend', 'withholding', 'fee', 'split']);
const bankLinkEventKinds = new Set(['dividend', 'withholding', 'fee', 'contribution', 'withdrawal']);
export const newDraftId = (): string => createSecureIdentifier();

function bankTransactionLabel(transaction: WealthBankTransaction, locale?: string): string {
  const date = dayLabel(transaction.occurredAt, locale);
  const merchant = transaction.merchant?.trim() || transaction.category?.trim() || 'Bank record';
  const account = transaction.accountLabel?.trim() || 'Account unavailable';
  const amount = Number(transaction.signedMinorUnits);
  return `${date} · ${merchant} · ${account} · ${Number.isSafeInteger(amount) ? signedAmount(String(amount), transaction.currency, locale) : 'Unavailable'}`;
}

export function Copy({ dark, children, heading, muted, error, accessibilityLiveRegion }: { dark: boolean; children: React.ReactNode; heading?: boolean; muted?: boolean; error?: boolean; accessibilityLiveRegion?: 'none' | 'polite' | 'assertive' }) {
  const colors = palette(dark);
  return <Text accessibilityRole={heading ? 'header' : undefined} accessibilityLiveRegion={accessibilityLiveRegion} style={[heading ? styles.heading : styles.copy, { color: error ? colors.error : muted ? colors.muted : colors.text }]}>{children}</Text>;
}

function ChoiceIndicator({color,selected}:{color:string;selected:boolean}) {
  return <View accessibilityElementsHidden importantForAccessibility="no" style={{width:20,height:20,borderRadius:10,borderWidth:2,borderColor:color,alignItems:'center',justifyContent:'center'}}>{selected?<View style={{width:10,height:10,borderRadius:5,backgroundColor:color}}/>:null}</View>;
}
function choiceAccessibility(selected:boolean|undefined,disabled:boolean|undefined) {
  return selected===undefined?{accessibilityRole:'button' as const,accessibilityState:{disabled}}:{accessibilityRole:'radio' as const,accessibilityState:{disabled,checked:selected}};
}
export function Action({ dark, label, text, onPress, onActivate, disabled, selected }: { dark: boolean; label: string; text?: string; onPress: () => void; onActivate?: (ref:FocusTarget)=>void; disabled?: boolean; selected?: boolean }) {
  const colors = palette(dark),ref=useRef<React.ComponentRef<typeof View>>(null),choice=selected!==undefined;
  const backgroundColor=selected ? colors.selected : 'transparent';
  return <Pressable ref={ref} {...choiceAccessibility(selected,disabled)} accessibilityLabel={label} accessibilityValue={text?{text}:undefined} disabled={disabled} onPress={()=>{onActivate?.(ref);onPress();}} style={({ pressed }) => [styles.action, { flexDirection:'row',alignItems:'center',gap:10,backgroundColor,opacity:disabled?0.5:pressed?0.68:1 }]}>{choice?<ChoiceIndicator color={colors.accent} selected={selected}/>:null}<Text style={[styles.actionText,{color:colors.accent,flexShrink:1}]}>{text??label}</Text></Pressable>;
}

function Field({ dark, label, value, onChange, placeholder, multiline = false, secure = false, numeric = false }: { dark: boolean; label: string; value: string; onChange: (value: string) => void; placeholder?: string; multiline?: boolean; secure?: boolean; numeric?: boolean }) {
  const colors = palette(dark);
  return <View style={styles.field}><Text style={[styles.fieldLabel, { color: colors.muted }]}>{label}</Text><TextInput accessibilityLabel={label} value={value} placeholder={placeholder} placeholderTextColor={colors.muted} onChangeText={onChange} secureTextEntry={secure} multiline={multiline} keyboardType={numeric?'numeric':'default'} textAlignVertical={multiline ? 'top' : 'center'} style={[styles.input, { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.surface }, multiline && styles.multiline]} /></View>;
}
function Status({ dark, data }: { dark: boolean; data: WealthWireSnapshot }) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark);
  const missingLabel = (item: string) => {
    const parts = item.split(':');
    if (parts[0] === 'account') return `Account ${data.accounts.find(account => account.id === parts[1])?.name ?? 'unavailable'}`;
    if (parts[0] === 'position') return 'Holding value';
    if (parts[0] === 'valuation') return 'Dated valuation';
    return item;
  };
  return <View style={[styles.status, { backgroundColor: colors.surface }]} accessibilityRole="summary">
    {data.stale ? <Copy dark={dark} muted>{translateUi("Showing the last confirmed Wealth report. Refresh to check again.")}</Copy> : null}
    {data.missingData?.length ? <Copy dark={dark}>{translateUi("Known subtotal. Some balances or prices are missing.")}</Copy> : null}
    {data.missingData?.map(item => <Copy key={item} dark={dark} muted>{translateUi("Unavailable:")} {missingLabel(item)}{translateUi(". Add a dated value to complete this view.")}</Copy>)}
  </View>;
}

function HistoryTable({ dark, data }: { dark: boolean; data: WealthWireSnapshot }) {
  const {t:translateUi,language:locale}=useMobileLanguage();
  const [expanded,setExpanded] = useState(false);
  const colors = palette(dark);
  if (data.history.length === 0) return <Copy dark={dark} muted>{translateUi("No dated net worth observations yet. Add a dated balance or price to begin the history.")}</Copy>;
  const rows = expanded ? data.history : data.history.slice(-3);
  return <>
    {data.history.length > 3 && <Pressable accessibilityRole="button" accessibilityLabel={wealthLabel(locale,'all')}
      accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} android_ripple={{color:colors.ripple}}
      style={styles.mappingDisclosure}>
      <Text style={[pulseText.amount,{color:colors.accent,flexShrink:1}]}>{wealthLabel(locale,'all')} · {data.history.length}</Text>
      <Text style={[pulseText.section,{color:colors.accent}]}>{expanded?'−':'+'}</Text>
    </Pressable>}
    <View accessibilityRole="list" accessibilityLabel={translateUi("Net worth history list")}>{rows.map(row => {
    const values = Object.entries(row.totals).map(([currency, amount]) => money(amount, currency, locale)).join(' · ');
    const coverage = row.complete ? translateUi('Complete observation') : translateUi('Known subtotal');
    const accessibleValues = values || translateUi('Unavailable');
    return <View accessible accessibilityLabel={`${dayLabel(row.date,locale)} · ${coverage} · ${accessibleValues}`} key={row.date} style={[styles.tableRow, { borderBottomColor: colors.border }]}><Text style={[styles.tableKey, { color: colors.text }]}>{dayLabel(row.date,locale)}</Text><Text style={[styles.tableValue, { color: colors.text }]}>{accessibleValues}</Text><Text style={[styles.tableValue, { color: row.complete ? colors.muted : colors.error, fontSize: 13, lineHeight: 18 }]}>{coverage}</Text></View>;
  })}</View></>;
}

function historyCoverageSummary(t: ReturnType<typeof useMobileLanguage>['t'], rows: ReadonlyArray<{ complete: boolean }>): string {
  const incompleteCount = rows.filter(row => !row.complete).length;
  if (incompleteCount === 0) return t('Complete observations');
  if (rows.length === 1) return t('Known subtotal for 1 of 1 dated point; some dated observations are missing');
  return t('Known subtotal for {partial} of {total} dated points; some dated observations are missing', { partial: incompleteCount, total: rows.length });
}

type SeriesProps={dark:boolean;currency:string;history:WealthWireSnapshot['history']};

function observationHeights(history: SeriesProps['history'], currency: string) {
  const amounts=history.map(row=>row.totals[currency]);
  const values=amounts.filter((value): value is number => value!=null);
  const low=Math.min(...values),high=Math.max(...values);
  return amounts.map(value=>{
    if(value==null)return null;
    return high===low?60:12+(high-value)/(high-low)*96;
  });
}

function ObservationLine({top,next,color,step}:{top:number|null;next:number|null;color:string;step:number}) {
  if(top==null||next==null)return null;
  const rise=next-top;
  const width=Math.hypot(step,rise);
  return <View style={{position:'absolute',top:top+rise/2-1.5,left:step-width/2,width,height:3,
    backgroundColor:color,transform:[{rotate:Math.atan2(rise,step)+'rad'}]}}/>;
}

function observationLink(history: SeriesProps['history'],index:number) {
  return history[index].complete && history[index+1]?.complete;
}

// A Chinese or Japanese date is wider than “Dec 23”.
function dateWidth(language:string,fontScale:number){
  return Math.max(56,(/^(ja|zh)/.test(language)?80:60)*fontScale);
}

function ValuationDates({dark,currency,history,date,select}:SeriesProps & {date:string;select(value:string):void}) {
  const {language}=useMobileLanguage();
  const colors=palette(dark);
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const {fontScale}=useWindowDimensions();
  const [viewport,setViewport]=useState(0);
  const columns=Math.max(1,Math.floor(viewport/dateWidth(language,fontScale)));
  const step=viewport/columns;
  const y = observationHeights(history,currency);
  const axisDay = React.useMemo(()=>new Intl.DateTimeFormat(language,{month:'short',day:'numeric',timeZone:'UTC'}),[language]);
  // Android runs a scroll command ahead of the layout still waiting to be mounted, so wait two frames.
  const showNewest=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>strip.current?.scrollToEnd({animated:false})));
  return <ScrollView ref={strip} horizontal showsHorizontalScrollIndicator={false} style={{minHeight:160}}
    onLayout={event=>setViewport(event.nativeEvent.layout.width)} snapToInterval={step}
    onContentSizeChange={showNewest}>
    {viewport > 0 && history.map((item,index)=>{
      const top=y[index],next=y[index+1],active=item.date===date;
      const amount=item.totals[currency];
      return <Pressable key={item.date} accessibilityRole="radio" accessibilityState={{selected:active,checked:active}}
        accessibilityLabel={currency+' · '+dayLabel(item.date,language)+' · '+money(amount,currency,language)} onPress={()=>select(item.date)}
        style={{width:step,alignItems:'center',gap:4}}>
        <View style={{height:124,width:step}}>
          {[12,60,108].map(offset=><View key={offset} style={{position:'absolute',width:step,top:offset,borderTopWidth:1,borderColor:colors.rule}}/>)}
          {observationLink(history,index) && <ObservationLine step={step} top={top} next={next} color={colors.accent}/>}
          {top!=null&&<View style={{position:'absolute',top:top-6,left:step/2-6,width:12,height:12,borderRadius:6,borderWidth:3,
            backgroundColor:active?colors.accent:colors.canvas,borderColor:item.complete?colors.accent:colors.attention}}/>}
        </View>
        <Text style={[pulseText.support,{textAlign:'center',borderRadius:12,paddingVertical:6,
          backgroundColor:active?colors.selected:'transparent',color:active?colors.accent:colors.text}]}>{axisDay.format(new Date(item.date+'T12:00:00Z'))}</Text>
      </Pressable>;
    })}
  </ScrollView>;
}

function PreviousValuation({dark,currency,point,previous}:{dark:boolean;currency:string;point:WealthWireSnapshot['history'][number];previous?:WealthWireSnapshot['history'][number]}) {
  const {t,language}=useMobileLanguage();
  if(!previous)return null;
  const preceding=previous.totals[currency],value=point.totals[currency];
  const delta=value!=null && preceding!=null ? BigInt(value)-BigInt(preceding) : null;
  return <>
    <Copy dark={dark} muted>{dayLabel(previous.date,language)} · {preceding == null ? t('Unavailable') : money(preceding,currency,language)} · {previous.complete ? t('Complete observation') : t('Known subtotal')}</Copy>
    {delta!==null && <Copy dark={dark} muted>{point.complete && previous.complete ? t('Change since {date}',{date:dayLabel(previous.date,language)}) : t('Observed subtotal change')} · {signedAmount(String(delta),currency,language)}</Copy>}
  </>;
}

function ValuationSeries({dark,currency,history,current}:SeriesProps & {current:number|null|undefined}) {
  const {t,language} = useMobileLanguage();
  const colors = palette(dark);
  const [date,select] = React.useState<string|null>(null);
  const index = history.findIndex(point => point.date === date);
  const selectedIndex = index < 0 ? history.length - 1 : index;
  const point = history[selectedIndex];
  const value = point.totals[currency];
  const coverage = historyCoverageSummary(t,history);
  return <View style={styles.chart}>
    <Text accessibilityRole="header" accessibilityLabel={t('{value1} net worth history chart · {value2}',{value1:currency,value2:coverage})} style={[styles.chartCaption,{color:colors.muted}]}>{currency} · {coverage}</Text>
    <ValuationDates dark={dark} currency={currency} history={history} date={point.date} select={select}/>
    {(index>=0 || value==null || value!==current) && <Copy dark={dark}>{value==null ? t('Unavailable') : money(value,currency,language)}</Copy>}
    <Copy dark={dark}>{dayLabel(point.date,language)} · {point.complete ? t('Complete observation') : t('Known subtotal')}</Copy>
    <PreviousValuation dark={dark} currency={currency} point={point} previous={history[selectedIndex-1]}/>
  </View>;
}

function HistoryChart({dark,data}: {dark:boolean;data:WealthWireSnapshot}) {
  const history = [...data.history].sort((left,right)=>left.date.localeCompare(right.date)).slice(-12);
  const currencies = [...new Set(history.flatMap(point=>Object.keys(point.totals)))].sort();
  return <View style={styles.chartGroup}>{currencies.map(currency=><ValuationSeries key={currency} dark={dark} currency={currency} history={history} current={data.totalByCurrency[currency]}/>)}</View>;
}

function fxConversionNeeded(data: WealthWireSnapshot): boolean {
  return Object.keys(data.totalByCurrency).some(currency => currency !== 'CAD');
}

type FxMetadata = { effectiveDate: string; provider: 'frankfurter'; baseCurrency: 'EUR'; cadRate: string | null };

function fxMetadata(fx: WealthWireSnapshot['fx'], conversionNeeded: boolean): FxMetadata | null {
  if (!fx || !fx.effectiveDate || fx.provider !== 'frankfurter' || fx.baseCurrency !== 'EUR') return null;
  if (conversionNeeded && !fx.rates.CAD) return null;
  return { effectiveDate: fx.effectiveDate, provider: fx.provider, baseCurrency: fx.baseCurrency, cadRate: fx.rates.CAD ?? null };
}

function fxDateNote(data: WealthWireSnapshot, effectiveDate: string): string {
  const reportDate = data.asOf?.slice(0, 10);
  return reportDate && effectiveDate < reportDate ? ' · provider date precedes report date' : '';
}

function fxProvenance(data: WealthWireSnapshot): { text: string; available: boolean } {
  const fx = data.fx;
  const conversionNeeded = fxConversionNeeded(data);
  if (!conversionNeeded) return { text: 'No conversion required; the original CAD total is shown.', available: true };
  const metadata = fxMetadata(fx, conversionNeeded);
  if (!metadata) return { text: 'FX source details unavailable; source-currency totals remain authoritative.', available: false };
  const cadRate = metadata.cadRate;
  if (!cadRate) return { text: 'FX source details unavailable; source-currency totals remain authoritative.', available: false };
  return { text: `${metadata.provider} · ${metadata.baseCurrency} base · effective ${metadata.effectiveDate}${fxDateNote(data, metadata.effectiveDate)} · EUR → CAD ${cadRate}`, available: true };
}

function fxEstimate(fx: WealthWireSnapshot['fx'], locale?: string): { text: string; available: boolean } {
  if (!fx || !fx.complete || fx.convertedCadMinor === null) return { text: 'Unavailable', available: false };
  return { text: money(fx.convertedCadMinor, 'CAD', locale), available: true };
}

function FxSummary({ dark, data }: { dark: boolean; data: WealthWireSnapshot }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors = palette(dark);
  const estimate = fxEstimate(data.fx, locale);
  const provenance = fxProvenance(data);
  const estimateLabel = estimate.available ? `CAD estimate ${estimate.text}` : 'CAD estimate unavailable';
  return <View accessibilityRole="summary" accessibilityLabel={`${estimateLabel} · ${provenance.text}`} style={[styles.fxSummary, { borderColor: colors.border, backgroundColor: colors.surface }]}>
    <Text style={[styles.fxTitle, { color: colors.muted }]}>{translateUi("CAD estimate")}</Text>
    <Text style={[pulseText.section, { color: colors.text }]}>{estimate.text}</Text>
    <Text style={[styles.rowMeta, { color: colors.muted }]}>{provenance.text}</Text>
    {!estimate.available ? <Text style={[styles.rowMeta, { color: colors.muted }]}>{translateUi("Add dated FX coverage before treating this estimate as complete.")}</Text> : null}
  </View>;
}

function WealthBalances({dark,data}:{dark:boolean;data:WealthWireSnapshot}) {
  const {t:translateUi,language:locale}=useMobileLanguage();
  const totals = Object.entries(data.totalByCurrency).sort(([a],[b])=>a.localeCompare(b));
  return <View accessibilityRole="summary" style={styles.totalStrip}>
      {totals.length ? totals.map(([currency, amount],index) => {
        const value = money(amount,currency,locale);
        const digits = value.replace(currency,'').trim();
        return <View key={currency} accessible accessibilityLabel={value} style={styles.balance}>
          <Text style={[index===0 && amount!=null ? pulseText.hero : pulseText.section,{color:palette(dark).ink,flexShrink:1}]}>{amount==null ? translateUi('Unavailable') : digits}</Text>
          <Text style={[pulseText.section,{color:palette(dark).muted}]}>{currency}</Text>
        </View>;
      }) : <Copy dark={dark} muted>{translateUi("No valued balances yet.")}</Copy>}
    </View>
}

function AggregateBalances({dark,data}:{dark:boolean;data:WealthWireSnapshot}) {
  const {language,t}=useMobileLanguage();
  const colors=palette(dark);
  const rows=data.accounts.filter(account=>account.active!==false && account.mode==='aggregate');
  if(!rows.length)return null;
  return <View>
    {rows.map(account=>{
      const value=account.valueMinor;
      const amount=value==null || account.valueState==='missing' ? null : account.kind==='debt' ? -Math.abs(value) : value;
      return <View accessible key={account.id} style={[styles.tableRow,{borderBottomColor:colors.rule}]}>
        <Text style={[pulseText.amount,{color:colors.ink}]}>{account.name}</Text>
        <Text style={[pulseText.support,{color:colors.muted}]}>
          {[wealthLabel(language,account.kind),account.valueObservedAt,account.valueState==='stale'&&wealthLabel(language,'stale')].filter(Boolean).join(' · ')}
        </Text>
        <Text style={[pulseText.amount,{color:colors.ink}]}>{account.currency && amount!=null ? money(amount,account.currency,language) : t('Unavailable')}</Text>
      </View>;
    })}
  </View>;
}

export function WealthOverview({ dark, data, onAction }: { dark: boolean; data: WealthWireSnapshot; onAction: (action: string, body?: string) => void }) {
  const {t:translateUi,language}=useMobileLanguage();

  return <View style={styles.sectionGroup}>
    <Copy dark={dark} muted>{translateUi("Net worth")} · {data.asOf ? translateUi("As of {value1}", {value1: dayLabel(String(data.asOf),language)}) : translateUi("As of unavailable")}</Copy>
    <WealthBalances dark={dark} data={data}/>
    {data.stale || data.missingData?.length ? <Status dark={dark} data={data}/> : null}
    <HistoryChart dark={dark} data={data}/>
    {fxConversionNeeded(data) && <FxSummary dark={dark} data={data}/>}
    <Copy dark={dark} heading>{translateUi("Net worth history")}</Copy>
    <HistoryTable dark={dark} data={data}/>
    <AggregateBalances dark={dark} data={data}/>
    <View style={styles.actionRow}><Action dark={dark} label={translateUi("Add a dated balance or price")} onPress={() => onAction('valuation')}/><Action dark={dark} label={translateUi("Refresh Wealth report")} onPress={() => onAction('refresh')}/></View>
  </View>;
}

function PortfolioRow({ dark, position, onOpen }: { dark: boolean; position: WealthWireSnapshot['positions'][number]; onOpen: () => void }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors = palette(dark);
  const instrument = `${position.instrument.exchange}:${position.instrument.ticker}`;
  return <View style={[styles.portfolioRow, { borderBottomColor: colors.border }]}><View style={styles.rowCopy}><Text style={[styles.rowTitle, { color: colors.text }]}>{instrument} · {position.instrument.type} · {position.instrument.currency}</Text><Text style={[styles.rowMeta, { color: colors.muted }]}>{position.quantity} {translateUi("units · basis")} {position.basisKnown ? money(position.costBasisMinor, position.instrument.currency, locale) : translateUi("Unknown")}</Text>{!position.basisKnown && <Copy dark={dark} muted>{wealthLabel(locale,"basis")}</Copy>}<Text style={[styles.rowMeta, { color: colors.text }]}>{money(position.marketValueMinor, position.instrument.currency, locale)} {translateUi("market value ·")} {position.valuation ? translateUi("price {value1} on {value2}", {value1: String(money(position.valuation.priceMinor, position.instrument.currency, locale)), value2: String(position.valuation.asOf)}) : translateUi("No dated prices")}</Text><Text style={[styles.rowMeta, { color: colors.muted }]}>{translateUi("Unrealized gain:")} {money(position.unrealizedGainMinor, position.instrument.currency, locale)} {translateUi("· realized gain:")} {money(position.realizedGainMinor, position.instrument.currency, locale)}</Text></View><Action dark={dark} label={translateUi("Open {value1} {value2} details", {value1: String(instrument), value2: String(position.instrument.currency)})} onPress={onOpen}/></View>;
}

function InvestmentAccounts({ dark, accounts, onOpen }: { dark: boolean; accounts: WealthWireSnapshot['accounts']; onOpen: (id: string) => void }) {
  const {t:translateUi,language}=useMobileLanguage();

  if (!accounts.length) return <Copy dark={dark} muted>{translateUi("No investment accounts yet.")}</Copy>;
  return <>{accounts.map(account => <View key={account.id} style={[styles.accountRow,{borderBottomColor:palette(dark).border}]}><View style={styles.rowCopy}><Text style={[styles.rowTitle, { color: palette(dark).text }]}>{account.name}</Text><Text style={[styles.rowMeta, { color: palette(dark).muted }]}>{wealthLabel(language,account.kind)} · {wealthLabel(language,account.mode)}{account.currency ? ` · ${account.currency}` : ''}</Text></View><Action dark={dark} label={translateUi("Open {value1}", {value1: String(account.name)})} onPress={() => onOpen(account.id)}/></View>)}</>;
}

function InvestmentHoldings({ dark, positions, onOpen }: { dark: boolean; positions: WealthWireSnapshot['positions']; onOpen: (position: WealthWireSnapshot['positions'][number]) => void }) {
  const {t:translateUi}=useMobileLanguage();

  if (!positions.length) return <Copy dark={dark} muted>{translateUi("No holdings yet. Record an opening position or a buy.")}</Copy>;
  return <>{positions.map(position => <PortfolioRow dark={dark} key={`${position.accountId}:${position.instrument.exchange}:${position.instrument.ticker}`} position={position} onOpen={() => onOpen(position)}/>)}</>;
}

function InvestmentCash({ dark, cash }: { dark: boolean; cash: WealthWireSnapshot['cash'] }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if (!cash.length) return <Copy dark={dark} muted>{translateUi("No cash balances recorded yet.")}</Copy>;
  return <>{cash.map(item => <Copy dark={dark} key={`${item.accountId}:${item.currency}`}>{money(item.amountMinor, item.currency, locale)}</Copy>)}</>;
}

function InvestmentAllocation({ dark, data }: { dark: boolean; data: WealthWireSnapshot }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors = palette(dark);
  const rows = data.allocations ?? [];
  if (!rows.length) return <Copy dark={dark} muted>{translateUi("No allocation is available yet.")}</Copy>;
  return <View accessibilityRole="list" accessibilityLabel={translateUi("Wealth allocation by original currency")} style={{borderTopWidth:1,borderColor:colors.rule}}>{rows.map((row, index) => {
    const account = data.accounts.find(item => item.id === row.accountId)?.name ?? 'Account unavailable';
    const name = row.kind === 'cash' ? 'Cash' : row.kind === 'aggregate' ? 'Aggregate balance' : row.instrument ? `${row.instrument.exchange}:${row.instrument.ticker}` : 'Holding';
    const share = row.available && row.share !== null ? `${(row.share * 100).toFixed(2)}%` : 'Allocation unavailable';
    const value = `${money(row.valueMinor, row.currency, locale)} · ${share}`;
    return <View accessible accessibilityLabel={`${row.currency} · ${account} · ${name} · ${value}`} key={`${row.currency}:${row.accountId}:${row.kind}:${name}:${index}`} style={[styles.tableRow, { borderBottomColor: colors.border }]}><Text style={[styles.tableKey, { color: colors.text }]}>{row.currency} · {account} · {name}</Text><Text style={[styles.tableValue, { color: colors.text }]}>{value}</Text></View>;
  })}</View>;
}

function PositionDetail({ dark, account, position }: { dark: boolean; account: WealthWireSnapshot['accounts'][number] | null; position: WealthWireSnapshot['positions'][number] }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Account:")} {account?.name ?? translateUi("Account unavailable")}</Copy><Copy dark={dark}>{translateUi("Canonical instrument:")} {position.instrument.exchange} · {position.instrument.ticker} · {position.instrument.type} · {position.instrument.currency}</Copy><Copy dark={dark}>{translateUi("Position:")} {position.quantity} {translateUi("units · basis")} {position.basisKnown ? money(position.costBasisMinor, position.instrument.currency, locale) : translateUi("Unknown")}</Copy><Copy dark={dark}>{translateUi("Latest dated price:")} {position.valuation ? translateUi("{value1} on {value2}", {value1: String(money(position.valuation.priceMinor, position.instrument.currency, locale)), value2: String(position.valuation.asOf)}) : translateUi("Unavailable")}</Copy></>;
}

function AccountDetail({ dark, account, cash, events, valuations }: { dark: boolean; account: WealthWireSnapshot['accounts'][number]; cash: WealthWireSnapshot['cash']; events: WealthEventRow[]; valuations: NonNullable<WealthWireSnapshot['valuations']> }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <><Copy dark={dark}>{translateUi("Account:")} {account.kind} · {account.mode} · {account.currency ?? translateUi("Currency unavailable")}</Copy>{cash.map(item => <Copy dark={dark} key={`${item.accountId}:${item.currency}`}>{translateUi("Cash:")} {money(item.amountMinor, item.currency, locale)}</Copy>)}<Copy dark={dark} muted>{events.length ? translateUi("{value1} server events in this account.", {value1: String(events.length)}) : translateUi("No server events recorded for this account.")}</Copy>{valuations.length ? <><Copy dark={dark} muted>{translateUi("Dated values")}</Copy>{valuations.map(value => <Copy dark={dark} key={value.id}>{value.asOf} · {value.instrument ? `${value.instrument.exchange}:${value.instrument.ticker}` : translateUi("Account balance")} · {money(value.priceMinor, value.instrument?.currency ?? account.currency ?? 'Currency unavailable', locale)} · {value.source}</Copy>)}</> : <Copy dark={dark} muted>{translateUi("No dated values recorded for this selection.")}</Copy>}</>;
}

function InvestmentDetail({ dark, account, position, cash, events, valuations, loading, error, onRetry, onClose }: { dark: boolean; account: WealthWireSnapshot['accounts'][number] | null; position: WealthWireSnapshot['positions'][number] | null; cash: WealthWireSnapshot['cash']; events: WealthEventRow[]; valuations: NonNullable<WealthWireSnapshot['valuations']>; loading: boolean; error?: string; onRetry?: () => void; onClose: () => void }) {
  const {t:translateUi}=useMobileLanguage();

  if (!account && !position) return null;
  const title = position ? `${position.instrument.exchange}:${position.instrument.ticker}` : account?.name;
  return <View accessibilityRole="summary" accessibilityLiveRegion="polite" style={[styles.detail, { borderColor: palette(dark).border, backgroundColor: palette(dark).surface }]}><Copy dark={dark} heading accessibilityLiveRegion="polite">{translateUi("Selected Wealth detail:")} {title}</Copy>{loading ? <Copy dark={dark} muted>{translateUi("Loading dated account history…")}</Copy> : null}{error ? <><Copy dark={dark} error>{error}</Copy>{onRetry ? <Action dark={dark} label={translateUi("Retry Wealth history")} onPress={onRetry}/> : null}</> : null}{position ? <PositionDetail dark={dark} account={account} position={position}/> : null}{account ? <AccountDetail dark={dark} account={account} cash={cash} events={events} valuations={valuations}/> : null}<Action dark={dark} label={translateUi("Close Wealth detail")} onPress={onClose}/></View>;
}

function InvestmentList({ dark, data, onOpenAccount, onOpenPosition }: { dark: boolean; data: WealthWireSnapshot; onOpenAccount: (id: string) => void; onOpenPosition: (position: WealthWireSnapshot['positions'][number]) => void }) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Accounts")}</Copy><InvestmentAccounts dark={dark} accounts={data.accounts} onOpen={onOpenAccount}/><Copy dark={dark} heading>{translateUi("Holdings")}</Copy><InvestmentHoldings dark={dark} positions={data.positions} onOpen={onOpenPosition}/><Copy dark={dark} heading>{translateUi("Cash across holdings accounts")}</Copy><InvestmentCash dark={dark} cash={data.cash}/><Copy dark={dark} heading>{translateUi("Allocation by original currency")}</Copy><InvestmentAllocation dark={dark} data={data}/></>;
}

function uniqueInstruments(positions: WealthWireSnapshot['positions']): CanonicalInstrument[] {
  return [...new Map(positions.map(position => [`${position.instrument.exchange}:${position.instrument.ticker}:${position.instrument.type}:${position.instrument.currency}`, position.instrument])).values()];
}

function filterSelectedEvents(detail: WealthInvestmentDetail | null, accountId: string | null, events: WealthEventRow[]): WealthEventRow[] {
  if (detail) return detail.events.filter(event => !detail.instrumentKey || event.instrumentKey === detail.instrumentKey);
  return accountId ? events.filter(event => event.accountId === accountId) : [];
}

function filterSelectedValuations(detail: WealthInvestmentDetail | null, accountId: string | null): NonNullable<WealthWireSnapshot['valuations']> {
  if (!detail) return [];
  return detail.valuations.filter(valuation => {
    if (!accountId || valuation.accountId !== accountId) return false;
    if (!detail.instrumentKey) return true;
    return valuation.instrument ? `${valuation.instrument.exchange}:${valuation.instrument.ticker}:${valuation.instrument.type}:${valuation.instrument.currency}` === detail.instrumentKey : false;
  });
}

function useInvestmentSelection(data: WealthWireSnapshot, events: WealthEventRow[], onAction: (action: string, body?: string) => void) {
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedPosition, setSelectedPosition] = useState<WealthWireSnapshot['positions'][number] | null>(null);
  const selectedAccount = data.accounts.find(account => account.id === selectedAccountId) ?? null;
  const selectedCash = selectedAccountId ? data.cash.filter(item => item.accountId === selectedAccountId) : [];
  const openAccount = (id: string) => { setSelectedAccountId(id); setSelectedPosition(null); onAction('open-account', JSON.stringify({ accountId: id })); };
  const openPosition = (position: WealthWireSnapshot['positions'][number]) => {
    setSelectedPosition(position);
    setSelectedAccountId(position.accountId);
    const instrumentKey = `${position.instrument.exchange}:${position.instrument.ticker}:${position.instrument.type}:${position.instrument.currency}`;
    onAction('open-instrument', JSON.stringify({ accountId: position.accountId, instrumentKey }));
  };
  const close = () => { setSelectedAccountId(null); setSelectedPosition(null); };
  return { selectedAccount, selectedPosition, selectedCash, selectedEvents: filterSelectedEvents(null, selectedAccountId, events), selectedValuations: [] as NonNullable<WealthWireSnapshot['valuations']>, openAccount, openPosition, close };
}

type InvestmentSelection = ReturnType<typeof useInvestmentSelection>;
type InvestmentDetailView = { account: WealthWireSnapshot['accounts'][number] | null; position: WealthWireSnapshot['positions'][number] | null; cash: WealthWireSnapshot['cash']; events: WealthEventRow[]; valuations: NonNullable<WealthWireSnapshot['valuations']> };
type InvestmentDetailInput = { detail: WealthInvestmentDetail | null; detailError?: string; detailLoading: boolean; selection: InvestmentSelection; events: WealthEventRow[] };

function investmentDetailView({ detail, detailError, detailLoading, selection, events }: InvestmentDetailInput): InvestmentDetailView {
  const active = Boolean(detail || detailLoading || detailError);
  const accountId = selection.selectedAccount?.id ?? null;
  return {
    account: active ? selection.selectedAccount : null,
    position: active ? selection.selectedPosition : null,
    cash: selection.selectedCash,
    events: detail ? filterSelectedEvents(detail, accountId, events) : selection.selectedEvents,
    valuations: detail ? filterSelectedValuations(detail, accountId) : selection.selectedValuations,
  };
}

export function WealthInvestments({ dark, data, revision = data.revision, events: eventRows, eventsError, bankAccounts = [], bankTransactions = [], csv = data.csv, quote = data.quote, csvSourceOperationId, detail = null, detailError, detailLoading = false, operation, onCsvImport, onCsvRemap, onCsvTemplate, onRetryDetail, onRetryEvents, onCloseDetail, onAction }: { dark: boolean; data: WealthWireSnapshot; revision?: number | null; events?: WealthEventRow[]; eventsError?: string; bankAccounts?: WealthBankAccount[]; bankTransactions?: WealthBankTransaction[]; csv?: WealthWireSnapshot['csv']; quote?: WealthWireSnapshot['quote']; csvSourceOperationId?: string | null; detail?: WealthInvestmentDetail | null; detailError?: string; detailLoading?: boolean; operation?: string; onCsvImport?: () => void; onCsvRemap?: (mapping: WealthCsvMapping) => void; onCsvTemplate?: () => void; onRetryDetail?: () => void; onRetryEvents?: () => void; onCloseDetail?: () => void; onAction: (action: string, body?: string, draftId?: string) => void }) {
  const {t:translateUi}=useMobileLanguage();

  const events = eventRows ?? data.events ?? [];
  const selection = useInvestmentSelection(data, events, onAction);
  const detailView = investmentDetailView({ detail, detailError, detailLoading, selection, events });
  const instruments = uniqueInstruments(data.positions);
  return <View style={styles.sectionGroup}>
    <Copy dark={dark} heading>{translateUi("Investments")}</Copy><Copy dark={dark} muted>{translateUi("Long-only stocks and ETFs. Dated prices and original currencies stay visible.")}</Copy>
    <InvestmentDetail dark={dark} account={detailView.account} position={detailView.position} cash={detailView.cash} events={detailView.events} valuations={detailView.valuations} loading={detailLoading} error={detailError} onRetry={onRetryDetail} onClose={() => { selection.close(); onCloseDetail?.(); }}/>
    <InvestmentList dark={dark} data={data} onOpenAccount={selection.openAccount} onOpenPosition={selection.openPosition}/>
    {eventsError ? <View style={styles.error}><Copy dark={dark} error>{translateUi("Event history could not be loaded. Corrections and reversals need a refreshed server history.")}</Copy><Action dark={dark} label={translateUi("Retry event history")} onPress={() => onRetryEvents?.()}/></View> : null}
    <InvestmentOperations dark={dark} accounts={data.accounts} instruments={instruments} events={events} bankAccounts={bankAccounts} bankTransactions={bankTransactions} initialAction={operation} csvSourceOperationId={csvSourceOperationId} onCsvImport={onCsvImport} onCsvRemap={onCsvRemap} onCsvTemplate={onCsvTemplate} onAction={onAction} quote={quote} csv={csv} revision={revision}/>
  </View>;
}

function SearchPicker({dark,title,trigger,searchLabel,options,selected,onSelect}:{dark:boolean;title:string;trigger:string;searchLabel:string;options:{id:string;label:string}[];selected:string|null;onSelect:(id:string)=>void}) {
  const {t:translateUi}=useMobileLanguage();

  const [open,setOpen]=useState(false),[search,setSearch]=useState(''),colors=palette(dark),reducedMotion=useContext(ReducedMotionContext);
  const {remember}=useAccessibilityReturnFocus(open);
  const matching=options.filter(option=>option.label.toLowerCase().includes(search.trim().toLowerCase()));
  return <><Action dark={dark} label={trigger} text={options.find(option=>option.id===selected)?.label??trigger} onActivate={remember} onPress={()=>setOpen(true)}/>{open?<Modal transparent visible animationType={reducedMotion?'none':'fade'} onRequestClose={()=>setOpen(false)}><KeyboardAvoidingView behavior="padding" style={[styles.mappingModalBackdrop,{backgroundColor:colors.scrim}]}><Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss {value1}", {value1: String(title)})} onPress={()=>setOpen(false)} style={StyleSheet.absoluteFill}/><View accessibilityViewIsModal style={[styles.mappingModal,{backgroundColor:colors.surface,borderColor:colors.border}]}><Copy dark={dark} heading>{title}</Copy><Field dark={dark} label={searchLabel} value={search} onChange={setSearch}/><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.actionRow}>{matching.slice(0,100).map(option=><Action key={option.id} dark={dark} label={option.label} selected={selected===option.id} onPress={()=>{onSelect(option.id);setOpen(false);}}/>)}{!matching.length?<Copy dark={dark} muted>{translateUi("No matching records.")}</Copy>:null}{matching.length>100?<Copy dark={dark} muted>{translateUi("Showing the first 100 matches. Search to narrow the list.")}</Copy>:null}</ScrollView><Action dark={dark} label={translateUi("Close {value1}", {value1: String(title.toLowerCase())})} onPress={()=>setOpen(false)}/></View></KeyboardAvoidingView></Modal>:null}</>;
}
function EventPicker({ dark, events, selected, onSelect }: { dark: boolean; events: WealthEventRow[]; selected: WealthEventRow | null; onSelect: (event: WealthEventRow) => void }) {
  const {t:translateUi,language}=useMobileLanguage();

  if (!events.length) return <Copy dark={dark} muted>{translateUi("No existing events are available to select. Refresh after recording an event before correcting or reversing it.")}</Copy>;
  return <SearchPicker dark={dark} title={translateUi("Choose an existing event")} trigger="Choose an existing event" searchLabel="Search existing events" options={events.map(event=>({id:event.id,label:`${dayLabel(event.date,language)} · ${event.label ?? event.kind}`}))} selected={selected?.id??null} onSelect={id=>{const event=events.find(item=>item.id===id);if(event)onSelect(event);}}/>;
}

function BankTransactionPicker({ dark, transactions, selected, onSelect }: { dark: boolean; transactions: WealthBankTransaction[]; selected: WealthBankTransaction | null; onSelect: (transaction: WealthBankTransaction) => void }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if (!transactions.length) return <Copy dark={dark} muted>{translateUi("No confirmed bank records are available for linking. Refresh Activity and try again.")}</Copy>;
  return <><Copy dark={dark} muted>{translateUi("Link a confirmed Activity record only when it is the same money movement.")}</Copy><SearchPicker dark={dark} title={translateUi("Choose an Activity record")} trigger="Choose a confirmed Activity record" searchLabel="Search Activity records" options={transactions.map(item=>({id:item.id,label:bankTransactionLabel(item, locale)}))} selected={selected?.id??null} onSelect={id=>{const transaction=transactions.find(item=>item.id===id);if(transaction)onSelect(transaction);}}/></>;
}

function AccountPicker({ dark, accounts, selected, onSelect, filter }: { dark: boolean; accounts: WealthWireSnapshot['accounts']; selected: string; onSelect: (id: string) => void; filter?: (account: WealthWireSnapshot['accounts'][number]) => boolean }) {
  const {t:translateUi}=useMobileLanguage();

  const visible = filter ? accounts.filter(filter) : accounts;
  if (!visible.length) return <Copy dark={dark} muted>{translateUi("Create a compatible Wealth account before recording this event.")}</Copy>;
  return <View style={styles.actionRow}>{visible.map(account => <Action key={account.id} dark={dark} label={translateUi("Use {value1}", {value1: String(account.name)})} selected={selected === account.id} onPress={() => onSelect(account.id)}/>)}</View>;
}

function InstrumentFields({ dark, options = [], exchange, ticker, type, currency, setExchange, setTicker, setType, setCurrency }: { dark: boolean; options?: CanonicalInstrument[]; exchange: string; ticker: string; type: 'stock' | 'etf'; currency: string; setExchange: (value: string) => void; setTicker: (value: string) => void; setType: (value: 'stock' | 'etf') => void; setCurrency: (value: string) => void }) {
  const {t:translateUi}=useMobileLanguage();

  const choose = (instrument: CanonicalInstrument) => { setExchange(instrument.exchange); setTicker(instrument.ticker); setType(instrument.type); setCurrency(instrument.currency); };
  return <><Copy dark={dark} muted>{translateUi("Select a stored instrument when available; canonical exchange, ticker, type, and currency travel together.")}</Copy>{options.length ? <View style={styles.actionRow}>{options.map(instrument => <Action key={`${instrument.exchange}:${instrument.ticker}:${instrument.type}:${instrument.currency}`} dark={dark} label={`${instrument.exchange}:${instrument.ticker} · ${instrument.type} · ${instrument.currency}`} selected={instrument.exchange === exchange && instrument.ticker === ticker && instrument.type === type && instrument.currency === currency} onPress={() => choose(instrument)}/>)}</View> : null}<Field dark={dark} label={translateUi("Exchange")} value={exchange} onChange={value => setExchange(value.toUpperCase())}/><Field dark={dark} label={translateUi("Ticker")} value={ticker} onChange={value => setTicker(value.toUpperCase())}/><View style={styles.actionRow}><Action dark={dark} label={translateUi("Stock")} selected={type === 'stock'} onPress={() => setType('stock')}/><Action dark={dark} label="ETF" selected={type === 'etf'} onPress={() => setType('etf')}/></View><Field dark={dark} label={translateUi("Instrument currency")} value={currency} onChange={value => setCurrency(value.toUpperCase())}/></>;
}

type OperationValues = {
  accountId: string;
  accountIdSuffix: string;
  accountName: string;
  accountKind: string;
  accountMode: 'aggregate' | 'holdings';
  originalAccountMode: 'aggregate' | 'holdings' | null;
  linkedBankAccountId: string;
  openingAmountMinor: string;
  effectiveDate: string;
  openingPosition: OpeningPositionValues;
  currency: string;
  exchange: string;
  ticker: string;
  instrumentType: 'stock' | 'etf';
  valuationTarget: 'instrument' | 'account';
  date: string;
  quantity: string;
  amountMinor: string;
  priceMinor: string;
  eventKind: string;
  targetEvent: WealthEventRow | null;
  selectedBankTransaction: WealthBankTransaction | null;
  numerator: string;
  denominator: string;
  toAccountId: string;
  transferKind: 'cash' | 'position';
  quoteKey: string;
  csvText: string;
  csvMapping: WealthCsvMapping;
};

type OpeningPositionValues = {
  exchange: string;
  ticker: string;
  type: 'stock' | 'etf';
  currency: string;
  quantity: string;
  basis: string;
  price: string;
};

function defaultOpeningPosition(): OpeningPositionValues {
  return { exchange: 'TSX', ticker: '', type: 'stock', currency: 'CAD', quantity: '', basis: '', price: '' };
}

type OperationSetters = {
  setAccountId: (value: string) => void;
  setAccountIdSuffix: (value: string) => void;
  setAccountName: (value: string) => void;
  setAccountKind: (value: string) => void;
  setAccountMode: (value: 'aggregate' | 'holdings') => void;
  setLinkedBankAccountId: (value: string) => void;
  setOpeningAmountMinor: (value: string) => void;
  setEffectiveDate: (value: string) => void;
  setOpeningPosition: (value: OpeningPositionValues | ((current: OpeningPositionValues) => OpeningPositionValues)) => void;
  setCurrency: (value: string) => void;
  setExchange: (value: string) => void;
  setTicker: (value: string) => void;
  setInstrumentType: (value: 'stock' | 'etf') => void;
  setValuationTarget: (value: 'instrument' | 'account') => void;
  setDate: (value: string) => void;
  setQuantity: (value: string) => void;
  setAmountMinor: (value: string) => void;
  setPriceMinor: (value: string) => void;
  setEventKind: (value: string) => void;
  setTargetEvent: (value: WealthEventRow | null) => void;
  setSelectedBankTransaction: (value: WealthBankTransaction | null) => void;
  setNumerator: (value: string) => void;
  setDenominator: (value: string) => void;
  setToAccountId: (value: string) => void;
  setTransferKind: (value: 'cash' | 'position') => void;
  setQuoteKey: (value: string) => void;
  setCsvText: (value: string) => void;
  setCsvMapping: (value: WealthCsvMapping) => void;
};

type OperationEditorProps = {
  dark: boolean;
  accounts: WealthWireSnapshot['accounts'];
  bankAccounts: WealthBankAccount[];
  revision?: number | null;
  instruments: CanonicalInstrument[];
  events: WealthEventRow[];
  bankTransactions: WealthBankTransaction[];
  quote: WealthWireSnapshot['quote'];
  csv: WealthWireSnapshot['csv'];
  values: OperationValues;
  setters: OperationSetters;
  onCsvImport?: () => void;
  onCsvRemap?: (mapping: WealthCsvMapping) => void;
  onCsvTemplate?: () => void;
  csvSourceOperationId?: string | null;
  onExistingAccount?: (id: string) => void;
  onSubmit?: () => void;
  submitDisabled?: boolean;
};

const buildInstrument = (values: OperationValues): CanonicalInstrument => ({ exchange: values.exchange.trim().toUpperCase(), ticker: values.ticker.trim().toUpperCase(), type: values.instrumentType, currency: values.currency });
const buildMoney = (values: OperationValues) => ({ currency: values.currency, amountMinor: parseMinor(values.amountMinor, values.currency) });
type EventValue = Record<string, unknown>;
type EventBuilder = (values: OperationValues, instrument: CanonicalInstrument) => EventValue;
const buildTransferEvent: EventBuilder = (values, instrument) => values.transferKind === 'position'
  ? { date: values.date, kind: values.eventKind, transferKind: values.transferKind, fromAccountId: values.accountId.trim(), toAccountId: values.toAccountId.trim(), instrument, quantity: values.quantity.trim(), transferId: null }
  : { date: values.date, kind: values.eventKind, transferKind: values.transferKind, fromAccountId: values.accountId.trim(), toAccountId: values.toAccountId.trim(), money: buildMoney(values), transferId: null };
const buildOpeningPositionEvent: EventBuilder = (values, instrument) => ({ date: values.date, kind: values.eventKind, accountId: values.accountId.trim(), instrument, quantity: values.quantity.trim(), basis: values.amountMinor.trim() ? buildMoney(values) : null });
const buildSplitEvent: EventBuilder = (values, instrument) => ({ date: values.date, kind: values.eventKind, accountId: values.accountId.trim(), instrument, numerator: parseInteger(values.numerator), denominator: parseInteger(values.denominator) });
const buildStandardEvent: EventBuilder = (values, instrument) => ({ date: values.date, kind: values.eventKind, accountId: values.accountId.trim(), instrument: instrumentEventKinds.has(values.eventKind) ? instrument : null, quantity: values.quantity.trim(), money: buildMoney(values), consideration: buildMoney(values), proceeds: buildMoney(values), fee: null });
const eventBuilders: Record<string, EventBuilder> = { transfer: buildTransferEvent, opening_position: buildOpeningPositionEvent, split: buildSplitEvent };
const withBankLink = (event: EventValue, values: OperationValues): EventValue => {
  const existingLink = values.targetEvent?.linkedBankSourceId;
  const selectedLink = values.selectedBankTransaction?.id ?? null;
  const linkedBankSourceId = existingLink ? selectedLink ?? existingLink : (bankLinkEventKinds.has(values.eventKind) ? selectedLink : null);
  return linkedBankSourceId ? { ...event, linkedBankSourceId } : event;
};
const buildEventValue = (values: OperationValues, instrument: CanonicalInstrument): EventValue => withBankLink((eventBuilders[values.eventKind] ?? buildStandardEvent)(values, instrument), values);

const revisionPayload = (revision: number | null | undefined): Record<string, number> => revision === null || revision === undefined ? {} : { expectedRevision: revision };

function isAccountModeTransition(values: OperationValues): boolean {
  return Boolean(values.accountId.trim() && values.originalAccountMode && values.originalAccountMode !== values.accountMode);
}

type OpeningPositionPayload = {
  instrument: CanonicalInstrument;
  quantity: string;
  basis?: { currency: string; amountMinor: number };
  priceMinor?: number;
};

function optionalMinor(value: string, currency: string): { valid: boolean; amount: number | null } {
  if (!value.trim()) return { valid: true, amount: null };
  const amount = parseMinor(value, currency);
  if (amount === null) return { valid: false, amount: null };
  if (amount < 0) return { valid: false, amount: null };
  return { valid: true, amount };
}

function openingPositionInstrument(position: OpeningPositionValues, currency: string): CanonicalInstrument | null {
  const exchange = position.exchange.trim();
  const ticker = position.ticker.trim();
  if (!exchange) return null;
  if (!ticker) return null;
  if (currency.length !== 3) return null;
  return { exchange: exchange.toUpperCase(), ticker: ticker.toUpperCase(), type: position.type, currency };
}

function openingPositionReady(quantity: string | null, instrument: CanonicalInstrument | null, basis: { valid: boolean }, price: { valid: boolean }): boolean {
  if (!quantity) return false;
  if (!instrument) return false;
  if (!basis.valid) return false;
  return price.valid;
}

function openingPositionPayload(values: OperationValues): OpeningPositionPayload | null {
  const position = values.openingPosition;
  const quantity = parseQuantity(position.quantity);
  const currency = position.currency.trim().toUpperCase();
  const instrument = openingPositionInstrument(position, currency);
  const basis = optionalMinor(position.basis, currency);
  const price = optionalMinor(position.price, currency);
  if (!quantity) return null;
  if (!instrument) return null;
  if (!openingPositionReady(quantity, instrument, basis, price)) return null;
  return {
    instrument,
    quantity,
    ...(basis.amount === null ? {} : { basis: { currency, amountMinor: basis.amount } }),
    ...(price.amount === null ? {} : { priceMinor: price.amount }),
  };
}

function nonNegativeMinor(value: string, currency: string): number | null {
  const amount = parseMinor(value, currency);
  return amount !== null && amount >= 0 ? amount : null;
}

function aggregateOpeningNeedsDate(values: OperationValues, amountMinor: number | null): boolean {
  if (amountMinor === null) return false;
  if (values.accountKind === 'linked_bank') return false;
  return !values.accountId.trim();
}

function newAccountOpeningPayload(values: OperationValues): Record<string, unknown> {
  const amountMinor = values.openingAmountMinor.trim() ? parseMinor(values.openingAmountMinor, values.currency) : null;
  if (values.accountMode !== 'aggregate') {
    return { amountMinor: values.accountId.trim() ? amountMinor : null };
  }
  if (!aggregateOpeningNeedsDate(values, amountMinor)) return { amountMinor };
  return { amountMinor, asOf: values.effectiveDate };
}

function accountTransitionPayload(values: OperationValues): Record<string, unknown> | null {
  if (!isAccountModeTransition(values) || !isIsoDate(values.effectiveDate)) return null;
  const openingValue = nonNegativeMinor(values.openingAmountMinor, values.currency);
  if (values.accountMode === 'aggregate') return openingValue === null ? null : { effectiveDate: values.effectiveDate, openingValueMinor: openingValue };
  const position = openingPositionPayload(values);
  if (openingValue === null && position === null) return null;
  return { effectiveDate: values.effectiveDate, ...(openingValue === null ? {} : { openingCashMinor: openingValue }), ...(position === null ? {} : { openingPositions: [position] }) };
}

const buildOperationBody = (action: string, values: OperationValues, csv: WealthWireSnapshot['csv'], instrument: CanonicalInstrument, revision?: number | null): string => {
  if (action === 'account') {
    const slug = values.accountName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'wealth-account';
    const generatedId = values.accountId.trim() || `${slug}-${values.accountIdSuffix}`;
    const linkedBankAccountId = values.accountKind === 'linked_bank' ? values.linkedBankAccountId.trim() || null : null;
    const transition = accountTransitionPayload(values);
    return JSON.stringify({ id: generatedId, name: values.accountName.trim(), kind: values.accountKind, mode: values.accountMode, currency: values.currency, linkedBankAccountId, ...(transition ? { amountMinor: null, ...transition } : newAccountOpeningPayload(values)), ...revisionPayload(revision) });
  }
  if (action === 'instrument') return JSON.stringify({ id: `instrument-${instrument.exchange}-${instrument.ticker}-${instrument.type}-${instrument.currency}`.toLowerCase(), ...instrument, ...revisionPayload(revision) });
  if (action === 'valuation') return JSON.stringify({ id: `valuation-${values.accountId.trim() || 'account'}-${values.date}`, accountId: values.accountId.trim(), instrument: values.valuationTarget === 'account' ? null : instrument, asOf: values.date, priceMinor: parseMinor(values.priceMinor, values.currency), source: 'manual', provider: null, ...revisionPayload(revision) });
  if (action === 'quote-save') return JSON.stringify({ provider: 'alpha_vantage', credential: values.quoteKey });
  if (action === 'quote-remove') return JSON.stringify({ provider: 'alpha_vantage' });
  if (action === 'quote-refresh') return JSON.stringify({ instrument });
  if (action === 'csv-preview') return JSON.stringify({ csv: values.csvText, ...(Object.keys(values.csvMapping).length ? { mapping: values.csvMapping } : {}) });
  if (action === 'csv-commit') return JSON.stringify({ previewId: csv.previewId, expectedRevision: csv.revision, rowIds: csv.validRowIds ?? [] });
  if (action === 'csv-export') return JSON.stringify({ fileName: 'border-ledger-wealth.csv' });
  if (action === 'reversal') return JSON.stringify({ date: values.date, kind: 'reversal', targetSourceId: values.targetEvent?.sourceId, ...revisionPayload(revision) });
  const eventValue = buildEventValue(values, instrument);
  return action === 'correction' ? JSON.stringify({ date: values.date, kind: 'correction', targetSourceId: values.targetEvent?.sourceId, replacement: eventValue, ...revisionPayload(revision) }) : JSON.stringify({ ...eventValue, ...revisionPayload(revision) });
};

function eventRequiresHoldings(kind: string): boolean {
  return ['opening_position', 'buy', 'sell', 'dividend', 'withholding', 'fee', 'contribution', 'withdrawal', 'split'].includes(kind);
}

function accountForEvent(accounts: WealthWireSnapshot['accounts'], id: string): WealthWireSnapshot['accounts'][number] | null {
  return accounts.find(account => account.id === id) ?? null;
}

function accountModeAllowed(values: OperationValues): boolean {
  return values.accountMode === 'aggregate' || (values.accountMode === 'holdings' && values.accountKind === 'brokerage');
}

function accountLinkAllowed(values: OperationValues): boolean {
  return values.accountKind !== 'linked_bank' || values.linkedBankAccountId.trim().length > 0;
}

function accountOpeningValueAllowed(values: OperationValues): boolean {
  if (!values.openingAmountMinor.trim()) return true;
  if (parseMinor(values.openingAmountMinor, values.currency) === null) return false;
  return Boolean(values.accountId.trim()) || values.accountMode !== 'aggregate' || values.accountKind === 'linked_bank' || isIsoDate(values.effectiveDate);
}

function accountIdentityReady(values: OperationValues): boolean {
  if (!values.accountName.trim()) return false;
  return values.currency.length === 3;
}

function canSubmitAccount(values: OperationValues): boolean {
  if (!accountIdentityReady(values)) return false;
  if (!accountModeAllowed(values)) return false;
  if (!accountLinkAllowed(values)) return false;
  if (isAccountModeTransition(values)) return accountTransitionPayload(values) !== null;
  return accountOpeningValueAllowed(values);
}

function csvPreviewErrorCount(csv: WealthWireSnapshot['csv']): number {
  const rowErrors = csv.previewRows?.filter(row => Boolean(row.error)).length ?? 0;
  return Math.max(csv.errors.length, rowErrors);
}

function csvPreviewDuplicateCount(csv: WealthWireSnapshot['csv']): number {
  const rowDuplicates = csv.previewRows?.filter(row => Boolean(row.duplicateOf)).length ?? 0;
  return Math.max(csv.duplicates.length, rowDuplicates);
}

function csvCommitReady(csv: WealthWireSnapshot['csv']): boolean {
  return Boolean(csv.previewId && csv.revision !== null && csv.revision !== undefined && (csv.validRowIds?.length ?? 0) > 0 && csvPreviewErrorCount(csv) === 0);
}

function canSubmitOperation(action: string, values: OperationValues, csv: WealthWireSnapshot['csv'], instrument: CanonicalInstrument, accounts: WealthWireSnapshot['accounts']): boolean {
  const hasInstrument = instrument.exchange.length > 0 && instrument.ticker.length > 0 && values.currency.length === 3;
  const hasDate = isIsoDate(values.date);
  if (['correction', 'reversal'].includes(action) && values.targetEvent === null) return false;
  if (action === 'reversal') return hasDate;
  if (action === 'account') return canSubmitAccount(values);
  if (action === 'instrument') return hasInstrument;
  if (action === 'valuation') return Boolean(values.accountId && hasDate && parseMinor(values.priceMinor, values.currency) !== null && (values.valuationTarget === 'account' || hasInstrument));
  if (action === 'event' || action === 'correction') {
    if (!values.accountId || !hasDate) return false;
    const account = accountForEvent(accounts, values.accountId);
    if (!account || (eventRequiresHoldings(values.eventKind) && account.mode !== 'holdings')) return false;
    if (['opening_position', 'buy', 'sell'].includes(values.eventKind) && (!hasInstrument || parseQuantity(values.quantity) === null)) return false;
    if (values.eventKind === 'split' && (!hasInstrument || parseQuantity(values.quantity) === null || parseInteger(values.numerator) === null || parseInteger(values.denominator) === null)) return false;
    if (values.eventKind === 'transfer') {
      const destination = accountForEvent(accounts, values.toAccountId);
      const validAccounts = destination && destination.id !== account.id && destination.mode === account.mode;
      const positionTransfer = values.transferKind === 'position';
      return Boolean(validAccounts && (!positionTransfer || account.mode === 'holdings') && (positionTransfer ? hasInstrument && parseQuantity(values.quantity) !== null : parseMinor(values.amountMinor, values.currency) !== null));
    }
    return !['opening_cash', 'contribution', 'withdrawal', 'dividend', 'withholding', 'fee', 'transfer', 'buy', 'sell'].includes(values.eventKind) || parseMinor(values.amountMinor, values.currency) !== null;
  }
  if (action === 'quote-save') return values.quoteKey.trim().length > 0;
  if (action === 'quote-refresh') return hasInstrument;
  if (action === 'csv-preview') return values.csvText.trim().length > 0;
  if (action === 'csv-commit') return csvCommitReady(csv);
  return true;
};
function operationHint(action:string,values:OperationValues,instrument:CanonicalInstrument,accounts:WealthWireSnapshot['accounts'],csv:WealthWireSnapshot['csv']):string {
  if (['correction','reversal'].includes(action) && !values.targetEvent) return 'Choose an existing event.';
  if (action==='account') {
    if (!values.accountName.trim()) return 'Enter an account name.';
    if (values.currency.length!==3) return 'Enter a three-letter currency.';
    if (!accountModeAllowed(values)) return 'Choose a compatible account type and mode.';
    if (!accountLinkAllowed(values)) return 'Choose an Activity account to link.';
    if (isAccountModeTransition(values) && !isIsoDate(values.effectiveDate)) return 'Enter a valid effective date.';
    if (!accountOpeningValueAllowed(values)) return 'Check the opening value and its date.';
    return 'Check the opening cash or position details.';
  }
  if (['instrument','quote-refresh'].includes(action)) return 'Enter an exchange, ticker, and three-letter currency.';
  if (action==='reversal') return 'Enter a valid reversal date.';
  if (action==='valuation') {
    if (!values.accountId) return 'Choose an account.';
    if (!isIsoDate(values.date)) return 'Enter a valid observation date.';
    if (parseMinor(values.priceMinor,values.currency)===null) return 'Enter a valid balance or price and currency.';
    return 'Enter an exchange, ticker, and three-letter currency.';
  }
  if (action==='event'||action==='correction') return eventHint(values,instrument,accounts);
  if (action==='quote-save') return 'Enter a quote provider key.';
  if (action==='csv-preview') return csv.previewId?'Review the preview, then choose Commit CSV when ready.':'Choose a CSV file or paste CSV rows to preview.';
  if (action==='csv-commit') return 'Preview valid rows and resolve errors before committing.';
  return 'Review the required fields before saving.';
}
function eventHint(values:OperationValues,instrument:CanonicalInstrument,accounts:WealthWireSnapshot['accounts']):string {
  if (!values.accountId) return 'Choose an account.';
  if (!isIsoDate(values.date)) return 'Enter a valid event date.';
  const account=accountForEvent(accounts,values.accountId);
  if (!account || (eventRequiresHoldings(values.eventKind)&&account.mode!=='holdings')) return 'Choose a compatible account.';
  const hasInstrument=Boolean(instrument.exchange && instrument.ticker && values.currency.length===3);
  const positionTransfer=values.eventKind==='transfer'&&values.transferKind==='position';
  if (['opening_position','buy','sell','split'].includes(values.eventKind)||positionTransfer) {
    if (!hasInstrument) return 'Enter an exchange, ticker, and three-letter currency.';
    if (parseQuantity(values.quantity)===null) return 'Enter a valid quantity greater than zero.';
  }
  if (values.eventKind==='split' && (parseInteger(values.numerator)===null||parseInteger(values.denominator)===null)) return 'Enter the split numerator and denominator.';
  if (values.eventKind==='transfer') {
    const destination=accountForEvent(accounts,values.toAccountId);
    if (!destination||destination.id===account.id||destination.mode!==account.mode) return 'Choose a different compatible destination account.';
    if (positionTransfer&&account.mode!=='holdings') return 'Choose a holdings account for a position transfer.';
  }
  return 'Enter a valid amount and currency.';
}

function AccountKindPicker({ dark, values, setters }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Account kind")}</Copy><View style={styles.actionRow}>{['brokerage', 'manual_asset', 'debt', 'linked_bank'].map(kind => <Action key={kind} dark={dark} label={kind.replace('_', ' ')} selected={values.accountKind === kind} onPress={() => setters.setAccountKind(kind)}/>)}</View></>;
}

function AccountModePicker({ dark, values, setters }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const aggregateOnly = values.accountKind !== 'brokerage';
  return <><Copy dark={dark} heading>{translateUi("How to track value")}</Copy><View style={styles.actionRow}><Action dark={dark} label={translateUi("Holdings (securities + cash)")} selected={values.accountMode === 'holdings'} disabled={aggregateOnly} onPress={() => setters.setAccountMode('holdings')}/><Action dark={dark} label={translateUi("Aggregate (one dated value)")} selected={values.accountMode === 'aggregate'} onPress={() => setters.setAccountMode('aggregate')}/></View>{aggregateOnly ? <Copy dark={dark} muted>{translateUi("Holdings are available for brokerage accounts.")}</Copy> : null}</>;
}

function AccountLinkPicker({ dark, bankAccounts, values, setters }: Pick<OperationEditorProps, 'dark' | 'bankAccounts' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  if (values.accountKind !== 'linked_bank') return null;
  return <><Copy dark={dark} muted>{translateUi("Linked bank accounts stay aggregate and use a confirmed Activity account.")}</Copy>{bankAccounts.length ? <View style={styles.actionRow}>{bankAccounts.map(account => <Action key={account.id} dark={dark} label={translateUi("Link {value1}{value2}{value3}", {value1: String(account.name), value2: String(account.institution ? ` · ${account.institution}` : ''), value3: String(account.currencies.length ? ` · ${account.currencies.join(', ')}` : '')})} selected={values.linkedBankAccountId === account.id} onPress={() => { setters.setLinkedBankAccountId(account.id); setters.setCurrency(account.currencies[0] ?? values.currency); }}/>)}</View> : <Copy dark={dark} muted>{translateUi("No Activity accounts are available to link. Refresh Activity and try again.")}</Copy>}</>;
}

function OpeningPositionEditor({ dark, instruments, values, setters }: Pick<OperationEditorProps, 'dark' | 'instruments' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const setField = <K extends keyof OpeningPositionValues>(key: K, value: OpeningPositionValues[K]) => setters.setOpeningPosition(current => ({ ...current, [key]: value }));
  const position = values.openingPosition;
  return <><Copy dark={dark} heading>{translateUi("Opening position (optional)")}</Copy><InstrumentFields dark={dark} options={instruments} exchange={position.exchange} ticker={position.ticker} type={position.type} currency={position.currency} setExchange={value => setField('exchange', value)} setTicker={value => setField('ticker', value)} setType={value => setField('type', value)} setCurrency={value => setField('currency', value)}/><Field dark={dark} numeric label={translateUi("Opening quantity")} value={position.quantity} onChange={value => setField('quantity', value)}/><Field dark={dark} numeric label={translateUi("Opening basis (optional, for example 980.00)")} value={position.basis} onChange={value => setField('basis', value)}/><Field dark={dark} numeric label={translateUi("Opening dated price (optional, for example 125.00)")} value={position.price} onChange={value => setField('price', value)}/></>;
}

function AccountTransitionFields({ dark, instruments, values, setters }: Pick<OperationEditorProps, 'dark' | 'instruments' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const transitioning = isAccountModeTransition(values);
  const holdings = values.accountMode === 'holdings';
  if (!transitioning && !holdings) return <><Field dark={dark} numeric label={translateUi("Opening value (optional, for example 1250.00)")} value={values.openingAmountMinor} onChange={setters.setOpeningAmountMinor}/><DateField validate dark={dark} label={translateUi("Opening date (YYYY-MM-DD)")} value={values.effectiveDate} onChange={setters.setEffectiveDate}/></>;
  if (!transitioning) return <Copy dark={dark} muted>{translateUi("After saving the account, record dated opening cash or positions.")}</Copy>;
  return <><Copy dark={dark} heading>{translateUi("Change how value is tracked")}</Copy><Copy dark={dark} muted>{holdings ? translateUi("From the effective date, Wealth uses securities and cash to value this account.") : translateUi("From the effective date, Wealth uses a single dated balance for this account.")}</Copy><DateField validate dark={dark} label={translateUi("Effective date (YYYY-MM-DD)")} value={values.effectiveDate} onChange={setters.setEffectiveDate}/>{holdings ? <><Field dark={dark} numeric label={translateUi("Opening cash (for example 1250.00)")} value={values.openingAmountMinor} onChange={setters.setOpeningAmountMinor}/><OpeningPositionEditor dark={dark} instruments={instruments} values={values} setters={setters}/></> : <Field dark={dark} numeric label={translateUi("Opening aggregate value (for example 1250.00)")} value={values.openingAmountMinor} onChange={setters.setOpeningAmountMinor}/>}</>;
}

function AccountEditor({ dark, accounts, bankAccounts, instruments, values, setters, onExistingAccount }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'bankAccounts' | 'instruments' | 'values' | 'setters' | 'onExistingAccount'>) {
  const {t:translateUi}=useMobileLanguage();

  const startNew = () => { setters.setAccountId(''); setters.setAccountIdSuffix(newDraftId()); setters.setAccountName(''); setters.setAccountKind('brokerage'); setters.setAccountMode('holdings'); setters.setLinkedBankAccountId(''); setters.setOpeningAmountMinor(''); setters.setEffectiveDate(''); setters.setOpeningPosition(defaultOpeningPosition()); };
  return <><Copy dark={dark} heading>{translateUi("Existing account")}</Copy><AccountPicker dark={dark} accounts={accounts} selected={values.accountId} onSelect={id => onExistingAccount?.(id)}/><Action dark={dark} label={translateUi("Start a new Wealth account")} onPress={startNew}/><Field dark={dark} label={translateUi("Account name")} value={values.accountName} onChange={setters.setAccountName}/><AccountKindPicker dark={dark} values={values} setters={setters}/><AccountModePicker dark={dark} values={values} setters={setters}/><AccountLinkPicker dark={dark} bankAccounts={bankAccounts} values={values} setters={setters}/><Field dark={dark} label={translateUi("Account currency")} value={values.currency} onChange={value => setters.setCurrency(value.toUpperCase())}/><AccountTransitionFields dark={dark} instruments={instruments} values={values} setters={setters}/></>;
}

function InstrumentEditor({ dark, values, setters, options = [] }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters'> & { options?: CanonicalInstrument[] }) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Canonical instrument")}</Copy><InstrumentFields dark={dark} options={options} exchange={values.exchange} ticker={values.ticker} type={values.instrumentType} currency={values.currency} setExchange={setters.setExchange} setTicker={setters.setTicker} setType={setters.setInstrumentType} setCurrency={setters.setCurrency}/></>;
}

function ValuationEditor({ dark, accounts, instruments, values, setters }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'instruments' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Dated balance or price")}</Copy><View style={styles.actionRow}><Action dark={dark} label={translateUi("Account balance")} selected={values.valuationTarget === 'account'} onPress={() => setters.setValuationTarget('account')}/><Action dark={dark} label={translateUi("Instrument price")} selected={values.valuationTarget === 'instrument'} onPress={() => setters.setValuationTarget('instrument')}/></View><Copy dark={dark} heading>{translateUi("Account")}</Copy><AccountPicker dark={dark} accounts={accounts} selected={values.accountId} onSelect={setters.setAccountId}/>{values.valuationTarget === 'instrument' ? <InstrumentFields dark={dark} options={instruments} exchange={values.exchange} ticker={values.ticker} type={values.instrumentType} currency={values.currency} setExchange={setters.setExchange} setTicker={setters.setTicker} setType={setters.setInstrumentType} setCurrency={setters.setCurrency}/> : <Field dark={dark} label={translateUi("Account currency")} value={values.currency} onChange={value => setters.setCurrency(value.toUpperCase())}/>}<DateField validate dark={dark} label={translateUi("Dated observation (YYYY-MM-DD)")} value={values.date} onChange={setters.setDate}/><Field dark={dark} numeric label={values.valuationTarget === 'account' ? translateUi("Balance (for example 1250.00)") : translateUi("Price (for example 125.00)")} value={values.priceMinor} onChange={setters.setPriceMinor}/></>;
}

function QuoteEditor({ dark, values, setters, instruments, action }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters' | 'instruments'> & { action: string }) {
  const {t:translateUi}=useMobileLanguage();

  if (action === 'quote-save') return <Field dark={dark} label={translateUi("Optional Alpha Vantage quote key (kept in native memory)")} value={values.quoteKey} onChange={setters.setQuoteKey} secure/>;
  return <><Copy dark={dark} heading>{translateUi("Instrument to refresh")}</Copy><InstrumentEditor dark={dark} options={instruments} values={values} setters={setters}/></>;
}

function csvAccountNames(csv: WealthWireSnapshot['csv'], accounts: WealthWireSnapshot['accounts']) {
  const names = new Map(accounts.map(account => [account.id, account.name]));
  for (const row of csv.previewRows ?? []) {
    const account = row.record?.account;
    if (!account || typeof account !== 'object') continue;
    if (!('id' in account) || !('name' in account)) continue;
    if (typeof account.id === 'string' && typeof account.name === 'string') names.set(account.id, account.name);
  }
  return names;
}

function CsvPreviewRow({ dark, row, names }: { dark: boolean; row: NonNullable<WealthWireSnapshot['csv']['previewRows']>[number]; names: ReadonlyMap<string, string> }) {
  const {t:translateUi,language}=useMobileLanguage();

  const name = (id: unknown) => names.get(String(id)) ?? translateUi("Account unavailable");
  const account = row.event?.kind === 'transfer'
    ? `${name(row.event.fromAccountId)} → ${name(row.event.toAccountId)}`
    : row.accountId ? name(row.accountId) : translateUi("Account not provided");
  const state = row.error ? translateUi("Error: {value1}", {value1: row.error}) : row.duplicateOf ? translateUi("Duplicate of {value1}", {value1: row.duplicateOf}) : translateUi("Ready");
  const details = row.transition ? csvTransitionDetails(translateUi, language, row.transition) : String(row.details ?? translateUi("Details unavailable"));
  return <Copy dark={dark} key={row.rowId}>{translateUi("Row {value1} · {value2} · {value3} · {value4} · {value5} · {value6}", {value1: String(row.rowIndex + 1), value2: String(row.date ?? translateUi("Date unavailable")), value3: String(row.kind ?? row.recordType ?? 'unmapped'), value4: String(account), value5: details, value6: String(state)})}</Copy>;
}

type CsvTransition = NonNullable<NonNullable<WealthWireSnapshot['csv']['previewRows']>[number]['transition']>;
// The mode comes from the server (aggregate or holdings). Say it in the account language, never in English.
function modeWord(t:ReturnType<typeof useMobileLanguage>['t'], mode:string):string {
  if(mode==='aggregate')return t("aggregate mode");
  if(mode==='holdings')return t("holdings mode");
  return t("{value1} mode", {value1: mode});
}
function csvTransitionDetails(t:ReturnType<typeof useMobileLanguage>['t'], language:ReturnType<typeof useMobileLanguage>['language'], transition:CsvTransition):string {
  const fromMode = modeWord(t, transition.fromMode), toMode = modeWord(t, transition.toMode);
  const accountSuffix = transition.accountId ? t("Account {value1} · {value2} → {value3} · effective {value4}", {value1: transition.accountId, value2: fromMode, value3: toMode, value4: transition.effectiveDate ?? ''}) : transition.effectiveDate ? t("{value1} → {value2} · effective {value3}", {value1: fromMode, value2: toMode, value3: transition.effectiveDate}) : t("{value1} → {value2}", {value1: fromMode, value2: toMode});
  const opening = transition.openingPositions > 0 ? translatePlural(language, {one:' · {count} opening position', other:' · {count} opening positions'}, transition.openingPositions) : transition.openingCash ? t(" · opening cash") : transition.openingValue ? t(" · opening value") : '';
  return accountSuffix + opening;
}

const defaultCanonicalHeaders = [
  'record_type', 'id', 'source_id', 'date', 'effective_date', 'kind', 'account_id', 'from_account_id', 'to_account_id',
  'from_mode', 'to_mode', 'opening_cash_minor', 'opening_value_minor', 'opening_positions_json', 'transition_json',
  'exchange', 'ticker', 'type', 'currency', 'quantity', 'amount_minor', 'price_minor', 'memo', 'linked_bank_source_id',
];

function CsvHeaderPicker({ dark, canonical, current, sourceHeaders, onChoose, onClose }: { dark: boolean; canonical: string | null; current: string | null | undefined; sourceHeaders: string[]; onChoose: (source: string | null) => void; onClose: () => void }) {
  const {t:translateUi}=useMobileLanguage();

  const [query, setQuery] = useState('');
  useEffect(() => { if (!canonical) setQuery(''); }, [canonical]);
  if (!canonical) return null;
  const normalizedQuery = query.trim().toLowerCase();
  const matchingHeaders = sourceHeaders.filter(header => header.toLowerCase().includes(normalizedQuery));
  const headers = current && !matchingHeaders.includes(current) ? [current, ...matchingHeaders] : matchingHeaders;
  const colors = palette(dark);
  return <>
        <Copy dark={dark} heading>{translateUi("Choose source column")}</Copy>
        <Copy dark={dark} muted>{canonical}</Copy>
        <TextInput accessibilityLabel={translateUi("Search source columns")} value={query} onChangeText={setQuery} placeholder={translateUi("Search source columns")} placeholderTextColor={colors.muted} style={[styles.input, styles.mappingSearch, { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.background }]}/>
        <ScrollView accessibilityRole="list" accessibilityLabel={translateUi("Source columns for {value1}", {value1: String(canonical)})} style={styles.mappingOptions} contentContainerStyle={styles.mappingOptionsContent} keyboardShouldPersistTaps="handled">
          <Action dark={dark} label={translateUi("Not mapped for {value1}", {value1: String(canonical)})} selected={!current} onPress={() => onChoose(null)}/>
          {headers.map(source => <Action key={source} dark={dark} label={translateUi("{value1} for {value2}", {value1: String(source), value2: String(canonical)})} selected={current === source} onPress={() => onChoose(source)}/>) }
          {!headers.length ? <Copy dark={dark} muted>{translateUi("No source columns match this search.")}</Copy> : null}
        </ScrollView>
        <Action dark={dark} label={translateUi("Close source column picker")} onPress={onClose}/>
  </>;
}

function CsvMappingDisclosure({ dark, expanded, matchedCount, total, onToggle,onActivate }: { dark: boolean; expanded: boolean; matchedCount: number; total: number; onToggle: () => void; onActivate:(ref:FocusTarget)=>void }) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark),ref=useRef<React.ComponentRef<typeof View>>(null);
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={translateUi("Show CSV column mapping")} accessibilityState={{ expanded }} onPress={()=>{if(!expanded)onActivate(ref);onToggle();}} android_ripple={{color:colors.ripple}} style={styles.mappingDisclosure}>
    <View style={styles.mappingDisclosureText}><Copy dark={dark} heading>{translateUi("Column mapping")}</Copy><Text style={[styles.mappingSummary, { color: colors.muted }]}>{matchedCount} {translateUi("of")} {total} {translateUi("fields matched · optional")}</Text></View>
    <Text style={[styles.mappingDisclosureAction, { color: colors.accent }]}>{expanded ? translateUi("Hide") : translateUi("Show")}</Text>
  </Pressable>;
}

function CsvMappingRows({ dark, canonicalHeaders, mapping, onSelect }: { dark: boolean; canonicalHeaders: string[]; mapping: WealthCsvMapping; onSelect: (canonical: string) => void }) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark);
  return <>{canonicalHeaders.map(canonical => {
    const current = mapping[canonical] ?? null;
    return <Pressable key={canonical} accessibilityRole="button" accessibilityLabel={translateUi("Choose source column for {value1}", {value1: String(canonical)})} onPress={() => onSelect(canonical)} android_ripple={{color:colors.ripple}} style={[styles.mappingSelector, { borderColor: colors.inputBorder, backgroundColor: colors.background }]}>
      <Text style={[styles.mappingField, { color: colors.muted }]}>{canonical}</Text>
      <Text style={[styles.mappingCurrent, { color: colors.text }]}>{current ?? translateUi("Not mapped")}</Text>
    </Pressable>;
  })}</>;
}

function CsvMappingDetails({ dark, canonicalHeaders, mapping, onSelect, canRemap, onRemap }: { dark: boolean; canonicalHeaders: string[]; mapping: WealthCsvMapping; onSelect: (canonical: string) => void; canRemap: boolean; onRemap?: (mapping: WealthCsvMapping) => void }) {
  const {t:translateUi}=useMobileLanguage();

  return <View style={styles.mappingExpanded}>
    <Copy dark={dark} muted>{translateUi("Use a custom mapping only when the selected file uses different headers. Choose one source column per field, then re-preview.")}</Copy>
    <CsvMappingRows dark={dark} canonicalHeaders={canonicalHeaders} mapping={mapping} onSelect={onSelect}/>
    <Action dark={dark} label={translateUi("Re-preview mapped CSV")} disabled={!canRemap} onPress={() => onRemap?.(mapping)}/>
  </View>;
}

function csvEditorMapping(csv: WealthWireSnapshot['csv'], mapping: WealthCsvMapping): WealthCsvMapping {
  const headers = new Set(csv.sourceHeaders ?? []);
  const canonicalHeaders = csv.canonicalHeaders?.length ? csv.canonicalHeaders : defaultCanonicalHeaders;
  const resolved: Record<string, string | null> = { ...mapping };
  canonicalHeaders.forEach(canonical => {
    if (resolved[canonical] === undefined && headers.has(canonical)) resolved[canonical] = canonical;
  });
  return resolved;
}

function CsvMappingPanel({dark, activeCanonical, mapping, sourceHeaders, canonicalHeaders, canRemap, choose, closePicker, close, onSelect, onRemap}: {dark:boolean; activeCanonical:string|null; mapping:WealthCsvMapping; sourceHeaders:string[]; canonicalHeaders:string[]; canRemap:boolean; choose:(source:string|null)=>void; closePicker:()=>void; close:()=>void; onSelect:(value:string)=>void; onRemap?:(mapping:WealthCsvMapping)=>void}) {
  const {t:translateUi}=useMobileLanguage();

  const reducedMotion=useContext(ReducedMotionContext),colors=palette(dark);
  return <Modal transparent visible animationType={reducedMotion?'none':'fade'} onRequestClose={activeCanonical?closePicker:close}>
    <KeyboardAvoidingView behavior="padding" style={[styles.mappingModalBackdrop,{backgroundColor:colors.scrim}]}><Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss column mapping")} onPress={activeCanonical?closePicker:close} style={StyleSheet.absoluteFill}/><View accessibilityViewIsModal style={[styles.mappingModal,{backgroundColor:colors.surface,borderColor:colors.border}]}>
      {activeCanonical?<CsvHeaderPicker dark={dark} canonical={activeCanonical} current={mapping[activeCanonical]} sourceHeaders={sourceHeaders} onChoose={choose} onClose={closePicker}/>:<><Copy dark={dark} heading>{translateUi("Column mapping")}</Copy><ScrollView keyboardShouldPersistTaps="handled"><CsvMappingDetails dark={dark} canonicalHeaders={canonicalHeaders} mapping={mapping} onSelect={onSelect} canRemap={canRemap} onRemap={value=>{onRemap?.(value);close();}}/></ScrollView><Action dark={dark} label={translateUi("Close column mapping")} onPress={close}/></>}
    </View></KeyboardAvoidingView>
  </Modal>;
}

function CsvMappingEditor({ dark, csv, mapping, onChange, onRemap, canRemap }: { dark: boolean; csv: WealthWireSnapshot['csv']; mapping: WealthCsvMapping; onChange: (mapping: WealthCsvMapping) => void; onRemap?: (mapping: WealthCsvMapping) => void; canRemap: boolean }) {
  const sourceHeaders = csv.sourceHeaders ?? [];
  const canonicalHeaders = csv.canonicalHeaders?.length ? csv.canonicalHeaders : defaultCanonicalHeaders;
  const [expanded, setExpanded] = useState(false);
  const [activeCanonical, setActiveCanonical] = useState<string | null>(null);
  const {remember}=useAccessibilityReturnFocus(expanded);
  if (!sourceHeaders.length) return null;
  const matchedCount = canonicalHeaders.filter(canonical => typeof mapping[canonical] === 'string' && sourceHeaders.includes(mapping[canonical] as string)).length;
  const choose = (source: string | null) => {
    if (!activeCanonical) return;
    onChange({ ...mapping, [activeCanonical]: source });
    setActiveCanonical(null);
  };
  return <View style={[styles.mapping, { borderColor: palette(dark).border, backgroundColor: palette(dark).surface }]}>
    <CsvMappingDisclosure onActivate={remember} dark={dark} expanded={expanded} matchedCount={matchedCount} total={canonicalHeaders.length} onToggle={() => setExpanded(value => !value)}/>
    {expanded ? <CsvMappingPanel dark={dark} activeCanonical={activeCanonical} mapping={mapping} sourceHeaders={sourceHeaders} canonicalHeaders={canonicalHeaders} canRemap={canRemap} choose={choose} closePicker={()=>setActiveCanonical(null)} close={()=>setExpanded(false)} onSelect={setActiveCanonical} onRemap={onRemap}/> : null}
  </View>;
}

function csvCountLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function CsvPreviewErrors({ dark, csv }: { dark: boolean; csv: WealthWireSnapshot['csv'] }) {
  const { t, language } = useMobileLanguage();
  const rows = csv.previewRows?.filter(row => row.error) ?? [];
  const portfolio = new Set(portfolioIssues(rows, csv.errors));
  return <>
    {rows.length > 0 && <Copy dark={dark} error>{csvCountLabel(rows.length, 'row error')} {t("found. Fix the source or mapping before committing.")}</Copy>}
    {Array.from(portfolio, message => <Copy key={message} dark={dark} error>{wealthLabel(language, "portfolio")} · {message}</Copy>)}
  </>;
}

function CsvPreviewSummary({ dark, csv, onCommit, commitDisabled }: { dark: boolean; csv: WealthWireSnapshot['csv']; onCommit?: () => void; commitDisabled?: boolean }) {
  const {t:translateUi}=useMobileLanguage();

  const duplicates = csvPreviewDuplicateCount(csv);
  const validRows = csv.validRowIds?.length ?? 0;
  const hasPreview = Boolean(csv.previewId && csv.revision !== null && csv.revision !== undefined);
  const colors = palette(dark);
  return <View accessibilityRole="summary" style={[styles.csvSummary, { borderColor: colors.border, backgroundColor: colors.surface }]}>
    <Copy dark={dark} heading>{translateUi("Preview status")}</Copy>
    <Copy dark={dark} muted>{hasPreview ? translateUi("{value1} rows ready to commit · {value2} staged", {value1: String(validRows), value2: String(csv.rowCount)}) : translateUi("Choose a Wealth CSV file or preview pasted rows to continue.")}</Copy>
    <CsvPreviewErrors dark={dark} csv={csv}/>
    {duplicates ? <Copy dark={dark} muted>{csvCountLabel(duplicates, 'duplicate candidate')} {translateUi("will stay excluded from this commit.")}</Copy> : null}
    {onCommit ? <Action dark={dark} label={translateUi("Commit previewed Wealth CSV")} disabled={Boolean(commitDisabled)} onPress={onCommit}/> : null}
  </View>;
}

function previewMapping(csv: WealthWireSnapshot['csv'],draft: WealthCsvMapping) {
  const checked = csvEditorMapping(csv,csv.mapping ?? {});
  const mapping = csvEditorMapping(csv, Object.keys(draft).length ? draft : checked);
  const changed = Object.keys(mapping).some(key=>mapping[key]!==checked[key]);
  return {mapping,changed};
}

function CsvImportActions({dark,onCsvImport,onCsvTemplate}: Pick<OperationEditorProps, 'dark'|'onCsvImport'|'onCsvTemplate'>) {
  const {t}=useMobileLanguage();
  return <View style={styles.actionRow}>
    <Action dark={dark} label={t("Choose Wealth CSV file")} disabled={!onCsvImport} onPress={()=>onCsvImport?.()}/>
    <Action dark={dark} label={t("Save Wealth CSV template")} disabled={!onCsvTemplate} onPress={()=>onCsvTemplate?.()}/>
  </View>;
}

function CsvEditor({ dark, accounts, csv, csvSourceOperationId, values, setters, onCsvImport, onCsvRemap, onCsvTemplate, action, onSubmit, submitDisabled }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'csv' | 'csvSourceOperationId' | 'values' | 'setters' | 'onCsvImport' | 'onCsvRemap' | 'onCsvTemplate' | 'onSubmit' | 'submitDisabled'> & { action: string }) {
  const {t:translateUi,language}=useMobileLanguage();

  const [pasteExpanded, setPasteExpanded] = useState(false);
  const {mapping,changed} = previewMapping(csv,values.csvMapping);
  const names = useMemo(() => csvAccountNames(csv, accounts), [csv, accounts]);
  const colors = palette(dark);
  return <>
    <Copy dark={dark} heading>{translateUi("Import from file")}</Copy>
    <Copy dark={dark} muted>{wealthLabel(language,"fileHelp")}</Copy>
    <CsvImportActions dark={dark} onCsvImport={onCsvImport} onCsvTemplate={onCsvTemplate}/>
    <CsvPreviewSummary dark={dark} csv={csv} onCommit={action === 'csv-commit' ? onSubmit : undefined} commitDisabled={submitDisabled || changed}/>
    {changed && <Copy dark={dark} muted>{wealthLabel(language,"recheck")}</Copy>}
    <Pressable accessibilityRole="button" accessibilityLabel={translateUi("Show paste CSV option")} accessibilityState={{ expanded: pasteExpanded }} onPress={() => setPasteExpanded(value => !value)} android_ripple={{color:colors.ripple}} style={styles.csvPasteDisclosure}>
      <Text style={[styles.mappingDisclosureAction, { color: colors.accent }]}>{pasteExpanded ? translateUi("Hide") : translateUi("Show")} {translateUi("paste CSV")}</Text>
    </Pressable>
    {pasteExpanded ? <Field dark={dark} label={translateUi("Paste CSV rows")} value={values.csvText} onChange={setters.setCsvText} multiline placeholder="record_type,id,source_id,date,kind,account_id,currency,amount_minor"/> : null}
    <CsvMappingEditor dark={dark} csv={csv} mapping={mapping} onChange={setters.setCsvMapping} onRemap={onCsvRemap} canRemap={Boolean(csvSourceOperationId && onCsvRemap)}/>
    {csv.previewRows?.slice(0, 25).map(row => <CsvPreviewRow dark={dark} key={row.rowId} row={row} names={names}/>)}
  </>;
}

function EventKindPicker({ dark, values, setters }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  return <><Copy dark={dark} heading>{translateUi("Replacement event type")}</Copy><View style={styles.actionRow}>{eventKinds.map(kind => <Action key={kind} dark={dark} label={kind.replaceAll('_', ' ')} selected={values.eventKind === kind} onPress={() => setters.setEventKind(kind)}/>)}</View></>;
}

function EventAccountFields({ dark, accounts, values, setters }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const requiresHoldings = eventRequiresHoldings(values.eventKind);
  return <><Copy dark={dark} heading>{translateUi("Account")}</Copy><Copy dark={dark} muted>{requiresHoldings ? translateUi("This event is available only in a holdings account.") : translateUi("Opening cash and cash transfers can use aggregate or holdings accounts.")}</Copy><AccountPicker dark={dark} accounts={accounts} selected={values.accountId} filter={account => !requiresHoldings || account.mode === 'holdings'} onSelect={setters.setAccountId}/><DateField validate dark={dark} label={translateUi("Event date (YYYY-MM-DD)")} value={values.date} onChange={setters.setDate}/></>;
}

function EventInstrumentOrCurrency({ dark, instruments, values, setters }: Pick<OperationEditorProps, 'dark' | 'instruments' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const positionTransfer = values.eventKind === 'transfer' && values.transferKind === 'position';
  return instrumentEventKinds.has(values.eventKind) || positionTransfer ? <InstrumentFields dark={dark} options={instruments} exchange={values.exchange} ticker={values.ticker} type={values.instrumentType} currency={values.currency} setExchange={setters.setExchange} setTicker={setters.setTicker} setType={setters.setInstrumentType} setCurrency={setters.setCurrency}/> : <Field dark={dark} label={translateUi("Event currency")} value={values.currency} onChange={value => setters.setCurrency(value.toUpperCase())}/>;
}

function EventValueFields({ dark, values, setters }: Pick<OperationEditorProps, 'dark' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const needsQuantity = ['opening_position', 'buy', 'sell', 'split'].includes(values.eventKind) || (values.eventKind === 'transfer' && values.transferKind === 'position');
  const needsAmount = ['opening_cash', 'buy', 'sell', 'dividend', 'withholding', 'fee', 'contribution', 'withdrawal'].includes(values.eventKind) || (values.eventKind === 'transfer' && values.transferKind === 'cash');
  return <>{needsQuantity ? <Field dark={dark} numeric label={translateUi("Quantity")} value={values.quantity} onChange={setters.setQuantity}/> : null}{needsAmount ? <Field dark={dark} numeric label={translateUi("Amount (for example 125.00)")} value={values.amountMinor} onChange={setters.setAmountMinor}/> : null}{values.eventKind === 'split' ? <><Field dark={dark} numeric label={translateUi("Split numerator")} value={values.numerator} onChange={setters.setNumerator}/><Field dark={dark} numeric label={translateUi("Split denominator")} value={values.denominator} onChange={setters.setDenominator}/></> : null}</>;
}

function EventTransferFields({ dark, accounts, values, setters }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'values' | 'setters'>) {
  const {t:translateUi}=useMobileLanguage();

  const source = accountForEvent(accounts, values.accountId);
  return values.eventKind === 'transfer' ? <><Copy dark={dark} heading>{translateUi("Transfer type")}</Copy><View style={styles.actionRow}><Action dark={dark} label={translateUi("Cash transfer")} selected={values.transferKind === 'cash'} onPress={() => setters.setTransferKind('cash')}/><Action dark={dark} label={translateUi("Position transfer")} selected={values.transferKind === 'position'} onPress={() => setters.setTransferKind('position')}/></View><Copy dark={dark} heading>{translateUi("Transfer destination")}</Copy><AccountPicker dark={dark} accounts={accounts} selected={values.toAccountId} filter={account => !source || account.mode === source.mode} onSelect={setters.setToAccountId}/></> : null;
}

function EventBankLinkFields({ dark, bankTransactions, values, setters, action }: Pick<OperationEditorProps, 'dark' | 'bankTransactions' | 'values' | 'setters'> & { action: 'event' | 'correction' }) {
  const {t:translateUi}=useMobileLanguage();

  const showBankLink = bankLinkEventKinds.has(values.eventKind) || (action === 'correction' && Boolean(values.targetEvent?.linkedBankSourceId));
  if (!showBankLink) return null;
  return <><Copy dark={dark} heading>{translateUi("Bank record link")}</Copy>{action === 'correction' && values.targetEvent?.linkedBankSourceId ? <Copy dark={dark} muted>{translateUi("The existing bank link is preserved automatically; choose another confirmed record only if this correction replaces it.")}</Copy> : null}<BankTransactionPicker dark={dark} transactions={bankTransactions} selected={values.selectedBankTransaction} onSelect={setters.setSelectedBankTransaction}/></>;
}

function EventEditor({ dark, accounts, instruments, events, bankTransactions, values, setters, action }: Pick<OperationEditorProps, 'dark' | 'accounts' | 'instruments' | 'events' | 'bankTransactions' | 'values' | 'setters'> & { action: 'event' | 'correction' }) {
  const {t:translateUi}=useMobileLanguage();

  const correction = action === 'correction';
  return <><Copy dark={dark} heading>{correction ? translateUi("Choose the event to correct") : translateUi("Event details")}</Copy>{correction ? <EventPicker dark={dark} events={events} selected={values.targetEvent} onSelect={setters.setTargetEvent}/> : null}<EventKindPicker dark={dark} values={values} setters={setters}/><EventAccountFields dark={dark} accounts={accounts} values={values} setters={setters}/><EventInstrumentOrCurrency dark={dark} instruments={instruments} values={values} setters={setters}/><EventValueFields dark={dark} values={values} setters={setters}/><EventTransferFields dark={dark} accounts={accounts} values={values} setters={setters}/><EventBankLinkFields dark={dark} bankTransactions={bankTransactions} values={values} setters={setters} action={action}/></>;
}

type EditorFactory = (props: OperationEditorProps & { action: string }) => React.ReactNode;

function ReversalEditor(props:OperationEditorProps) {
  const {t:translateUi}=useMobileLanguage();
  return <><Copy dark={props.dark} heading>{translateUi('Choose the event to reverse')}</Copy><EventPicker dark={props.dark} events={props.events} selected={props.values.targetEvent} onSelect={props.setters.setTargetEvent}/><DateField validate dark={props.dark} label={translateUi('Reversal date (YYYY-MM-DD)')} value={props.values.date} onChange={props.setters.setDate}/></>;
}

const operationEditors: Record<string, EditorFactory> = {
  account: props => <AccountEditor {...props}/>,
  instrument: props => <InstrumentEditor {...props}/>,
  valuation: props => <ValuationEditor {...props}/>,
  'quote-save': props => <QuoteEditor {...props} action="quote-save"/>,
  'quote-refresh': props => <QuoteEditor {...props} action="quote-refresh"/>,
  'csv-preview': props => <CsvEditor {...props}/>,
  'csv-commit': props => <CsvEditor {...props}/>,
  'csv-export': props => <CsvEditor {...props}/>,
  event: props => <EventEditor {...props} action="event"/>,
  correction: props => <EventEditor {...props} action="correction"/>,
  reversal: props => <ReversalEditor {...props}/>,
};

function OperationEditor(props: OperationEditorProps & { action: string }) {
  return operationEditors[props.action]?.(props) ?? null;
}

type InvestmentOperationProps = { dark: boolean; accounts: WealthWireSnapshot['accounts']; revision?: number | null; instruments: CanonicalInstrument[]; events: WealthEventRow[]; bankAccounts?: WealthBankAccount[]; bankTransactions?: WealthBankTransaction[]; initialAction?: string; csvSourceOperationId?: string | null; onCsvImport?: () => void; onCsvRemap?: (mapping: WealthCsvMapping) => void; onCsvTemplate?: () => void; onAction: (action: string, body?: string, draftId?: string) => void; quote: WealthWireSnapshot['quote']; csv: WealthWireSnapshot['csv'] };

function correctionBankTransaction(action: string, targetEvent: WealthEventRow | null, bankTransactions: WealthBankTransaction[]): WealthBankTransaction | null {
  if (action !== 'correction') return null;
  const linked = targetEvent?.linkedBankSourceId;
  return linked ? bankTransactions.find(transaction => transaction.id === linked) ?? null : null;
}

function useInvestmentOperationState(initialAction: string, accounts: WealthWireSnapshot['accounts'], bankTransactions: WealthBankTransaction[]) {
  const [action, setAction] = useState(initialAction);
  const [draftId] = useState(newDraftId);
  const [accountId, setAccountId] = useState('');
  const [accountIdSuffix, setAccountIdSuffix] = useState(newDraftId);
  const [accountName, setAccountName] = useState('');
  const [accountKind, setAccountKind] = useState('brokerage');
  const [accountMode, setAccountMode] = useState<'aggregate' | 'holdings'>('holdings');
  const [originalAccountMode, setOriginalAccountMode] = useState<'aggregate' | 'holdings' | null>(null);
  const [linkedBankAccountId, setLinkedBankAccountId] = useState('');
  const [openingAmountMinor, setOpeningAmountMinor] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [openingPosition, setOpeningPosition] = useState<OpeningPositionValues>(defaultOpeningPosition);
  const [currency, setCurrency] = useState('CAD');
  const [exchange, setExchange] = useState('TSX');
  const [ticker, setTicker] = useState('');
  const [instrumentType, setInstrumentType] = useState<'stock' | 'etf'>('stock');
  const [valuationTarget, setValuationTarget] = useState<'instrument' | 'account'>('instrument');
  const [date, setDate] = useState('');
  const [quantity, setQuantity] = useState('');
  const [amountMinor, setAmountMinor] = useState('');
  const [priceMinor, setPriceMinor] = useState('');
  const [eventKind, setEventKind] = useState('opening_cash');
  const [targetEvent, setTargetEvent] = useState<WealthEventRow | null>(null);
  const [selectedBankTransaction, setSelectedBankTransaction] = useState<WealthBankTransaction | null>(null);
  const [numerator, setNumerator] = useState('');
  const [denominator, setDenominator] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [transferKind, setTransferKind] = useState<'cash' | 'position'>('cash');
  const [quoteKey, setQuoteKey] = useState('');
  const [csvText, setCsvText] = useState('');
  const [csvMapping, setCsvMapping] = useState<WealthCsvMapping>({});
  const changeAccountMode = (value: 'aggregate' | 'holdings') => {
    setAccountMode(value);
    if (value === 'aggregate' && !accountId && !effectiveDate) setEffectiveDate(todayIsoDate());
  };
  const changeAccountKind = (value: string) => {
    setAccountKind(value);
    if (value !== 'brokerage') {
      setAccountMode('aggregate');
      if (!accountId && !effectiveDate) setEffectiveDate(todayIsoDate());
    }
  };
  const values: OperationValues = { accountId, accountIdSuffix, accountName, accountKind, accountMode, originalAccountMode, linkedBankAccountId, openingAmountMinor, effectiveDate, openingPosition, currency, exchange, ticker, instrumentType, valuationTarget, date, quantity, amountMinor, priceMinor, eventKind, targetEvent, selectedBankTransaction, numerator, denominator, toAccountId, transferKind, quoteKey, csvText, csvMapping };
  const setters: OperationSetters = { setAccountId, setAccountIdSuffix, setAccountName, setAccountKind: changeAccountKind, setAccountMode: changeAccountMode, setLinkedBankAccountId, setOpeningAmountMinor, setEffectiveDate, setOpeningPosition, setCurrency, setExchange, setTicker, setInstrumentType, setValuationTarget, setDate, setQuantity, setAmountMinor, setPriceMinor, setEventKind, setTargetEvent, setSelectedBankTransaction, setNumerator, setDenominator, setToAccountId, setTransferKind, setQuoteKey, setCsvText, setCsvMapping };
  const selectAccount = (id: string) => {
    const account = accounts.find(item => item.id === id);
    setAccountId(id);
    if (!account) return;
    setAccountName(account.name);
    setAccountKind(account.kind);
    setAccountMode(account.mode);
    setOriginalAccountMode(account.mode);
    setCurrency(account.currency ?? currency);
    setLinkedBankAccountId(account.linkedBankAccountId ?? '');
    setEffectiveDate('');
    setOpeningPosition(defaultOpeningPosition());
    const amount = (account as WealthWireSnapshot['accounts'][number] & { amountMinor?: number | null }).amountMinor;
    setOpeningAmountMinor(amount === null || amount === undefined ? '' : (amount / 100).toFixed(2));
  };
  const chooseAction = (value: string) => { setAction(value); setTargetEvent(null); setSelectedBankTransaction(null); if (value === 'account') { setAccountId(''); setOriginalAccountMode(null); setEffectiveDate(''); setOpeningPosition(defaultOpeningPosition()); if (action !== 'account') setAccountIdSuffix(newDraftId()); } };
  useEffect(() => { setAction(initialAction); }, [initialAction]);
  useEffect(() => { if (accountKind !== 'brokerage') setAccountMode('aggregate'); }, [accountKind]);
  useEffect(() => {
    const match = correctionBankTransaction(action, targetEvent, bankTransactions);
    if (match && selectedBankTransaction?.id !== match.id) setSelectedBankTransaction(match);
  }, [action, bankTransactions, selectedBankTransaction?.id, targetEvent]);
  return { action, draftId, values, setters, chooseAction, selectAccount };
}

export function InvestmentOperations({ dark, accounts, revision, instruments, events, bankAccounts = [], bankTransactions = [], initialAction = 'account', csvSourceOperationId, onCsvImport, onCsvRemap, onCsvTemplate, onAction, quote, csv }: InvestmentOperationProps) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark);
  const [choosing, setChoosing] = useState(false);
  const {remember:rememberAction}=useAccessibilityReturnFocus(choosing);
  const reducedMotion = useContext(ReducedMotionContext);
  const { action, draftId, values, setters, chooseAction, selectAccount } = useInvestmentOperationState(initialAction, accounts, bankTransactions);
  const {language}=useMobileLanguage();
  const clearMapping = setters.setCsvMapping;
  useEffect(()=>clearMapping({}),[csv.previewId,clearMapping]);
  const instrument = buildInstrument(values);
  const body = buildOperationBody(action, values, csv, instrument, revision);
  const canSubmit = canSubmitOperation(action, values, csv, instrument, accounts);
  const submit = () => onAction(action, body, draftId);
  return <View style={[styles.editor, { borderTopColor: colors.border }]}>
    <Copy dark={dark} heading>{translateUi("Manage Wealth")}</Copy>
    <Action dark={dark} label={translateUi("Choose Wealth action")} text={translateUi("Change action · {value1}", {value1: systemMessage(translateUi,titleForAction[action])})} onActivate={rememberAction} onPress={() => setChoosing(true)}/>
    <View style={styles.quickActions}>
      <Action dark={dark} label={wealthLabel(language,'files')} onPress={()=>chooseAction('csv-commit')}/>
      <Action dark={dark} label={wealthLabel(language,'quotes')} onPress={()=>chooseAction('quote-refresh')}/>
    </View>
    {choosing ? <Modal transparent visible animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={() => setChoosing(false)}><View style={[styles.mappingModalBackdrop,{backgroundColor:colors.scrim}]}><Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss action chooser")} onPress={()=>setChoosing(false)} style={StyleSheet.absoluteFill}/><View accessibilityViewIsModal style={[styles.mappingModal, { backgroundColor: colors.surface, borderColor: colors.border }]}><Copy dark={dark} heading>{translateUi("Choose an action")}</Copy><ScrollView contentContainerStyle={styles.actionRow}>{operationGroups.map(group => <View key={group.label} style={styles.actionRow}><Copy dark={dark} heading>{systemMessage(translateUi,group.label)}</Copy>{group.actions.map(value => <Action key={value} dark={dark} label={systemMessage(translateUi,titleForAction[value])} selected={value === action} onPress={() => { chooseAction(value); setChoosing(false); }}/>)}</View>)}</ScrollView><Action dark={dark} label={translateUi("Close action chooser")} onPress={() => setChoosing(false)}/></View></View></Modal> : null}
    <OperationEditor dark={dark} accounts={accounts} bankAccounts={bankAccounts} revision={revision} instruments={instruments} events={events} bankTransactions={bankTransactions} quote={quote} csv={csv} values={values} setters={setters} onCsvImport={onCsvImport} onCsvRemap={onCsvRemap} onCsvTemplate={onCsvTemplate} csvSourceOperationId={csvSourceOperationId} onExistingAccount={selectAccount} onSubmit={submit} submitDisabled={!canSubmit} action={action}/>
    {action.startsWith('quote-') ? <><Copy dark={dark} muted>{quote.configured ? translateUi("Quote key configured{value1}", {value1: String(quote.lastRefreshedAt ? ` · ${translateUi("Last refreshed {value1}", {value1: quote.lastRefreshedAt})}` : '')}) : translateUi("No quote key configured. Manual dated prices remain available.")}</Copy>{quote.error ? <Copy dark={dark} error>{translateUi("Quote provider:")} {quote.error}</Copy> : null}</> : null}
    {!canSubmit?<Copy dark={dark} muted>{systemMessage(translateUi,operationHint(action,values,instrument,accounts,csv))}</Copy>:null}
    {action === 'csv-commit' ? null : <Action dark={dark} label={systemMessage(translateUi,titleForAction[action])} disabled={!canSubmit} onPress={submit}/>}
  </View>;
}

type WealthCsvStateForEditor = WealthWireSnapshot['csv'];

function PerformanceSummary({ dark, data }: { dark: boolean; data: WealthWireSnapshot }) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark);
  const byCurrency = Object.entries(data.modifiedDietzByCurrency ?? {});
  const renderResult = (currency: string, result: WealthWireSnapshot['modifiedDietz'], singular: boolean) => <View key={currency} style={styles.actionRow}><Text style={[styles.performanceValue, { color: colors.text }]}>{result.available && result.value !== null ? `${(result.value * 100).toFixed(2)}%` : translateUi("Performance unavailable")}</Text><Text style={[styles.rowMeta, { color: colors.muted }]}>{singular ? (result.available ? translateUi("Modified Dietz for the selected dated period") : translateUi("Add complete start/end valuations and dated external flows.")) : translateUi("{value1} · Modified Dietz for the selected dated period", {value1: String(currency)})}</Text>{!singular && !result.available && <Copy dark={dark} muted>{translateUi("Add complete start/end valuations and dated external flows.")}</Copy>}</View>;
  return <View accessibilityRole="summary" style={[styles.performance, { borderColor: colors.border, backgroundColor: colors.surface }]}>{byCurrency.length ? <><Copy dark={dark} heading>{translateUi("Performance by currency")}</Copy>{byCurrency.map(([currency, result]) => renderResult(currency, result, false))}</> : renderResult('', data.modifiedDietz, true)}</View>;
}

function cashFlowLabel(flow: WealthCashFlowRow): string {
  const value = flow.eventKind ?? flow.kind ?? flow.classification;
  return value.replace(/_/g, ' ').replace(/^./, character => character.toUpperCase());
}

function cashFlowDetails(flow: WealthCashFlowRow, t: ReturnType<typeof useMobileLanguage>['t']): string {
  return [flow.merchant, flow.accountName, flow.category, transactionStatusLabel(flow.status ?? '',t), flow.linkedWealthSourceId ? 'Linked bank record' : flow.source === 'wealth' ? 'Wealth ledger record' : null, flow.linkConflict ? 'Link needs review' : null].filter((value): value is string => Boolean(value)).join(' · ');
}

function CashFlowLane({ dark, title, flows }: { dark: boolean; title: string; flows: WealthCashFlowRow[] }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors = palette(dark);
  return <View style={[styles.cashFlowLane,{borderColor:colors.border}]} accessibilityRole="list" accessibilityLabel={translateUi("{value1} list", {value1: String(title)})}>
    <Copy dark={dark} heading>{title}</Copy>
    {flows.map(flow => {
      const details = cashFlowDetails(flow,translateUi);
      const value = `${money(flow.money.amountMinor, flow.money.currency, locale)} · ${flow.includedInPerformance ? 'included' : 'excluded'} · ${flow.reason}${details ? ` · ${details}` : ''}`;
      return <View accessible accessibilityLabel={`${dayLabel(flow.date,locale)} · ${cashFlowLabel(flow)} · ${value}`} key={flow.sourceId} style={[styles.tableRow, { borderBottomColor: colors.border }]}>
        <Text style={[styles.tableKey, { color: colors.text }]}>{dayLabel(flow.date,locale)} · {cashFlowLabel(flow)}</Text>
        <Text style={[styles.tableValue, { color: colors.text }]}>{value}</Text>
      </View>;
    })}
  </View>;
}

function InvestmentCashFlowTotals({ dark, totals }: { dark: boolean; totals: NonNullable<WealthWireSnapshot['investmentCashFlowTotals']> }) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors = palette(dark);
  const entries = Object.entries(totals);
  if (!entries.length) return null;
  return <View accessibilityRole="summary" style={[styles.investmentTotals, { borderColor: colors.border, backgroundColor: colors.surface }]}>
    <Copy dark={dark} heading>{translateUi("Investment totals")}</Copy>
    {entries.map(([currency, value]) => <Text key={currency} style={[styles.rowMeta, { color: colors.text }]}>{currency} {translateUi("· income")} {money(value.incomeMinor, currency, locale)} {translateUi("· expenses")} {money(value.expenseMinor, currency, locale)} {translateUi("· fees")} {money(value.feeMinor, currency, locale)} {translateUi("· net")} {money(value.netMinor, currency, locale)}</Text>)}
  </View>;
}

export function WealthCashFlow({ dark, data, periodStart = '', periodEnd = '', periodError = '', onPeriod, onAction }: { dark: boolean; data: WealthWireSnapshot; periodStart?: string; periodEnd?: string; periodError?: string; onPeriod?: (start: string, end: string) => void; onAction: (action: string, body?: string) => void }) {
  const {t:translateUi}=useMobileLanguage();

  const colors = palette(dark);
  const [draftStart, setDraftStart] = useState(periodStart);
  const [draftEnd, setDraftEnd] = useState(periodEnd);
  const householdFlows = data.householdCashFlows ?? data.cashFlows;
  const investmentFlows = data.investmentCashFlows ?? [];
  const investmentTotals = data.investmentCashFlowTotals ?? {};
  const hasCashFlows = householdFlows.length > 0 || investmentFlows.length > 0 || Object.keys(investmentTotals).length > 0;
  useEffect(() => { setDraftStart(periodStart); setDraftEnd(periodEnd); }, [periodStart, periodEnd]);
  return <View style={styles.sectionGroup}>
    <Copy dark={dark} heading>{translateUi("Cash flow")}</Copy>
    <Copy dark={dark} muted>{translateUi("Only explicitly linked external flows affect performance. Ambiguous bank records stay visible and excluded.")}</Copy>
    <View style={styles.periodFields}><DateField validate dark={dark} label={translateUi("Period start (YYYY-MM-DD)")} value={draftStart} onChange={setDraftStart}/><DateField validate dark={dark} label={translateUi("Period end (YYYY-MM-DD)")} value={draftEnd} onChange={setDraftEnd}/><Action dark={dark} label={translateUi("Load selected period")} onPress={() => onPeriod?.(draftStart, draftEnd)}/>{periodError ? <Copy dark={dark} error>{periodError}</Copy> : null}</View>
    <PerformanceSummary dark={dark} data={data}/>
    {householdFlows.length ? <CashFlowLane dark={dark} title={translateUi("Household cash flow")} flows={householdFlows}/> : null}
    <InvestmentCashFlowTotals dark={dark} totals={investmentTotals}/>
    {investmentFlows.length ? <CashFlowLane dark={dark} title={translateUi("Investment income and expenses")} flows={investmentFlows}/> : null}
    {!hasCashFlows ? <Copy dark={dark} muted>{translateUi("No cash flows recorded yet.")}</Copy> : null}
    <View style={styles.actionRow}><Action dark={dark} label={translateUi("Record contribution or withdrawal")} onPress={() => onAction('event')}/><Action dark={dark} label={translateUi("Refresh cash flow")} onPress={() => onAction('refresh')}/></View>
  </View>;
}

export function WealthTabs({ dark, selected, onSelect }: { dark: boolean; selected: WealthView; onSelect: (view: WealthView) => void }) {
  const {t:translateUi}=useMobileLanguage();
  const colors = palette(dark);
  return <View accessibilityRole="tablist" style={styles.tabs}>{wealthTabs.map(([view, label]) => <Pressable key={view} accessibilityRole="tab" accessibilityLabel={translateUi(label)} accessibilityState={{ selected: selected === view }} onPress={() => onSelect(view)} android_ripple={{color:colors.ripple}} style={[styles.tab, view === 'investments' && styles.investmentsTab, { backgroundColor: selected === view ? colors.selected : 'transparent' }]}><Text style={[styles.tabText, { color: selected === view ? colors.accent : colors.muted }]}>{translateUi(label)}</Text></Pressable>)}</View>;
}

const wealthTabs = [['overview', 'Overview'], ['investments', 'Investments'], ['cash-flow', 'Cash flow']] as const;

export function WealthLoading({ dark }: { dark: boolean }) {
  const {t:translateUi}=useMobileLanguage();
 return <View style={styles.loading}><ActivityIndicator accessibilityLabel={translateUi("Loading Wealth")} color={palette(dark).accent}/><Copy dark={dark} muted>{translateUi("Loading your server-calculated Wealth report…")}</Copy></View>; }
export function WealthError({ dark, message, onRetry }: { dark: boolean; message: string; onRetry: () => void }) {
  const {t:translateUi}=useMobileLanguage();
 return <View style={styles.error}><Copy dark={dark} error>{message || translateUi("The Wealth service could not load this view.")}</Copy><Action dark={dark} label={translateUi("Retry Wealth")} onPress={onRetry}/></View>; }

const styles = StyleSheet.create({
  balance:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',gap:8},
  quickActions:{flexDirection:'row',flexWrap:'wrap',gap:8},
  fxSummary: { gap: 8, borderRadius: 20, padding: 16 }, fxTitle: { ...pulseText.support },
  sectionGroup: { gap: 12, paddingBottom: 28 }, heading: { ...pulseText.section, marginTop: 12 }, copy: { ...pulseText.body }, status: { gap: 6, borderRadius: 12, padding: 12 }, totalStrip: { gap: 6 }, tableRow: { padding: 12, gap: 4, borderBottomWidth: 1 }, cashFlowLane: { gap: 8, borderWidth: 1, borderRadius: 12, overflow: 'hidden' }, investmentTotals: { gap: 6, borderWidth: 1, borderRadius: 14, padding: 16 }, tableKey: { ...pulseText.support }, tableValue: { ...pulseText.support }, chartGroup: { gap: 10 }, chart: { gap: 8, paddingVertical: 8 }, chartCaption: { ...pulseText.support }, detail: { gap: 8, borderWidth: 1, borderRadius: 14, padding: 16 }, periodFields: { gap: 8 }, mapping: { gap: 10, borderWidth: 1, borderRadius: 10, padding: 12 }, mappingDisclosure: { minHeight: 48, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, mappingDisclosureText: { flex: 1, gap: 2 }, mappingDisclosureAction: { ...pulseText.support }, mappingSummary: { ...pulseText.support }, mappingExpanded: { gap: 8 }, mappingSelector: { minHeight: 52, paddingVertical: 9, paddingHorizontal: 10, borderWidth: 1, borderRadius: 12, gap: 3 }, mappingField: { ...pulseText.support }, mappingCurrent: { ...pulseText.body, lineHeight: 22 }, csvSummary: { gap: 8, borderWidth: 1, borderRadius: 10, padding: 12 }, csvPasteDisclosure: { minHeight: 48, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, mappingModalBackdrop: { flex: 1, justifyContent: 'center', padding: 18 }, mappingModal: { maxHeight: '88%', gap: 10, borderWidth: 1, borderRadius: 14, padding: 16 }, mappingSearch: { marginTop: 4 }, mappingOptions: { maxHeight: 360 }, mappingOptionsContent: { gap: 8, paddingVertical: 4 }, mappingRow: { gap: 5 }, actionRow: { gap: 8 }, action: { minHeight: 48, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 12, justifyContent: 'center' }, actionText: { ...pulseText.amount }, accountRow: { gap: 8, paddingVertical: 12, borderBottomWidth: 1 }, portfolioRow: { gap: 10, paddingVertical: 14, borderBottomWidth: 1 }, rowCopy: { gap: 4 }, rowTitle: { ...pulseText.amount }, rowMeta: { ...pulseText.support }, performance: { gap: 8, padding: 16, borderRadius: 20 }, performanceValue: { ...pulseText.section }, editor: { gap: 10, paddingTop: 18, marginTop: 12, borderTopWidth: 1 }, field: { gap: 5 }, fieldLabel: { ...pulseText.support }, input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, ...pulseText.body }, multiline: { minHeight: 112 }, loading: { minHeight: 120, gap: 12, alignItems: 'center', justifyContent: 'center' }, error: { gap: 12, paddingVertical: 16 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 12 },
  tab: { minHeight: 48, minWidth: 48, flexBasis: 80, flexGrow: 1, borderRadius: 24, paddingHorizontal: 2, justifyContent: 'center' },
  investmentsTab: { flexGrow: 1.5 },
  tabText: { ...pulseText.support, textAlign: 'center' },
});
