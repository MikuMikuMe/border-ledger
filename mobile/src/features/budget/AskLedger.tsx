import React,{useEffect,useLayoutEffect,useReducer,useRef,useState} from 'react';
import {Linking,Pressable,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {AskThread,type AskContext,type Turn} from '../../../../shared/ask-thread';
import {providerNames} from '../../../../shared/pulse-settings-editor';
import {answerPayments} from '../../../../shared/pulse-ask';
import {evidenceAmount} from '../../../../shared/spending-series';
import {hideKeyboard} from '../../components/ui/DetailModal';
import {PulseSwitch} from '../../components/ui/PulseControls';
import type {EvidenceScope} from '../../../../shared/pulse-navigation';
import {askCopy} from '../../../../shared/i18n/ask';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {RouteScroll,useRouteFooter} from '../../components/ui/RouteRefresh';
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
import type {AskPeriod} from '../../../../shared/ask-periods';
import {AskDiscovery,DiscoveryChoices,InviteCard} from './AskDiscovery';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {shape,space} from '../../../../shared/ui/pulse';

type Props={dark:boolean;context:AskContext;onEvidence?:(scope:EvidenceScope)=>void;periods?:AskPeriod[];children?:React.ReactNode};
type ResultProps=Pick<Props,'dark'|'onEvidence'>&{turn:Turn;thread:AskThread};

function usePaymentAmount(dark:boolean){
  const {fontScale}=useWindowDimensions();
  return [pulseText.amount,{color:palette(dark).ink,maxWidth:'100%' as const,textAlign:'right' as const},
    fontScale>=1.3&&{width:'100%' as const}];
}

type Focus=Turn['answer']['focus'];
const isPuzzle=(focus:Focus)=>focus?.kind==='sum'||focus?.kind==='busiest';
// A puzzle needs all its payments in view. Another focused answer starts with three.
function listedCount(focus:Focus,length:number){
  if(!focus)return 0;
  return isPuzzle(focus)?length:3;
}

function usePaymentDisclosure(thread:AskThread,turn:Turn,rows:Turn['answer']['rows']){
  const restored=thread.returned?.index===thread.turns.indexOf(turn)?thread.returned.paymentId:null;
  const listed=listedCount(turn.answer.focus,rows.length);
  const [count,setCount]=useState(()=>restored?Math.max(6,rows.findIndex(item=>item.id===restored)+1):listed);
  const target=useRef<React.ComponentRef<typeof View>>(null);
  const route=React.useContext(RouteScroll);
  useLayoutEffect(()=>{
    const row=target.current;
    if(!restored||!row)return;
    focusAccessibility(target);
    const scroll=route?.current,content=scroll?.getInnerViewRef();
    if(!scroll||!content)return;
    row.measureLayout(content,(_x,y)=>{
      if(target.current===row&&route.current===scroll)scroll.scrollTo({y:Math.max(0,y-16),animated:false});
    });
  },[restored,route]);
  return {restored,count,setCount,target};
}

function PaymentRow({row,selection,dark,restored,target,thread,turn,onEvidence,amountStyle}:{row:Turn['answer']['rows'][number];selection:EvidenceScope['selection'];dark:boolean;restored:string|null;target:React.RefObject<React.ComponentRef<typeof View>|null>;thread:AskThread;turn:Turn;onEvidence?:(scope:EvidenceScope)=>void;amountStyle:ReturnType<typeof usePaymentAmount>}){
  const {t,signed,day}=askCopy(useMobileLanguage().language);
  const colors=palette(dark);
  return <Pressable disabled={!onEvidence} accessibilityRole="button" ref={restored===row.id?target:undefined}
    onPress={()=>{thread.remember(turn,row.id);onEvidence?.({selection,paymentId:row.id});}}
    style={{minHeight:48,flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:12,paddingVertical:12,borderTopWidth:1,borderColor:colors.rule}}>
    <CategoryTile dark={dark} category={{name:row.category}}/>
    <View style={{flexBasis:120,flexGrow:1,flexShrink:1}}>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{row.merchant}</Text>
      <Text style={[pulseText.support,{color:colors.muted}]}>{day(row.date)} · {row.category}{row.status==='provisional'?' · '+t('provisional'):''}</Text>
    </View>
    <Text style={amountStyle}>
      {signed(-row.spendingMinorUnits,row.currency)}
    </Text>
  </Pressable>;
}

function Payments({turn,dark,onEvidence,thread}:ResultProps){
  const {t,period}=askCopy(useMobileLanguage().language);
  const amountStyle=usePaymentAmount(dark);
  const {answer}=turn;
  const items=answerPayments(answer),rows=items.map(item=>item.row);
  const {restored,count,setCount,target}=usePaymentDisclosure(thread,turn,rows);
  if(!rows.length)return null;
  return <View style={{gap:8}}>
    <Action dark={dark} variant="disclosure" label={t('rows')} value={String(rows.length)} expanded={count>0} onPress={()=>setCount(count?0:6)}/>
    {items.slice(0,count).map(({row,scope,heading})=><React.Fragment key={row.id}>
      {heading&&<Text accessibilityRole="header" style={[pulseText.support,{color:palette(dark).muted}]}>{period(scope)}</Text>}
      <PaymentRow row={row} selection={scope} dark={dark} restored={restored} target={target} thread={thread} turn={turn} onEvidence={onEvidence} amountStyle={amountStyle}/>
    </React.Fragment>)}
    {count>0&&count<rows.length&&<Action dark={dark} label={t('more')} onPress={()=>setCount(count+20)}/>}
    {isPuzzle(answer.focus)&&<TextLink dark={dark} label={t('categories')} disabled={thread.busy} onPress={()=>void thread.ask(t('highest'))}/>}
  </View>;
}

function MerchantChanges({dark,thread,changes,currency}:{dark:boolean;thread:AskThread;changes:NonNullable<NonNullable<Turn['answer']['comparison']>['merchants']>;currency:string}){
  const colors=palette(dark);
  const {t,signed}=askCopy(useMobileLanguage().language);
  return <>
    {changes.changes.map(item=><View key={item.name}>
      <Text style={[pulseText.body,{color:colors.ink}]}>{item.name} · {signed(item.deltaMinor,currency)}</Text>
      <TextLink dark={dark} disabled={thread.sharingLocked} label={t('exclude')+' '+item.name} onPress={()=>void thread.ask(t('exclude')+' '+item.name,item.name)}/>
    </View>)}
    {changes.remainderMinor!==0&&<Text style={[pulseText.body,{color:colors.ink}]}>{t('other')} · {signed(changes.remainderMinor,currency)}</Text>}
  </>;
}

function Bubble({dark,question}:{dark:boolean;question:string}){
  const colors=palette(dark);
  return <Text accessibilityRole="header" style={[pulseText.body,{color:colors.ink,backgroundColor:colors.selection,alignSelf:'flex-end',maxWidth:'90%',
    paddingVertical:12,paddingHorizontal:16,borderRadius:shape.sheet,borderBottomRightRadius:4,overflow:'hidden'}]}>{question}</Text>;
}

function Bars({dark,lines}:{dark:boolean;lines:number[][]}){
  const colors=palette(dark);
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{gap:6,marginVertical:4}}>
    {lines.map((parts,line)=><View key={line} style={{flexDirection:'row',gap:4}}>
      {parts.map((part,index)=><View key={index} style={{flex:Math.max(part,1),height:12,borderRadius:6,backgroundColor:line%2?colors.comparison:colors.accent}}/>)}
    </View>)}
  </View>;
}

