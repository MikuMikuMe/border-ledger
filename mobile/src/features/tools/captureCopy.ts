import {localeTags,type Locale} from '../../../../shared/i18n/locales';

const rows={
  connected:['Listener connected','通知监听已连接','通知監聽已連接','通知リスナー接続済み','Écoute des notifications active','Acceso a notificaciones conectado'],
  disconnected:['Listener disconnected','通知监听已断开','通知監聽已中斷','通知リスナー未接続','Écoute des notifications interrompue','Acceso a notificaciones desconectado'],
  unknown:['Checking listener status','正在检查通知监听状态','正在檢查通知監聽狀態','通知リスナーを確認中','Vérification de l’écoute','Comprobando el acceso'],
  pending:['Waiting to upload','等待上传','等待上傳','アップロード待ち','En attente d’envoi','En espera de envío'],
  retry:['Upload will retry automatically.','将自动重试上传。','將自動重試上傳。','自動で再送します。','Nouvelle tentative automatique.','Se reintentará el envío automáticamente.'],
  separate:['Reminders and web search stay separate.','提醒和网页搜索需单独开启。','提醒和網頁搜尋需分別開啟。','リマインダーとウェブ検索は別の設定です。','Les rappels et la recherche web ont leurs propres réglages.','Los recordatorios y la búsqueda web se configuran por separado.'],
  delivery:['App notifications','应用通知','應用程式通知','アプリの通知','Notifications de l’application','Notificaciones de la aplicación'],
  writeOnly:['Capture can send matching alerts only. It cannot read your ledger.','仅可上传符合条件的提醒，无法读取账本。','僅可上傳符合條件的提醒，無法讀取帳本。','対象の通知のみを送信します。台帳は読み取れません。','Seules les alertes correspondantes sont envoyées. Aucun accès en lecture au registre.','Solo se envían las alertas que coinciden. No se puede leer el libro.'],
  queueFull:['Storage is full. Review pending alerts.','存储空间已满，请检查待处理提醒。','儲存空間已滿，請檢查待處理提醒。','空き容量がありません。保留中の通知を確認してください。','Stockage plein. Vérifiez les alertes en attente.','Almacenamiento lleno. Revisa las alertas pendientes.'],
  interrupted:['Upload paused. Check your connection and refresh.','上传已暂停。请检查网络并刷新。','上傳已暫停。請檢查網路並重新整理。','送信を一時停止しました。接続を確認して更新してください。','Envoi en pause. Vérifiez la connexion et actualisez.','Envío pausado. Comprueba la conexión y actualiza.'],
} as const;

export function captureCopy(language:Locale){
  const index=localeTags.indexOf(language);
  return (key:keyof typeof rows)=>rows[key][index];
}
