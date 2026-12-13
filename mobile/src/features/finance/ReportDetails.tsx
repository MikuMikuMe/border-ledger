import {translatePlural, systemMessage} from '../../../../shared/i18n';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {Copy} from '../../components/ui/FinanceCopy';
import {DetailModal} from '../../components/ui/DetailModal';
import {palette} from '../../components/ui/palette';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import type {Lens,Report,Snapshot} from './contracts';
import {formatReportAmount,sourceTotals,type LoadState,type reportView} from './model';
import {dateBasisLabel,reportPeriodLabel,reportRateDateEvidence,reportRateProvider,reportSourceLabel,reportTimestamp} from './reportDetailCopy';

type Theme={dark:boolean};
type ReportPresentation=Theme&{report:Report;view:ReturnType<typeof reportView>;lens:Lens};

export function ReportDetails({dark,report,view,lens,snapshot,previous}:ReportPresentation&{snapshot:Snapshot|null;previous?:LoadState<Report>}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const [open,setOpen]=useState(false),trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember}=useAccessibilityReturnFocus(open),p=palette(dark);
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={translateUi("Report details")} accessibilityState={{expanded:open}} onPress={()=>{remember(trigger);setOpen(true);}} android_ripple={{color:p.ripple,borderless:true}} style={styles.reportHelp}>
      <View importantForAccessibility="no-hide-descendants" style={[styles.helpIcon,{borderColor:p.muted}]}><Text style={[styles.helpLabel,{color:p.muted}]}>?</Text></View>
    </Pressable>
    {open?<DetailModal dark={dark} title={translateUi("Report details")} compactClose onClose={()=>setOpen(false)}>
      <View style={styles.groups}>
        <View style={styles.subsections}>
          <ReportSection dark={dark} title={translateUi("Report scope")}>
            <DetailRow dark={dark} label={translateUi("Period")} value={systemMessage(translateUi,reportPeriodLabel(report, locale))}/>
            <Copy dark={dark} muted>{lens.source?translateUi('{value1} transactions only',{value1:lens.source}):translateUi("All source currencies")}</Copy>
            <Copy dark={dark} muted>{lens.include?translateUi("Includes provisional activity"):translateUi("Confirmed activity only")}</Copy>
          </ReportSection>
          <OriginalCurrencyDetails dark={dark} report={report} view={view} lens={lens}/>
          <View style={styles.section}>
            <Copy dark={dark} muted>{translateUi("Net spending adds purchases and fees, then subtracts refunds.")}</Copy>
            {lens.window==='Custom'?<Copy dark={dark} muted>{translateUi("For ranges longer than 31 days, the chart shows dates with recorded activity.")}</Copy>:null}
          </View>
        </View>
        <ReportFxDetails dark={dark} report={report} view={view} lens={lens}/>
        <ReportCoverage dark={dark} report={report} snapshot={snapshot} previous={previous}/>
      </View>
    </DetailModal>:null}
  </>;
}

const amountLabel = (amount:string,currency:string, locale?: string) => `${currency} ${formatReportAmount(amount,currency, locale)}`;

function ReportSection({dark,title,children}:Theme&{title:string;children:React.ReactNode}) {
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={[styles.sectionTitle,{color:palette(dark).text}]}>{title}</Text>
    {children}
  </View>;
}

function DetailRow({dark,label,value}:Theme&{label:string;value:string|number}) {
  return <View style={styles.detailRow}>
    <Copy dark={dark} muted>{label}</Copy>
    <Copy dark={dark}>{value}</Copy>
  </View>;
}

function ReportAmount({dark,children}:Theme&{children:React.ReactNode}) {
  return <Text style={[styles.amount,{color:palette(dark).text}]}>{children}</Text>;
}