// The three largest categories, drawn against the largest.
function Ranking({dark,answer}:{dark:boolean;answer:Turn['answer']}){
  const {amount}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),top=answer.focus!.ranking!;
  return <View style={{gap:12}}>{top.map((item,index)=><View key={item.name} style={{gap:6}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:12}}>
      <Text style={[pulseText.amount,{color:colors.ink,flexShrink:1}]}>{item.name}</Text>
      <Text style={[pulseText.amount,{color:colors.ink}]}>{amount(item.amount,answer.currency)}</Text>
    </View>
    <View accessible={false} style={{height:8,borderRadius:4,width:`${Math.max(2,100*Math.max(0,item.amount)/top[0].amount)}%`,backgroundColor:index?colors.comparison:colors.accent}}/>
  </View>)}</View>;
}

function TotalAnswer({dark,turn,thread}:ResultProps){
  const colors=palette(dark);
  const {t,amount,comparison,answered,headline}=askCopy(useMobileLanguage().language);
  const {answer}=turn,{currency,scenario,total,focus}=answer;
  const changes=!scenario&&!focus&&answer.comparison?.merchants;
  const line=headline(answer);
  return <>
    <Text style={[pulseText.support,{color:colors.muted}]}>{answered(thread.context.evidence,answer)} · {scenario?t('scenario')+' · '+t('exclude')+' '+scenario:t('actual')}</Text>
    {line!==''&&<Text style={[pulseText.section,{color:colors.ink}]}>{line}</Text>}
    {focus?.ranking?<Ranking dark={dark} answer={answer}/>:<>
      <Text style={[pulseText.page,{color:colors.ink}]}>{amount(total,currency)}</Text>
      <Text accessibilityLiveRegion="polite" style={[pulseText.amount,{color:colors.accent}]}>{comparison(answer)}</Text>
    </>}
    {changes&&<MerchantChanges dark={dark} thread={thread} changes={changes} currency={currency}/>}
  </>;
}

