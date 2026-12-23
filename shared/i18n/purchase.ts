import {localeTags,type Locale} from './locales';

const copy={
  open:['Describe purchase','描述消费','描述消費','購入内容を入力','Décrire l’achat','Describir compra'],
  label:['Purchase description','消费描述','消費描述','購入の説明','Description de l’achat','Descripción de la compra'],
  example:['Lunch at Metro yesterday CAD 23.50','午餐 在 超市 昨天 CAD 23.50','午餐 在 超市 昨天 CAD 23.50','スーパー 昨日 CAD 23.50','Déjeuner à Metro hier CAD 23.50','Almuerzo en Metro ayer CAD 23.50'],
  use:['Use details','使用这些信息','使用這些資訊','明細を使う','Utiliser les détails','Usar detalles'],
  currency:['Use a currency code such as CAD.','请输入 CAD 等货币代码。','請輸入 CAD 等貨幣代碼。','CAD などの通貨コードを入力してください。','Utilisez un code comme CAD.','Usa un código como CAD.'],
  date:['Include today, yesterday or YYYY-MM-DD.','请注明今天、昨天或年-月-日。','請註明今天、昨天或年-月-日。','今日、昨日、または YYYY-MM-DD を入力してください。','Indiquez aujourd’hui, hier ou AAAA-MM-JJ.','Indica hoy, ayer o AAAA-MM-DD.'],
  account:['Choose an account.','请选择账户。','請選擇帳戶。','口座を選択してください。','Choisissez un compte.','Elige una cuenta.'],
  money:['Check the amount and decimal places.','请检查金额和小数位。','請檢查金額和小數位。','金額と小数点を確認してください。','Vérifiez le montant et les décimales.','Revisa el importe y los decimales.'],
  pattern:['Enter one purchase like this','请按示例输入一笔消费','請按範例輸入一筆消費','入力例','Exemple d’achat','Ejemplo de compra'],
  category:['Choose a category next','下一步选择类别','下一步選擇類別','次にカテゴリーを選択','Choisissez ensuite une catégorie','Luego elige una categoría'],
  retired:['Choose an active category first.','请先选择有效类别。','請先選擇有效類別。','有効なカテゴリーを選択してください。','Choisissez une catégorie active.','Elige una categoría activa.'],
  limited:['Only recent activity was checked. Check older purchases before saving.','仅检查了近期记录，请在保存前核对更早的消费。','僅檢查了近期記錄，請在儲存前核對更早的消費。','直近の履歴のみを確認しました。保存前に以前の購入を確認してください。','Seules les opérations récentes ont été vérifiées. Vérifiez les achats antérieurs.','Solo se revisó la actividad reciente. Comprueba las compras anteriores.'],
  checked:['I checked for duplicates','已核对重复记录','已核對重複記錄','重複を確認しました','J’ai vérifié les doublons','He revisado los duplicados'],
  duplicate:['Possible duplicate','可能重复','可能重複','重複の可能性','Doublon possible','Posible duplicado'],
  keep:['These are separate purchases','这是两笔不同的消费','這是兩筆不同的消費','別々の購入です','Il s’agit de deux achats distincts','Son compras distintas'],
  preview:['Review what goes to OpenAI','查看要发送给 OpenAI 的内容','查看要傳給 OpenAI 的內容','OpenAI への送信内容を確認','Vérifier l’envoi à OpenAI','Revisar el envío a OpenAI'],
  cost:['One request may cost money. Up to 2,048 output tokens, 30 seconds.','一次请求可能收费。最多输出 2,048 个令牌，限时 30 秒。','一次請求可能收費。最多輸出 2,048 個權杖，限時 30 秒。','1 回のリクエストは有料の場合があります。最大 2,048 出力トークン、30 秒。','Une requête peut être payante. Maximum de 2 048 jetons en sortie et 30 secondes.','Una solicitud puede tener coste. Hasta 2048 tokens de salida y 30 segundos.'],
  send:['Send once to OpenAI','发送一次给 OpenAI','傳送一次給 OpenAI','OpenAI に一度送信','Envoyer une fois à OpenAI','Enviar una vez a OpenAI'],
  unavailable:['Could not identify the merchant. Type the store name instead.','无法识别商家，请输入店名。','無法識別商家，請輸入店名。','店舗を特定できません。店名を入力してください。','Marchand inconnu. Saisissez son nom.','No se pudo identificar el comercio. Escribe su nombre.'],
  stopped:['No result. OpenAI may still charge for this request.','无结果，OpenAI 仍可能收费。','無結果，OpenAI 仍可能收費。','結果がありません。OpenAI の料金が発生する場合があります。','Aucun résultat. OpenAI peut facturer la requête.','Sin resultado. OpenAI podría cobrar la solicitud.'],
  stop:['Stop waiting','停止等待','停止等候','待機を停止','Arrêter d’attendre','Dejar de esperar'],
} as const;

export function purchaseCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  return (key:keyof typeof copy)=>copy[key][index];
}
