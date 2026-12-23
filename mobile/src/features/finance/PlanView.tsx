import React from 'react';
import {Text,View} from 'react-native';
import {nextOutstanding} from '../../../../src/domain/recurring-evidence';
import {systemMessage} from '../../i18n/system-message';
import {useRouteRefresh} from '../../components/ui/RouteRefresh';
import {useMobileLanguage} from '../../i18n/mobile-language';
import type {Plan,PlanOccurrence} from '../../native/specs/NativeRecurring';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action,Copy} from './FinanceViews';
import {dayLabel,formatMoney,transactionStatusLabel,signedAmount} from './model';
import type {FocusTarget} from './accessibilityFocus';

const labels:Record<string,string>={expected:'Expected',matched:'Matched',pending:'Pending',ambiguous:'Review matches',potentially_missing:'Possibly missing',not_assessable:'Unable to assess'};
type PlanProps={
  dark:boolean;busy:boolean;refreshError?:boolean;today:string;
  plans:Plan[];occurrences:PlanOccurrence[];onRefresh():void;onAdd():void;
  onEdit(plan:Plan):void;onToggle(plan:Plan):void;onActivate?(ref:FocusTarget):void;
};

const sentence=(text:string)=>text.charAt(0).toUpperCase()+text.slice(1);

function Occurrence({dark,item}:{dark:boolean;item:PlanOccurrence}){
  const {t,language}=useMobileLanguage();
  return <View style={{gap:4}}>
    <Text style={[pulseText.support,{color:palette(dark).muted}]}>
      {dayLabel(item.date,language)} · {systemMessage(t,labels[item.status]??'Unavailable')}
      {item.status==='ambiguous'?t(' ({value1} candidates)',{value1:String(item.candidateCount)}):''}
      {item.status==='matched'?' · '+t('Forecast replaced by the posted payment'):''}
      {item.status==='not_assessable'?' '+t('— sync or statement coverage is insufficient.'):''}
      {item.status==='potentially_missing'?' '+t('— a provider update may still be pending.'):''}
    </Text>
    {item.candidateDetails?.map(candidate=><Copy key={candidate.id} dark={dark}>
      {dayLabel(candidate.date,language)} · {candidate.merchant} · {[signedAmount(String(candidate.amountMinor),candidate.currency,language),transactionStatusLabel(candidate.status,t)].filter(Boolean).join(' · ')}
    </Copy>)}
    {item.candidateCount>2?<Copy dark={dark}>{t('· Showing two; search Activity for the payee to review the rest.')}</Copy>:null}
  </View>;
}

function PlanRow({plan,items,today,dark,busy,onActivate,onEdit,onToggle}:Pick<PlanProps,'today'|'dark'|'busy'|'onActivate'|'onEdit'|'onToggle'>&{plan:Plan;items:PlanOccurrence[]}){
  const {t,language}=useMobileLanguage();
  const p=palette(dark);
  const next=nextOutstanding(items,today);
  const when=next?dayLabel(next.date,language)+' · '+systemMessage(t,labels[next.status]??'Unavailable'):t('No upcoming date');
  return <View style={{gap:8,paddingVertical:16,borderTopWidth:1,borderColor:p.rule}}>
    <Text style={[pulseText.support,{color:p.accent}]}>{plan.enabled?when:t('Paused')}</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',gap:8}}>
      <Text style={[pulseText.section,{color:p.ink,flexShrink:1}]}>{plan.merchant}</Text>
      <Text style={[pulseText.amount,{color:p.ink}]}>{formatMoney(plan.amountMinor,plan.currency,'code',language)}</Text>
    </View>
    <Copy dark={dark} muted>{sentence(systemMessage(t,plan.frequency)+' · '+systemMessage(t,plan.direction))}</Copy>
    <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
      <Action dark={dark} label={t('Edit {value1}',{value1:plan.merchant})} text={t('Edit')} disabled={busy} onActivate={onActivate} onPress={()=>onEdit(plan)}/>
      <Action dark={dark} label={(plan.enabled?t('Pause'):t('Resume'))+' '+plan.merchant} text={plan.enabled?t('Pause'):t('Resume')} disabled={busy} onPress={()=>onToggle(plan)}/>
    </View>
    {items.map(item=><Occurrence dark={dark} item={item} key={item.date}/>)}
  </View>;
}

export function PlanView({plans,occurrences,onAdd,onRefresh,refreshError,...row}:PlanProps) {
  const {t}=useMobileLanguage();
  const registered=useRouteRefresh(onRefresh);
  return <View style={{gap:12,marginTop:24}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Copy dark={row.dark} heading>{t('Plans')}</Copy>
      <Action dark={row.dark} label={t('Add recurring plan')} text={t('Add plan')} disabled={row.busy} onActivate={row.onActivate} onPress={onAdd}/>
    </View>
    {!plans.length&&!row.busy?<Copy dark={row.dark}>{t('No plans yet.')}</Copy>:null}
    {plans.map(plan=><PlanRow key={plan.id} {...row} plan={plan} items={occurrences.filter(item=>item.planId===plan.id)}/>)}
    {refreshError||!registered?<Action dark={row.dark} label={t('Refresh recurring plans')} text={t('Refresh')} disabled={row.busy} onPress={onRefresh}/>:null}
  </View>;
}
