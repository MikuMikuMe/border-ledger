import {localeTags,type Locale} from './locales';
import {translate} from './index';
import {budgetSum} from '../../src/domain/budget-tracking';
import {reviewCopy} from './pulse-review';
import {formatOriginalAmount} from '../../src/domain/format';
import type {HousekeepingProposal,ReviewChoice,ReviewDisclosure,ReviewHistory} from '../housekeeping';
import type {HousekeepingSession} from '../housekeeping-session';

const copy={
  list:['Find suggestions','查看建议','查看建議','提案を確認','Voir les suggestions','Ver sugerencias'],
  history:['Decision history','决定记录','決定記錄','判断の履歴','Historique des décisions','Historial de decisiones'],
  emptyHistory:['No decisions yet.','尚无记录。','尚無記錄。','履歴はありません。','Aucune décision.','Aún no hay decisiones.'],
  alias:['Group names','合并商户名称','合併商戶名稱','名寄せ','Regrouper les noms','Agrupar nombres'],
  category:['Correct category','更正类别','更正類別','分類を修正','Corriger la catégorie','Corregir categoría'],
  duplicate:['Possible duplicate','可能重复','可能重複','重複の可能性','Doublon possible','Posible duplicado'],
  same_account_currency_category:['Same account, currency and category. Check that both names belong to one business.','账户、币种和类别相同。请确认是同一商户。','帳戶、幣別和類別相同。請確認是同一商戶。','口座、通貨、分類が一致。同じお店か確認してください。','Même compte, devise et catégorie. Vérifiez qu’il s’agit du même commerce.','Misma cuenta, moneda y categoría. Comprueba que sea el mismo comercio.'],
  previous_correction:['Based on a past correction. Check what you bought this time.','根据以前的更正建议。请核实本次购买内容。','依過往更正建議。請核實本次購買內容。','以前の修正に基づきます。今回の購入内容をご確認ください。','Selon une correction passée. Vérifiez cet achat.','Basado en una corrección anterior. Comprueba esta compra.'],
  same_payment_details:['Same account, date, name and amount. Link only if you paid once.','账户、日期、名称和金额相同。仅在付款一次时关联。','帳戶、日期、名稱和金額相同。僅在付款一次時關聯。','口座、日付、名前、金額が一致。支払いが1回の場合だけ紐づけてください。','Même compte, date, nom et montant. Associez uniquement en cas de paiement unique.','Misma cuenta, fecha, nombre e importe. Vincula solo si pagaste una vez.'],
  selected:['Only these payments','仅限这些付款','僅限這些付款','この支払いのみ','Ces paiements seulement','Solo estos pagos'],
  future:['Save for future matches too','也用于未来的匹配','也用於未來的相符項目','今後の一致にも適用','Appliquer aussi aux futurs paiements','Aplicar también a pagos futuros'],
  rule:['All matching names in this ledger, now and in future reports. Payments stay separate.','本账本当前和未来报表的所有同名商户。付款仍独立。','本帳本目前和未來報表的所有同名商戶。付款仍獨立。','この台帳の現在と今後のレポートで同名の全件に適用。支払いは別々です。','Tous les noms identiques de ce registre, dans les rapports actuels et futurs. Les paiements restent distincts.','Todos los nombres iguales en informes actuales y futuros de este libro. Los pagos siguen separados.'],
  link:['Count once','仅计一次','僅計一次','1回だけ計上','Compter une fois','Contar una vez'],
  keep_separate:['Keep separate','保持独立','維持獨立','別々に保持','Garder séparément','Mantener separados'],
  reject:['Reject suggestion','拒绝建议','拒絕建議','提案を却下','Refuser la suggestion','Rechazar sugerencia'],
  rejected:['Hide this suggestion. No payments change.','隐藏此建议，不更改付款。','隱藏此建議，不變更付款。','この提案を非表示にします。支払いは変わりません。','Masquer cette suggestion sans modifier les paiements.','Ocultar esta sugerencia sin cambiar pagos.'],
  undo:['Preview undo','预览撤销','預覽復原','取り消しを確認','Vérifier l’annulation','Revisar reversión'],
  undone:['Decision undone.','已撤销决定。','已復原決定。','取り消しました。','Décision annulée.','Decisión revertida.'],
  restore:['Restore the original records.','恢复原始记录。','還原原始記錄。','元の記録に戻します。','Rétablir les opérations d’origine.','Restaurar los registros originales.'],
  restoreSuggestion:['Allow this suggestion again.','重新允许此建议。','重新允許此建議。','この提案を再び許可します。','Autoriser à nouveau cette suggestion.','Permitir esta sugerencia de nuevo.'],
  removeRule:['Remove this rule from current and future reports.','移除此规则，不再用于当前和未来报表。','移除此規則，不再用於目前和未來報表。','現在と今後のレポートからこのルールを削除します。','Retirer cette règle des rapports actuels et futurs.','Quitar esta regla de informes actuales y futuros.'],
  unchanged:['Spending unchanged.','支出不变。','支出不變。','支出は変わりません。','Dépenses inchangées.','El gasto no cambia.'],
  impact:['Change in spending','支出变化','支出變化','支出の変化','Variation des dépenses','Cambio en el gasto'],
  budget:['Budget','预算','預算','予算','Budget','Presupuesto'],
  noBudget:['No budget configured.','未设置预算。','未設定預算。','予算未設定。','Aucun budget défini.','Sin presupuesto.'],
  unavailable:['Budget conversion unavailable.','预算换算不可用。','預算換算無法使用。','予算の換算は利用できません。','Conversion du budget indisponible.','Conversión del presupuesto no disponible.'],
  preview:['Preview change','预览更改','預覽變更','変更を確認','Vérifier la modification','Revisar cambio'],
  spelling:['Use name','使用名称','使用名稱','表示名','Nom à utiliser','Usar nombre'],
  checking:['Checking…','正在核对…','正在核對…','確認中…','Vérification…','Comprobando…'],
  failed:['Could not verify this review.','无法核实此审核。','無法核實此審核。','確認できませんでした。','Vérification impossible.','No se pudo verificar.'],
  refresh:['Saved. Refresh the ledger for updated totals.','已保存。请刷新账本查看最新总额。','已儲存。請重新整理帳本查看最新總額。','保存しました。台帳を更新してください。','Enregistré. Actualisez pour voir les totaux.','Guardado. Actualiza el libro para ver totales.'],
  more:['Show more','显示更多','顯示更多','さらに表示','Afficher plus','Ver más'],
  records:['Records','记录','記錄','記録','Opérations','Registros'],
  back:['Back','返回','返回','戻る','Retour','Atrás'],
  close:['Close','关闭','關閉','閉じる','Fermer','Cerrar'],
} as const;
type Key=keyof typeof copy|'reload'|'conflict'|'saved'|'unknown'|'confirm'|'empty';
function local(locale:Locale,key:Key){
  if(Object.hasOwn(copy,key))return copy[key as keyof typeof copy][localeTags.indexOf(locale)];
  return reviewCopy(locale,key as Parameters<typeof reviewCopy>[1]);
}

