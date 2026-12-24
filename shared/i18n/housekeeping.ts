import {localeTags,type Locale} from './locales';
import {translate} from './index';
import {budgetSum} from '../../src/domain/budget-tracking';
import {reviewCopy} from './pulse-review';
import {formatOriginalAmount} from '../../src/domain/format';
import type {HousekeepingProposal,ReviewChoice,ReviewDisclosure,ReviewHistory} from '../housekeeping';
import type {HousekeepingSession,Message} from '../housekeeping-session';
import {MANY_LIMIT} from '../housekeeping-session';

const copy={
  list:['Find suggestions','查看建议','查看建議','提案を確認','Voir les suggestions','Ver sugerencias'],
  history:['Decision history','决定记录','決定記錄','判断の履歴','Historique des décisions','Historial de decisiones'],
  emptyHistory:['No decisions yet.','尚无记录。','尚無記錄。','履歴はありません。','Aucune décision.','Aún no hay decisiones.'],
  alias:['Group names','合并商户名称','合併商戶名稱','名寄せ','Regrouper les noms','Agrupar nombres'],
  category:['Correct category','更正类别','更正類別','分類を修正','Corriger la catégorie','Corregir categoría'],
  duplicate:['Possible duplicate','可能重复','可能重複','重複の可能性','Doublon possible','Posible duplicado'],
  same_account_currency_category:['Same account, currency and category. Check that both names belong to one business.','账户、币种和类别相同。请确认是同一商户。','帳戶、幣別和類別相同。請確認是同一商戶。','口座、通貨、分類が一致。同じお店か確認してください。','Même compte, devise et catégorie. Vérifiez qu’il s’agit du même commerce.','Misma cuenta, moneda y categoría. Comprueba que sea el mismo comercio.'],
  previous_correction:['Based on a past correction. Check what you bought this time.','根据以前的更正建议。请核实本次购买内容。','依過往更正建議。請核實本次購買內容。','以前の修正に基づきます。今回の購入内容をご確認ください。','Selon une correction passée. Vérifiez cet achat.','Basado en una corrección anterior. Comprueba esta compra.'],
  shared_category:['Same shop and amount as payments in another category.','与另一类别中的付款商户和金额相同。','與另一類別中的付款商戶和金額相同。','別の分類の支払いと、お店も金額も同じです。','Même commerce et même montant que des paiements d’une autre catégorie.','Mismo comercio e importe que pagos de otra categoría.'],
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
  select:['Select','选择','選擇','選択','Sélectionner','Seleccionar'],
  selectTogether:['Select suggestions to apply together','选择要一起应用的建议','選擇要一起套用的建議','一緒に適用する提案を選択','Sélectionner les suggestions à appliquer ensemble','Seleccionar sugerencias para aplicar juntas'],
  selectAll:['Select all','全选','全選','すべて選択','Tout sélectionner','Seleccionar todo'],
  cancel:['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  remove:['Remove','移除','移除','削除','Supprimer','Eliminar'],
  reviewChanges:['Review changes','核对更改','核對變更','変更を確認','Vérifier les modifications','Revisar cambios'],
  applyChanges:['Apply changes','应用更改','套用變更','変更を適用','Appliquer les modifications','Aplicar cambios'],
  paymentsOne:['{count} payment','{count} 笔付款','{count} 筆付款','支払い {count} 件','{count} paiement','{count} pago'],
  paymentsOther:['{count} payments','{count} 笔付款','{count} 筆付款','支払い {count} 件','{count} paiements','{count} pagos'],
  alreadySelected:['Already selected','已包含一笔相同的付款','已包含一筆相同的付款','同じ支払いが選択中です','Paiement déjà sélectionné','Pago ya seleccionado'],
  atMostTwenty:['You can change at most 20 at once.','一次最多可更改 20 项。','一次最多可變更 20 項。','一度に最大20件まで変更できます。','Vous pouvez modifier au maximum 20 éléments à la fois.','Puedes cambiar como máximo 20 a la vez.'],
  savedOneChange:['1 change saved.','已保存 1 项更改。','已儲存 1 項變更。','1 件の変更を保存しました。','1 modification enregistrée.','1 cambio guardado.'],
  savedOtherChanges:['{count} changes saved.','已保存 {count} 项更改。','已儲存 {count} 項變更。','{count} 件の変更を保存しました。','{count} modifications enregistrées.','{count} cambios guardados.'],
  undoneMany:['Changes undone.','已撤销更改。','已復原變更。','変更を取り消しました。','Modifications annulées.','Cambios deshechos.'],
  undoAll:['Undo','撤销','復原','元に戻す','Annuler','Deshacer'],
  selectedCount:['{count} selected','已选 {count} 项','已選 {count} 項','{count} 件選択中','{count} sélectionné(s)','{count} seleccionado(s)'],
  reviewOneChange:['Review 1 change','核对 1 项更改','核對 1 項變更','変更 1 件を確認','Vérifier 1 modification','Revisar 1 cambio'],
  reviewOtherChanges:['Review {count} changes','核对 {count} 项更改','核對 {count} 項變更','変更 {count} 件を確認','Vérifier {count} modifications','Revisar {count} cambios'],
  applyOneChange:['Apply 1 change','应用 1 项更改','套用 1 項變更','変更 1 件を適用','Appliquer 1 modification','Aplicar 1 cambio'],
  applyOtherChanges:['Apply {count} changes','应用 {count} 项更改','套用 {count} 項變更','変更 {count} 件を適用','Appliquer {count} modifications','Aplicar {count} cambios'],
} as const;
type Key=keyof typeof copy|'reload'|'conflict'|'saved'|'unknown'|'confirm'|'empty';
export function local(locale:Locale,key:Key|Message){
  if(key==='savedMany')return copy.savedOtherChanges[localeTags.indexOf(locale)];
  if(key==='undoneMany')return copy.undoneMany[localeTags.indexOf(locale)];
  if(Object.hasOwn(copy,key))return copy[key as keyof typeof copy][localeTags.indexOf(locale)];
  return reviewCopy(locale,key as Parameters<typeof reviewCopy>[1]);
}

type AliasProposal=Extract<HousekeepingProposal,{kind:'alias'}>;
function aliasDescription(proposal:AliasProposal,reverse:boolean){
  return reverse?proposal.canonical+' → '+proposal.alias:proposal.alias+' → '+proposal.canonical;
}
function description(proposal:HousekeepingProposal,reverse=false){
  if(proposal.kind==='alias')return aliasDescription(proposal,reverse);
  if(proposal.kind==='category')return proposal.rows[0].merchant+' → '+proposal.category;
  return proposal.rows[0].merchant;
}

const consequences={future:'rule',keep_separate:'rejected',selected:'selected',link:'link'} as const;
function undoConsequence(past?:ReviewHistory):Key{
  const original=past?.disclosure.choice.decision;
  if(original==='future')return 'removeRule';
  if(original==='keep_separate')return 'restoreSuggestion';
  return 'restore';
}
function consequence(choice:ReviewChoice['decision'],past?:ReviewHistory):Key{
  if(choice!=='undo')return consequences[choice];
  return undoConsequence(past);
}

const sourceLabels={manual:'Manual',statement:'Statement'} as const;
function sourceName(locale:Locale,source:string){
  if(Object.hasOwn(sourceLabels,source))return translate(locale,sourceLabels[source as keyof typeof sourceLabels]);
  return source==='plaid'?'Plaid':'Lunch Flow';
}

function budgetScope(locale:Locale,{budget,proposal}:ReviewDisclosure){
  if(!budget.currency)return local(locale,'noBudget');
  const mode=budget.mode==='envelope'?'Envelope':'Tracking';
  const months=[...new Set(proposal.rows.map(row=>row.date.slice(0,7)))].sort();
  return [local(locale,'budget'),budget.mode&&translate(locale,mode),budget.currency,months.join(', ')].filter(Boolean).join(' · ');
}

function groupedChoiceAllowed(decision:string){ return decision==='selected'||decision==='future'; }
function groupedAmount(locale:Locale,{proposal,choice}:ReviewDisclosure){
  if(proposal.kind!=='alias')return '';
  if(!groupedChoiceAllowed(choice.decision))return '';
  try{
    const total=budgetSum(proposal.rows.map(row=>row.amountMinor));
    return proposal.canonical+' · '+formatOriginalAmount(total,proposal.rows[0].currency,locale);
  }catch{return local(locale,'unavailable');}
}
function isLinkChoice(choice:ReviewChoice,past?:ReviewHistory){
  if(choice.decision==='link')return true;
  if(choice.decision!=='undo')return false;
  return past?.disclosure.choice.decision==='link';
}
function linkDelta(amountMinor:number,decision:string){
  const absolute=Math.abs(amountMinor);
  return decision==='undo'?absolute:-absolute;
}
function spendingChange(locale:Locale,{proposal,budget,choice}:ReviewDisclosure,past?:ReviewHistory){
  if(!isLinkChoice(choice,past))return local(locale,'unchanged');
  const row=proposal.rows[0];
  const delta=linkDelta(row.amountMinor,choice.decision);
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

type CountedTextArgs={copy:{t:(key:Key)=>string};locale:Locale;keyOne:Key;keyOther:Key;count:number};
function countedText(args:CountedTextArgs){
  const {copy,locale,keyOne,keyOther,count}=args;
  const form=count===1?copy.t(keyOne):copy.t(keyOther);
  return form.replace('{count}',String(new Intl.NumberFormat(locale).format(count)));
}
function counted(copy:Copy,keyOne:Key,keyOther:Key,count:number){
  return countedText({copy,locale:copy.locale,keyOne,keyOther,count});
}
function historyEntry(locale:Locale,row:ReviewHistory,title:(proposal:HousekeepingProposal,reverse?:boolean)=>string){
  const {choice,proposal}=row.disclosure;
  const date=new Date(row.appliedAt*1000).toLocaleDateString(locale,{timeZone:row.disclosure.reportingTimezone});
  const undone=row.undoneAt!==null?'undone':'';
  return [date,title(proposal),local(locale,choice.decision),undone?local(locale,'undone'):''].filter(Boolean).join(' · ');
}
function housekeepingCopy(locale:Locale){
  const t=(key:Key)=>local(locale,key);
  const money=(value:number,currency:string)=>formatOriginalAmount(value,currency,locale);
  const title=(proposal:HousekeepingProposal,reverse=false)=>t(proposal.kind)+' · '+description(proposal,reverse);
  const entry=(row:ReviewHistory)=>historyEntry(locale,row,title);
  return {t,money,title,entry,locale};
}

type Option={label:string;run():unknown;primary?:boolean;disabled?:boolean;checked?:boolean;key?:string};

type BrowseRow=Option&{meta?:string;metaValue?:string;checked?:boolean;note?:string;proposalId?:string;operationId?:string;longPress?:()=>void};

function proposalMeta(session:HousekeepingSession,copy:Copy,proposal:HousekeepingProposal){
  const first=proposal.rows[0];
  const amount=copy.money(first.amountMinor,first.currency);
  if(proposal.rows.length>1){
    const text=counted(copy,'paymentsOne','paymentsOther',proposal.rows.length);
    return [first.date,text,amount].join(' · ');
  }
  return [first.date,amount].join(' · ');
}

function browseRun(session:HousekeepingSession,item:HousekeepingProposal){
  return ()=>{ if(session.selecting)session.toggleProposal(item); else session.select(item); };
}
function listBrowseRows(session:HousekeepingSession,copy:ReturnType<typeof housekeepingCopy>):BrowseRow[]{
  return session.proposals.map(item=>{
    const blocked=session.isBlocked(item);
    return {
      key:item.id,label:copy.title(item),meta:proposalMeta(session,copy,item),
      checked:session.selecting?session.chosen.has(item.id):undefined,
      note:session.selecting&&blocked?copy.t('alreadySelected'):'',
      proposalId:item.id,
      run:browseRun(session,item),
      longPress:()=>session.startSelecting(item),
    };
  });
}
function historyEntryRun(session:HousekeepingSession,item:ReviewHistory){
  return ()=>{ if(session.selecting)session.toggleHistory(item); else session.select(item.disclosure.proposal,item); };
}
function historyRowMeta(session:HousekeepingSession,copy:Copy,item:ReviewHistory,undoable:boolean){
  const meta=proposalMeta(session,copy,item.disclosure.proposal);
  return {meta:undoable?meta:undefined,metaValue:undoable&&item.undoneAt===null?meta:undefined};
}
function historyRowChecked(session:HousekeepingSession,item:ReviewHistory){
  return session.selecting&&item.undoneAt===null?session.undoChosen.has(item.operationId):undefined;
}
function historyRow(session:HousekeepingSession,copy:ReturnType<typeof housekeepingCopy>,item:ReviewHistory,undoable:boolean):BrowseRow{
  return {
    key:item.operationId,label:copy.entry(item),
    ...historyRowMeta(session,copy,item,undoable),
    checked:historyRowChecked(session,item),
    note:session.selecting&&session.isHistoryBlocked(item)?copy.t('alreadySelected'):'',
    operationId:item.operationId,
    run:historyEntryRun(session,item),
    longPress:item.undoneAt===null?()=>session.startUndoSelecting(item):undefined,
  };
}
function historyRows(session:HousekeepingSession,copy:ReturnType<typeof housekeepingCopy>):BrowseRow[]{
  const undoable=session.undoableHistory.length>=2;
  const records:BrowseRow[]=session.history.map(item=>historyRow(session,copy,item,undoable));
  if(session.more)records.push({label:copy.t('more'),meta:undefined,run:()=>session.load('history',true)});
  return records;
}
function browse(session:HousekeepingSession,copy:ReturnType<typeof housekeepingCopy>):BrowseRow[]{
  if(session.page==='list')return listBrowseRows(session,copy);
  return historyRows(session,copy);
}

function selectingBar(session:HousekeepingSession,copy:Copy):Option[]{
  const count=session.chosen.size;
  const countText=counted(copy,'selectedCount','selectedCount',count);
  return [
    {label:copy.t('selectAll'),run:()=>session.selectAll()},
    {label:countText,disabled:true,run:()=>{}},
    {label:copy.t('cancel'),run:()=>session.cancelSelecting()},
  ];
}
function selectingUndoBar(session:HousekeepingSession,copy:Copy):Option[]{
  const count=session.undoChosen.size;
  const countText=counted(copy,'selectedCount','selectedCount',count);
  return [
    {label:copy.t('selectAll'),run:()=>session.selectAllHistory()},
    {label:countText,disabled:true,run:()=>{}},
    {label:copy.t('cancel'),run:()=>session.cancelSelecting()},
  ];
}
function selectingBarFor(session:HousekeepingSession,copy:Copy):Option[]{
  return session.page==='history'?selectingUndoBar(session,copy):selectingBar(session,copy);
}
function selectEntry(session:HousekeepingSession,copy:Copy):Option[]{
  const run=session.page==='history'?()=>session.startUndoSelecting():()=>session.startSelecting();
  return [{label:copy.t('select'),run}];
}
function selectionCount(session:HousekeepingSession){
  return session.page==='history'?session.undoableHistory.length:session.proposals.length;
}
function selectionBar(session:HousekeepingSession,copy:Copy):Option[]{
  if(!selectionCount(session))return [];
  if(!session.selecting){
    if(selectionCount(session)<2)return [];
    return selectEntry(session,copy);
  }
  return selectingBarFor(session,copy);
}
function changeShop(proposal:HousekeepingProposal){
  return proposal.kind==='alias'?description(proposal):proposal.rows[0].merchant;
}
function changeWhat(locale:Locale,proposal:HousekeepingProposal){
  if(proposal.kind==='alias')return proposal.alias+' → '+proposal.canonical;
  if(proposal.kind==='category')return proposal.rows[0].category+' → '+proposal.category;
  return local(locale,'link');
}
function changeWhen(copy:Copy,proposal:HousekeepingProposal){
  const first=proposal.rows[0];
  if(proposal.rows.length<=1)return first.date;
  const text=counted(copy,'paymentsOne','paymentsOther',proposal.rows.length);
  return first.date+' · '+text;
}
function changeLine(locale:Locale,copy:Copy,disclosure:ReviewDisclosure,operationId?:string){
  const {proposal}=disclosure;
  const shop=changeShop(proposal);
  const first=proposal.rows[0];
  const amount=copy.money(first.amountMinor,first.currency);
  const what=changeWhat(locale,proposal);
  const when=changeWhen(copy,proposal);
  return {proposalId:proposal.id,operationId,shop,detail:[when,amount,what].join(' · '),what};
}

function fallbackDisclosures(session:HousekeepingSession):ReviewDisclosure[]{
  if(session.page==='history')return session.undoableChosen.map(entry=>entry.disclosure);
  return session.chosenProposals.map(proposal=>({proposal,choice:({decision:proposal.kind==='duplicate'?'link':'selected',proposalId:proposal.id} as ReviewChoice)} as ReviewDisclosure));
}
function reviewDisclosures(session:HousekeepingSession):ReviewDisclosure[]{
  const {preview}=session;
  if(preview?.disclosures?.length)return preview.disclosures;
  return fallbackDisclosures(session);
}
type ReviewOptionsArgs={session:HousekeepingSession;copy:Copy;refresh:()=>Promise<unknown>;count:number;reviewLabel:string;applyLabel:string};
function reviewOptions(args:ReviewOptionsArgs):Option[]{
  const {session,copy,refresh,count,reviewLabel,applyLabel}=args;
  const options:Option[]=[];
  if(!session.preview){
    // Previewing the set binds the proof; the page itself is the review. Apply is next.
    const inspect=session.page==='history'?()=>session.inspectUndoHistory():()=>session.inspectMany();
    options.push({label:reviewLabel,primary:true,disabled:count<2,run:inspect});
  }else{
    options.push({label:applyLabel,primary:true,run:()=>session.apply(refresh)});
  }
  options.push({label:copy.t('back'),run:()=>session.backFromReview()});
  return options;
}
function reviewManyView(session:HousekeepingSession,copy:Copy,refresh:()=>Promise<unknown>){
  const disclosures=reviewDisclosures(session);
  const lines=session.page==='history'
    ?session.undoableChosen.map(entry=>changeLine(copy.locale,copy,entry.disclosure,entry.operationId))
    :disclosures.map(item=>changeLine(copy.locale,copy,item));
  const count=lines.length;
  const reviewLabel=counted(copy,'reviewOneChange','reviewOtherChanges',count);
  const applyLabel=counted(copy,'applyOneChange','applyOtherChanges',count);
  const options=reviewOptions({session,copy,refresh,count,reviewLabel,applyLabel});
  const removeLine=(line:ReturnType<typeof changeLine>)=>session.page==='history'&&line.operationId?()=>session.removeUndoChosen(line.operationId!):()=>session.removeChosen(line.proposalId);
  const withRemove=lines.map(line=>({...line,remove:removeLine(line)}));
  return {label:reviewLabel,notice:'',detail:undefined,options,lines:withRemove,title:reviewLabel};
}
function savedManyOptions(session:HousekeepingSession,copy:Copy,refresh:()=>Promise<unknown>,count:number):Option[]{
  if(session.previewChoice?.decision==='undo_many'){
    return [{label:copy.t('confirm'),primary:true,run:()=>session.apply(refresh)}];
  }
  if(count<2)return [];
  return [{label:copy.t('undoAll'),run:()=>session.inspectUndoMany()}];
}
function savedManyBar(session:HousekeepingSession,copy:Copy,refresh:()=>Promise<unknown>){
  const count=session.savedManyIds.length;
  const text=counted(copy,'savedOneChange','savedOtherChanges',count);
  // Undo of all goes through its own preview, then apply; the primary action is that confirm.
  const options=savedManyOptions(session,copy,refresh,count);
  return {text,options};
}

function pastDecision(session:HousekeepingSession,t:Copy['t']):Option[]{
  const past=session.past;
  if(!past)return [];
  if(past.undoneAt!==null)return [];
  return [{label:t('undo'),primary:true,run:()=>session.inspect()}];
}
function futureOptionAllowed(session:HousekeepingSession,proposal:HousekeepingProposal){
  if(proposal.kind!=='alias')return false;
  if(session.reversed)return false;
  return !session.excluded.size;
}
function freshDecision(session:HousekeepingSession,proposal:HousekeepingProposal,t:Copy['t']):Option[]{
  const proposalId=proposal.id;
  const options:Option[]=[{label:t('preview'),primary:true,disabled:!session.choice,run:()=>session.inspect()}];
  if(futureOptionAllowed(session,proposal)){
    options.push({label:t('future'),run:()=>session.inspect({decision:'future',proposalId})});
  }
  options.push({label:t(proposal.kind==='category'?'reject':'keep_separate'),run:()=>session.inspect({decision:'keep_separate',proposalId})});
  return options;
}
function decision(session:HousekeepingSession,proposal:HousekeepingProposal,t:Copy['t']):Option[]{
  if(session.past)return pastDecision(session,t);
  return freshDecision(session,proposal,t);
}

type Copy=ReturnType<typeof housekeepingCopy>;

function spellingOptions(session:HousekeepingSession,proposal:HousekeepingProposal,copy:Copy){
  if(proposal.kind!=='alias')return [];
  return [proposal.canonical,proposal.alias].map((name,i)=>({
    label:copy.t('spelling')+' · '+name,checked:session.reversed===(i===1),run:()=>{if(session.reversed!==(i===1))session.reverse();},
  }));
}

// Older apps know only the first reason, so the saved record keeps that one.
function reasonKey({kind,reason,rows}:HousekeepingProposal):Key{
  if(kind!=='category')return reason;
  if(rows[0].category==='Uncategorized')return reason;
  return 'shared_category';
}
function editableRows(session:HousekeepingSession){
  return session.preview?[]:session.editable;
}
function detailRow(session:HousekeepingSession,copy:Copy,row:HousekeepingProposal['rows'][number],editable:string[]){
  return {
    id:row.id,name:row.originalMerchant,category:row.category,amount:copy.money(row.amountMinor,row.currency),
    detail:[row.date,sourceName(copy.locale,row.source),row.accountId,row.category].join(' · '),
    checked:editable.includes(row.id)?!session.excluded.has(row.id):undefined,
    toggle:()=>session.toggle(row.id),
  };
}
function detailRows(session:HousekeepingSession,proposal:HousekeepingProposal,copy:Copy){
  const editable=editableRows(session);
  const spelling=editable.length?spellingOptions(session,proposal,copy):[];
  const rows=proposal.rows.map(row=>detailRow(session,copy,row,editable));
  return {rows,spelling,reason:copy.t(reasonKey(proposal)),count:copy.t('records')+' · '+rows.length};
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

function browseLimitNote(session:HousekeepingSession,copy:Copy){
  if(!session.selecting)return '';
  const count=session.page==='history'?session.undoChosen.size:session.chosen.size;
  if(count<MANY_LIMIT)return '';
  return copy.t('atMostTwenty');
}
function browseView(session:HousekeepingSession,copy:Copy){
  const options=browse(session,copy);
  const empty=session.page==='history'?'emptyHistory':'empty';
  const bar=selectionBar(session,copy);
  const notice=options.length?'':copy.t(empty);
  const limitNote=browseLimitNote(session,copy);
  return {options,notice:limitNote||notice,bar};
}
function messageCount(count:number,fallback:number){ return count||fallback; }
function messageText(locale:Locale,t:Copy['t'],message:Message|undefined,count=0){
  if(!message)return '';
  if(message==='savedMany'){
    return countedText({copy:{t},locale,keyOne:'savedOneChange',keyOther:'savedOtherChanges',count:messageCount(count,1)});
  }
  if(message==='undoneMany')return t('undoneMany');
  return t(message as Key);
}

type PanelBase={
  t:Copy['t'];detail:undefined;launch:{label:string;run():unknown}[];label:string;status:string;notice:string;
  bar:Option[];lines:Array<ReturnType<typeof changeLine>&{remove?:()=>void}>;saved?:ReturnType<typeof savedManyBar>;
};

function reviewBar(session:HousekeepingSession,copy:Copy,locale:Locale,bar:Option[]){
  const options=[...bar];
  const history=session.page==='history';
  const count=history?session.undoChosen.size:session.chosen.size;
  if(session.selecting&&count>=2){
    const n=new Intl.NumberFormat(locale).format(count);
    options.push({label:copy.t('reviewOtherChanges').replace('{count}',n),primary:true,run:()=>history?session.openUndoReview():session.openReview()});
  }
  return options;
}

function closedPanel(session:HousekeepingSession,copy:Copy,refresh:()=>Promise<unknown>,base:PanelBase):PanelBase&{options:Option[]}{
  const {message}=session;
  if(message==='savedMany'&&session.savedManyIds.length)return {...base,options:[],saved:savedManyBar(session,copy,refresh)};
  if(message==='undoneMany')return {...base,options:[{label:copy.t('reload'),run:()=>session.load('list')} as Option]};
  return {...base,options:[]};
}

type PanelArgs={session:HousekeepingSession;copy:Copy;locale:Locale;refresh:()=>Promise<unknown>;base:PanelBase};

function savedPanel({session,copy,refresh,base}:PanelArgs){
  const bar=session.message==='savedMany'&&session.savedManyIds.length?savedManyBar(session,copy,refresh):undefined;
  if(!bar)return undefined;
  return {...base,options:[],saved:bar,notice:session.busy?copy.t('checking'):''};
}

function browsePanel({session,copy,locale,refresh,base}:PanelArgs){
  if(session.reviewing){
    const view=reviewManyView(session,copy,refresh);
    return {...base,...view,options:view.options};
  }
  if(session.selected)return undefined;
  const view=browseView(session,copy);
  return {...base,...view,options:view.options as Option[],bar:reviewBar(session,copy,locale,view.bar)};
}

function openPanel(args:PanelArgs){
  const {session,copy,base}=args;
  const saved=savedPanel(args);
  if(saved)return saved;
  if(session.busy)return {...base,notice:copy.t('checking'),options:[]};
  if(session.message)return {...base,options:[{label:copy.t('reload'),run:()=>session.load(session.message==='unknown'?'history':session.page!)}] as Option[]};
  const browse=browsePanel(args);
  if(browse)return browse;
  return {...base,...detailView(session,session.preview?.disclosure.proposal??session.selected!,copy,args.refresh)};
}

export function reviewPanel(session:HousekeepingSession,locale:Locale,refresh:()=>Promise<unknown>){
  const copy=housekeepingCopy(locale);
  const {t}=copy;
  const {page,message}=session;
  const launch=(['list','history'] as const).map(key=>({label:t(key),run:()=>session.load(key)}));
  const count=session.savedManyIds.length;
  const savedText=message==='savedMany'?messageText(locale,t,'savedMany',count):messageText(locale,t,message,count);
  const base:PanelBase={t,detail:undefined,launch,label:t(page??'list'),status:savedText,notice:'',bar:[],lines:[]};
  if(!page)return closedPanel(session,copy,refresh,base);
  return openPanel({session,copy,locale,refresh,base});
}