function PuzzleAnswer({dark,turn}:ResultProps){
  const colors=palette(dark);
  const {headline,puzzleLine}=askCopy(useMobileLanguage().language);
  const [a,b,c]=turn.answer.rows.map(row=>evidenceAmount(row)??0);
  return <>
    <Text style={[pulseText.section,{color:colors.ink}]}>{headline(turn.answer)}</Text>
    {turn.answer.focus!.kind==='sum'&&<Bars dark={dark} lines={[[a,b],[c]]}/>}
    <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:colors.ink}]}>{puzzleLine(turn.answer)}</Text>
  </>;
}

function BudgetAnswer({dark,turn}:ResultProps){
  const colors=palette(dark);
  const {plan}=askCopy(useMobileLanguage().language);
  const {basis,outcome}=plan(turn.answer.budget!,turn.answer.total,turn.answer.currency);
  return <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:colors.ink}]}>{basis}{' '}
    <Text style={[pulseText.amount,{color:colors.accent}]}>{outcome}</Text>
  </Text>;
}

function AnswerBody(props:ResultProps){
  const {budget,focus}=props.turn.answer;
  if(budget)return <BudgetAnswer {...props}/>;
  return isPuzzle(focus)?<PuzzleAnswer {...props}/>:<TotalAnswer {...props}/>;
}

// The person's question gets a person's answer first. The ledger's own figures stay one tap away.
function SpokenAnswer(props:ResultProps){
  const {dark,turn,thread}=props;
  const colors=palette(dark),reply=turn.reply;
  const {t}=askCopy(useMobileLanguage().language);
  const [open,setOpen]=useState(false);
  return <>
    <Text selectable accessibilityLiveRegion="polite" style={[pulseText.body,{color:colors.ink,fontSize:17,lineHeight:26}]}>{turn.explanation}</Text>
    {reply&&<ReplyNotes dark={dark} reply={reply}/>}
    <SearchCard dark={dark} turn={turn} thread={thread}/>
    <Memory dark={dark} turn={turn} thread={thread}/>
    <Action dark={dark} variant="disclosure" label={t('numbers')} expanded={open} onPress={()=>setOpen(!open)}/>
    {open&&<><AnswerBody {...props}/><Payments {...props}/></>}
    {reply&&thread.turns.at(-1)===turn&&<NextQuestions dark={dark} thread={thread} questions={reply.next}/>}
  </>;
}

function ReplyNotes({dark,reply}:{dark:boolean;reply:NonNullable<Turn['reply']>}){
  const {t,looked}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),steps=looked(reply);
  return <>
    {reply.unchecked.length>0&&<Text style={[pulseText.support,{color:colors.attention}]}>{t('unchecked').replace('{}',reply.unchecked.join(', '))}</Text>}
    {steps!==''&&<Text style={[pulseText.support,{color:colors.muted}]}>{steps}</Text>}
    {reply.sources.length>0&&<Sources dark={dark} sources={reply.sources}/>}
  </>;
}

