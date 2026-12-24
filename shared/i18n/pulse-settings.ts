import {localeTags,type Locale} from './locales';
import type {PulseMemory,PulseSharing,PulseValue} from '../pulse-preferences';
import {providerNames,type EditorState} from '../pulse-settings-editor';
import {consentCopy} from './ask-consent';

const rows={
  ask:['Ask your ledger','问问账本','問問帳本','家計簿に聞く','Interroger le registre','Pregunta al registro'],
  puzzles:['Purchase puzzles','消费小谜题','消費小謎題','買い物クイズ','Énigmes d’achats','Acertijos de compras'],
  puzzlesHelp:['Show an occasional question based on your payments.','偶尔根据你的付款出一道小问题。','偶爾根據你的付款出一道小問題。','支払いをもとにした質問をときどき表示します。','Affiche parfois une question tirée de vos paiements.','Muestra de vez en cuando una pregunta sobre tus pagos.'],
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
  sharing:['AI answers','AI 回答','AI 回答','AI の回答','Réponses de l’IA','Respuestas de la IA'],
  confirm:['Allow','允许','允許','許可','Autoriser','Permitir'],
  off:['Off','关闭','關閉','オフ','Désactivé','No'],
  setup:['The AI key is in Ask your ledger.','AI 密钥在“问问账本”中管理。','AI 金鑰在「問問帳本」中管理。','AI のキーは「家計簿に聞く」で管理できます。','La clé de l’IA se trouve dans « Interroger le registre ».','La clave de la IA está en «Pregunta al registro».'],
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
function sharingReview(text:Label,{provider}:PulseSharing,locale:Locale){
  return {...consentCopy(locale,providerNames[provider]),confirm:text('confirm')};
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
    if('sharing' in change)return sharingReview(text,change.sharing,locale);
    if('itemId' in change){
      const item=profile.memory.find(entry=>entry.itemId===change.itemId);
      if(item)return {title:text('forget'),confirm:text('remove'),lines:[valueLabel(item.value),text('clearHelp')]};
    }
    if('clearAll' in change)return {title:text('clear'),confirm:text('remove'),lines:[text('clearHelp')]};
  }
  return {text,valueLabel,details,review};
}