function description(proposal:HousekeepingProposal,reverse=false){
  if(proposal.kind==='alias')return reverse?proposal.canonical+' → '+proposal.alias:proposal.alias+' → '+proposal.canonical;
  if(proposal.kind==='category')return proposal.rows[0].merchant+' → '+proposal.category;
  return proposal.rows[0].merchant;
}

const consequences={future:'rule',keep_separate:'rejected',selected:'selected',link:'link'} as const;
function consequence(choice:ReviewChoice['decision'],past?:ReviewHistory):Key{
  if(choice!=='undo')return consequences[choice];
  const original=past?.disclosure.choice.decision;
  if(original==='future')return 'removeRule';
  return original==='keep_separate'?'restoreSuggestion':'restore';
}

function sourceName(locale:Locale,source:string){
  if(source==='manual')return translate(locale,'Manual');
  if(source==='statement')return translate(locale,'Statement');
  return source==='plaid'?'Plaid':'Lunch Flow';
}

function budgetScope(locale:Locale,{budget,proposal}:ReviewDisclosure){
  if(!budget.currency)return local(locale,'noBudget');
  const mode=budget.mode==='envelope'?'Envelope':'Tracking';
  const months=[...new Set(proposal.rows.map(row=>row.date.slice(0,7)))].sort();
  return [local(locale,'budget'),budget.mode&&translate(locale,mode),budget.currency,months.join(', ')].filter(Boolean).join(' · ');
}

