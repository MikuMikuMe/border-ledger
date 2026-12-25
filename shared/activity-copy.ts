import {localeTags,type Locale} from './i18n/locales';
import type {CatalogRow} from './i18n';

const labels={
  clearFilters:['Clear filters','清除筛选条件','清除篩選條件','絞り込みを解除','Effacer les filtres','Borrar filtros'],
  removedOn:['Deleted','删除于','刪除於','削除日','Supprimé le','Eliminado el'],
  deletedDone:['Transaction deleted.','交易已删除。','交易已刪除。','取引を削除しました。','Opération supprimée.','Transacción eliminada.'],
  restoredDone:['Transaction restored.','交易已恢复。','交易已還原。','取引を復元しました。','Opération restaurée.','Transacción restaurada.'],
  loading:['Loading…','加载中…','載入中…','読み込み中…','Chargement…','Cargando…'],
  original:['Original transaction','原始交易','原始交易','元の取引','Opération d’origine','Transacción original'],
  current:['Current transaction','当前交易','目前交易','現在の取引','Opération actuelle','Transacción actual'],
  keep:['Keep my draft','保留我的草稿','保留我的草稿','下書きを保持','Garder mon brouillon','Conservar mi borrador'],
  latest:['Use latest values','使用最新值','使用最新值','最新の内容を使用','Utiliser la dernière version','Usar valores actuales'],
  review:['Review the changes before you save again.','请核对更改后再保存。','請核對變更後再儲存。','変更を確認してから再度保存してください。','Vérifiez les modifications avant d’enregistrer à nouveau.','Revisa los cambios antes de volver a guardar.'],
  changed:['This transaction changed elsewhere.','此交易已在其他地方更改。','此交易已在其他地方變更。','この取引は他の場所で変更されました。','Cette opération a été modifiée ailleurs.','Esta transacción se modificó en otro lugar.'],
  restore:['Restore','恢复','還原','復元','Restaurer','Restaurar'],
  undo:['Undo','撤销','復原','元に戻す','Annuler','Deshacer'],
  undoFailed:['Could not undo. Open Recently deleted to restore it.','无法撤销。请打开“最近删除”恢复。','無法復原。請開啟「最近刪除」還原。','元に戻せませんでした。「最近削除した取引」から復元してください。','Annulation impossible. Ouvrez « Suppressions récentes » pour restaurer l’opération.','No se pudo deshacer. Abre «Eliminados recientemente» para restaurarla.'],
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
  notLoaded:['Your payments could not be loaded.','无法加载付款记录。','無法載入付款記錄。','支払いを読み込めませんでした。','Impossible de charger vos paiements.','No se pudieron cargar tus pagos.'],
  noLoadedMatches:['No matches in the records loaded so far.','已加载的记录中没有匹配项。','已載入的記錄中沒有相符項目。','読み込み済みの記録に一致するものはありません。','Aucun résultat dans les écritures déjà chargées.','No hay coincidencias en los registros cargados hasta ahora.'],
  pageFailed:['Could not load more records. Select Load more to try again.','加载失败。请选择“加载更多”重试。','載入失敗。請選擇「載入更多」重試。','読み込めませんでした。「さらに読み込む」で再試行してください。','Chargement impossible. Sélectionnez « Afficher plus » pour réessayer.','No se pudieron cargar más registros. Selecciona «Cargar más» para volver a intentarlo.'],
  more:['Load more','加载更多','載入更多','さらに読み込む','Afficher plus','Cargar más'],
  moreExist:['More matching records exist than are shown.','还有更多符合条件的记录未显示。','還有更多符合條件的記錄未顯示。','表示より一致する記録がさらにあります。','D’autres écritures correspondantes ne sont pas affichées.','Hay más registros coincidentes de los que se muestran.'],
  allShown:['All matching records are shown.','所有符合条件的记录均已显示。','所有符合條件的記錄均已顯示。','一致する記録はすべて表示されています。','Toutes les écritures correspondantes sont affichées.','Se muestran todos los registros coincidentes.'],
  shown:['{count} records shown','已显示 {count} 条记录','已顯示 {count} 筆記錄','{count} 件の記録を表示中','{count} écritures affichées','{count} registros mostrados'],
  shownOne:['{count} record shown','已显示 {count} 条记录','已顯示 {count} 筆記錄','{count} 件の記録を表示中','{count} écriture affichée','{count} registro mostrado'],
  fewer:['Show fewer','收起','收起','表示を減らす','Afficher moins','Mostrar menos'],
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
