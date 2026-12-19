import {reportingDateForInstant} from '../src/domain/alert-lifecycle';
import {getCurrencyMeta,parseMoneyMinor} from '../src/domain/currencies';
import {validDateRange} from '../src/domain/reporting';
import {merchantCategory,type EntryHistory} from './manual-draft';

export type PurchaseOwner={userId:string;ledgerId:string};
type Scope={currentCategory?:string;timeZone?:string;now?:string;accountId:string;categories:{name:string;archived:boolean}[];history:EntryHistory[]};
export type Purchase={date:string;accountId:string;amount:string;currency:string;merchant:string;kind:string;category:string};
export type Proposal={draft?:Purchase;issue?:'retired'|'account'|'date'|'money'|'currency'|'pattern';fragment?:string};

const relative=new Map([
  ['today',0],['今天',0],['今日',0],['hoy',0],["aujourd'hui",0],
  ['yesterday',1],['昨天',1],['昨日',1],['ayer',1],['hier',1],
]);
const meal=/^(?:lunch|dinner|breakfast|coffee|午餐|晚餐|早餐|déjeuner|almuerzo)\s/i;
const instructions=/\b(?:ignore|instructions?|system|prompt|save|send|delete|post|transfer|income|refund|fee|deposit|password|secret|token|api|key|yesterday|today|tomorrow|last|next|card|account|bank|debit|credit|visa|mastercard|pin|code|passphrase|access|authorization|bearer|otp|credential|private|email|address|login|payroll|or)\b|退款|转账|轉帳|保存|忽略|昨天|今天/iu;
const key=(name:string)=>name.normalize('NFKC').trim().toLowerCase();

function calendarDay(token:string,{timeZone,now}:Scope){
  if(validDateRange(token,token))return token;
  const offset=relative.get(key(token));
  if(offset===undefined||!timeZone)return;
  try{
    const today=reportingDateForInstant(now??new Date().toISOString(),timeZone);
    return new Date(Date.parse(today)-offset*86400000).toISOString().slice(0,10);
  }catch{return;}
}

function positive({amount,currency}:Pick<Purchase,'amount'|'currency'>){
  try{return parseMoneyMinor(amount,currency)>0;}
  catch{return false;}
}

function categoryFor({label,merchant}:{label:string;merchant:string},{categories,history,currentCategory}:Scope){
  if(currentCategory)return currentCategory;
  const names=meal.test(label)?['Dining','Food','Restaurants','餐饮','餐飲']:[];
  names.push(merchantCategory(history,merchant)??'');
  for(const name of names){
    if(!name)continue;
    const active=categories.filter(item=>!item.archived&&key(item.name)===key(name));
    if(active.length===1)return active[0].name;
  }
  return '';
}

