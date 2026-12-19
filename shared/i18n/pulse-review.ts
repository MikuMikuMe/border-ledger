import {localeTags,type Locale} from './locales';

const labels = {
  revision:['Revision','版本','版本','版','Révision','Revisión'],
  urgent:['Needs a decision','待处理','待處理','確認が必要','À vérifier','Necesita una decisión'],
  history:['Alert history','提醒记录','提醒記錄','通知履歴','Historique des alertes','Historial de avisos'],
  optional:['Optional housekeeping','可选整理','選擇性整理','任意の整理','Rangement facultatif','Organización opcional'],
  empty:['No suggestions right now.','暂时没有整理建议。','暫時沒有整理建議。','現在、提案はありません。','Aucune suggestion pour le moment.','Sin sugerencias por ahora.'],
  reload:['Refresh evidence','刷新凭据','重新整理憑據','明細を更新','Actualiser les justificatifs','Actualizar comprobantes'],
  conflict:['This record changed. Refresh and check the details before confirming again.','记录已更改。请刷新并核实详情后再次确认。','記錄已變更。請重新整理並核對詳情後再次確認。','記録が変更されました。更新して内容を確認してください。','Cette opération a changé. Actualisez et vérifiez avant de confirmer.','El registro cambió. Actualiza y revisa los datos antes de confirmar.'],
  unavailable:['Could not verify these alerts. Refresh before deciding.','无法核实提醒。请先刷新。','無法核對提醒。請先重新整理。','通知を確認できません。先に更新してください。','Impossible de vérifier ces alertes. Actualisez avant de décider.','No se pudieron verificar los avisos. Actualiza antes de decidir.'],
  pending:['Outside confirmed spending until reviewed.','核实前不计入已确认支出。','核對前不計入已確認支出。','確認するまで確定支出に含みません。','Hors dépenses confirmées en attendant la vérification.','Se excluye de los gastos confirmados hasta su revisión.'],
  once:['Count the posted payment once. The original alert stays in history.','入账付款只计算一次，原提醒保留在记录中。','入帳付款只計算一次，原提醒保留在記錄中。','確定した支払いを一度だけ計上し、元の通知を履歴に残します。','Le paiement comptabilisé comptera une seule fois. L’alerte restera dans l’historique.','El pago contabilizado se contará una vez. El aviso quedará en el historial.'],
  reverse:['Apply the bank reversal to this pending payment.','将银行撤销金额应用到这笔待确认付款。','將銀行撤銷金額套用至這筆待確認付款。','この未確定の支払いに銀行の取消額を反映します。','Appliquer l’annulation bancaire à ce paiement en attente.','Aplica la anulación bancaria a este pago pendiente.'],
  refund:['Link the refund to this charge. Both originals stay in history.','将退款关联到这笔消费。保留两条原记录。','將退款連結至這筆消費。保留兩筆原記錄。','返金をこの支払いに関連付け、元の両方の記録を残します。','Associez le remboursement au paiement. Les deux originaux sont conservés.','Vincula el reembolso al cargo. Se conservan ambos originales.'],
  kept:['Kept as a separate pending payment.','已保留为独立待确认付款。','已保留為獨立待確認付款。','別の未確定の支払いとして保持しました。','Paiement en attente conservé séparément.','Se conserva como pago pendiente independiente.'],
  linked:['Matched to the posted payment.','已匹配到入账付款。','已配對至入帳付款。','確定した支払いと照合済みです。','Paiement comptabilisé associé.','Vinculado al pago contabilizado.'],
  excluded:['Excluded from spending.','不计入支出。','不計入支出。','支出には含みません。','Exclu des dépenses.','Excluido de los gastos.'],
  provisional:['Pending confirmation','待确认','待確認','確定待ち','En attente de confirmation','Pendiente de confirmación'],
  evidence:['Review evidence','核对凭据','核對憑據','明細を確認','Vérifier les justificatifs','Revisar comprobantes'],
  technical:['Technical details','技术详情','技術詳情','技術情報','Détails techniques','Detalles técnicos'],
  alert:['Bank alert','银行提醒','銀行提醒','銀行通知','Alerte bancaire','Aviso bancario'],
  match:['Compare with the statement','与账单比较','與對帳單比較','明細と比較','Comparer au relevé','Comparar con el extracto'],
  link:['Link candidate','关联候选记录','連結候選記錄','候補を関連付ける','Associer le paiement','Vincular pago'],
  separate:['Keep separate','保留为独立记录','保留為獨立記錄','別々に保持','Garder séparément','Mantener por separado'],
  ignore:['Ignore','忽略','忽略','無視','Ignorer','Ignorar'],
  keepImpact:['Keep this alert as a separate provisional transaction.','将此提醒保留为独立的待确认交易。','將此提醒保留為獨立的待確認交易。','この通知を別の未確定取引として保持します。','Conservez cette alerte comme opération provisoire distincte.','Conserva este aviso como una operación provisional independiente.'],
  ignoreImpact:['Exclude this alert from spending.','此提醒不计入支出。','此提醒不計入支出。','この通知を支出から除きます。','Excluez cette alerte des dépenses.','Excluye este aviso de los gastos.'],
  confirm:['Confirm decision','确认决定','確認決定','決定を確定','Confirmer la décision','Confirmar decisión'],
  more:['Load more alerts','加载更多提醒','載入更多提醒','通知をさらに読み込む','Charger plus d’alertes','Cargar más avisos'],
  captured:['Captured','捕获时间','擷取時間','取得日時','Reçue le','Capturado'],
  source:['Original notification','原始通知','原始通知','元の通知','Notification initiale','Notificación original'],
  record:['Open transaction','查看交易','檢視交易','取引を開く','Ouvrir l’opération','Abrir operación'],
  waiting:['Checking alerts…','正在核对提醒…','正在核對提醒…','通知を確認中…','Vérification des alertes…','Comprobando avisos…'],
  saved:['Decision saved.','决定已保存。','決定已儲存。','決定を保存しました。','Décision enregistrée.','Decisión guardada.'],
  unknown:['Save status unknown. Refresh before continuing.','保存状态未知，请刷新后继续。','儲存狀態未知，請重新整理後繼續。','保存状況が不明です。更新してください。','Enregistrement incertain. Actualisez avant de continuer.','Estado de guardado desconocido. Actualiza antes de continuar.'],
} as const;
export function reviewCopy(locale:Locale,key:keyof typeof labels){
  return labels[key][localeTags.indexOf(locale)];
}

export function alertImpact(alert:{state:string;reasonCodes:string[]}){
  if(alert.state==='needs_review')return 'pending';
  if(alert.state==='superseded')return 'linked';
  if(alert.state==='provisional')return alert.reasonCodes.includes('kept_separate')?'kept':'provisional';
  return alert.state==='non_spending'||alert.state==='voided'?'excluded':'unavailable';
}

export function linkImpact(relation?:string|null){
  if(relation==='cancels'||relation==='partially_reverses')return 'reverse';
  return relation==='refund_of'?'refund':'once';
}