function NextQuestions({dark,thread,questions}:{dark:boolean;thread:AskThread;questions:string[]}){
  const colors=palette(dark);
  return <>{questions.map(question=><Pressable key={question} accessibilityRole="button" accessibilityLabel={question} disabled={thread.sharingLocked}
    onPress={()=>void thread.follow(question)} android_ripple={{color:colors.ripple}}
    style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8,alignSelf:'flex-start',paddingVertical:10,paddingHorizontal:16,borderWidth:1,borderColor:colors.boundary,borderRadius:24,overflow:'hidden'}}>
    <Text style={[pulseText.support,{color:colors.accent,fontFamily:pulseText.amount.fontFamily,flexShrink:1}]}>{question}</Text>
  </Pressable>)}</>;
}

function Sources({dark,sources}:{dark:boolean;sources:{title:string;url:string}[]}){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark);
  return <View><Text style={[pulseText.support,{color:colors.muted}]}>{t('sources')}</Text>
    {sources.map(item=><Pressable key={item.url} accessibilityRole="link" accessibilityLabel={item.title+', '+new URL(item.url).hostname} onPress={()=>void Linking.openURL(item.url)}
      android_ripple={{color:colors.ripple}} style={{minHeight:48,justifyContent:'center'}}><Text style={[pulseText.support,{color:colors.accent}]}>{item.title} · {new URL(item.url).hostname}</Text></Pressable>)}
  </View>;
}

function SearchCard({dark,turn,thread}:Omit<ResultProps,'onEvidence'>){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),words=turn.reply?.search;
  if(!words||turn.searched)return null;
  if(thread.turns.at(-1)!==turn)return null;
  return <View style={{gap:8,padding:16,borderRadius:shape.sheet,backgroundColor:colors.surface}}>
    <Text style={[pulseText.support,{color:colors.muted}]}>{t('searchAsk')}</Text>
    <Text style={[pulseText.amount,{color:colors.ink}]}>{words}</Text>
    <Text style={[pulseText.support,{color:colors.muted}]}>{t('searchNote')}</Text>
    <View style={{alignSelf:'flex-start'}}><Action dark={dark} disabled={thread.sharingLocked} label={t('searchYes')} onPress={()=>void thread.search(turn)}/></View>
  </View>;
}

function Memory({dark,turn,thread}:Omit<ResultProps,'onEvidence'>){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),text=turn.reply?.remember;
  if(!text||turn.memory==='declined')return null;
  const muted=[pulseText.support,{color:colors.muted}];
  if(turn.memory==='saved')return <Text accessibilityLiveRegion="polite" style={muted}>{t('rememberSaved')}</Text>;
  return <View style={{gap:8,padding:16,borderRadius:shape.sheet,backgroundColor:colors.surface}}>
    <Text style={muted}>{t('remember')}</Text>
    <Text style={[pulseText.amount,{color:colors.ink}]}>{text}</Text>
    {turn.memory==='failed'&&<Text accessibilityLiveRegion="polite" style={[pulseText.support,{color:colors.error}]}>{t('rememberFailed')}</Text>}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:20}}>
      <Action dark={dark} disabled={thread.busy||turn.memory==='saving'} label={t('rememberYes')} onPress={()=>void thread.keep(turn,true)}/>
      <Action dark={dark} disabled={thread.busy||turn.memory==='saving'} label={t('rememberNo')} onPress={()=>void thread.keep(turn,false)}/>
    </View>
  </View>;
}

function canExplain(thread:AskThread,turn:Turn){
  if(thread.turns.at(-1)!==turn||turn.answer.budget)return false;
  return Boolean(thread.context.config);
}

