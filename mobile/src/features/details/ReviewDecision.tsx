import {linkImpact,reviewCopy} from '../../../../shared/i18n/pulse-review';
import {pulseText} from '../../components/ui/typography';
import React from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {systemMessage} from '../../i18n/system-message';
import {palette} from '../../components/ui/palette';
import {Action,Copy} from '../finance/FinanceViews';
import {reviewDisabledReason,type ReviewDecision} from './DetailsController';
import {money} from './ReviewTechnicalDetails';
import {reportSourceLabel} from '../finance/reportDetailCopy';
import type {Alert} from './contracts';

const decisions:readonly ReviewDecision[]=['keep_separate','ignore','link','classify'];
const decisionLabels={keep_separate:'Keep separate',ignore:'Ignore',link:'Link candidate',classify:'Classify event'} as const;

function amountMismatch(selected:Alert,target:Alert['candidates'][number]['targetTransaction']){
  const money=selected.sourceEvidence?.eventMoney;
  if(!money)return false;
  return money.currency!==target.currency||money.amountMinor.replace(/^-/,'')!==target.amountMinor.replace(/^-/,'');
}

export function CandidateEvidence({dark,selected}:{dark:boolean;selected:Alert}){
  const {t:translateUi}=useMobileLanguage();
  if(!selected.candidates.length)return null;
  return <><Copy dark={dark} heading>{translateUi("Candidate transaction comparison")}</Copy>
    {selected.candidates.map(({id,targetTransaction})=><CandidateRow key={id} dark={dark}
      target={targetTransaction} differentAmount={amountMismatch(selected,targetTransaction)}/>)}
  </>;
}

function CandidateRow({dark,target,differentAmount}:{dark:boolean;target:Alert['candidates'][number]['targetTransaction'];differentAmount:boolean}){
  const colors=palette(dark);
  const {t,language}=useMobileLanguage();
  return <View style={{borderTopWidth:1,borderColor:colors.rule,paddingVertical:12,gap:4}}>
    <Text style={[styles.meta,{color:colors.muted}]}>{target.date} · {systemMessage(t,reportSourceLabel(target.source))}</Text>
    <Copy dark={dark} heading>{target.merchant}</Copy>
    <Text style={[styles.amount,{color:differentAmount?colors.review:colors.text}]}>{money(target,language)}</Text>
  </View>;
}

function OriginalRecord({dark,item}:{dark:boolean;item:Alert}){
  const {language}=useMobileLanguage();
  const source=item.sourceEvidence;
  if(!item.countedMoney||!source)return null;
  return <Copy dark={dark}>{source.merchant} · {item.reportingDate} · {money(item.countedMoney,language)}</Copy>;
}

function LinkedRecord({dark,alert,original}:{dark:boolean;alert:Alert;original?:Alert}) {
  const {language}=useMobileLanguage();
  const action=alert.linkAction;
  if(!action)return null;
  if(linkImpact(action.relation)==='reverse'&&original)return <OriginalRecord dark={dark} item={original}/>;
  const target=alert.candidates.find(candidate=>candidate.statementTransactionId===action.targetId && candidate.candidateTransactionId===action.candidateTransactionId)?.targetTransaction;
  return target?<Copy dark={dark}>{target.merchant} · {target.date} · {money(target,language)}</Copy>:null;
}

type Preview={choice:ReviewDecision;revision:number;target?:string};
type Actions={dark:boolean;selected:Alert;original?:Alert;disabled:boolean;onResolve(alert:Alert,decision:ReviewDecision):void};
function previewChoice(preview:Preview|null,selected:Alert){
  if(!preview)return null;
  if(preview.choice==='keep_separate')return selected.state==='needs_review'?preview.choice:null;
  if(preview.revision!==selected.revision||preview.target!==selected.linkAction?.targetId)return null;
  return preview.choice;
}

function DecisionPreview({dark,selected,original,disabled,onResolve,choice}:Actions&{choice:ReviewDecision}){
  const {t,language}=useMobileLanguage();
  const consequences={keep_separate:'Keep this alert as a separate provisional transaction.',ignore:'Exclude this alert from spending.',classify:''} as const;
  const impact=choice==='link'?reviewCopy(language,linkImpact(selected.linkAction?.relation)):systemMessage(t,consequences[choice]);
  return <>
    <Copy dark={dark}>{impact}</Copy>
    {choice==='link' && <LinkedRecord dark={dark} alert={selected} original={original}/>}
    <Action dark={dark} label={t('Confirm decision')} variant="primary" disabled={disabled||!!reviewDisabledReason(selected,choice,t)} onPress={()=>onResolve(selected,choice)}/>
  </>;
}

function missingOriginal(selected:Alert,original?:Alert){
  const action=selected.linkAction;
  if(!action||linkImpact(action.relation)!=='reverse')return false;
  return !original?.countedMoney||original.transactionId!==action.candidateTransactionId;
}

export function DecisionActions(props:Actions){
  const {dark,selected,disabled,original}=props;
  const {t}=useMobileLanguage();
  const [preview,setPreview]=React.useState<Preview|null>(null);
  const choose=(choice:ReviewDecision)=>setPreview({choice,revision:selected.revision,target:selected.linkAction?.targetId});
  const missing=missingOriginal(selected,original);
  const choice=previewChoice(preview,selected);
  const blocked=(decision:ReviewDecision)=>disabled||(decision==='link'&&missing);
  return <>
    <View accessibilityRole="radiogroup" style={styles.wrap}>{decisions.map(decision=>{
      const reason=reviewDisabledReason(selected,decision,t);
      return <View key={decision} style={{maxWidth:'100%'}}><Action dark={dark} label={t(decisionLabels[decision])} radio selected={choice===decision} disabled={blocked(decision)||!!reason} onPress={()=>choose(decision)}/>
        {reason?<Copy dark={dark} muted>{reason}</Copy>:null}</View>;
    })}</View>
    {choice && <DecisionPreview {...props} choice={choice} disabled={blocked(choice)}/>}
  </>;
}

const styles=StyleSheet.create({
  amount:pulseText.section,
  meta:pulseText.support,
  wrap:{flexDirection:'row',flexWrap:'wrap',gap:8},
});