function ReportCoverage({dark,report,snapshot,previous}:Theme&{report:Report;snapshot:Snapshot|null;previous?:LoadState<Report>}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const coverage=report.sourceCoverage.map(({source,count})=>({source,label:systemMessage(translateUi,reportSourceLabel(source)),count}))
    .sort((a,b)=>a.label.localeCompare(b.label));
  const timeZone=report.timeZone??snapshot?.timeZone??null;
  const previousUnavailable=previous&&['offline','error','locked'].includes(previous.phase);
  return <View style={styles.subsections}>
    <ReportSection dark={dark} title={translateUi("Dates and coverage")}>
      <DetailRow dark={dark} label={translateUi("Date basis")} value={systemMessage(translateUi,dateBasisLabel(report.timeBasis))}/>
      <DetailRow dark={dark} label={translateUi("As of")} value={systemMessage(translateUi,reportTimestamp(report.asOf,timeZone, locale))}/>
      {snapshot?<>
        <DetailRow dark={dark} label={translateUi("Snapshot")} value={systemMessage(translateUi,reportTimestamp(snapshot.snapshotAt,timeZone, locale))}/>
        <DetailRow dark={dark} label={translateUi("Accounts in snapshot")} value={translatePlural(locale,{one:'{count} account',other:'{count} accounts'},snapshot.accounts.length)}/>
      </>:null}
      <DetailRow dark={dark} label={translateUi("Excluded from spending")} value={translatePlural(locale,{one:'{count} entry',other:'{count} entries'},report.excludedCount)}/>
      <Copy dark={dark} muted>{translateUi("Server snapshot only. Unsent capture records are not included.")}</Copy>
      <Copy dark={dark} muted>{translateUi("Account coverage may differ between periods.")}</Copy>
      {previousUnavailable?<Copy dark={dark}>{translateUi("Previous period unavailable. Refresh the report to try again.")}</Copy>:null}
    </ReportSection>
    <ReportSection dark={dark} title={translateUi("Source coverage")}>
      {coverage.length?coverage.map(({source,label,count})=><DetailRow key={source} dark={dark} label={label} value={translatePlural(locale,{one:'{count} entry',other:'{count} entries'},count)}/>):<Copy dark={dark}>{translateUi("No source activity in this period.")}</Copy>}
    </ReportSection>
  </View>;
}

function OriginalCurrencyDetails({dark,report,view,lens}:ReportPresentation) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!view.sourceTotals.length)return <Copy dark={dark}>{lens.source?translateUi("No {value1} spending in this period", {value1: String(lens.source)}):translateUi("No spending in this period")}</Copy>;
  return <ReportSection dark={dark} title={translateUi("Original currencies")}>
    {view.sourceTotals.map(({currency,amount})=>{
      const total=lens.include?report.currencyTotals.find(value=>value.currency===currency):null;
      return <View key={currency} style={styles.amountGroup}>
        <ReportAmount dark={dark}>{amountLabel(amount,currency, locale)}</ReportAmount>
        {total?<Copy dark={dark} muted>{translateUi("Confirmed {value1} · Provisional {value2}", {value1: String(amountLabel(total.confirmedMinorUnits,currency, locale)), value2: String(amountLabel(total.provisionalMinorUnits,currency, locale))})}</Copy>:null}
      </View>;
    })}
  </ReportSection>;
}

function spendingCount(total:{confirmedCount:number;provisionalCount:number},include:boolean) {
  return total.confirmedCount+(include?total.provisionalCount:0);
}

function ReportFxDetails({dark,report,view,lens}:ReportPresentation) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const target=report.reportingCurrency;
  const active=report.currencyTotals.filter(total=>spendingCount(total,lens.include)>0);
  if(!target||!active.length)return null;
  const converted=view.totals[0];
  const hasForeign=active.some(total=>total.currency!==target);
  return <View style={styles.subsections}>
    <ReportSection dark={dark} title={translateUi("Currency conversion")}>
      <DetailRow dark={dark} label={translateUi("Reporting currency")} value={target}/>
      {converted?<ReportAmount dark={dark}>{amountLabel(converted.amount,target, locale)}</ReportAmount>:null}
      {hasForeign?<>
        <ForeignCoverage dark={dark} fx={report.fx} unavailable={view.unavailable}/>
        <SourceNote dark={dark} report={report} view={view} lens={lens}/>
        <RateEvidence dark={dark} fx={report.fx}/>
      </>:<Copy dark={dark}>{translateUi("All spending was already in {value1}.", {value1: String(target)})}</Copy>}
    </ReportSection>
    <BankEstimate dark={dark} band={report.fx.chineseBankBand}/>
  </View>;
}