function Answer(props:ResultProps){
  const {dark,turn,thread}=props;
  const {t,limit}=askCopy(useMobileLanguage().language);
  const {question,explanation}=turn;
  const note=limit(turn,thread.context.evidence);
  return <View style={{gap:12}}>
    <Bubble dark={dark} question={question}/>
    {explanation?<SpokenAnswer {...props}/>:<>
      {note!==''&&<Text style={[pulseText.body,{color:palette(dark).ink}]}>{note}</Text>}
      <AnswerBody {...props}/>
      <Payments {...props}/>
      {canExplain(thread,turn)&&<TextLink dark={dark} label={t('explain')} disabled={thread.sharingLocked} onPress={()=>void thread.explain(question)}/>}
    </>}
  </View>;
}

function TextLink({dark,label,disabled,onPress}:{dark:boolean;label:string;disabled?:boolean;onPress():void}){
  const colors=palette(dark),color=disabled?colors.muted:colors.accent;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} android_ripple={{color:colors.ripple}}
    style={{minHeight:shape.target,flexDirection:'row',alignItems:'center',gap:8,alignSelf:'flex-start'}}>
    <Text style={[pulseText.amount,{color,flexShrink:1}]}>{label}</Text><PulseIcon name="open" size={18} color={color}/>
  </Pressable>;
}

function ScopeButton({dark,label,icon,expanded,onPress,chevron}:{dark:boolean;label:string;icon:'calendar'|'fields';expanded:boolean;onPress():void;chevron?:boolean}){
  const colors=palette(dark);
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded}} onPress={onPress} android_ripple={{color:colors.ripple}}
    style={{minHeight:shape.target,flexDirection:'row',alignItems:'center',gap:8,flexShrink:1}}>
    <PulseIcon name={icon} size={18} color={colors.accent}/>
    <Text style={[pulseText.support,{color:colors.accent,fontFamily:pulseText.amount.fontFamily,flexShrink:1}]}>{label}</Text>
    {chevron&&<PulseIcon name="down" size={16} color={colors.accent}/>}
  </Pressable>;
}

function PeriodChoices({dark,thread,periods,close}:{dark:boolean;thread:AskThread;periods?:AskPeriod[];close():void}){
  const {t,details}=askCopy(useMobileLanguage().language);
  return <View style={{gap:8,paddingBottom:12}}>
    {periods?.map(item=><Action key={item.key} radio dark={dark} label={t(item.label)} selected={item.selected} disabled={thread.busy} onPress={()=>{close();item.onSelect();}}/>)}
    <Text style={[pulseText.support,{color:palette(dark).muted}]}>{details(thread.context.evidence)}</Text>
  </View>;
}

function ScopeRow({dark,thread,periods}:{dark:boolean;thread:AskThread;periods?:AskPeriod[]}){
  const [open,setOpen]=useState<'period'|'fields'|null>(null);
  const {t,scope}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),{evidence}=thread.context;
  // A budget question needs its amounts switched on before it can go to a provider.
  const shown=thread.sharingReview?'fields':open;
  const toggle=(next:'period'|'fields')=>setOpen(open===next?null:next);
  return <View style={{borderBottomWidth:1,borderColor:colors.rule,paddingBottom:4}}>
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16}}>
      <ScopeButton dark={dark} icon="calendar" chevron label={scope(evidence)} expanded={shown==='period'} onPress={()=>toggle('period')}/>
      <ScopeButton dark={dark} icon="fields" label={t(shown==='fields'?'hideFields':'fields')} expanded={shown==='fields'} onPress={()=>toggle('fields')}/>
    </View>
    {shown==='period'&&<PeriodChoices dark={dark} thread={thread} periods={periods} close={()=>setOpen(null)}/>}
    {shown==='fields'&&<Fields dark={dark} thread={thread}/>}
  </View>;
}

function Fields({dark,thread}:{dark:boolean;thread:AskThread}){
  const {t,included}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),{config,detailsAllowed,evidence}=thread.context;
  const muted=[pulseText.support,{color:colors.muted}];
  return <View style={{gap:8,paddingVertical:12}}>
    <Text style={[pulseText.support,{color:colors.ink}]}>{included(evidence,thread.fields)}</Text>
    {config?<>
      {thread.sharingReview?<SharingGrant dark={dark} thread={thread}/>:<SharingFields thread={thread} dark={dark}/>}
      {!detailsAllowed&&!thread.sharingReview&&<Text style={muted}>{t('global')}</Text>}
    </>:<Text style={muted}>{t('onDevice')}</Text>}
    <DiscoveryChoices dark={dark} model={thread.discoveries}/>
  </View>;
}

