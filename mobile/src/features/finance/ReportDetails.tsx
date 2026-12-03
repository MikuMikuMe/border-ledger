import React,{useRef,useState} from 'react';
import {Pressable,StyleSheet,Text,View} from 'react-native';
import {Copy} from '../../components/ui/FinanceCopy';
import {DetailModal} from '../../components/ui/DetailModal';
import {palette} from '../../components/ui/palette';
import {useAccessibilityReturnFocus} from './accessibilityFocus';
import type {Lens,Report,Snapshot} from './contracts';
import {formatMoney,formatReportAmount,periodDate,sourceScope,type LoadState,type reportView} from './model';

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
      <Copy dark={dark}>{periodDate(report.from,report.to)} · {sourceScope(lens.source)??'All source currencies'}</Copy>
      <Copy dark={dark}>{lens.include?'Includes provisional activity':'Confirmed activity only'}</Copy>
      <Copy dark={dark} heading>How spending is calculated</Copy>
      <Copy dark={dark}>Net spending adds purchases and fees, then subtracts refunds.</Copy>
      {lens.window==='Custom'?<Copy dark={dark}>For ranges longer than 31 days, the chart shows dates with recorded activity.</Copy>:null}
      <OriginalCurrencyDetails dark={dark} report={report} view={view} lens={lens}/>
      <ReportFxDetails dark={dark} report={report} view={view}/>
      <ReportCoverage dark={dark} report={report} snapshot={snapshot} previous={previous}/>
    </DetailModal>:null}
  </>;
}
function ReportCoverage({dark,report,snapshot,previous}:Theme&{report:Report;snapshot:Snapshot|null;previous?:LoadState<Report>}) {
  const coverage=[...report.sourceCoverage].sort((a,b)=>a.source.localeCompare(b.source));
  const previousUnavailable=previous&&['offline','error','locked'].includes(previous.phase);
  return <>
    <Copy dark={dark} heading>Dates and coverage</Copy>
    <Copy dark={dark}>As of {report.asOf??'unavailable'} · {report.timeBasis} · {report.timeZone??snapshot?.timeZone??'Timezone unavailable'}</Copy>
    {snapshot?<Copy dark={dark}>Snapshot {snapshot.snapshotAt} · {snapshot.accounts.length} account(s)</Copy>:null}
    <Copy dark={dark}>Server snapshot only. Unsent capture records are not included.</Copy>
    <Copy dark={dark}>Account coverage may differ between periods.</Copy>
    {previousUnavailable?<Copy dark={dark}>Previous period unavailable. Refresh the report to try again.</Copy>:null}
    <Copy dark={dark}>Excluded: {report.excludedCount}</Copy>
    <Copy dark={dark} heading>Source coverage</Copy>
    {coverage.length?coverage.map(s=><Copy key={s.source} dark={dark}>{s.source}: {s.count}</Copy>):<Copy dark={dark}>No source activity in this period.</Copy>}
  </>;
}
function OriginalCurrencyDetails({dark,report,view,lens}:ReportPresentation) {
  if(!view.sourceTotals.length)return null;
  return <>
    <Copy dark={dark} heading>Original currencies</Copy>
    {view.sourceTotals.map(({currency,amount})=>{
      const total=lens.include?report.currencyTotals.find(value=>value.currency===currency):null;
      return <View key={currency}>
        <Copy dark={dark}>{`${currency} ${formatReportAmount(amount,currency)}`}</Copy>
        {total?<Copy dark={dark} muted>{`Confirmed ${currency} ${formatReportAmount(total.confirmedMinorUnits,currency)} · Provisional ${currency} ${formatReportAmount(total.provisionalMinorUnits,currency)}`}</Copy>:null}
      </View>;
    })}
  </>;
}
function ReportFxDetails({dark,report,view}:Omit<ReportPresentation,'lens'>) {
  if(!report.reportingCurrency)return null;
  const {fx}=report,band=fx.chineseBankBand;
  const provider=fx.provider.toLowerCase()==='frankfurter'?'Frankfurter':fx.provider;
  return <>
    <Copy dark={dark} heading>Currency conversion</Copy>
    <Copy dark={dark}>{`Reporting currency: ${report.reportingCurrency}`}</Copy>
    <Copy dark={dark}>{`Locked to purchase dates using ${provider} daily rates.`}</Copy>
    {!fx.complete?<Copy dark={dark}>{fx.unavailableSourceCurrencies.length?`Entries without rates were excluded in ${fx.unavailableSourceCurrencies.join(', ')}.`:'Some locked rates are unavailable.'}</Copy>:null}
    <SourceNote dark={dark} report={report} sourceTotals={view.sourceTotals} convertedTotal={view.totals[0]?.amount??null}/>
    <Copy dark={dark}>{fx.lockedDateCount} locked date(s) · Rate dates {fx.earliest??'unavailable'} to {fx.latest??'unavailable'}</Copy>
    {band?.eligible?<>
      <Copy dark={dark} heading>Chinese bank estimate band</Copy>
      <Copy dark={dark}>{`${formatMoney(band.lowerMinorUnits,band.currency,'code')} – ${formatMoney(band.upperMinorUnits,band.currency,'code')}`}</Copy>
      <Copy dark={dark}>Estimate only · {band.percentageBasisPoints/100}% · actual bank settlement may differ.</Copy>
    </>:null}
  </>;
}

function SourceNote({dark,report,sourceTotals,convertedTotal}:{dark:boolean;report:Report;sourceTotals:{currency:string;amount:string}[];convertedTotal:string|null}) {
  const target=report.reportingCurrency;
  const foreign=sourceTotals.filter(value=>value.currency!==target);
  if(!target||!foreign.length)return null;
  const unavailable=report.fx.unavailableSourceCurrencies;
  const covered=foreign.filter(value=>!unavailable.includes(value.currency));
  const sourceText=covered.map(value=>`${formatReportAmount(value.amount,value.currency)} ${value.currency}`).join(' · ');
  const nativeTotal=sourceTotals.find(value=>value.currency===target)?.amount??'0';
  if(convertedTotal===null)return null;
  const foreignContribution=(BigInt(convertedTotal)-BigInt(nativeTotal)).toString();
  return <Text style={[styles.reportNote,{color:palette(dark).muted}]}>
    {`Foreign spending included: ${formatReportAmount(foreignContribution,target)} ${target}.${sourceText?` Covered sources: ${sourceText}.`:''}`}
  </Text>;
}

const styles=StyleSheet.create({
  reportHelp:{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center',borderRadius:24},
  helpIcon:{minHeight:22,minWidth:22,borderWidth:1,borderRadius:16,paddingHorizontal:4,alignItems:'center',justifyContent:'center'},
  helpLabel:{fontFamily:'DMSans',fontSize:14,lineHeight:20,fontWeight:'600'},
  reportNote:{fontFamily:'DMSans',fontSize:14,lineHeight:20},
});
