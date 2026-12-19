import React,{useLayoutEffect,useReducer,useRef,useState} from 'react';
import {Pressable,Switch,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {AskThread,type AskContext,type Turn} from '../../../../shared/ask-thread';
import type {EvidenceScope} from '../../../../shared/pulse-navigation';
import {askCopy} from '../../../../shared/i18n/ask';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {Action} from '../finance/FinanceViews';
import {focusAccessibility} from '../finance/accessibilityFocus';
import {CategoryTile} from '../finance/CategoryIcon';
import {readMobileChart} from '../finance/spendingGroups';
import NativeBudget from '../../native/specs/NativeBudget';
import NativeLedger from '../../native/specs/NativeLedger';
import NativeAnalysis from '../../native/specs/NativeAnalysis';
import {PublicShop} from './PublicShop';
import {AskDiscovery} from './AskDiscovery';

type Props={dark:boolean;context:AskContext;onEvidence?:(scope:EvidenceScope)=>void};
type ResultProps=Pick<Props,'dark'|'onEvidence'>&{turn:Turn;thread:AskThread};

function usePaymentAmount(dark:boolean){
  const {fontScale}=useWindowDimensions();
  return [pulseText.amount,{color:palette(dark).ink,maxWidth:'100%' as const,textAlign:'right' as const},
    fontScale>=1.3&&{width:'100%' as const}];
}

function usePaymentDisclosure(thread:AskThread,turn:Turn,rows:Turn['answer']['rows']){
  const restored=thread.returned?.index===thread.turns.indexOf(turn)?thread.returned.paymentId:null;
  const [count,setCount]=useState(()=>restored?Math.max(6,rows.findIndex(item=>item.id===restored)+1):0);
  const target=useRef<React.ComponentRef<typeof View>>(null);
  useLayoutEffect(()=>{if(restored)focusAccessibility(target);},[restored]);
  return {restored,count,setCount,target};
}

function PaymentRow({row,selection,dark,restored,target,thread,turn,onEvidence,amountStyle}:{row:Turn['answer']['rows'][number];selection:EvidenceScope['selection'];dark:boolean;restored:string|null;target:React.RefObject<React.ComponentRef<typeof View>|null>;thread:AskThread;turn:Turn;onEvidence?:(scope:EvidenceScope)=>void;amountStyle:ReturnType<typeof usePaymentAmount>}){
  const {t,signed}=askCopy(useMobileLanguage().language);
  const colors=palette(dark);
  return <Pressable disabled={!onEvidence} accessibilityRole="button" ref={restored===row.id?target:undefined}
    onPress={()=>{thread.remember(turn,row.id);onEvidence?.({selection,paymentId:row.id});}}
    style={{minHeight:48,flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:12,paddingVertical:12,borderTopWidth:1,borderColor:colors.rule}}>
    <CategoryTile dark={dark} category={{name:row.category}}/>
    <View style={{flexBasis:120,flexGrow:1,flexShrink:1}}>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{row.merchant}</Text>
      <Text style={[pulseText.support,{color:colors.muted}]}>{row.date} · {row.category}{row.status==='provisional'?' · '+t('provisional'):''}</Text>
    </View>
    <Text style={amountStyle}>
      {signed(-row.spendingMinorUnits,row.currency)}
    </Text>
  </Pressable>;
}

function Payments({turn,dark,onEvidence,thread}:ResultProps){
  const {t}=askCopy(useMobileLanguage().language);
  const amountStyle=usePaymentAmount(dark);
  const {answer}=turn;
  const rows=[...answer.rows,...answer.previousRows];
  const {restored,count,setCount,target}=usePaymentDisclosure(thread,turn,rows);
  if(!rows.length)return null;
  return <View style={{gap:8}}>
    <Action dark={dark} variant="disclosure" label={t('rows')} value={String(rows.length)} expanded={count>0} onPress={()=>setCount(count?0:6)}/>
    {rows.slice(0,count).map((row,index)=>
      <PaymentRow key={row.id} row={row} selection={index<answer.rows.length?answer.scope:answer.comparison!.previousScope}
        dark={dark} restored={restored} target={target} thread={thread} turn={turn} onEvidence={onEvidence} amountStyle={amountStyle}/>
    )}
    {count>0&&count<rows.length&&<Action dark={dark} label={t('more')} onPress={()=>setCount(count+20)}/>}
  </View>;
}

function BudgetAnswer(props:ResultProps){
  const {dark,turn}=props;
  const colors=palette(dark);
  const {plan}=askCopy(useMobileLanguage().language);
  const {basis,outcome}=plan(turn.answer.budget!,turn.answer.total,turn.answer.currency);
  return <View style={{gap:16,borderBottomWidth:1,borderColor:colors.rule,paddingBottom:12}}>
    <Text accessibilityRole="header" style={[pulseText.page,{color:colors.ink}]}>{turn.question}</Text>
    <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:colors.ink}]}>{basis}{' '}
      <Text style={[pulseText.amount,{color:colors.accent}]}>{outcome}</Text>
    </Text>
    <Payments {...props}/>
  </View>;
}