function Welcome({dark,thread}:{dark:boolean;thread:AskThread}){
  const {starters,welcome}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),{evidence}=thread.context;
  return <View style={{gap:16,paddingTop:32}}>
    <Text accessibilityRole="header" style={[pulseText.page,{color:colors.ink,maxWidth:260}]}>{welcome(evidence)}</Text>
    <PuzzleCard dark={dark} thread={thread}/>
    <View>{starters(evidence).map((question,index)=><Pressable key={question} accessibilityRole="button" accessibilityLabel={question} disabled={thread.busy}
      onPress={()=>void thread.ask(question)} android_ripple={{color:colors.ripple}}
      style={{minHeight:56,flexDirection:'row',alignItems:'center',gap:12,borderTopWidth:index?1:0,borderColor:colors.rule}}>
      <Text style={[pulseText.amount,{color:colors.ink,flex:1}]}>{question}</Text><PulseIcon name="open" size={18} color={colors.accent}/>
    </Pressable>)}</View>
  </View>;
}

function PuzzleCard({dark,thread}:{dark:boolean;thread:AskThread}){
  const {t}=askCopy(useMobileLanguage().language);
  const puzzle=thread.discoveries?.puzzle;
  if(!puzzle)return null;
  const question=t(puzzle.kind==='sum'?'sumCard':'busiestCard');
  return <InviteCard dark={dark} title={question} note={t('puzzleNote')} disabled={thread.busy} onPress={()=>void thread.solve(question)}/>;
}

function Unanswered({thread,dark}:{thread:AskThread;dark:boolean}){
  const {t,unanswered}=askCopy(useMobileLanguage().language);
  return <View style={{gap:4}}>
    <Text accessibilityLiveRegion="polite" style={[pulseText.body,{color:palette(dark).ink}]}>{unanswered(thread.context)}</Text>
    {thread.context.config&&thread.canPreview&&<TextLink dark={dark} label={t('preview')} onPress={()=>void thread.preview()}/>}
  </View>;
}

function ThreadStatus({thread,dark}:{thread:AskThread;dark:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  const status=thread.status;
  if(!status||status==='done')return null;
  if(status==='waiting')return <Text accessibilityLiveRegion="polite" style={[pulseText.support,{color:palette(dark).accent}]}>{t('thinking')}</Text>;
  if(status==='unanswered')return <Unanswered thread={thread} dark={dark}/>;
  const message=status==='provider'?t(thread.notice??'provider')+' '+t('unknown'):t(status);
  return <Text accessibilityLiveRegion="polite" style={[pulseText.support,{color:palette(dark).muted}]}>{message}</Text>;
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
    return ()=>{thread.close();draft.current=thread.draft;};
  },[thread]);
  return {thread,approvalScope};
}

function BudgetSharing({thread,dark}:{thread:AskThread;dark:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  return <View style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8}}>
    <Text style={[pulseText.body,{color:palette(dark).ink},{flex:1}]}>{t('shareBudget')}</Text>
    <PulseSwitch dark={dark} accessibilityLabel={t('shareBudget')} value={thread.shareBudget} disabled={!thread.draft.trim()||thread.sharingLocked} onValueChange={()=>thread.toggleBudget()}/>
  </View>;
}

function SharingFields({thread,dark}:{thread:AskThread;dark:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  const body=[pulseText.body,{color:palette(dark).ink}];
  return <>{(['merchantSummary','transactionDetails'] as const).map(field=>{
    const label=t(field==='merchantSummary'?'summary':'details');
    return <View key={field} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8}}>
      <View style={{flex:1}}><Text style={body}>{label}</Text><Text style={[pulseText.support,{color:palette(dark).muted}]}>{t(field==='merchantSummary'?'summaryHelp':'detailsHelp')}</Text></View>
      <PulseSwitch dark={dark} accessibilityLabel={label} value={thread.fields[field]} disabled={thread.sharingLocked} onValueChange={()=>thread.toggle(field)}/>
    </View>;
  })}
  {thread.context.evidence.budgetMode&&<BudgetSharing thread={thread} dark={dark}/>}</>;
}

