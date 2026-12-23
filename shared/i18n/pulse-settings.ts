import {localeTags,type Locale} from './locales';
import type {PulseMemory,PulseSharing,PulseValue} from '../pulse-preferences';
import {flags,providerNames,type EditorState} from '../pulse-settings-editor';

const rows={
  ask:['Ask your ledger','问问账本','問問帳本','家計簿に聞く','Interroger le registre','Pregunta al registro'],
  puzzles:['Purchase puzzles','消费小谜题','消費小謎題','買い物クイズ','Énigmes d’achats','Acertijos de compras'],
  puzzlesHelp:['Show an occasional question based on your payments. It is worked out here and sends nothing.','偶尔根据你的付款出一道小问题。只在本机计算，不发送任何内容。','偶爾根據你的付款出一道小問題。只在本機計算，不傳送任何內容。','支払いをもとにした質問をときどき表示します。この端末で計算し、何も送信しません。','Affiche parfois une question tirée de vos paiements. Le calcul se fait ici et rien n’est envoyé.','Muestra de vez en cuando una pregunta sobre tus pagos. Se calcula aquí y no se envía nada.'],
  discoveries:['Discoveries','发现','探索','発見','Découvertes','Descubrimientos'],
  question:['Questions','问题','問題','質問','Questions','Preguntas'],
  fact:['Facts','事实','事實','事実','Faits','Datos'],
  fewer:['Saved questions only','仅已保存的问题','僅已儲存的問題','保存した質問のみ','Questions enregistrées uniquement','Solo preguntas guardadas'],
  defaultScreen:['Default screen','默认页面','預設畫面','初期画面','Écran par défaut','Pantalla predeterminada'],
  chart:['Chart','图表','圖表','グラフ','Graphique','Gráfico'],
  quick_look:['Quick look','速览','速覽','ひと目で確認','Aperçu','Vista rápida'],
  scope:['Only for you in this ledger, across devices.','仅对你在此账本中生效，所有设备同步。','僅適用於你在此帳本中的設定，跨裝置同步。','この台帳を使うあなたの端末間で同期します。','Pour vous uniquement, dans ce registre, sur tous vos appareils.','Solo para ti en este libro, en todos tus dispositivos.'],
  privacy:['AI and privacy','AI 与隐私','AI 與隱私','AI とプライバシー','IA et confidentialité','IA y privacidad'],
  memory:['What Pulse remembers','Pulse 记住的内容','Pulse 記住的內容','Pulse が記憶していること','Ce que Pulse mémorise','Lo que recuerda Pulse'],
  empty:['No saved preferences yet.','尚未保存任何偏好。','尚未儲存任何偏好。','保存した設定はありません。','Aucune préférence enregistrée.','Aún no hay preferencias guardadas.'],
  pause:['Pause learning','暂停学习','暫停學習','学習を一時停止','Suspendre l’apprentissage','Pausar aprendizaje'],
  resume:['Resume learning','继续学习','繼續學習','学習を再開','Reprendre l’apprentissage','Reanudar aprendizaje'],
  learning:['Learning keeps recent interests on this device for up to one day.','学习功能在本设备上保留近期兴趣，最长一天。','學習功能在此裝置保留近期興趣，最長一天。','最近の関心をこの端末に最長 1 日保存します。','Les centres d’intérêt récents restent sur cet appareil un jour au maximum.','Los intereses recientes se guardan en este dispositivo hasta un día.'],
  why:['Why this?','为什么？','為什麼？','なぜ？','Pourquoi ce choix ?','¿Por qué?'],
  explicit:['You chose this','你设置的偏好','你設定的偏好','自分で設定','Votre choix','Elegiste esta opción'],
  approved:['You approved a suggestion','你批准的建议','你核准的建議','承認した提案','Suggestion que vous avez approuvée','Aprobaste una sugerencia'],
  last:['Last used','上次使用','上次使用','前回の使用','Dernière utilisation','Último uso'],
  never:['Never','从未使用','從未使用','未使用','Jamais','Nunca'],
  expires:['Expires','到期时间','到期時間','有効期限','Expiration','Caduca'],
  weekly:['Weekly summaries','每周摘要','每週摘要','週ごとのまとめ','Résumés hebdomadaires','Resúmenes semanales'],
  monthly:['Monthly summaries','每月摘要','每月摘要','月ごとのまとめ','Résumés mensuels','Resúmenes mensuales'],
  trend:['Show trends','显示趋势','顯示趨勢','傾向を表示','Afficher les tendances','Mostrar tendencias'],
  skip_deals:['Skip deals','不显示优惠','不顯示優惠','セールを非表示','Masquer les offres','Ocultar ofertas'],
  groceries:['Groceries','食品杂货','食品雜貨','食料品','Épicerie','Supermercado'],
  restaurants:['Restaurants','餐厅','餐廳','レストラン','Restaurants','Restaurantes'],
  cafes:['Cafés','咖啡馆','咖啡館','カフェ','Cafés','Cafeterías'],
  travel:['Travel','旅行','旅行','旅行','Voyages','Viajes'],
  leader:['Top category','最大支出类别','最高支出類別','支出が最も多い分類','Catégorie principale','Categoría principal'],
  payment_count:['Payment count','付款笔数','付款筆數','支払い回数','Nombre de paiements','Número de pagos'],
  coincidence:['Matching amounts','相同金额','相同金額','一致する金額','Montants identiques','Importes coincidentes'],
  week:['Week','周','週','週','Semaine','Semana'],
  month:['Month','月','月','月','Mois','Mes'],
  edit:['Edit','编辑','編輯','編集','Modifier','Editar'],
  save:['Save preference','保存偏好','儲存偏好','設定を保存','Enregistrer la préférence','Guardar preferencia'],
  forget:['Forget','忘记','忘記','削除','Oublier','Olvidar'],
  clear:['Clear all','全部清除','全部清除','すべて削除','Tout effacer','Borrar todo'],
  clearHelp:['Only saved memories will be removed. Your transactions and settings stay intact.','仅清除记忆，保留交易和设置。','僅清除記憶，保留交易和設定。','記憶のみを削除します。取引と設定は残ります。','Seuls les souvenirs seront supprimés. Vos opérations et réglages seront conservés.','Solo se borrarán los recuerdos. Se conservarán tus transacciones y ajustes.'],
  remove:['Confirm removal','确认移除','確認移除','削除を確定','Confirmer la suppression','Confirmar eliminación'],
  sharing:['Sharing preferences','共享偏好','分享偏好','共有設定','Préférences de partage','Preferencias para compartir'],
  merchantSummary:['Merchant summaries','商家摘要','商家摘要','店舗別の集計','Résumés par commerçant','Resúmenes por comercio'],
  transactionDetails:['Transaction details','交易明细','交易明細','取引の詳細','Détails des opérations','Detalles de transacciones'],
  merchantFields:['Merchant names, totals and payment counts.','商家名称、总额和付款笔数。','商家名稱、總金額和付款筆數。','店舗名、合計額、支払い回数。','Noms des commerçants, totaux et nombres de paiements.','Nombres de comercios, totales y número de pagos.'],
  paymentFields:['Dates, categories, currencies, amounts and payment status.','日期、类别、币种、金额和付款状态。','日期、類別、幣別、金額和付款狀態。','日付、分類、通貨、金額、支払い状況。','Dates, catégories, devises, montants et état des paiements.','Fechas, categorías, monedas, importes y estado de los pagos.'],
  bothFields:['Each payment also includes its merchant.','每笔付款还包含商家名称。','每筆付款也會包含商家名稱。','各支払いに店舗名も含まれます。','Le nom du commerçant figure aussi sur chaque paiement.','Cada pago también incluye el nombre del comercio.'],
  permission:['Also enable “Allow transaction details” in Ask your ledger to use this option.','如需使用此选项，还需在“问问账本”中开启“允许提供交易详情”。','若要使用此選項，還需在「問問帳本」中開啟「允許提供交易詳情」。','この設定を使うには「家計簿に聞く」で「取引詳細の提供を許可」も有効にしてください。','Activez aussi « Autoriser les détails des transactions » dans « Interroger le registre » pour utiliser cette option.','Activa también «Permitir detalles de transacciones» en «Pregunta al registro» para usar esta opción.'],
  confirm:['Confirm sharing','确认共享设置','確認分享設定','共有設定を確定','Confirmer le partage','Confirmar preferencias'],
  on:['On','开启','開啟','オン','Activé','Sí'],
  off:['Off','关闭','關閉','オフ','Désactivé','No'],
  help:['Saving sends nothing to a provider. Review each request before sending. Providers may keep past requests under their own policies.','保存设置不会向服务商发送内容。每次发送前请先检查。服务商可能根据自身政策保留过去的请求。','儲存設定不會傳送資料給供應商。每次傳送前請先檢查。供應商可能依自身政策保留過去的請求。','保存しても送信されません。送信前に毎回確認します。過去のリクエストは提供元のポリシーに従い保持される場合があります。','Enregistrer n’envoie rien au fournisseur. Vérifiez chaque demande avant l’envoi. Le fournisseur peut conserver les demandes passées selon ses propres règles.','Al guardar no se envían datos al proveedor. Revisa cada solicitud antes de enviarla. El proveedor puede conservar las anteriores según sus políticas.'],
  setup:['Manage keys in Ask your ledger. Review sharing again after replacing a key.','请在“问问账本”中管理密钥，更换后请重新确认共享设置。','在「問問帳本」中管理金鑰，替換後請重新確認分享設定。','「家計簿に聞く」でキーを管理できます。交換後は共有設定を再度確認してください。','Gérez les clés dans « Interroger le registre ». Vérifiez le partage après avoir remplacé une clé.','Gestiona las claves en «Pregunta al registro». Revisa las preferencias al cambiar la clave.'],
  providerHelp:['Review Pulse sharing in Settings → AI and privacy. Replacing a key resets those choices.','在设置 → AI 与隐私中检查 Pulse 共享设置。更换密钥会重置这些选项。','在設定 → AI 與隱私中檢查 Pulse 分享設定。更換金鑰會重設這些選項。','設定 → AI とプライバシーで共有設定を確認できます。キーの交換で設定はリセットされます。','Vérifiez le partage de Pulse dans Réglages → IA et confidentialité. Changer de clé réinitialise ces choix.','Revisa las opciones de Pulse en Ajustes → IA y privacidad. Cambiar la clave restablece estas preferencias.'],
  cancel:['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  retry:['Retry','重试','重試','再試行','Réessayer','Reintentar'],
  loading:['Loading preferences…','正在加载偏好…','正在載入偏好…','設定を読み込み中…','Chargement des préférences…','Cargando preferencias…'],
  preview:['Preparing review…','正在准备预览…','正在準備預覽…','確認内容を準備中…','Préparation de l’aperçu…','Preparando revisión…'],
  ready:['','','','','',''],
  saving:['Saving…','正在保存…','正在儲存…','保存中…','Enregistrement…','Guardando…'],
  saved:['Saved','已保存','已儲存','保存しました','Enregistré','Guardado'],
  failed:['Couldn’t confirm this change. Reload and review before trying again.','无法确认更改。请重新加载并检查后再试。','無法確認變更。請重新載入並檢查後再試。','変更を確認できません。再読み込みして確認してください。','Modification non confirmée. Rechargez et vérifiez avant de réessayer.','No se pudo confirmar el cambio. Vuelve a cargar y revisa antes de reintentar.'],
  unavailable:['Couldn’t load preferences.','无法加载偏好。','無法載入偏好。','設定を読み込めませんでした。','Impossible de charger les préférences.','No se pudieron cargar las preferencias.'],
} satisfies Record<string,[string,string,string,string,string,string]>;

type Label=(key:keyof typeof rows)=>string;
function sharingReview(text:Label,sharing:PulseSharing){
  const lines=flags.map(key=>text(key)+' · '+text(sharing[key]?'on':'off'));
  if(sharing.merchantSummary)lines.push(text('merchantFields'));
  if(sharing.transactionDetails){
    lines.push(text('paymentFields'));
    if(sharing.merchantSummary)lines.push(text('bothFields'));
    lines.push(text('permission'));
  }
  lines.push(text('help'));
  return {title:text('sharing')+' · '+providerNames[sharing.provider],confirm:text('confirm'),lines};
}
function valueName(text:Label,value:PulseValue){
  if(value.type==='discoveries')return text('discoveries')+' · '+text(value.mode);
  if(value.type==='note')return value.text;
  if(value.type==='summary')return text(value.frequency);
  if(value.type==='question')return text(value.question)+' · '+text(value.period);
  return text(value.type)+' · '+text(value.topic);
}
export function settingsCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  const text=(key:keyof typeof rows)=>rows[key][index];
  const date=(seconds:number)=>new Date(seconds*1000).toLocaleString(locale);
  const valueLabel=(value:PulseValue)=>valueName(text,value);
  function details(item:PulseMemory){
    return [text(item.origin)+' · '+date(item.createdAt),text('scope'),
      text('last')+' · '+(item.lastUsedAt===null?text('never'):date(item.lastUsedAt)),text('expires')+' · '+date(item.expiresAt)];
  }
  function review({review,profile}:EditorState){
    if(!review||!profile)return;
    const change=review.disclosure;
    if('sharing' in change)return sharingReview(text,change.sharing);
    if('itemId' in change){
      const item=profile.memory.find(entry=>entry.itemId===change.itemId);
      if(item)return {title:text('forget'),confirm:text('remove'),lines:[valueLabel(item.value),text('clearHelp')]};
    }
    if('clearAll' in change)return {title:text('clear'),confirm:text('remove'),lines:[text('clearHelp')]};
  }
  return {text,valueLabel,details,review};
}