function MerchantChanges({dark,thread,changes,currency}:{dark:boolean;thread:AskThread;changes:NonNullable<NonNullable<Turn['answer']['comparison']>['merchants']>;currency:string}){
  const colors=palette(dark);
  const {t,signed}=askCopy(useMobileLanguage().language);
  return <>
    {changes.changes.map(item=><View key={item.name} style={{gap:4}}>
      <Text style={[pulseText.body,{color:colors.ink}]}>{item.name} · {signed(item.deltaMinor,currency)}</Text>
      <Action dark={dark} disabled={thread.busy} label={t('exclude')+' '+item.name} onPress={()=>void thread.ask(t('exclude')+' '+item.name,item.name)}/>
    </View>)}
    {changes.remainderMinor!==0&&<Text style={[pulseText.body,{color:colors.ink}]}>{t('other')} · {signed(changes.remainderMinor,currency)}</Text>}
  </>;
}

function Answer(props:ResultProps){
  const {dark,turn,thread}=props;
  const colors=palette(dark);
  const {t,amount,comparison}=askCopy(useMobileLanguage().language);
  const {question,answer,explanation}=turn;
  const {currency,scenario,total}=answer;
  if(answer.budget)return <BudgetAnswer {...props}/>;
  const changes=!scenario&&answer.comparison?.merchants;
  return <View style={{gap:8,paddingTop:16,borderTopWidth:1,borderColor:colors.rule}}>
    <Text accessibilityRole="header" style={[pulseText.section,{color:colors.ink}]}>{question}</Text>
    <Text style={[pulseText.support,{color:colors.muted}]}>{scenario?t('scenario'):t('actual')}</Text>
    <Text style={[pulseText.page,{color:colors.ink}]}>{amount(total,currency)}</Text>
    <Text accessibilityLiveRegion="polite" style={[pulseText.amount,{color:colors.accent}]}>{comparison(answer)}</Text>
    {changes&&<MerchantChanges dark={dark} thread={thread} changes={changes} currency={currency}/>}
    {explanation&&<Text style={[pulseText.body,{color:colors.ink}]}>{t('ai')} · {explanation}</Text>}
    <Payments {...props}/>
  </View>;
}

function QuestionScope({dark,evidence}:{dark:boolean;evidence:EvidenceScope}){
  const [expanded,setExpanded]=useState(false);
  const {scope,details}=askCopy(useMobileLanguage().language);
  return <View>
    <Action dark={dark} label={scope(evidence)} variant="disclosure" expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded&&<Text style={[pulseText.support,{color:palette(dark).muted}]}>{details(evidence)}</Text>}
  </View>;
}