function ForeignCoverage({dark,fx,unavailable}:Theme&{fx:Report['fx'];unavailable:boolean}) {
  const {t:translateUi}=useMobileLanguage();

  if(fx.complete)return null;
  const currencies=fx.unavailableSourceCurrencies.join(', ');
  return <View style={styles.amountGroup}>
    <Copy dark={dark} error>{unavailable?translateUi("Converted total unavailable"):translateUi("Partial conversion")}</Copy>
    <Copy dark={dark}>{currencies?translateUi("Entries without rates were excluded in {value1}.", {value1: String(currencies)}):translateUi("Some locked rates are unavailable.")}</Copy>
  </View>;
}

function RateEvidence({dark,fx}:Theme&{fx:Report['fx']}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const dates=reportRateDateEvidence(fx, locale);
  const provider=reportRateProvider(fx.provider);
  return <>
    <DetailRow dark={dark} label={translateUi("Transaction lock dates")} value={fx.lockedDateCount}/>
    {dates?<>
      <DetailRow dark={dark} label={systemMessage(translateUi,dates.label)} value={dates.value}/>
      {provider?<DetailRow dark={dark} label={translateUi("Rate source")} value={translateUi('{value1} daily rates',{value1:provider})}/>:null}
      <Copy dark={dark} muted>{translateUi("Rates are locked to purchase dates.")}</Copy>
    </>:<Copy dark={dark}>{translateUi("No effective rate date was recorded.")}</Copy>}
  </>;
}

function BankEstimate({dark,band}:Theme&{band:Report['fx']['chineseBankBand']}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  if(!band?.eligible)return null;
  const {lowerMinorUnits,upperMinorUnits,currency}=band;
  return <ReportSection dark={dark} title={translateUi("Chinese bank estimate band")}>
    <ReportAmount dark={dark}>{`${formatReportAmount(lowerMinorUnits,currency, locale)} – ${formatReportAmount(upperMinorUnits,currency, locale)} ${currency}`}</ReportAmount>
    <Copy dark={dark} muted>{translateUi("Estimate only ·")} {band.percentageBasisPoints/100}{translateUi("% · actual bank settlement may differ.")}</Copy>
  </ReportSection>;
}

function SourceNote({dark,report,view,lens}:ReportPresentation) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const target=report.reportingCurrency;
  const converted=view.totals[0];
  if(!target||!converted)return null;
  if(!report.convertedTotals)return null;
  const native=report.currencyTotals.find(value=>value.currency===target);
  const nativeCount=native?spendingCount(native,lens.include):0;
  if(spendingCount(report.convertedTotals,lens.include)<=nativeCount)return null;
  const reportTotals=sourceTotals({report,include:lens.include,source:null});
  const covered=reportTotals.filter(value=>value.currency!==target&&!report.fx.unavailableSourceCurrencies.includes(value.currency));
  const sourceText=covered.map(value=>`${formatReportAmount(value.amount,value.currency, locale)} ${value.currency}`).join(' · ');
  const nativeTotal=reportTotals.find(value=>value.currency===target)?.amount??'0';
  const foreignContribution=(BigInt(converted.amount)-BigInt(nativeTotal)).toString();
  return <Copy dark={dark} muted>
    {translateUi("Foreign spending included: {value1} {value2}.{value3}", {value1: String(formatReportAmount(foreignContribution,target, locale)), value2: String(target), value3: String(sourceText?translateUi(' Covered sources: {value1}.',{value1:sourceText}):'')})}
  </Copy>;
}

const styles=StyleSheet.create({
  reportHelp:{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center',borderRadius:24},
  helpIcon:{minHeight:22,minWidth:22,borderWidth:1,borderRadius:16,paddingHorizontal:4,alignItems:'center',justifyContent:'center'},
  helpLabel:{fontFamily:'DMSans',fontSize:14,lineHeight:20,fontWeight:'600'},
  groups:{gap:24},
  subsections:{gap:16},
  section:{gap:6},
  sectionTitle:{fontFamily:'DMSans',fontSize:15,lineHeight:22,fontWeight:'700'},
  detailRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',columnGap:12,rowGap:2},
  amountGroup:{gap:2},
  amount:{fontFamily:'DMSans',fontSize:22,lineHeight:30,fontWeight:'600',fontVariant:['tabular-nums']},
});
