import {localeTags,type Locale} from './locales';

const copy = {
  unconfirmed: ['Could not confirm the import. Try again.', '无法确认导入结果。请重试。','無法確認匯入結果。請重試。','インポート結果を確認できませんでした。もう一度お試しください。','Importation non confirmée. Réessayez.', 'No se pudo confirmar la importación. Inténtalo de nuevo.'],
  stale: ['This account is unavailable. Refresh accounts or cancel this preview.', '此账户不可用。请刷新账户或取消预览。', '此帳戶無法使用。請重新整理帳戶或取消預覽。', '口座を利用できません。口座を更新するかプレビューを取り消してください。', 'Compte indisponible. Actualisez les comptes ou annulez cet aperçu.', 'Cuenta no disponible. Actualiza las cuentas o cancela esta vista previa.'],
  review: ['Open review desk','打开审核列表','開啟審核清單','確認リストを開く','Ouvrir les vérifications','Abrir revisiones'],
  all: ['All currencies','所有币种','所有幣別','すべての通貨','Toutes les devises','Todas las monedas'],
  scope: ['Original currency','原币种','原始幣別','元の通貨','Devise d’origine','Moneda original'],
  filtered: ['Export filtered records','导出筛选结果','匯出篩選結果','絞り込み結果を出力','Exporter la sélection','Exportar selección'],
  expired: ['Preview expired. Choose the statement again.', '预览已过期。请重新选择账单。', '預覽已過期。請重新選擇對帳單。', 'プレビューの期限が切れました。明細を選び直してください。', 'Aperçu expiré. Sélectionnez de nouveau le relevé.', 'Vista previa caducada. Vuelve a elegir el extracto.'],
  expires: ['Expires','过期时间','到期時間','有効期限','Expire le','Caduca'],
  limit: ['Split the statement into files of up to 500 rows.', '请将账单拆分为每份最多 500 行的文件。','請將對帳單拆分成每份最多 500 列的檔案。','明細を500行以下のファイルに分割してください。','Divisez le relevé en fichiers de 500 lignes maximum.','Divide el extracto en archivos de hasta 500 filas.'],
  unavailable: ['Could not read this file. Choose it again.', '无法读取此文件。请重新选择。','無法讀取此檔案。請重新選擇。','ファイルを読み取れません。選び直してください。','Lecture impossible. Sélectionnez à nouveau le fichier.','No se pudo leer el archivo. Vuelve a elegirlo.'],
  exportError: ['Export stopped. Refresh the ledger and try again.', '导出已停止。请刷新账本后重试。', '匯出已停止。請重新整理帳本再試。', '出力を中止しました。台帳を更新して再試行してください。','Export interrompu. Actualisez le registre et réessayez.', 'Exportación detenida. Actualiza el libro y vuelve a intentarlo.'],
  preparing: ['Preparing CSV…','正在准备 CSV…','正在準備 CSV…','CSV を準備中…','Préparation du CSV…','Preparando CSV…'],
  badCsv: ['Check the quotation marks in this row.', '请检查此行的引号。','請檢查此列的引號。','この行の引用符を確認してください。','Vérifiez les guillemets de cette ligne.','Comprueba las comillas de esta fila.'],
} as const;
export function fileCopy(locale:Locale,key:keyof typeof copy){
  return copy[key][localeTags.indexOf(locale)];
}