function SharingGrant({dark,thread}:{dark:boolean;thread:AskThread}){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark);
  const pending=thread.sharingReview;
  if(!pending)return null;
  const name=providerNames[pending.disclosure.provider];
  const lines=[pending.disclosure.merchantSummary&&t('shareMerchant').replace('{provider}',name),
    pending.disclosure.transactionDetails&&t('shareDetails').replace('{provider}',name)].filter(Boolean);
  return <View style={{gap:8,padding:16,backgroundColor:colors.selection,borderRadius:20}}>
    <Text style={[pulseText.body,{color:colors.ink}]}>{t('shareGrant')} · {name}</Text>
    {lines.map(line=><Text key={String(line)} style={[pulseText.body,{color:colors.ink}]}>{line}</Text>)}
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
      <Action variant="primary" dark={dark} disabled={thread.busy} label={t('confirm')} onPress={()=>thread.confirmSharing()}/>
      <Action dark={dark} disabled={thread.busy} label={t('cancel')} onPress={()=>thread.cancelSharing()}/>
    </View>
  </View>;
}

function ReviewPreview({dark,review}:{dark:boolean;review:NonNullable<AskThread['review']>}){
  const {t,outgoing}=askCopy(useMobileLanguage().language);
  const [open,setOpen]=useState(false);
  const colors=palette(dark);
  return <View style={{gap:8,padding:16,backgroundColor:colors.surface,borderRadius:shape.sheet}}>
    <Text style={[pulseText.body,{color:colors.ink}]}>{outgoing(providerNames[review.change.provider],review.prompt)}</Text>
    <Text style={[pulseText.support,{color:colors.muted}]}>{t('charge')}</Text>
    <Action dark={dark} variant="disclosure" label={t('exact')} expanded={open} onPress={()=>setOpen(!open)}/>
    {open&&<><Text style={[pulseText.support,{color:colors.muted}]}>{review.model} · {review.endpoint}</Text>
      <Text selectable style={[pulseText.support,{color:colors.ink}]}>{review.prompt}</Text></>}
  </View>;
}

function ReviewCard({dark,thread}:{dark:boolean;thread:AskThread}){
  const {t}=askCopy(useMobileLanguage().language);
  if(!thread.review)return null;
  return <View style={{gap:12}}>
    <Bubble dark={dark} question={thread.draft}/>
    <ReviewPreview dark={dark} review={thread.review}/>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:12}}>
      <Action variant="primary" dark={dark} label={t('send')} onPress={()=>void thread.confirm()}/>
      <Action dark={dark} label={t('cancel')} onPress={()=>thread.stop()}/>
    </View>
  </View>;
}

function SendButton({dark,thread,ready}:{dark:boolean;thread:AskThread;ready:boolean}){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),{busy}=thread;
  return <Pressable accessibilityRole="button" accessibilityLabel={t(busy?'stop':'sendQuestion')} accessibilityState={{disabled:!ready}} disabled={!ready}
    onPress={()=>{if(busy)thread.stop();else void thread.send();}} android_ripple={{color:colors.ripple,borderless:true,radius:shape.target/2}}>
    <View style={{width:shape.target,height:shape.target,borderRadius:shape.target/2,alignItems:'center',justifyContent:'center',backgroundColor:ready?colors.accent:colors.border}}>
      <PulseIcon name={busy?'stop':'send'} color={ready?colors.onAccent:colors.muted}/>
    </View>
  </Pressable>;
}

