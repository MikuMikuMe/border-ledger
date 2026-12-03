import React,{useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {Copy} from '../../components/ui/FinanceCopy';
import {DetailModal} from '../../components/ui/DetailModal';
import {palette} from '../../components/ui/palette';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import type {Lens,Report,Snapshot} from './contracts';
import {formatReportAmount,sourceScope,sourceTotals,type LoadState,type reportView} from './model';
import {dateBasisLabel,reportPeriodLabel,reportRateDateEvidence,reportRateProvider,reportSourceLabel,reportTimestamp} from './reportDetailCopy';

type Theme={dark:boolean};
type ReportPresentation=Theme&{report:Report;view:ReturnType<typeof reportView>;lens:Lens};

export function ReportDetails({dark,report,view,lens,snapshot,previous}:ReportPresentation&{snapshot:Snapshot|null;previous?:LoadState<Report>}) {
  const [open,setOpen]=useState(false),trigger=useRef<React.ComponentRef<typeof View>>(null);
  const {remember}=useAccessibilityReturnFocus(open),p=palette(dark);
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel="Report details" accessibilityState={{expanded:open}} onPress={()=>{remember(trigger);setOpen(true);}} android_ripple={{color:p.ripple,borderless:true}} style={styles.reportHelp}>
      <View importantForAccessibility="no-hide-descendants" style={[styles.helpIcon,{borderColor:p.muted}]}><Text style={[styles.helpLabel,{color:p.muted}]}>?</Text></View>
    </Pressable>
    {open?<DetailModal dark={dark} title="Report details" compactClose onClose={()=>setOpen(false)}>
      <View style={styles.groups}>
        <View style={styles.subsections}>
          <ReportSection dark={dark} title="Report scope">
            <DetailRow dark={dark} label="Period" value={reportPeriodLabel(report)}/>
            <Copy dark={dark} muted>{sourceScope(lens.source)??'All source currencies'}</Copy>
            <Copy dark={dark} muted>{lens.include?'Includes provisional activity':'Confirmed activity only'}</Copy>
          </ReportSection>
          <OriginalCurrencyDetails dark={dark} report={report} view={view} lens={lens}/>
          <View style={styles.section}>
            <Copy dark={dark} muted>Net spending adds purchases and fees, then subtracts refunds.</Copy>
            {lens.window==='Custom'?<Copy dark={dark} muted>For ranges longer than 31 days, the chart shows dates with recorded activity.</Copy>:null}
          </View>
        </View>
        <ReportFxDetails dark={dark} report={report} view={view} lens={lens}/>
        <ReportCoverage dark={dark} report={report} snapshot={snapshot} previous={previous}/>
      </View>
    </DetailModal>:null}
  </>;
}

const countLabel = (count:number,singular:string,plural:string) => `${count} ${count===1?singular:plural}`;
const amountLabel = (amount:string,currency:string) => `${currency} ${formatReportAmount(amount,currency)}`;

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
  const coverage=report.sourceCoverage.map(({source,count})=>({source,label:reportSourceLabel(source),count}))
    .sort((a,b)=>a.label.localeCompare(b.label));
  const timeZone=report.timeZone??snapshot?.timeZone??null;
  const previousUnavailable=previous&&['offline','error','locked'].includes(previous.phase);
  return <View style={styles.subsections}>
    <ReportSection dark={dark} title="Dates and coverage">
      <DetailRow dark={dark} label="Date basis" value={dateBasisLabel(report.timeBasis)}/>
      <DetailRow dark={dark} label="As of" value={reportTimestamp(report.asOf,timeZone)}/>
      {snapshot?<>
        <DetailRow dark={dark} label="Snapshot" value={reportTimestamp(snapshot.snapshotAt,timeZone)}/>
        <DetailRow dark={dark} label="Accounts in snapshot" value={countLabel(snapshot.accounts.length,'account','accounts')}/>
      </>:null}
      <DetailRow dark={dark} label="Excluded from spending" value={countLabel(report.excludedCount,'entry','entries')}/>
      <Copy dark={dark} muted>Server snapshot only. Unsent capture records are not included.</Copy>
      <Copy dark={dark} muted>Account coverage may differ between periods.</Copy>
      {previousUnavailable?<Copy dark={dark}>Previous period unavailable. Refresh the report to try again.</Copy>:null}
    </ReportSection>
    <ReportSection dark={dark} title="Source coverage">
      {coverage.length?coverage.map(({source,label,count})=><DetailRow key={source} dark={dark} label={label} value={countLabel(count,'entry','entries')}/>):<Copy dark={dark}>No source activity in this period.</Copy>}
    </ReportSection>
  </View>;
}