function ThreadStatus({status,dark}:{status:AskThread['status'];dark:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  if(!status||status==='done')return null;
  return <Text accessibilityLiveRegion="polite" style={[pulseText.support,{color:palette(dark).muted}]}>{t(status)}</Text>;
}

function useThread(context:AskContext){
  const [,render]=useReducer(n=>n+1,0);
  const approvalScope=JSON.stringify([context.config,context.detailsAllowed]);
  const draft=useRef('');
  const thread=React.useMemo(()=>new AskThread(context,{
    budget:async(month,mode)=>JSON.parse(await NativeBudget.readModeView({month,mode})),
    read:selection=>readMobileChart(NativeLedger,selection),
    send:async body=>JSON.parse(await NativeAnalysis.executePulse(JSON.stringify(body))),
  },render),[approvalScope]);
  useLayoutEffect(()=>{
    if(draft.current)thread.edit(draft.current);
    void thread.open();
    return ()=>{draft.current=thread.draft;thread.close();};
  },[thread]);
  return {thread,approvalScope};
}

function SharingFields({thread,dark}:{thread:AskThread;dark:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  const body=[pulseText.body,{color:palette(dark).ink}];
  return <>{(['merchantSummary','transactionDetails'] as const).map(field=>{
    const label=t(field==='merchantSummary'?'summary':'details');
    return <View key={field} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8}}>
      <Text style={[...body,{flex:1}]}>{label}</Text>
      <Switch accessibilityLabel={label} value={thread.fields[field]} disabled={thread.busy||!thread.saved[field]} onValueChange={()=>thread.toggle(field)}/>
    </View>;
  })}</>;
}

function ReviewPreview({dark,review}:{dark:boolean;review:NonNullable<AskThread['review']>}){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark);
  const body=[pulseText.body,{color:colors.ink}];
  return <View style={{gap:8,padding:16,backgroundColor:colors.selection,borderRadius:20}}>
    <Text style={body}>{review.model} · {review.endpoint}</Text><Text style={body}>{t('charge')}</Text>
    <Text selectable style={[pulseText.support,{color:colors.ink}]}>{review.prompt}</Text>
  </View>;
}

function ThreadActions({dark,thread,hasConfig}:{dark:boolean;thread:AskThread;hasConfig:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  if(thread.busy)return <Action dark={dark} label={t('stop')} onPress={()=>thread.stop()}/>;
  if(thread.review)return <><Action variant="primary" dark={dark} label={t('send')} onPress={()=>void thread.confirm()}/>
    <Action dark={dark} label={t('cancel')} onPress={()=>thread.stop()}/></>;
  return <>
    <Action variant="primary" dark={dark} disabled={!thread.draft.trim()} label={t('ask')} onPress={()=>void thread.ask()}/>
    {hasConfig&&<Action dark={dark} disabled={!thread.draft.trim()} label={t('preview')} onPress={()=>void thread.preview()}/>}
  </>;
}

export function AskLedger({dark,context,onEvidence}:Props){
  const {t,suggestion}=askCopy(useMobileLanguage().language);
  const prompt=suggestion(context.evidence);
  const colors=palette(dark);
  const {thread,approvalScope}=useThread(context);
  const {busy,status,review}=thread;
  return <View style={{gap:12}}>
    <QuestionScope dark={dark} evidence={context.evidence}/>
    {thread.turns.map((turn,index)=><Answer key={index+turn.question} turn={turn} thread={thread} dark={dark} onEvidence={onEvidence}/>)}
    {!thread.turns.length&&<Action dark={dark} disabled={busy} label={prompt} onPress={()=>void thread.ask(prompt)}/>}
    <TextInput accessibilityLabel={t('input')} maxLength={2000} multiline value={thread.draft} onChangeText={value=>thread.edit(value)}
      placeholder={t('input')} placeholderTextColor={colors.muted}
      style={[pulseText.body,{color:colors.ink,minHeight:64,borderWidth:1,borderColor:colors.boundary,borderRadius:12,padding:12,backgroundColor:colors.surface}]}/>
    {context.config&&<SharingFields thread={thread} dark={dark}/>}
    {context.config&&!context.detailsAllowed&&<Text style={[pulseText.support,{color:colors.muted}]}>{t('global')}</Text>}
    {review&&<ReviewPreview dark={dark} review={review}/>}
    <ThreadActions dark={dark} thread={thread} hasConfig={Boolean(context.config)}/>
    <ThreadStatus status={status} dark={dark}/>
    <AskDiscovery dark={dark} model={thread.discoveries}/>
    <PublicShop dark={dark} owner={context.identity} approvalScope={approvalScope} send={body=>NativeAnalysis.executePulse(body)}/>
  </View>;
}