function Composer({dark,thread}:{dark:boolean;thread:AskThread}){
  const {t}=askCopy(useMobileLanguage().language);
  const colors=palette(dark),{busy,draft}=thread;
  const [focused,setFocused]=useState(false);
  const ready=busy||Boolean(draft.trim())&&!thread.review&&!thread.sharingReview;
  return <View style={{width:'100%',maxWidth:720,alignSelf:'center',paddingHorizontal:space.gutter,paddingTop:8,paddingBottom:8,gap:8,backgroundColor:colors.background}}>
    {/* Beside the question, because the end of a long conversation can be out of view. */}
    <ThreadStatus thread={thread} dark={dark}/>
    <View style={{flexDirection:'row',alignItems:'flex-end',gap:8,padding:7,borderWidth:1,borderRadius:32,borderColor:focused?colors.accent:colors.boundary,backgroundColor:colors.surface}}>
      <TextInput accessibilityLabel={t('composer')} maxLength={2000} multiline value={draft} onChangeText={value=>thread.edit(value)} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
        placeholder={t('composer')} placeholderTextColor={colors.muted} style={[pulseText.body,{flex:1,color:colors.ink,minHeight:shape.target,maxHeight:144,paddingVertical:12,paddingLeft:12,paddingRight:0}]}/>
      <SendButton dark={dark} thread={thread} ready={ready}/>
    </View>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8}}>
      <PulseIcon name="lock" size={14} color={colors.muted}/>
      <Text style={[pulseText.support,{color:colors.muted,flexShrink:1}]}>{t(thread.context.config?'reviewFirst':'onDevice')}</Text>
    </View>
  </View>;
}

// Bring the newest question to the top, with its answer or its review below it.
function useNewest(thread:AskThread){
  const route=React.useContext(RouteScroll);
  const newest=useRef<React.ComponentRef<typeof View>>(null);
  const count=thread.turns.length+Number(Boolean(thread.review));
  const seen=useRef(count);
  const onLayout=()=>{
    const grew=count>seen.current;
    seen.current=count;
    const scroll=route?.current,content=scroll?.getInnerViewRef();
    if(!grew||thread.returned)return;
    if(!scroll||!content)return;
    newest.current?.measureLayout(content,(_x,y)=>scroll.scrollTo({y:Math.max(0,y-12),animated:true}));
  };
  return {newest,onLayout};
}

// Make room for the review or the answer, but not while the next question is being typed.
function useKeyboardAway(thread:AskThread){
  const newest=thread.outgoing||thread.review||thread.turns.at(-1);
  const typing=Boolean(thread.draft)&&!thread.review;
  useEffect(()=>{if(newest&&!typing)hideKeyboard();},[newest]);
}

function OutgoingQuestion({dark,thread}:{dark:boolean;thread:AskThread}){
  return thread.outgoing?<Bubble dark={dark} question={thread.outgoing}/>:null;
}

function isTalking({turns,review,outgoing}:AskThread){return turns.length>0||Boolean(review||outgoing);}

export function AskLedger({dark,context,onEvidence,periods,children}:Props){
  const {thread,approvalScope}=useThread(context);
  const composer=<Composer dark={dark} thread={thread}/>;
  const pinned=useRouteFooter(composer);
  const {newest,onLayout}=useNewest(thread);
  useKeyboardAway(thread);
  return <View style={{gap:20}}>
    <ScopeRow dark={dark} thread={thread} periods={periods}/>
    <View onLayout={onLayout} style={{gap:28}}>
      {!isTalking(thread)&&<Welcome dark={dark} thread={thread}/>}
      {thread.turns.map((turn,index)=><View key={index+turn.question} ref={!thread.review&&index===thread.turns.length-1?newest:undefined} collapsable={false}>
        <Answer turn={turn} thread={thread} dark={dark} onEvidence={onEvidence}/>
      </View>)}
      {thread.review&&<View ref={newest} collapsable={false}><ReviewCard dark={dark} thread={thread}/></View>}
      <OutgoingQuestion dark={dark} thread={thread}/>
      <AskDiscovery dark={dark} model={thread.discoveries}/>
      {thread.turns.length>0&&<PuzzleCard dark={dark} thread={thread}/>}
    </View>
    {!pinned&&composer}
    <View><PublicShop dark={dark} owner={context.identity} approvalScope={approvalScope} send={body=>NativeAnalysis.executePulse(body)}/>{children}</View>
  </View>;
}