function OriginalCurrencyDetails({dark,report,view,lens}:ReportPresentation) {
  if(!view.sourceTotals.length)return <Copy dark={dark}>{lens.source?`No ${lens.source} spending in this period`:'No spending in this period'}</Copy>;
  return <ReportSection dark={dark} title="Original currencies">
    {view.sourceTotals.map(({currency,amount})=>{
      const total=lens.include?report.currencyTotals.find(value=>value.currency===currency):null;
      return <View key={currency} style={styles.amountGroup}>
        <ReportAmount dark={dark}>{amountLabel(amount,currency)}</ReportAmount>
        {total?<Copy dark={dark} muted>{`Confirmed ${amountLabel(total.confirmedMinorUnits,currency)} · Provisional ${amountLabel(total.provisionalMinorUnits,currency)}`}</Copy>:null}
      </View>;
    })}
  </ReportSection>;
}

function spendingCount(total:{confirmedCount:number;provisionalCount:number},include:boolean) {
  return total.confirmedCount+(include?total.provisionalCount:0);
}

function ReportFxDetails({dark,report,view,lens}:ReportPresentation) {
  const target=report.reportingCurrency;
  const active=report.currencyTotals.filter(total=>spendingCount(total,lens.include)>0);
  if(!target||!active.length)return null;
  const converted=view.totals[0];
  const hasForeign=active.some(total=>total.currency!==target);
  return <View style={styles.subsections}>
    <ReportSection dark={dark} title="Currency conversion">
      <DetailRow dark={dark} label="Reporting currency" value={target}/>
      {converted?<ReportAmount dark={dark}>{amountLabel(converted.amount,target)}</ReportAmount>:null}
      {hasForeign?<>
        <ForeignCoverage dark={dark} fx={report.fx} unavailable={view.unavailable}/>
        <SourceNote dark={dark} report={report} view={view} lens={lens}/>
        <RateEvidence dark={dark} fx={report.fx}/>
      </>:<Copy dark={dark}>{`All spending was already in ${target}.`}</Copy>}
    </ReportSection>
    <BankEstimate dark={dark} band={report.fx.chineseBankBand}/>
  </View>;
}

function ForeignCoverage({dark,fx,unavailable}:Theme&{fx:Report['fx'];unavailable:boolean}) {
  if(fx.complete)return null;
  const currencies=fx.unavailableSourceCurrencies.join(', ');
  return <View style={styles.amountGroup}>
    <Copy dark={dark} error>{unavailable?'Converted total unavailable':'Partial conversion'}</Copy>
    <Copy dark={dark}>{currencies?`Entries without rates were excluded in ${currencies}.`:'Some locked rates are unavailable.'}</Copy>
  </View>;
}

function RateEvidence({dark,fx}:Theme&{fx:Report['fx']}) {
  const dates=reportRateDateEvidence(fx);
  const provider=reportRateProvider(fx.provider);
  return <>
    <DetailRow dark={dark} label="Transaction lock dates" value={fx.lockedDateCount}/>
    {dates?<>
      <DetailRow dark={dark} {...dates}/>
      {provider?<DetailRow dark={dark} label="Rate source" value={`${provider} daily rates`}/>:null}
      <Copy dark={dark} muted>Rates are locked to purchase dates.</Copy>
    </>:<Copy dark={dark}>No effective rate date was recorded.</Copy>}
  </>;
}

function BankEstimate({dark,band}:Theme&{band:Report['fx']['chineseBankBand']}) {
  if(!band?.eligible)return null;
  const {lowerMinorUnits,upperMinorUnits,currency}=band;
  return <ReportSection dark={dark} title="Chinese bank estimate band">
    <ReportAmount dark={dark}>{`${formatReportAmount(lowerMinorUnits,currency)} – ${formatReportAmount(upperMinorUnits,currency)} ${currency}`}</ReportAmount>
    <Copy dark={dark} muted>Estimate only · {band.percentageBasisPoints/100}% · actual bank settlement may differ.</Copy>
  </ReportSection>;
}

function SourceNote({dark,report,view,lens}:ReportPresentation) {
  const target=report.reportingCurrency;
  const converted=view.totals[0];
  if(!target||!converted)return null;
  if(!report.convertedTotals)return null;
  const native=report.currencyTotals.find(value=>value.currency===target);
  const nativeCount=native?spendingCount(native,lens.include):0;
  if(spendingCount(report.convertedTotals,lens.include)<=nativeCount)return null;
  const reportTotals=sourceTotals({report,include:lens.include,source:null});
  const covered=reportTotals.filter(value=>value.currency!==target&&!report.fx.unavailableSourceCurrencies.includes(value.currency));
  const sourceText=covered.map(value=>`${formatReportAmount(value.amount,value.currency)} ${value.currency}`).join(' · ');
  const nativeTotal=reportTotals.find(value=>value.currency===target)?.amount??'0';
  const foreignContribution=(BigInt(converted.amount)-BigInt(nativeTotal)).toString();
  return <Copy dark={dark} muted>
    {`Foreign spending included: ${formatReportAmount(foreignContribution,target)} ${target}.${sourceText?` Covered sources: ${sourceText}.`:''}`}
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
