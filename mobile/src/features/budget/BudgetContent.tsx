import {BudgetSearch} from './BudgetSearch';
import {budgetCopy} from '../../../../shared/budget-pulse-copy';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {BudgetName,BudgetProgress,CategoryProgress,BudgetInputs} from './BudgetProgress';
import {pulseText} from '../../components/ui/typography';
import React,{useState} from 'react';
import {BudgetActivityRow,BudgetDisclosure,BudgetField,budgetMoney as money,budgetSpokenMoney,useBudgetDisclosure,useBudgetDraft} from './BudgetControls';
import {RolloverEditor,currentRolloverPolicy,type RolloverRule} from './RolloverEditor';
import type {BudgetMode,RolloverPolicy} from './budgetTracking';
import {Text,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {Action,Copy,DetailModal} from '../finance/FinanceViews';
import {amountWithCode} from '../finance/model';
import {EntryLine,LineValue} from '../finance/EntryLine';
import {useAccessibilityReturnFocus} from '../finance/accessibilityFocus';
import {getCurrencyMeta,parseMoneyMinor} from '../../../../src/domain/currencies';

export type Category={category:string;openingMinor:number|null;assignedMinor:number;activityMinor:number|null;availableMinor:number|null;targetMinor:number|null;suggestedMinor:number|null;suggestionBasis:'target'|'history'|null;missingTransactionIds:string[]};
export type Balance={id:string;accountId?:string;name:string;source:'manual'|'lunchflow'|'unavailable'|'excluded';sourceCurrency:string;sourceMinor:number|null;amountMinor:number|null;rateDate:string|null;rate?:string|null;observedAt:string|null};
export type BudgetData={mode?:'envelope';rolloverPolicies?:RolloverRule[];settings:{currency:string;revision?:number;preferredMode?:BudgetMode};summary:{month:string;cashMinor:number|null;unassignedMinor:number|null;futureReservedMinor?:number|null;categories:Category[]};balances:Balance[];activity:{id:string;date:string;merchant?:string;category:string;sourceCurrency:string;sourceMinor:number;activityMinor:number|null;rateDate:string|null;rate:string|null}[];currentMonth:string;asOf:string;startMonth:string};
type Write=(action:string,build:(id:string)=>unknown)=>void;
function decimal(value:number,currency:string) {const digits=getCurrencyMeta(currency)?.minorUnitDigits??2,negative=value<0,n=BigInt(Math.abs(value)),scale=10n**BigInt(digits);return (negative?'-':'')+(digits?`${n/scale}.${(n%scale).toString().padStart(digits,'0')}`:n.toString());}
function targetDecimal(value:number|null,currency:string) {return value===null?'':decimal(value,currency);}
function AmountError({dark,show,label}:{dark:boolean;show:boolean;label:string}) {
  const {t:translateUi}=useMobileLanguage();
return show?<View accessibilityRole="alert"><Copy dark={dark} error>{translateUi("Enter a valid {value1}.", {value1: String(label)})}</Copy></View>:null;}
function AllocationBar({dark,row}:{dark:boolean;row:Category}) {
  if(row.targetMinor===null || row.targetMinor<=0)return null;
  const width=Math.min(100,Math.max(0,row.assignedMinor/row.targetMinor*100));
  const colors=palette(dark);
  return <View style={{height:4,backgroundColor:colors.secondary}}>
    <View style={{height:4,width:`${width}%`,backgroundColor:colors.accent}}/>
  </View>;
}

function EnvelopeActivity({dark,currency,activity,category}:{dark:boolean;currency:string;activity:BudgetData['activity'];category:string}) {
  const {t}=useMobileLanguage();
  const counted=activity.filter(item=>item.category===category);
  return <>
    <Copy dark={dark} heading>{t("Counted transactions")}</Copy>
    {!counted.length && <Copy dark={dark} muted>{t("No counted transactions in this category.")}</Copy>}
    {counted.map(item=><BudgetActivityRow key={item.id} dark={dark} {...item} currency={currency}/>)}
  </>;
}
function saveCategoryAmount(onWrite:Write,kind:'assignment'|'target',month:string,category:string,amount:number){
  if(kind==='assignment')onWrite('allocations',()=>({month,category,assignedMinor:amount}));
  else onWrite('targets',()=>({category,targetMinor:amount}));
}
function CategoryPanel({dark,row,activity,currency,month,busy,onWrite,onRollover,onPreviewChange,rules,status}:{dark:boolean;row:Category;activity:BudgetData['activity'];currency:string;month:string;busy:boolean;onWrite:Write;onRollover?:(category:string,month:string,policy:RolloverPolicy)=>void;onPreviewChange?:()=>void;rules:RolloverRule[];status?:React.ReactNode}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const {expanded,setExpanded,remember,suppress}=useBudgetDisclosure(busy,React.useContext(BudgetInputs).resume===row.category);
  const [allocation,setAllocation]=useBudgetDraft(decimal(row.assignedMinor,currency)),[target,setTarget]=useBudgetDraft(targetDecimal(row.targetMinor,currency)),[outgoingMonth,setOutgoingMonth]=useState(month);
  const [rulesOpen,setRulesOpen]=useState(false);
  const [invalid,setInvalid]=useState<'assignment'|'target'|null>(null);
  const saveAmount=(kind:'assignment'|'target',value:string)=>{let amount:number;try{amount=parseMoneyMinor(value.trim(),currency);}catch{setInvalid(kind);return;}setInvalid(null);saveCategoryAmount(onWrite,kind,month,row.category,amount);};
  const currentPolicy=currentRolloverPolicy(rules,row.category,month);
  const [policy,setPolicy]=useBudgetDraft(currentPolicy);
  const spokenValue=translateUi("Assigned {value1}. Activity {value2}. Available {value3}. Carried {value4}.", {value1: budgetSpokenMoney(row.assignedMinor,currency,translateUi), value2: budgetSpokenMoney(row.activityMinor,currency,translateUi), value3: budgetSpokenMoney(row.availableMinor,currency,translateUi), value4: budgetSpokenMoney(row.openingMinor,currency,translateUi)});
  return <View style={{gap:6,paddingVertical:16,borderTopWidth:1,borderColor:palette(dark).border}}>
    <BudgetDisclosure dark={dark} label={translateUi("Edit envelope {value1}", {value1: String(row.category)})} spokenValue={spokenValue} expanded={expanded} onActivate={remember} onPress={()=>setExpanded(!expanded)}><BudgetName dark={dark} name={row.category}/><Copy dark={dark}>{row.availableMinor===null?translateUi("Available amount unavailable"):translateUi("Available {value1}", {value1: String(money(row.availableMinor,currency, locale))})}</Copy></BudgetDisclosure>
    <AllocationBar dark={dark} row={row}/>
    {row.missingTransactionIds.length?<Copy dark={dark} error>{translateUi("Some exchange rates are unavailable.")}</Copy>:null}
    <Copy dark={dark}>{translateUi("Carried")} {money(row.openingMinor,currency, locale)} {translateUi("· Assigned")} {money(row.assignedMinor,currency, locale)} {translateUi("· Activity")} {money(row.activityMinor,currency, locale)}</Copy>
    <Copy dark={dark}>{translateUi("Target")} {row.targetMinor===null?translateUi("Not set"):money(row.targetMinor,currency, locale)}{row.suggestedMinor===null?'':translateUi(" · Suggested {value1} ({value2})", {value1: String(money(row.suggestedMinor,currency, locale)), value2: String(row.suggestionBasis)})}</Copy>
    {expanded?<DetailModal dark={dark} title={translateUi("Edit {value1} envelope", {value1: String(row.category)})} onClose={()=>{if(!busy)setExpanded(false);}} dismissOutside compactClose closeLabel="Close envelope editor">{status}
    <CategoryProgress row={row} dark={dark} currency={currency} busy={busy}/>
    <EnvelopeActivity dark={dark} currency={currency} activity={activity.filter(item=>item.date.startsWith(month+'-'))} category={row.category}/>
    <Copy dark={dark} heading>{translateUi("Assignment")}</Copy>{row.suggestedMinor!==null?<Action dark={dark} label={translateUi("Use suggestion for {value1}", {value1: String(row.category)})} onPress={()=>setAllocation(decimal(row.assignedMinor+row.suggestedMinor!,currency))} disabled={busy}/>:null}
    <BudgetField dark={dark} numeric label={translateUi("Assignment for {value1}", {value1: String(row.category)})} value={allocation} onChange={value=>{setAllocation(value);setInvalid(null);}}/><AmountError dark={dark} show={invalid==='assignment'} label={translateUi("assignment")}/><Action dark={dark} label={translateUi("Save assignment for {value1}", {value1: String(row.category)})} disabled={busy} onPress={()=>saveAmount('assignment',allocation)}/>
    <Action dark={dark} label={budgetCopy(locale).text('rules')} variant="disclosure" expanded={rulesOpen} onPress={()=>setRulesOpen(!rulesOpen)}/>
    {rulesOpen&&<><BudgetField dark={dark} numeric label={translateUi("Target for {value1}", {value1: String(row.category)})} value={target} onChange={value=>{setTarget(value);setInvalid(null);}}/><AmountError dark={dark} show={invalid==='target'} label={translateUi("target")}/><Action dark={dark} label={translateUi("Save target for {value1}", {value1: String(row.category)})} disabled={busy} onPress={()=>saveAmount('target',target)}/>{onRollover?<RolloverEditor dark={dark} category={row.category} month={month} rules={rules} busy={busy} onPreview={(category,effectiveMonth,value)=>{suppress();setExpanded(false);onRollover(category,effectiveMonth,value);}} onChange={onPreviewChange} draft={{policy,month:outgoingMonth,setPolicy,setMonth:setOutgoingMonth}}/>:null}</>}</DetailModal>:null}
  </View>;
}
function AddCategory({dark,currency,month,busy,onWrite}:{dark:boolean;currency:string;month:string;busy:boolean;onWrite:Write}) {
  const {t:translateUi}=useMobileLanguage();

  const [category,setCategory]=useState(''),[amount,setAmount]=useState(''),[invalid,setInvalid]=useState(false);
  const save=()=>{let assignedMinor:number;try{assignedMinor=parseMoneyMinor(amount.trim(),currency);}catch{setInvalid(true);return;}setInvalid(false);onWrite('allocations',()=>({month,category:category.trim(),assignedMinor}));};
  return <View style={{gap:6,marginVertical:12}}><Copy dark={dark} heading>{translateUi("Add a category assignment")}</Copy><BudgetField dark={dark} label={translateUi("Category")} value={category} onChange={setCategory}/><BudgetField dark={dark} numeric label={translateUi("Amount to assign")} value={amount} onChange={value=>{setAmount(value);setInvalid(false);}}/><AmountError dark={dark} show={invalid} label={translateUi("amount")}/><Action dark={dark} label={translateUi("Assign money")} disabled={busy} onPress={save}/></View>;
}
// One end of a move: a line like the Add form's, opening the categories the other end has not taken.
function MoveEnd({dark,label,first,value,taken,categories,onChoose}:{dark:boolean;label:string;first?:boolean;value:string;taken:string;categories:Category[];onChoose(category:string):void}) {
  const {t:translateUi}=useMobileLanguage();
  const [open,setOpen]=useState(false);
  const {trigger,remember}=useAccessibilityReturnFocus(open);
  const shown=value||translateUi("Choose category");
  return <><EntryLine first={first} dark={dark} label={label}><LineValue dark={dark} label={label} value={shown} text={shown} icon="down" expanded={open} actionRef={trigger} onPress={()=>{remember(trigger);setOpen(true);}}/></EntryLine>
    {open&&<DetailModal dark={dark} title={label} onClose={()=>setOpen(false)} dismissOutside compactClose closeLabel="Close">{categories.filter(row=>row.category!==taken).map(row=><Action key={row.category} dark={dark} radio selected={value===row.category} label={row.category} onPress={()=>{onChoose(row.category);setOpen(false);}}/>)}</DetailModal>}</>;
}
function MoveMoney({dark,currency,month,categories,busy,onWrite}:{dark:boolean;currency:string;month:string;categories:Category[];busy:boolean;onWrite:Write}) {
  const {t:translateUi}=useMobileLanguage();

  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[amount,setAmount]=useState(''),[invalid,setInvalid]=useState(false);
  const save=()=>{let amountMinor:number;try{amountMinor=parseMoneyMinor(amount.trim(),currency);}catch{setInvalid(true);return;}setInvalid(false);onWrite('transfers',id=>({id,month,from,to,amountMinor}));};
  return <View style={{gap:6,marginVertical:12}}><Copy dark={dark} heading>{translateUi("Move money")}</Copy><Copy dark={dark}>{translateUi("Choose the category to move from and the category to receive it.")}</Copy><View><MoveEnd first dark={dark} label={translateUi("From")} value={from} taken={to} categories={categories} onChoose={setFrom}/><MoveEnd dark={dark} label={translateUi("To")} value={to} taken={from} categories={categories} onChoose={setTo}/></View><BudgetField dark={dark} numeric label={translateUi("Amount to move")} value={amount} onChange={value=>{setAmount(value);setInvalid(false);}}/><AmountError dark={dark} show={invalid} label={translateUi("amount")}/><Action dark={dark} label={translateUi("Move money")} disabled={busy||!from||!to} onPress={save}/></View>;
}
function BalancePanel({dark,view,busy,onWrite}:{dark:boolean;view:BudgetData;busy:boolean;onWrite:Write}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const [adding,setAdding]=useState(false);
  const [name,setName]=useState(''),[currency,setCurrency]=useState(view.settings.currency),[amount,setAmount]=useState(''),[accountId,setAccount]=useState(''),[invalid,setInvalid]=useState(false);
  const save=()=>{let amountMinor:number;try{amountMinor=parseMoneyMinor(amount.trim(),currency);}catch{setInvalid(true);return;}setInvalid(false);onWrite('cash',id=>({id:view.balances.find(item=>item.accountId===accountId && item.source==='manual')?.id??id,name:name.trim(),currency,amountMinor,...(accountId?{accountId}:{})}));};
  return <View style={{gap:8,marginTop:20}}><Copy dark={dark} heading>{translateUi("Funding balances")}</Copy><Copy dark={dark}>{translateUi("A custom account balance replaces the linked balance for that account.")}</Copy>
    {view.balances.map(item=><View key={`${item.source}:${item.id}`} style={{gap:4,paddingVertical:12,borderTopWidth:1,borderColor:palette(dark).border}}><Copy dark={dark} heading>{item.name}</Copy><Copy dark={dark}>{item.source==='excluded'?translateUi("Account is no longer eligible for funding"):item.source==='unavailable'?translateUi("Balance unavailable or stale"):item.source==='manual'?translateUi("Custom balance"):translateUi("Lunch Flow balance")} · {money(item.amountMinor,view.settings.currency, locale)}</Copy>{item.sourceCurrency!==view.settings.currency && item.sourceMinor!==null?<Copy dark={dark}>{translateUi("Original")} {money(item.sourceMinor,item.sourceCurrency, locale)} {translateUi("· Approx. rate")} {item.rate??'unavailable'} · {item.rateDate??translateUi("rate unavailable")}</Copy>:null}{(item.source==='manual'||item.source==='excluded')?<Action dark={dark} label={translateUi("Remove {value1}", {value1: String(item.name)})} disabled={busy} onPress={()=>onWrite('cash-delete',()=>({id:item.id}))}/>:null}</View>)}
    <Action dark={dark} variant="disclosure" expanded={adding} label={translateUi("Add a custom balance")} onPress={()=>setAdding(!adding)}/>
    {adding&&<><Action dark={dark} label={translateUi("Unlinked cash or account")} selected={!accountId} onPress={()=>setAccount('')}/>{view.balances.filter(item=>item.accountId && item.source!=='excluded').map(item=><Action key={item.accountId} dark={dark} label={translateUi("Override {value1}", {value1: String(item.name)})} selected={accountId===item.accountId} onPress={()=>{setAccount(item.accountId!);setName(item.name);setCurrency(item.sourceCurrency);}}/>)}
    <BudgetField dark={dark} label={translateUi("Balance name")} value={name} onChange={setName}/><BudgetField dark={dark} label={translateUi("Balance currency")} value={currency} onChange={value=>{setCurrency(value.toUpperCase());setInvalid(false);}}/><BudgetField dark={dark} numeric label={translateUi("Balance amount")} value={amount} onChange={value=>{setAmount(value);setInvalid(false);}}/><AmountError dark={dark} show={invalid} label={translateUi("amount and currency")}/><Action dark={dark} label={translateUi("Save custom balance")} disabled={busy} onPress={save}/></>}
  </View>;
}
export function BudgetContent({dark,currency,view,busy,onWrite,onRollover,onPreviewChange,status}:{dark:boolean;currency:string;view:BudgetData;busy:boolean;onWrite:Write;onRollover?:(category:string,month:string,policy:RolloverPolicy)=>void;onPreviewChange?:()=>void;status?:React.ReactNode}) {
  const {t:translateUi,language:locale}=useMobileLanguage();

  const colors=palette(dark);
  const available=view.summary.unassignedMinor,reserved=view.summary.futureReservedMinor??0;
  return <View style={{gap:16}}>
    <BudgetSearch dark={dark} rows={view.summary.categories} summary={<>
      <BudgetProgress dark={dark} view={view}/>
      <View accessibilityRole="summary" style={{gap:8,paddingVertical:12,borderBottomWidth:1,borderColor:colors.rule}}>
        <Text style={{...pulseText.support,color:colors.muted}}>{translateUi("Available to assign")}</Text>
        <Text style={{...pulseText.section,color:colors.text}}>{available===null?translateUi("Unavailable"):amountWithCode(String(available),currency,locale)}</Text>
        <Copy dark={dark}>{translateUi("Current cash:")} {money(view.summary.cashMinor,currency, locale)} {translateUi("· credit accounts excluded")}</Copy>
        <Text style={{...pulseText.support,color:colors.muted}}>{view.summary.month===view.currentMonth?translateUi("After category balances and future assignments."):translateUi("Current cash is not a historical balance.")}</Text>
        {reserved>0&&<Text style={{...pulseText.support,color:colors.muted}}>{translateUi("Reserved for future months: {amount}",{amount:money(reserved,currency,locale)})}</Text>}
      </View>
      <Copy dark={dark} heading>{translateUi("Categories")}</Copy>
    </>}>
      {matches=>view.summary.categories.map(row=><View key={row.category} style={{display:matches(row)?'flex':'none'}}>
        <CategoryPanel dark={dark} row={row} activity={view.activity} currency={currency} month={view.summary.month} busy={busy} onWrite={onWrite} onRollover={onRollover} onPreviewChange={onPreviewChange} rules={view.rolloverPolicies??[]} status={status}/>
      </View>)}
    </BudgetSearch>
    <AddCategory dark={dark} currency={currency} month={view.summary.month} busy={busy} onWrite={onWrite}/>{view.summary.categories.length>1?<MoveMoney dark={dark} currency={currency} month={view.summary.month} categories={view.summary.categories} busy={busy} onWrite={onWrite}/>:null}
    <Copy dark={dark} heading>{translateUi("Counted transactions")}</Copy>{view.activity.map(item=><BudgetActivityRow key={item.id} dark={dark} {...item} currency={currency}/>)}
    <BalancePanel dark={dark} view={view} busy={busy} onWrite={onWrite}/>
  </View>;
}
