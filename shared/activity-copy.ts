import {localeTags,type Locale} from './i18n/locales';
import type {CatalogRow} from './i18n';

const labels={
  loading:['Loading…','加载中…','載入中…','読み込み中…','Chargement…','Cargando…'],
  original:['Original transaction','原始交易','原始交易','元の取引','Opération d’origine','Transacción original'],
  current:['Current transaction','当前交易','目前交易','現在の取引','Opération actuelle','Transacción actual'],
  keep:['Keep my draft','保留我的草稿','保留我的草稿','下書きを保持','Garder mon brouillon','Conservar mi borrador'],
  latest:['Use latest values','使用最新值','使用最新值','最新の内容を使用','Utiliser la dernière version','Usar valores actuales'],
  review:['Review the changes before you save again.','请核对更改后再保存。','請核對變更後再儲存。','変更を確認してから再度保存してください。','Vérifiez les modifications avant d’enregistrer à nouveau.','Revisa los cambios antes de volver a guardar.'],
  changed:['This transaction changed elsewhere.','此交易已在其他地方更改。','此交易已在其他地方變更。','この取引は他の場所で変更されました。','Cette opération a été modifiée ailleurs.','Esta transacción se modificó en otro lugar.'],
  restore:['Restore','恢复','還原','復元','Restaurer','Restaurar'],
  deleted:['Recently deleted','最近删除','最近刪除','最近削除した取引','Suppressions récentes','Eliminados recientemente'],
  policy:['Transactions can be restored for 365 days.','交易可在 365 天内恢复。','交易可在 365 天內還原。','取引は365日間復元できます。','Vous avez 365 jours pour restaurer une opération.','Puedes restaurar transacciones durante 365 días.'],
  empty:['No recently deleted transactions.','没有最近删除的交易。','沒有最近刪除的交易。','最近削除した取引はありません。','Aucune suppression récente.','No hay transacciones eliminadas recientemente.'],
  edit:['Edit transaction','编辑交易','編輯交易','取引を編集','Modifier l’opération','Editar transacción'],
  remove:['Delete transaction','删除交易','刪除交易','取引を削除','Supprimer l’opération','Eliminar transacción'],
  confirm:['Delete','删除','刪除','削除','Supprimer','Eliminar'],
  consequence:['This removes it from your totals.','这笔交易将从合计中移除。','這筆交易將從總額中移除。','合計から除外されます。','Cette opération sera déduite des totaux.','Se quitará de los totales.'],
  unavailable:['This record is unavailable. Refresh Activity.','无法查看此记录，请刷新交易。','無法檢視此記錄，請重新整理交易。','この記録を表示できません。取引を更新してください。','Opération indisponible. Actualisez l’activité.','Registro no disponible. Actualiza la actividad.'],
  refresh:['Refresh','刷新','重新整理','更新','Actualiser','Actualizar'],
  ask:['Ask your ledger','询问账本','詢問帳本','帳簿に質問','Interroger le registre','Pregunta a tu libro'],
  confirmed:['Confirmed','已确认','已確認','確認済み','Confirmé','Confirmada'],
  disputed:['Disputed','有争议','有爭議','異議申し立て中','Contestée','En disputa'],
  superseded:['Replaced by a newer record','已由新记录替代','已由新記錄取代','新しい記録に置き換え済み','Remplacée par une opération plus récente','Reemplazada por un registro más reciente'],
  estimated:['Estimated amount','预估金额','預估金額','見積額','Montant estimé','Importe estimado'],
  pending:['Pending','待处理','待處理','保留中','En attente','Pendiente'],
  more:['Load more','加载更多','載入更多','さらに読み込む','Afficher plus','Cargar más'],
  fewer:['Show fewer','收起','收起','表示を減らす','Afficher moins','Mostrar menos'],
  revision:['Revision','版本','版本','版','Version','Revisión'],
  stale:['This selection changed. Return to the chart and select it again.','所选内容已更新，请返回图表重新选择。','所選內容已更新，請返回圖表重新選擇。','選択内容が変わりました。グラフで再度選択してください。','La sélection a changé. Sélectionnez-la à nouveau dans le graphique.','La selección cambió. Vuelve a seleccionarla en el gráfico.'],
} satisfies Record<string,CatalogRow>;
export function activityCopy(locale:Locale){
  return (name:keyof typeof labels)=>labels[name][localeTags.indexOf(locale)];
}

export function exceptionLabel(status:string,locale:Locale){
  switch(status){
    case 'disputed':case 'superseded':case 'estimated':case 'pending':return activityCopy(locale)(status);
    default:return null;
  }
}
