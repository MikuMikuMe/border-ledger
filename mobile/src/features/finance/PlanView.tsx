import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React from 'react';
import {View} from 'react-native';
import type {Plan, PlanOccurrence} from '../../native/specs/NativeRecurring';
import {palette} from '../../components/ui/palette';
import {Action,Copy} from './FinanceViews';
import {formatMoney} from './model';
import type {FocusTarget} from './accessibilityFocus';
const labels:Record<string,string>={expected:'Expected',matched:'Matched',pending:'Pending',ambiguous:'Review matches',potentially_missing:'Possibly missing',not_assessable:'Unable to assess'};
export function PlanView({dark,plans,occurrences,onAdd,onEdit,onToggle,onRefresh,busy,onActivate}:{dark:boolean;plans:Plan[];occurrences:PlanOccurrence[];onAdd():void;onEdit(plan:Plan):void;onToggle(plan:Plan):void;onRefresh():void;busy:boolean;onActivate?(ref:FocusTarget):void}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  return <View style={{gap:12,marginTop:20}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Copy dark={dark} heading>{translateUi("Plans")}</Copy>
      <Action dark={dark} label={translateUi("Refresh recurring plans")} text={translateUi("Refresh")} disabled={busy} onPress={onRefresh}/>
    </View>
    <Action dark={dark} label={translateUi("Add recurring plan")} disabled={busy} onActivate={onActivate} onPress={onAdd}/>
    {!plans.length?<Copy dark={dark}>{translateUi("No plans yet.")}</Copy>:null}
    {plans.map(plan=><View key={plan.id} style={{gap:8,paddingTop:12,borderTopWidth:1,borderColor:palette(dark).border}}><Copy dark={dark} heading>{plan.merchant}</Copy><Copy dark={dark}>{formatMoney(plan.amountMinor,plan.currency,'code', locale)} · {plan.frequency} · {plan.enabled?translateUi("Active"):translateUi("Paused")}</Copy>
      {occurrences.filter(item=>item.planId===plan.id).map(item=><Copy dark={dark} key={item.date}>{item.date} · {systemMessage(translateUi,labels[item.status]??'Unavailable')}{item.status==='ambiguous'?translateUi(" ({value1} candidates)", {value1: String(item.candidateCount)}):''}{item.status==='not_assessable'?' '+translateUi('— sync or statement coverage is insufficient.'):''}{item.status==='potentially_missing'?' '+translateUi('— a provider update may still be pending.'):''}{item.candidateDetails?.map(candidate=>` · ${candidate.date}: ${candidate.merchant}, ${formatMoney(candidate.amountMinor,candidate.currency, undefined, locale)} (${candidate.status})`).join('')}{item.candidateCount>2?' '+translateUi('· Showing two; search Activity for the payee to review the rest.'):''}</Copy>)}
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}><Action dark={dark} label={translateUi("Edit {value1}", {value1: String(plan.merchant)})} disabled={busy} onActivate={onActivate} onPress={()=>onEdit(plan)}/><Action dark={dark} label={`${plan.enabled?translateUi("Pause"):translateUi("Resume")} ${plan.merchant}`} disabled={busy} onPress={()=>onToggle(plan)}/></View></View>)}
  </View>;
}
