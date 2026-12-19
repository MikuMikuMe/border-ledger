import {localeTags,translate,type Locale} from './index';
import type {PublicShopSession} from '../public-shop-session';
import {publicName,type PublicEvidence} from '../public-shop';
import {toolMessages} from '../pulse-tools';

const words={
  model:['OpenAI model','OpenAI 模型','OpenAI 模型','OpenAI モデル','Modèle OpenAI','Modelo de OpenAI'],
  open:['Look up a shop','查询商家','查詢商家','お店を調べる','Rechercher un commerce','Consultar una tienda'],
  check:['Check a public name','核实公开名称','核實公開名稱','公開名を確認','Vérifier un nom public','Verificar un nombre público'],
  name:['Public shop name','商家公开名称','商家公開名稱','店の公開名','Nom public du commerce','Nombre público de la tienda'],
  help:['Use a public name only. Leave out personal details and bank descriptions.','仅输入公开名称，请勿输入个人信息或银行交易描述。','僅輸入公開名稱，請勿輸入個人資料或銀行交易描述。','公開名のみ入力し、個人情報や銀行の明細は含めないでください。','Utilisez le nom public sans données personnelles ni libellé bancaire.','Usa solo el nombre público, sin datos personales ni descripciones bancarias.'],
  invalid:['Use letters and spaces in a public shop name. Omit numbers and sensitive details.','请使用文字和空格输入商家公开名称，不要包含数字或敏感信息。','請使用文字和空格輸入商家公開名稱，不要包含數字或敏感資料。','公開名は文字と空白で入力し、数字や機密情報は除いてください。','Utilisez des lettres et des espaces, sans chiffres ni détails sensibles.','Usa letras y espacios en el nombre público, sin números ni datos sensibles.'],
  region:['Choose a region','选择地区','選擇地區','地域を選択','Choisir une région','Elige una región'],
  history:['Shop history','商家历史','商家歷史','店の歴史','Histoire du commerce','Historia de la tienda'],
  identity:['Public name','公开名称','公開名稱','公開名','Nom public','Nombre público'],
  offers:['Current offers','当前优惠','目前優惠','現在の特典','Offres en cours','Ofertas actuales'],
  learn:['Find the founding year.','查找创立年份。','查詢創立年份。','創業年を調べます。','Trouver l’année de création.','Consultar el año de fundación.'],
  corroborate:['Compare the name with your records. A public match cannot identify a payment or group names.','请与账本核对。公开名称相符无法确认付款或合并商家。','請與帳本核對。公開名稱相符無法確認付款或合併商家。','帳簿と照合してください。公開名の一致だけでは支払いを特定したり、名寄せはできません。','Comparez avec vos relevés. Un nom public ne confirme ni paiement ni regroupement.','Compara con tus registros. Un nombre público no confirma pagos ni agrupa nombres.'],
  consent:['Show offers this time','仅本次显示优惠','僅本次顯示優惠','今回のみ特典を表示','Afficher les offres cette fois','Ver ofertas solo esta vez'],
  follow:['Follow offers is off. A spending limit cannot be enforced. No repeat searches.','无法强制执行费用上限，已停用优惠跟踪，不会重复搜索。','無法強制執行費用上限，已停用優惠追蹤，不會重複搜尋。','費用の上限を保証できないため、特典のフォローと再検索は無効です。','Suivi désactivé sans plafond de frais garanti. Aucune recherche répétée.','Seguimiento desactivado sin un límite de coste garantizado. No se repetirá la búsqueda.'],
  review:['Review search','预览搜索','預覽搜尋','検索内容を確認','Vérifier la recherche','Revisar búsqueda'],
  send:['Search once','搜索一次','搜尋一次','一度だけ検索','Rechercher une fois','Buscar una vez'],
  charge:['One search may cost money. 30 seconds maximum, low context, up to 1,024 output tokens.','搜索一次可能收费。最长 30 秒，低上下文，最多输出 1,024 个词元。','搜尋一次可能收費。最長 30 秒，低上下文，最多輸出 1,024 個詞元。','1 回の検索に料金がかかる場合があります。最大 30 秒、少量の文脈、最大 1,024 出力トークン。','Une recherche peut être facturée. 30 secondes, contexte réduit, 1 024 jetons de sortie maximum.','Una búsqueda puede tener coste. 30 segundos, contexto reducido y hasta 1.024 tokens de salida.'],
  exact:['Exact request','完整请求','完整請求','送信内容','Requête exacte','Solicitud exacta'],
  founded:['Founded','创立年份','創立年份','創業','Fondation','Fundación'],
  checked:['Checked','核实时间','核實時間','確認日時','Vérifié','Verificado'],
  terms:['off regular prices · Everyone','折扣（正价商品） · 所有人','折扣（正價商品） · 所有人','割引（通常価格） · 全員対象','de remise sur le prix courant · Tout public','de descuento en precios regulares · Para todos'],
  cancel:['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  stop:['Stop','停止','停止','停止','Arrêter','Detener'],
  waiting:['Checking…','正在核实…','正在核實…','確認中…','Vérification…','Verificando…'],
  changed:['This check expired or changed. Review again.','核实已过期或发生变更，请重新检查。','核實已過期或發生變更，請重新檢查。','期限切れまたは変更がありました。もう一度確認してください。','Vérification expirée ou modifiée. Vérifiez à nouveau.','La verificación caducó o cambió. Vuelve a revisar.'],
  unavailable:['Search unavailable. Check the public name and provider settings.','无法搜索。请检查公开名称和服务商设置。','無法搜尋。請檢查公開名稱和服務商設定。','検索できません。公開名とプロバイダー設定を確認してください。','Recherche indisponible. Vérifiez le nom et les réglages du fournisseur.','Búsqueda no disponible. Revisa el nombre y la configuración del proveedor.'],
  hidden:['No offer shown. A verified shop page and a complete budget with room to spend are required.','未显示优惠。需要已核实的商家网页和有余额的完整预算。','未顯示優惠。需要已核實的商家網頁和有餘額的完整預算。','特典を表示するには、確認済みの公式ページと余裕のある完全な予算が必要です。','Offre masquée. Une page officielle vérifiée et un budget complet avec une marge sont nécessaires.','Oferta oculta. Se requiere una página oficial verificada y un presupuesto completo con margen.'],
  unverified:['Couldn’t verify the source. The search may still be billed.','无法核实来源，搜索仍可能收费。','無法核實來源，搜尋仍可能收費。','情報源を確認できません。検索料金がかかる場合があります。','Source non vérifiable. La recherche peut être facturée.','No se pudo verificar la fuente. Puede cobrarse la búsqueda.'],
  linkError:['Couldn’t open the source.','无法打开来源。','無法開啟來源。','情報源を開けません。','Impossible d’ouvrir la source.','No se pudo abrir la fuente.'],
} as const;

type ShopText=(key:keyof typeof words)=>string;
function shopMessage(locale:Locale,{input,status}:PublicShopSession,t:ShopText){
  if(!status)return input.name&&!publicName(input.name)?t('invalid'):'';
  if(status==='unavailable'&&input.topic==='offers')return t('hidden');
  if(status in words)return t(status as keyof typeof words);
  return translate(locale,toolMessages[status as keyof typeof toolMessages]);
}

export function shopCopy(locale:Locale,session:PublicShopSession){
  const t=(key:keyof typeof words)=>words[key][localeTags.indexOf(locale)];
  const {topic}=session.input;
  const date=(value:string|number)=>new Date(value).toLocaleString(locale,{timeZone:'UTC'})+' UTC';
  function finding(result:PublicEvidence){
    const checked=[result.name,result.region,t('checked')+' '+date(result.checkedAt)].join(' · ');
    const host=result.url.split('/')[2];
    if(result.topic==='offers')return {checked,host,title:result.percent+'% '+t('terms'),dates:date(result.starts)+' – '+date(result.ends)};
    const title=result.topic==='history'?t('founded')+' · '+result.founded:result.name;
    return {checked,host,title,dates:''};
  }
  return {t,message:shopMessage(locale,session,t),finding,launch:t(topic==='identity'?'check':'open')};
}
