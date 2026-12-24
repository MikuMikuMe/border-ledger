import {localeTags,type Locale} from './i18n/locales';
import {getCurrencyMeta} from '../src/domain/currencies';
import {reportingDateForInstant} from '../src/domain/alert-lifecycle';

export type EntryHistory={merchant:string|null;category:string|null};
export type PostingChoice={accountId:string;currency:string};
type Account={id:string;currency?:string;currencies?:string[]};

const copy={
  undo:['Undo','撤销','復原','元に戻す','Annuler','Deshacer'],
  undone:['Transaction removed.','交易已移除。','交易已移除。','取引を削除しました。','Opération supprimée.','Transacción eliminada.'],
  check:['Could not confirm removal. Check Activity.','无法确认是否已移除，请查看交易记录。','無法確認是否已移除，請查看交易記錄。','削除を確認できません。取引履歴をご確認ください。','Suppression non confirmée. Consultez les opérations.','No se confirmó la eliminación. Revisa los movimientos.'],
  receipt:['Receipt options','收据选项','收據選項','レシートのオプション','Options du reçu','Opciones del recibo'],
  who:['Shop or person','商户或个人','商戶或個人','店名または相手','Commerce ou personne','Comercio o persona'],
  optional:['Optional','可选','選填','任意','Facultatif','Opcional'],
  today:['Today','今天','今天','今日','Aujourd’hui','Hoy'],
  create:['Create','创建','建立','作成','Créer','Crear'],
} as const;

// Long enough to read. Later actions have their own message.
export const noticeTime=8000;

export function draftCopy(locale:Locale,key:keyof typeof copy){
  return copy[key][localeTags.indexOf(locale)];
}

function searchKey(merchant:EntryHistory['merchant']){
  return (merchant??'').trim().normalize('NFKC').toLowerCase();
}

export function merchantMatches(history:EntryHistory[],query:string){
  const prefix=searchKey(query),names=new Map<string,string>();
  if(!prefix)return [];
  for(const row of history){
    const name=(row.merchant||'').trim();
    if(name.length>160)continue;
    const key=searchKey(name);
    if(key===prefix||!key.startsWith(prefix))continue;
    names.set(key,name);
    if(names.size===3)break;
  }
  return [...names.values()];
}

export function merchantCategory(history:EntryHistory[],merchant:string){
  const key=searchKey(merchant);
  return key?history.find(row=>row.category&&searchKey(row.merchant)===key)?.category:null;
}

function postingCurrency(account?:Account,last?:PostingChoice){
  if(last&&account?.id===last.accountId){
    if(getCurrencyMeta(last.currency))return last.currency;
  }
  return account?.currency??account?.currencies?.[0]??'';
}

export const draftToday=(timeZone?:string)=>reportingDateForInstant(new Date().toISOString(),timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone);

/** Digits and one decimal separator only: a mistyped category name must never land in the amount. For a two-decimal currency a trailing comma with at most two digits after it is the decimal mark (“23,50”); a comma followed by three digits stays a thousands separator (“1,234”), and a thousands comma in a paste like “1,234.56” is dropped. A three-decimal currency keeps its comma free of that guess. */
function amountSeparator(value:string,digits:number|undefined){
  if(digits===2){
    if(value.includes('.'))return value.replace(/,/g,'');
    const match=/^(\d*),(\d{0,2})$/.exec(value);
    return match&&match[1]!==''?match[1]+'.'+match[2]:value;
  }
  return value;
}
export function typedAmount(value:string,currency:PostingChoice['currency']){
  const text=amountSeparator(value.replace(/[^\d.,]/g,''),getCurrencyMeta(currency)?.minorUnitDigits);
  const parts=text.split('.');
  return parts.length>2?parts[0]+'.'+parts.slice(1).join(''):text;
}

export function newManualDraft(accounts:Account[],last?:PostingChoice,timeZone?:string){
  const account=accounts.find(item=>item.id===last?.accountId)??accounts[0];
  const currency=postingCurrency(account,last);
  const date=draftToday(timeZone);
  return {accountId:account?.id??'',date,merchant:'',amount:'',currency,kind:'expense',direction:'out',category:'',note:''};
}