function groupedAmount(locale:Locale,{proposal,choice}:ReviewDisclosure){
  if(proposal.kind!=='alias' || !['selected','future'].includes(choice.decision))return '';
  try{
    const total=budgetSum(proposal.rows.map(row=>row.amountMinor));
    return proposal.canonical+' · '+formatOriginalAmount(total,proposal.rows[0].currency,locale);
  }catch{return local(locale,'unavailable');}
}

function spendingChange(locale:Locale,{proposal,budget,choice}:ReviewDisclosure,past?:ReviewHistory){
  const link=choice.decision==='link'||(choice.decision==='undo'&&past?.disclosure.choice.decision==='link');
  if(!link)return local(locale,'unchanged');
  const row=proposal.rows[0];
  const delta=choice.decision==='undo'?Math.abs(row.amountMinor):-Math.abs(row.amountMinor);
  return local(locale,'impact')+' '+formatOriginalAmount(budget.spendingDeltaMinor??delta,row.currency,locale);
}

function categoryMove(locale:Locale,{proposal,budget}:ReviewDisclosure){
  const {fromCategory,toCategory}=budget;
  if(!fromCategory||!toCategory)return '';
  const row=proposal.rows[0];
  return [fromCategory+' → '+toCategory,formatOriginalAmount(row.amountMinor,row.currency,locale)].join(' · ');
}

function effects(locale:Locale,review:ReviewDisclosure,past?:ReviewHistory){
  const {budget,choice,reportingTimezone}=review;
  return [local(locale,consequence(choice.decision,past)),groupedAmount(locale,review),categoryMove(locale,review),spendingChange(locale,review,past),
    budgetScope(locale,review),budget.currency&&!budget.currencyCovered?local(locale,'unavailable'):'',reportingTimezone].filter(Boolean);
}

function housekeepingCopy(locale:Locale){
  const t=(key:Key)=>local(locale,key);
  const money=(value:number,currency:string)=>formatOriginalAmount(value,currency,locale);
  const title=(proposal:HousekeepingProposal,reverse=false)=>t(proposal.kind)+' · '+description(proposal,reverse);
  function entry(row:ReviewHistory){
    const {choice,proposal}=row.disclosure;
    const date=new Date(row.appliedAt*1000).toLocaleDateString(locale,{timeZone:row.disclosure.reportingTimezone});
    return [date,title(proposal),t(choice.decision),row.undoneAt!==null?t('undone'):''].filter(Boolean).join(' · ');
  }
  return {t,money,title,entry,locale};
}

type Option={label:string;run():unknown;primary?:boolean;disabled?:boolean;checked?:boolean;key?:string};

function browse(session:HousekeepingSession,copy:ReturnType<typeof housekeepingCopy>):Option[]{
  if(session.page==='list')return session.proposals.map(item=>({
    key:item.id,label:copy.title(item),run:()=>session.select(item),
  }));
  const records:Option[]=session.history.map(item=>({
    key:item.operationId,label:copy.entry(item),run:()=>session.select(item.disclosure.proposal,item),
  }));
  if(session.more)records.push({label:copy.t('more'),run:()=>session.load('history',true)});
  return records;
}

