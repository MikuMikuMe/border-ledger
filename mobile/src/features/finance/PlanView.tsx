import React from 'react';
import {View} from 'react-native';
import type {Plan, PlanOccurrence} from '../../native/specs/NativeRecurring';
import {palette} from '../../components/ui/palette';
import {Action,Copy} from './FinanceViews';
import {formatMoney} from './model';
import type {FocusTarget} from './accessibilityFocus';
const labels:Record<string,string>={expected:'Expected',matched:'Matched',pending:'Pending',ambiguous:'Review matches',potentially_missing:'Possibly missing',not_assessable:'Unable to assess'};
export function PlanView({dark,plans,occurrences,onAdd,onEdit,onToggle,onRefresh,busy,onActivate}:{dark:boolean;plans:Plan[];occurrences:PlanOccurrence[];onAdd():void;onEdit(plan:Plan):void;onToggle(plan:Plan):void;onRefresh():void;busy:boolean;onActivate?(ref:FocusTarget):void}) {
  return <View style={{gap:12,marginTop:20}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Copy dark={dark} heading>Plans</Copy>
      <Action dark={dark} label="Refresh recurring plans" text="Refresh" disabled={busy} onPress={onRefresh}/>
    </View>
    <Action dark={dark} label="Add recurring plan" disabled={busy} onActivate={onActivate} onPress={onAdd}/>
    {!plans.length?<Copy dark={dark}>No plans yet.</Copy>:null}
    {plans.map(plan=><View key={plan.id} style={{gap:8,paddingTop:12,borderTopWidth:1,borderColor:palette(dark).border}}><Copy dark={dark} heading>{plan.merchant}</Copy><Copy dark={dark}>{formatMoney(plan.amountMinor,plan.currency,'code')} · {plan.frequency} · {plan.enabled?'Active':'Paused'}</Copy>
      {occurrences.filter(item=>item.planId===plan.id).map(item=><Copy dark={dark} key={item.date}>{item.date} · {labels[item.status]??'Unavailable'}{item.status==='ambiguous'?` (${item.candidateCount} candidates)`:''}{item.status==='not_assessable'?' — sync or statement coverage is insufficient.':''}{item.status==='potentially_missing'?' — a provider update may still be pending.':''}{item.candidateDetails?.map(candidate=>` · ${candidate.date}: ${candidate.merchant}, ${formatMoney(candidate.amountMinor,candidate.currency)} (${candidate.status})`).join('')}{item.candidateCount>2?' · Showing two; search Activity for the payee to review the rest.':''}</Copy>)}
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}><Action dark={dark} label={`Edit ${plan.merchant}`} disabled={busy} onActivate={onActivate} onPress={()=>onEdit(plan)}/><Action dark={dark} label={`${plan.enabled?'Pause':'Resume'} ${plan.merchant}`} disabled={busy} onPress={()=>onToggle(plan)}/></View></View>)}
  </View>;
}