function validLabel(value:string){
  return value.length<=80&&/^[\p{L}][\p{L}\p{M} &'’-]*$/u.test(value)&&!instructions.test(value);
}

export function merchantFragment(value:unknown):value is string{
  return typeof value==='string' && validLabel(value) && /^(paid|bought|spent) .+ (for|from|at|on) .+$/i.test(value);
}

function containsName({fragment,merchant}:{fragment:string;merchant:string}){
  return validLabel(merchant)&&(' '+fragment+' ').includes(' '+merchant+' ');
}

export function reviewMerchant(fragment:string,json:string):string{
  const data=JSON.parse(json);
  if(typeof data?.merchant!=='string'||Object.keys(data).length!==1)throw Error();
  if(!containsName({fragment,merchant:data.merchant}))throw Error();
  return data.merchant;
}

function localMerchant(label:string){
  const parts=label.match(/^(.+?)\s+(?:at|在|à|en)\s+(.+)$/i);
  if(parts)return parts[2];
  if(/^(?:paid|spent|bought|at|在)\b/i.test(label))return;
  return label;
}

export function activeChoice({currentCategory,categories}:Pick<Scope,'currentCategory'|'categories'>){
  return !currentCategory||categories.some(item=>!item.archived&&item.name===currentCategory);
}

function labelIssue(label:string,scope:Scope):Proposal['issue']{
  if(!validLabel(label))return 'pattern';
  if(label.split(' ').some(word=>getCurrencyMeta(word.toUpperCase())))return 'currency';
  if(!activeChoice(scope))return 'retired';
}

function describeMerchant(label:string,scope:Scope,details:Pick<Purchase,'date'|'currency'|'amount'>,suggested?:string):Proposal{
  const issue=labelIssue(label,scope);
  if(issue)return {issue};
  const remote=merchantFragment(label);
  if(remote&&!suggested)return {fragment:label};
  const merchant=remote?suggested:localMerchant(label);
  if(!merchant||!containsName({fragment:label,merchant}))return {issue:'pattern'};
  return {draft:{...details,merchant,accountId:scope.accountId,kind:'expense',category:categoryFor({label,merchant},scope)}};
}

export function describePurchase(text:string,scope:Scope,suggested?:string):Proposal{
  if(!scope.accountId)return {issue:'account'};
  if(text.length>140)return {issue:'pattern'};
  const input=text.trim().replace(/ +/g,' ');
  const match=input.match(/^(.+?) (\S+) (?:([a-z]{3}) ([\d.]+)|([\d.]+) ([a-z]{3}))$/i);
  if(!match)return {issue:/[$¥€£]|\s[\d.]+$/.test(input)?'currency':'pattern'};
  const [,label,token,code,value,reversed,after]=match;
  const date=calendarDay(token,scope);
  if(!date)return {issue:'date'};
  const currency=(code??after).toUpperCase(),amount=value??reversed;
  if(!getCurrencyMeta(currency))return {issue:'currency'};
  if(!positive({amount,currency}))return {issue:'money'};
  return describeMerchant(label,scope,{date,currency,amount},suggested);
}

type Prior=EntryHistory & {
  id?:string;accountId?:string|null;currency?:string;kind?:string;date?:string;occurredAt?:string;
  amountMinor?:number;sourceAmountMinor?:string|null;signedMinorUnits?:string;
};
function postingDay(row:Prior){return row.date??row.occurredAt?.slice(0,10)??'';}

// Older mobile snapshots carry spending-positive amounts and omit account IDs.
function sourceMinor(row:Prior){
  return Number(row.sourceAmountMinor??row.amountMinor??-Number(row.signedMinorUnits));
}
function matchesExpense(row:Prior,draft:Purchase){
  const sameAccount=row.accountId==null||row.accountId===draft.accountId;
  return sameAccount&&row.currency===draft.currency&&row.kind===draft.kind;
}

export function possibleDuplicate(history:Prior[],draft:Purchase){
  if(draft.kind!=='expense'||!positive(draft))return;
  const amount=-parseMoneyMinor(draft.amount,draft.currency);
  const when=Date.parse(draft.date);
  return history.find(row=>matchesExpense(row,draft)
    &&sourceMinor(row)===amount
    &&Math.abs(when-Date.parse(postingDay(row)))<=3*86400000);
}

function limitedCoverage(history:Prior[],draft:Purchase,limit:500|5000){
  if(history.length<limit)return false;
  const cutoff=Date.parse(postingDay(history[history.length-1]));
  return !Number.isFinite(cutoff)||Date.parse(draft.date)-cutoff<=3*86400000;
}

export function duplicateReview(history:Prior[],draft:Purchase,limit:500|5000){
  const row=possibleDuplicate(history,draft);
  const limited=limitedCoverage(history,draft,limit);
  if(!row&&!limited)return;
  const text=row?[postingDay(row),row.merchant,draft.amount+' '+draft.currency].join(' · '):'';
  return {key:JSON.stringify([row?.id,draft,text,limited]),text,limited};
}