function decision(session:HousekeepingSession,proposal:HousekeepingProposal,t:ReturnType<typeof housekeepingCopy>['t']):Option[]{
  if(session.past)return session.past.undoneAt!==null?[]:[{label:t('undo'),primary:true,run:()=>session.inspect()}];
  const proposalId=proposal.id;
  const options:Option[]=[{label:t('preview'),primary:true,disabled:!session.choice,run:()=>session.inspect()}];
  if(proposal.kind==='alias' && !session.reversed && !session.excluded.size){
    options.push({label:t('future'),run:()=>session.inspect({decision:'future',proposalId})});
  }
  options.push({label:t(proposal.kind==='category'?'reject':'keep_separate'),run:()=>session.inspect({decision:'keep_separate',proposalId})});
  return options;
}

type Copy=ReturnType<typeof housekeepingCopy>;

function spellingOptions(session:HousekeepingSession,proposal:HousekeepingProposal,copy:Copy){
  if(proposal.kind!=='alias')return [];
  return [proposal.canonical,proposal.alias].map((name,i)=>({
    label:copy.t('spelling')+' · '+name,checked:session.reversed===(i===1),run:()=>{if(session.reversed!==(i===1))session.reverse();},
  }));
}

function detailRows(session:HousekeepingSession,proposal:HousekeepingProposal,copy:Copy){
  const editable=session.preview?[]:session.editable;
  const spelling=editable.length?spellingOptions(session,proposal,copy):[];
  const rows=proposal.rows.map(row=>({
    id:row.id,name:row.originalMerchant,category:row.category,amount:copy.money(row.amountMinor,row.currency),
    detail:[row.date,sourceName(copy.locale,row.source),row.accountId,row.category].join(' · '),
    checked:editable.includes(row.id)?!session.excluded.has(row.id):undefined,
    toggle:()=>session.toggle(row.id),
  }));
  return {rows,spelling,reason:copy.t(proposal.reason),count:copy.t('records')+' · '+rows.length};
}

function detailView(session:HousekeepingSession,proposal:HousekeepingProposal,copy:Copy,refresh:()=>Promise<unknown>){
  const {preview,past}=session;
  const options:Option[]=preview?[{label:copy.t('confirm'),primary:true,run:()=>session.apply(refresh)}]:decision(session,proposal,copy.t);
  options.push({label:copy.t('back'),run:()=>session.select()});
  const disclosure=preview?.disclosure??past?.disclosure;
  const impact=disclosure?effects(copy.locale,disclosure,past):[];
  const detail={...detailRows(session,proposal,copy),impact};
  return {label:copy.title(proposal,session.reversed&&!preview),notice:past?copy.entry(past):'',detail,options};
}

function browseView(session:HousekeepingSession,copy:Copy){
  const options=browse(session,copy);
  const empty=session.page==='history'?'emptyHistory':'empty';
  return {options,notice:options.length?'':copy.t(empty)};
}

export function reviewPanel(session:HousekeepingSession,locale:Locale,refresh:()=>Promise<unknown>){
  const copy=housekeepingCopy(locale);
  const {t}=copy;
  const {selected,preview,page,busy,message}=session;
  const launch=(['list','history'] as const).map(key=>({label:t(key),run:()=>session.load(key)}));
  const base={t,detail:undefined,launch,label:t(page??'list'),status:message?t(message):'',notice:''};
  if(!page)return {...base,options:[]};
  if(busy)return {...base,notice:t('checking'),options:[]};
  if(message)return {...base,options:[{label:t('reload'),run:()=>session.load(message==='unknown'?'history':page)}] as Option[]};
  if(!selected)return {...base,...browseView(session,copy)};
  return {...base,...detailView(session,preview?.disclosure.proposal??selected,copy,refresh)};
}
