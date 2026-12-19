import {localeTags,type Locale} from './locales';

const copy={
  balance:['Balance','余额','餘額','残高','Solde','Saldo'],
  previous:['Previous balance','上次余额','上次餘額','前回の残高','Solde précédent','Saldo anterior'],
  unavailable:['Balance unavailable','暂无余额','暫無餘額','残高情報なし','Solde indisponible','Saldo no disponible'],
  retained:['Future syncs stop. Your ledger history stays here.','将停止后续同步，保留账本历史记录。','將停止後續同步，保留帳本歷史記錄。','今後の同期は停止します。台帳の履歴は残ります。','La synchronisation cessera. Votre historique sera conservé.','Se detendrá la sincronización. El historial se conservará.'],
  pending:['Access removal is unconfirmed. Check the connection before retrying.','尚未确认访问权限已撤销。请检查连接后重试。','尚未確認存取權已撤銷。請檢查連線後重試。','アクセス解除は未確認です。接続を確認してから再試行してください。','La révocation reste à confirmer. Vérifiez la connexion avant de réessayer.','Revocación sin confirmar. Revisa la conexión antes de volver a intentarlo.'],
} as const;
export function accountCopy(locale:Locale,key:keyof typeof copy){
  return copy[key][localeTags.indexOf(locale)];
}

export type AccountBalance={balanceMinor?:string|null;balanceObservedAt?:string|null;balanceStale?:boolean};
export function accountTime(value:string|null|undefined,language:Locale) {
  if(!value)return null;
  // SQLite CURRENT_TIMESTAMP is UTC even though it carries no offset.
  const date=new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)?value.replace(' ','T')+'Z':value);
  if(!Number.isFinite(date.valueOf()))return null;
  return new Intl.DateTimeFormat(language,{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(date);
}
export function accountBalance(account:AccountBalance,language:Locale) {
  const minor=account.balanceMinor;
  const date=accountTime(account.balanceObservedAt,language);
  if(!date||!minor)return null;
  if(!/^-?\d+$/.test(minor)||!Number.isSafeInteger(Number(minor)))return null;
  return {minor,label:accountCopy(language,account.balanceStale?'previous':'balance')+' · '+date};
}
