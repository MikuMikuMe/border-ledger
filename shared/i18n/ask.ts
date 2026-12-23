import {localeTags,type Locale} from './locales';
import {analysisPeriodLabel} from '../spending-comparison';
import {budgetSum} from '../../src/domain/budget-tracking';
import {formatDate,formatMoney,formatSigned} from '../../src/domain/format';
import {getReportWindows,type ReportingTimezone} from '../../src/domain/reporting';
import {isExclusion,isPart,type AskAnswer} from '../pulse-ask';
import type {EvidenceScope} from '../pulse-navigation';
import type {AskReply} from '../pulse-operations';
import {scopeCopy,scopeLabel} from './ask-scope';

const copy={
  ...scopeCopy,
  title:['Ask your ledger','问问账本','問問帳本','家計簿に聞く','Interroger le registre','Pregunta al registro'],
  changed:['What changed?','有哪些变化？','有哪些變化？','何が変わった？','Qu’est-ce qui a changé ?','¿Qué cambió?'],
  ask:['Ask locally','在本地询问','在本機詢問','端末で確認','Calculer ici','Calcular aquí'],
  actual:['Actual spending','实际支出','實際支出','実際の支出','Dépenses réelles','Gasto real'],
  scenario:['Scenario · Ledger unchanged','模拟 · 账本未更改','模擬 · 帳本未變更','試算 · 記録は変更なし','Scénario · Registre inchangé','Simulación · Registro sin cambios'],
  exclude:['Exclude','排除','排除','除外','Exclure','Excluir'],
  rows:['Check the payments','核对付款','核對付款','支払いを確認','Vérifier les paiements','Comprobar pagos'],
  more:['Show more payments','显示更多付款','顯示更多付款','支払いをもっと見る','Voir plus de paiements','Ver más pagos'],
  prior:['Compared with','对比','對比','比較対象','Par rapport à','Frente a'],
  other:['Other changes','其他变化','其他變化','その他の変化','Autres écarts','Otros cambios'],
  confirmed:['Confirmed','已确认','已確認','確定分','Confirmées','Confirmados'],
  transfers:['Transfers excluded','不含转账','不含轉帳','振替を除く','Virements exclus','Sin transferencias'],
  missing:["No comparable previous period. A total alone can't show which expenses were unusual.",'没有可比较的上期数据。仅凭总额无法判断哪些支出异常。','沒有可比較的上期資料。僅憑總額無法判斷哪些支出異常。','比較できる前期のデータがありません。合計額だけでは、どの支出が普段と違うか判断できません。','Aucune période antérieure comparable. Le total seul ne permet pas de repérer les dépenses inhabituelles.','No hay un período anterior comparable. El total por sí solo no permite identificar gastos inusuales.'],
  stop:['Stop','停止','停止','停止','Arrêter','Detener'],
  preview:['Review AI request','检查 AI 请求','檢查 AI 請求','AI への送信内容を確認','Vérifier la demande IA','Revisar solicitud de IA'],
  send:['Send once','仅发送一次','僅傳送一次','一度だけ送信','Envoyer une fois','Enviar una vez'],
  cancel:['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  charge:['Pulse can read more of the same kinds of facts before it answers. That takes up to 4 requests to your provider and about a minute, and may cost money.','Pulse 回答前可以继续查看同类信息，最多向服务商发送 4 次请求，约需一分钟，可能产生费用。','Pulse 回答前可以繼續查看同類資訊，最多向服務商傳送 4 次請求，約需一分鐘，可能產生費用。','回答の前に同じ種類の情報をさらに確認することがあります。プロバイダーへの送信は最大4回、約1分で、料金がかかる場合があります。','Pulse peut lire d’autres données du même type avant de répondre : jusqu’à 4 requêtes à votre fournisseur, environ une minute, peut-être payantes.','Pulse puede leer más datos del mismo tipo antes de responder: hasta 4 solicitudes a tu proveedor, alrededor de un minuto, y puede tener coste.'],
  summary:['Merchant summaries','商户摘要','商戶摘要','加盟店の概要','Résumés des commerçants','Resúmenes de comercios'],
  details:['Transaction details','交易详情','交易詳情','取引明細','Détails des opérations','Detalles de transacciones'],
  shareGrant:['Allow sharing','允许分享','允許分享','共有を許可','Autoriser le partage','Permitir compartir'],
  shareMerchant:['Allow {provider} to receive merchant summaries for AI questions?','允许 {provider} 在 AI 问题中接收商户摘要？','允許 {provider} 在 AI 問題中接收商戶摘要？','{provider} が AI の質問用に加盟店の概要を受け取ることを許可しますか？','Autoriser {provider} à recevoir des résumés de commerçants pour les questions IA ?','¿Permitir que {provider} reciba resúmenes de comercios para las preguntas de IA?'],
  shareDetails:['Allow {provider} to receive transaction details for AI questions?','允许 {provider} 在 AI 问题中接收交易详情？','允許 {provider} 在 AI 問題中接收交易詳情？','{provider} が AI の質問用に取引明細を受け取ることを許可しますか？','Autoriser {provider} à recevoir des détails d’opérations pour les questions IA ?','¿Permitir que {provider} reciba detalles de transacciones para las preguntas de IA?'],
  confirm:['Confirm','确认','確認','確認','Confirmer','Confirmar'],
  reading:['Checking the ledger…','正在核对账本…','正在核對帳本…','記録を確認中…','Vérification du registre…','Comprobando el registro…'],
  waiting:['Waiting for a reply…','等待回复…','等待回覆…','応答を待っています…','En attente de la réponse…','Esperando respuesta…'],
  stopped:['Stopped waiting. The provider may still charge for this request.','已停止等待，服务商仍可能收费。','已停止等候，服務商仍可能收費。','待機を停止しました。料金が発生する場合があります。','Attente interrompue. La demande peut être facturée.','Se detuvo la espera. La solicitud podría tener coste.'],
  done:['Results ready','结果已就绪','結果已就緒','結果を表示しました','Résultats disponibles','Resultados listos'],
  scope:['The records changed. Reopen Ask from the updated view.','记录已更改，请从更新后的页面重新提问。','記錄已變更，請從更新後的頁面重新提問。','記録が変わりました。最新の画面から開き直してください。','Les données ont changé. Rouvrez la question depuis la vue actualisée.','Los datos cambiaron. Vuelve a preguntar desde la vista actualizada.'],
  coverage:['Choose one currency with complete rates before comparing.','请选择汇率完整的单一币种再比较。','請選擇匯率完整的單一幣別再比較。','レートが揃った通貨を一つ選んでください。','Choisissez une devise avec des taux complets.','Elige una sola divisa con todos los tipos de cambio.'],
  merchant:['Choose a single merchant from the payments to exclude.','请选择一个要排除的商户。','請選擇一個要排除的商戶。','除外する加盟店を一つ選んでください。','Choisissez un seul commerçant à exclure.','Elige un solo comercio para excluir.'],
  global:['Allow transaction details in provider settings before including them here.','请先在服务商设置中允许分享交易详情。','請先在服務商設定中允許分享交易詳情。','先にプロバイダー設定で取引明細を許可してください。','Autorisez les détails dans les réglages du fournisseur.','Permite los detalles en los ajustes del proveedor.'],
  left:['How much is left for {}?','{} 还剩多少？','{} 還剩多少？','{}の残りはいくら？','Combien reste-t-il pour {} ?','¿Cuánto queda para {}?'],
  spentPlan:['You’ve spent {spent} of your {planned} plan.','计划支出 {planned}，已花费 {spent}。','計畫支出 {planned}，已花費 {spent}。','計画額 {planned} のうち {spent} を使いました。','Vous avez dépensé {spent} sur les {planned} prévus.','Has gastado {spent} de los {planned} previstos.'],
  spentFund:['You’ve spent {spent} of the {planned} you assigned.','已分配 {planned}，已花费 {spent}。','已分配 {planned}，已花費 {spent}。','割り当てた {planned} のうち {spent} を使いました。','Vous avez dépensé {spent} sur les {planned} alloués.','Has gastado {spent} de los {planned} asignados.'],
  assignment:['You assigned {planned}.','已分配 {planned}。','已分配 {planned}。','割当額は {planned} です。','Vous avez alloué {planned}.','Has asignado {planned}.'],
  target:['You planned {planned}.','计划支出 {planned}。','計畫支出 {planned}。','計画額は {planned} です。','Vous aviez prévu {planned}.','Habías previsto {planned}.'],
  net:['You spent {spent}.','已花费 {spent}。','已花費 {spent}。','{spent} を使いました。','Vous avez dépensé {spent}.','Has gastado {spent}.'],
  refund:['Net refunds were {spent}.','净退款为 {spent}。','淨退款為 {spent}。','純返金額は {spent} です。','Les remboursements nets sont de {spent}.','Los reembolsos netos fueron de {spent}.'],
  opening:['The opening balance was {opening}.','期初余额为 {opening}。','期初餘額為 {opening}。','期首残高は {opening} でした。','Le solde initial était de {opening}.','El saldo inicial era de {opening}.'],
  inFund:['You have {remaining} left in this envelope.','此信封还剩 {remaining}。','此信封還剩 {remaining}。','この封筒の残額は {remaining} です。','Il reste {remaining} dans cette enveloppe.','Quedan {remaining} en este sobre.'],
  inPlan:['You have {remaining} left in your plan.','计划还剩 {remaining}。','計畫還剩 {remaining}。','計画の残額は {remaining} です。','Il reste {remaining} dans votre budget prévu.','Quedan {remaining} en tu plan.'],
  short:['This envelope is short by {remaining}.','此信封还差 {remaining}。','此信封還差 {remaining}。','この封筒は {remaining} 不足しています。','Il manque {remaining} dans cette enveloppe.','Faltan {remaining} en este sobre.'],
  over:['You’re {remaining} over your plan.','已超出计划 {remaining}。','已超出計畫 {remaining}。','計画額を {remaining} 超えています。','Vous dépassez votre budget de {remaining}.','Has superado tu plan en {remaining}.'],
  budget:['Reopen the current budget to verify its mode and totals.','请重新打开预算，确认模式和总额。','請重新開啟預算，確認模式和總額。','予算を開き直し、モードと合計を確認してください。','Rouvrez le budget pour vérifier le mode et les totaux.','Reabre el presupuesto para revisar el modo y los totales.'],
  failed:['Could not verify this request. Try again or choose a shorter period and review it.','无法验证请求。请重试或缩短时间范围后检查。','無法驗證請求。請重試或縮短時間範圍後檢查。','確認できません。再試行するか期間を短くして確認してください。','Vérification impossible. Réessayez ou réduisez la période avant de vérifier.','No se pudo verificar. Reintenta o revisa un período más corto.'],
  notSent:['This attempt did not send your question. Review the latest data and confirm again.','本次未发送问题。请查看最新数据并重新确认。','本次未傳送問題。請查看最新資料並重新確認。','今回は質問が送信されませんでした。最新のデータを確認し、もう一度承認してください。','Votre question n’a pas été envoyée cette fois-ci. Vérifiez les dernières données et confirmez à nouveau.','Esta vez no se envió tu pregunta. Revisa los datos actualizados y vuelve a confirmar.'],
  unknown:['No verified reply. The provider may have charged for this request.','未收到已验证的回复，服务商可能已收费。','未收到已驗證的回覆，服務商可能已收費。','応答を確認できません。料金が発生した可能性があります。','Réponse non vérifiée. La demande a pu être facturée.','Respuesta sin verificar. Es posible que se haya cobrado.'],
  shareBudget:['Share planned and remaining amounts for this question','仅为此问题分享计划金额和剩余金额','僅為此問題分享計畫金額和剩餘金額','この質問に限り予算額と残額を共有','Partager les montants prévus et restants pour cette question','Compartir los importes previstos y restantes para esta pregunta'],
  providerAuth:['Check your provider key in Ask your ledger, then try again.','请在“问问账本”中检查服务商密钥后重试。','請在「問問帳本」中檢查服務商金鑰後再試一次。','「家計簿に聞く」でプロバイダーのキーを確認してから、もう一度お試しください。','Vérifiez la clé du fournisseur dans « Interroger le registre », puis réessayez.','Revisa la clave del proveedor en «Pregunta al registro» y vuelve a intentarlo.'],
  providerLimit:['The provider’s request limit was reached. Try again later.','已达到服务商的请求上限，请稍后重试。','已達到服務商的請求上限，請稍後再試。','リクエスト上限に達しました。しばらくしてからお試しください。','Limite de requêtes atteinte. Réessayez plus tard.','Se alcanzó el límite de solicitudes. Inténtalo más tarde.'],
  provider:['The provider returned an error. Try again in a few minutes.','服务商返回错误。请过几分钟再试。','服務商返回錯誤。請過幾分鐘再試。','プロバイダーからエラーが返りました。数分後にもう一度お試しください。','Le fournisseur a renvoyé une erreur. Réessayez dans quelques minutes.','El proveedor devolvió un error. Inténtalo de nuevo en unos minutos.'],
  spent:['How much did I spend?','我花了多少？','我花了多少？','いくら使った？','Combien ai-je dépensé ?','¿Cuánto gasté?'],
  canSpend:['How much can I spend on {} this month?','本月 {} 还能花多少？','本月 {} 還能花多少？','今月 {} にいくら使えますか？','Combien puis-je dépenser pour {} ce mois-ci ?','¿Cuánto puedo gastar en {} este mes?'],
  welcome:['Where did my money go?','我的钱花到哪儿了？','我的錢花到哪兒了？','お金はどこへ行った？','Où est passé mon argent ?','¿En qué se fue mi dinero?'],
  welcomeDay:['What happened on {}?','{} 发生了什么？','{} 發生了什麼？','{} に何があった？','Que s’est-il passé le {} ?','¿Qué pasó el {}?'],
  highest:['Which category was highest?','最高的是哪个类别？','最高的是哪個類別？','一番多いカテゴリーは？','Quelle catégorie était la plus élevée ?','¿Qué categoría fue la más alta?'],
  highestAnswer:['{} was highest.','{} 最高。','{} 最高。','一番多いのは{}です。','{} arrive en tête.','{} fue la más alta.'],
  sumCard:['Two payments add up to a third. Which ones?','有两笔付款之和等于第三笔，是哪几笔？','有兩筆付款之和等於第三筆，是哪幾筆？','2件の合計がもう1件と同じ。どれでしょう？','Deux paiements égalent un troisième. Lesquels ?','Dos pagos suman un tercero. ¿Cuáles?'],
  busiestCard:['Which day had the most purchases?','哪一天购物最多？','哪一天購物最多？','買い物が一番多かった日は？','Quel jour compte le plus d’achats ?','¿Qué día tuvo más compras?'],
  puzzleNote:['A purchase puzzle, worked out on this device','消费小谜题，在本设备上计算','消費小謎題，在本裝置上計算','お買い物クイズ（この端末で計算）','Une énigme calculée sur cet appareil','Un acertijo calculado en este dispositivo'],
  twoWays:['{}, two ways','{}，两种凑法','{}，兩種湊法','{} になる2つの組み合わせ','{}, de deux façons','{}, de dos formas'],
  sumLine:['{a} + {b} = {c}. This compares amounts only.','{a} + {b} = {c}。仅比较金额。','{a} + {b} = {c}。僅比較金額。','{a} + {b} = {c}。金額だけの比較です。','{a} + {b} = {c}. Seuls les montants sont comparés.','{a} + {b} = {c}. Solo se comparan los importes.'],
  busiestLine:['{n} purchases, {total} in all.','共 {n} 笔，合计 {total}。','共 {n} 筆，合計 {total}。','{n}件、合計 {total}。','{n} achats, {total} au total.','{n} compras, {total} en total.'],
  remember:['Remember this about you?','要记住这一点吗？','要記住這一點嗎？','これを覚えておきますか？','Retenir ceci à votre sujet ?','¿Recordar esto sobre ti?'],
  rememberYes:['Remember','记住','記住','覚える','Retenir','Recordar'],
  rememberNo:['No thanks','不用了','不用了','いいえ','Non merci','No, gracias'],
  rememberSaved:['Remembered. You can remove it in Settings, under AI and privacy.','已记住。可在“设置”的“AI 和隐私”中删除。','已記住。可在「設定」的「AI 與隱私」中刪除。','覚えました。設定の「AI とプライバシー」で削除できます。','C’est retenu. Vous pouvez le retirer dans Réglages, sous IA et confidentialité.','Guardado. Puedes quitarlo en Ajustes, en IA y privacidad.'],
  rememberFailed:['Could not save this. Nothing was remembered.','无法保存，未记住任何内容。','無法儲存，未記住任何內容。','保存できませんでした。何も記憶されていません。','Enregistrement impossible. Rien n’a été retenu.','No se pudo guardar. No se recordó nada.'],
  unchecked:['Not found in your ledger: {}. Check it before you rely on it.','账本中找不到：{}。使用前请核对。','帳本中找不到：{}。使用前請核對。','家計簿で確認できない金額：{}。ご利用の前に確認してください。','Introuvable dans votre registre : {}. Vérifiez avant de vous y fier.','No aparece en tu registro: {}. Compruébalo antes de fiarte.'],
  looked:['Looked at {}','已查看：{}','已查看：{}','確認したもの：{}','Consulté : {}','Consultado: {}'],
  sSpending:['your spending','支出','支出','支出','vos dépenses','tus gastos'],
  sPayments:['your payments','付款','付款','支払い','vos paiements','tus pagos'],
  sIncome:['your income','收入','收入','収入','vos revenus','tus ingresos'],
  sBills:['bills to come','即将到来的账单','即將到來的帳單','これからの請求','les factures à venir','facturas próximas'],
  sCash:['your cash','现金余额','現金餘額','現金残高','vos liquidités','tu efectivo'],
  sPlan:['your budget','预算','預算','予算','votre budget','tu presupuesto'],
  sWeb:['the web','网页','網頁','ウェブ','le web','la web'],
  sources:['Sources','来源','來源','出典','Sources','Fuentes'],
  searchAsk:['Search the web for this?','要在网上搜索这个吗？','要在網路上搜尋這個嗎？','ウェブで検索しますか？','Chercher ceci sur le web ?','¿Buscar esto en la web?'],
  searchNote:['Only these words go to the search. Your question and the facts above go to your AI again.','只有这些词会用于搜索。你的问题和上述信息会再次发送给 AI。','只有這些詞會用於搜尋。你的問題和上述資訊會再次傳送給 AI。','検索に送るのはこの語句だけです。質問と上記の情報は AI に再送されます。','Seuls ces mots servent à la recherche. Votre question et les données ci-dessus sont renvoyées à votre IA.','Solo estas palabras van a la búsqueda. Tu pregunta y los datos anteriores se envían de nuevo a tu IA.'],
  searchYes:['Search','搜索','搜尋','検索','Chercher','Buscar'],
  thinking:['Looking through your ledger…','正在查看你的账本…','正在查看你的帳本…','家計簿を確認しています…','Consultation de votre registre…','Consultando tu registro…'],
  numbers:['Check the numbers','核对金额','核對金額','金額を確認','Vérifier les montants','Comprobar las cifras'],
  exact:['See the exact text','查看发送的原文','查看傳送的原文','送信する文面を見る','Voir le texte exact','Ver el texto exacto'],
  goes:['Goes to {provider}: {fields}.','将发送给 {provider}：{fields}。','將傳送給 {provider}：{fields}。','{provider} に送る内容：{fields}。','Envoyé à {provider} : {fields}.','Se envía a {provider}: {fields}.'],
  fQuestion:['your question and dates','你的问题和日期','你的問題和日期','質問と日付','votre question et les dates','tu pregunta y las fechas'],
  fEarlier:['this conversation','本次对话','本次對話','この会話','cette conversation','esta conversación'],
  fTotals:['your monthly and category totals','每月及各类别总额','每月及各類別總額','月別とカテゴリー別の合計','vos totaux par mois et par catégorie','tus totales por mes y categoría'],
  fShops:['shop names and totals','商户名称和总额','商戶名稱和總額','店名と合計','les noms et totaux des commerces','nombres y totales de comercios'],
  fPayments:['single payments','单笔付款','單筆付款','個々の支払い','les paiements un par un','pagos individuales'],
  fPlan:['your budget','你的预算','你的預算','予算','votre budget','tu presupuesto'],
  fBills:['bills and income still to come','即将到来的账单和收入','即將到來的帳單和收入','これからの請求と収入','les factures et revenus à venir','facturas e ingresos próximos'],
  fIncome:['income you received','已收到的收入','已收到的收入','受け取った収入','les revenus reçus','ingresos recibidos'],
  fCash:['your cash balances, if Pulse needs them','必要时你的现金余额','必要時你的現金餘額','必要な場合は現金残高','vos soldes, si Pulse en a besoin','tus saldos, si Pulse los necesita'],
  includes:['An AI question can include {fields}.','AI 问题可包含{fields}。','AI 問題可包含{fields}。','AI への質問に含められるもの：{fields}。','Une question à l’IA peut inclure {fields}.','Una pregunta a la IA puede incluir {fields}.'],
  categories:['Compare categories','比较类别','比較類別','カテゴリーを比べる','Comparer les catégories','Comparar categorías'],
  fAbout:['what Pulse remembers about you','Pulse 记住的内容','Pulse 記住的內容','Pulse が覚えていること','ce que Pulse a retenu de vous','lo que Pulse recuerda de ti'],
  composer:['Ask about your spending','询问你的支出','詢問你的支出','支出について聞く','Une question sur vos dépenses','Pregunta sobre tus gastos'],
  sendQuestion:['Send question','发送问题','傳送問題','質問を送信','Envoyer la question','Enviar pregunta'],
  fields:['Preview fields','预览字段','預覽欄位','共有項目を確認','Voir les champs','Ver los campos'],
  hideFields:['Hide fields','隐藏字段','隱藏欄位','共有項目を閉じる','Masquer les champs','Ocultar los campos'],
  onDevice:['Answered on this device. Nothing is sent.','在本设备上回答，不会发送任何内容。','在本裝置上回答，不會傳送任何內容。','この端末で回答します。何も送信されません。','Réponse sur cet appareil. Rien n’est envoyé.','Se responde en este dispositivo. No se envía nada.'],
  reviewFirst:['You review every AI request before it is sent.','每个 AI 请求发送前都由你检查。','每個 AI 請求傳送前都由你檢查。','AI への依頼は送信前に必ず確認できます。','Vous vérifiez chaque demande IA avant l’envoi.','Revisas cada solicitud de IA antes de enviarla.'],
  explain:['Ask AI to explain','请 AI 解释','請 AI 解釋','AI に説明してもらう','Demander à l’IA d’expliquer','Pedir a la IA que lo explique'],
  summaryHelp:['Names and totals by currency','按币种列出名称和总额','按幣別列出名稱和總額','通貨ごとの名称と合計','Noms et totaux par devise','Nombres y totales por moneda'],
  detailsHelp:['Names, dates, categories, amounts and currencies','名称、日期、类别、金额和币种','名稱、日期、類別、金額和幣別','名称、日付、カテゴリー、金額、通貨','Noms, dates, catégories, montants et devises','Nombres, fechas, categorías, importes y monedas'],
  monthly:['Monthly analysis with AI','AI 月度分析','AI 月度分析','AI による月次分析','Analyse mensuelle avec l’IA','Análisis mensual con IA'],
  week:['This week','本周','本週','今週','Cette semaine','Esta semana'],
  month:['This month','本月','本月','今月','Ce mois-ci','Este mes'],
  lastMonth:['Last month','上个月','上個月','先月','Le mois dernier','El mes pasado'],
  period:['Ask about a period','选择询问的时间范围','選擇詢問的時間範圍','質問する期間を選択','Choisir la période','Elegir el periodo'],
  unanswered:['Your ledger can’t work that out by itself, so it shows no amount. It can show the total for this view, what changed, or the total without one shop.','账本无法自行回答这个问题，因此不显示金额。它可以显示当前范围的总额、变化，或排除某个商户后的总额。','帳本無法自行回答這個問題，因此不顯示金額。它可以顯示目前範圍的總額、變化，或排除某個商戶後的總額。','家計簿だけではこの質問に答えられないため、金額は表示しません。表示中の範囲の合計、変化、店を一つ除いた合計なら確認できます。','Votre registre ne peut pas répondre seul à cette question et n’affiche donc aucun montant. Il peut montrer le total de cette vue, ce qui a changé ou le total sans un commerçant.','Tu registro no puede responder a eso por sí solo, así que no muestra ningún importe. Puede mostrar el total de esta vista, lo que cambió o el total sin un comercio.'],
  unansweredPlan:['Your ledger can’t work that out by itself, so it shows no amount. Here it can show what is left.','账本无法自行回答这个问题，因此不显示金额。在这里它可以显示剩余金额。','帳本無法自行回答這個問題，因此不顯示金額。在這裡它可以顯示剩餘金額。','家計簿だけではこの質問に答えられないため、金額は表示しません。ここでは残額を確認できます。','Votre registre ne peut pas répondre seul à cette question et n’affiche donc aucun montant. Ici, il peut montrer ce qui reste.','Tu registro no puede responder a eso por sí solo, así que no muestra ningún importe. Aquí puede mostrar lo que queda.'],
  leftHere:['How much is left?','还剩多少？','還剩多少？','残りはいくら？','Combien reste-t-il ?','¿Cuánto queda?'],
  tryAi:['You can also review an AI request for this question.','也可以为此问题检查 AI 请求。','也可以為此問題檢查 AI 請求。','この質問を AI に送る内容を確認することもできます。','Vous pouvez aussi vérifier une demande IA pour cette question.','También puedes revisar una solicitud de IA para esta pregunta.'],
  onlyTotals:['Without AI, your ledger can only show this total and what changed.','未使用 AI 时，账本只能显示此总额及其变化。','未使用 AI 時，帳本只能顯示此總額及其變化。','AI を使わない場合、家計簿が示せるのはこの合計と変化だけです。','Sans l’IA, votre registre ne peut montrer que ce total et ce qui a changé.','Sin IA, tu registro solo puede mostrar este total y lo que cambió.'],
} satisfies Record<string,[string,string,string,string,string,string]>;

// Other plain ways to ask for the total of this view. None names a period, a shop or a category.
const totals=[['total','What is the total?','What is my total?','What did I spend?','How much have I spent?','Total spending'],['总额','总共多少？','一共花了多少？','我总共花了多少？'],['總額','總共多少？','一共花了多少？','我總共花了多少？'],['合計','合計は？','合計はいくら？'],['Quel est le total ?','Combien ai-je dépensé au total ?'],['¿Cuál es el total?','¿Cuánto he gastado?','¿Cuánto gasté en total?']];
const plain=(text:string)=>text.toLowerCase().replace(/[\s?？¿.!。！’']+/gu,' ').trim();
function coversThisMonth({to,timeZone}:NonNullable<EvidenceScope['selection']>){
  return to.startsWith(getReportWindows(new Date(),timeZone as ReportingTimezone)[0].end.slice(0,7));
}
function knownQuestions({budgetMode,selection}:EvidenceScope){
  if(!budgetMode)return [copy.changed,copy.spent,copy.highest,...totals];
  const thisMonth=selection&&coversThisMonth(selection);
  return [copy.left,copy.leftHere,copy.spent,...(thisMonth?[copy.canSpend]:[])];
}
// Only these questions are answered by the total or the plan. Showing either under any other question would mislead.
export function understands(question:string,evidence:EvidenceScope){
  if(isExclusion(question))return true;
  if(!evidence.budgetMode&&isPart(question))return true;
  const category=evidence.selection?.filters.category??'';
  return knownQuestions(evidence).some(row=>row.some(text=>plain(text.replace('{}',()=>category))===plain(question)));
}

// Each kind of fact, and where it stands in the text that is sent. The first and the totals are always there.
const sentFacts:readonly (readonly [keyof typeof copy,...string[]])[]=[['fQuestion'],['fEarlier','earlier'],['fTotals'],['fShops','shops','merchants'],['fPayments','payments'],
  ['fPlan','plan','budget'],['fBills','bills','income','changes','canAlsoLookUp'],['fIncome','income','canAlsoLookUp'],['fCash','canAlsoLookUp'],['fAbout','aboutThem']];

type AmountText=(value:number,currency:string)=>string;

export function askCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  const t=(key:keyof typeof copy)=>copy[key][index];
  const separator=locale.startsWith('zh')||locale==='ja'?'、':', ';
  const signed:AmountText=(value,currency)=>formatSigned(value,currency,locale);
  const day=(date:string)=>formatDate(date,date.slice(0,4)===String(new Date().getFullYear())?undefined:{year:'numeric'},locale);
  const period=({from,to}:{from:string;to:string})=>analysisPeriodLabel(from,to,locale);
  // What an AI question can take along, before one is written. The review card lists what one request really sends.
  function included({selection,day:only,paymentId}:EvidenceScope,fields:{merchantSummary:boolean;transactionDetails:boolean}){
    const wide=![selection?.filters.category,only,paymentId].some(Boolean);
    const parts=(['fQuestion','fTotals',fields.merchantSummary&&'fShops',fields.transactionDetails&&'fPayments','fPlan',
      wide&&'fBills',wide&&'fIncome',wide&&'fCash'] as const).filter(Boolean) as (keyof typeof copy)[];
    return t('includes').replace('{fields}',parts.map(t).join(separator));
  }
  const amount:AmountText=(value,currency)=>formatMoney(value,currency,{style:'decimal'},locale)+' '+currency;
  const stepNames={spending:'sSpending',payments:'sPayments',income:'sIncome',bills:'sBills',cash:'sCash',plan:'sPlan',web:'sWeb'} as const;
  // What the AI really opened, in the order it did.
  function looked(reply:AskReply){
    const parts=reply.steps.map(step=>t(stepNames[step.what])+(step.about?' ('+step.about+')':''));
    return parts.length?t('looked').replace('{}',()=>[...new Set(parts)].join(separator)):'';
  }
  // Read from the text itself, so the list can never leave out something that is sent.
  function outgoing(provider:string,prompt:string){
    const sent=JSON.parse(prompt.slice(prompt.lastIndexOf('\n{')+1)) as Record<string,unknown>;
    const fields=sentFacts.filter(([,...keys])=>!keys.length||keys.some(key=>sent[key]!==undefined)).map(([name])=>t(name));
    return t('goes').replace('{provider}',provider).replace('{fields}',fields.join(separator));
  }
  // Every starter is answered on this device, so tapping one never needs a review.
  function starters({selection,budgetMode,day,paymentId}:EvidenceScope){
    const category=selection?.filters.category;
    if(budgetMode)return category?[t('left').replace('{}',()=>category)]:[];
    if(paymentId)return [t('spent')];
    if(day)return [t('spent'),...(category?[]:[t('highest')])];
    return category?[t('changed'),t('spent')]:[t('changed'),t('highest'),t('spent')];
  }
  function welcome({selection,day,throughDay}:EvidenceScope){
    if(!day)return t('welcome');
    return t('welcomeDay').replace('{}',analysisPeriodLabel(day,throughDay??day,locale)||selection!.from);
  }
  // One short line above the numbers. The total alone needs none.
  function headline({focus,currency,total}:AskAnswer){
    if(!focus)return '';
    if(focus.kind==='highest')return t('highestAnswer').replace('{}',()=>focus.name);
    if(focus.kind==='sum')return t('twoWays').replace('{}',amount(total,currency));
    if(focus.kind==='busiest')return analysisPeriodLabel(focus.name,focus.name,locale);
    return focus.name;
  }
  function puzzleLine({focus,currency,total,rows}:AskAnswer){
    const [a,b,c]=rows.map(row=>amount(row.convertedMinorUnits??row.spendingMinorUnits,currency));
    if(focus?.kind==='sum')return t('sumLine').replace('{a}',a).replace('{b}',b).replace('{c}',c);
    return focus?.kind==='busiest'?t('busiestLine').replace('{n}',String(rows.length)).replace('{total}',amount(total,currency)):'';
  }
  function limit({question,answer,explanation}:{question:string;answer:AskAnswer;explanation?:string},evidence:EvidenceScope){
    if(explanation||answer.scenario)return '';
    return understands(question,evidence)?'':t('onlyTotals');
  }
  function unanswered({evidence,config}:{evidence:EvidenceScope;config?:unknown}){
    return [t(evidence.budgetMode?'unansweredPlan':'unanswered'),config&&t('tryAi')].filter(Boolean).join(' ');
  }
  const scope=(evidence:EvidenceScope)=>scopeLabel(locale,evidence);
  // An answer can be about one currency although the question was not. Say which.
  const answered=(evidence:EvidenceScope,answer:AskAnswer)=>[scope(evidence),answer.scope.reportingCurrency?'':answer.scope.filters.currency].filter(Boolean).join(' · ');
  function details(evidence:EvidenceScope){
    const selected=evidence.selection;
    if(!selected)return '';
    return [selected.timeZone,selected.reportingCurrency,selected.filters.currency,t(selected.lens==='confirmed'?'confirmed':'provisional'),t('transfers')].filter(Boolean).join(' · ');
  }
  function comparison(answer:AskAnswer){
    const prior=answer.comparison?.previousScope;
    return prior && answer.delta!==null?signed(answer.delta,answer.currency)+' · '+t('prior')+' '+analysisPeriodLabel(prior.from,prior.to,locale):t('missing');
  }
  function plan(budget:Budget,total:number,unit:string){
    const {mode,planned,remaining}=budget;
    const funded=mode==='envelope';
    const opening=funded?budgetSum([remaining,total,-planned]):0;
    const basis=budgetBasis(budget,{total,opening}).map(t).join(' ')
      .replace('{spent}',amount(Math.abs(total),unit)).replace('{planned}',amount(planned,unit)).replace('{opening}',amount(opening,unit));
    const balance=funded?['inFund','short'] as const:['inPlan','over'] as const;
    const outcome=t(balance[Number(remaining<0)]).replace('{remaining}',amount(Math.abs(remaining),unit));
    return {basis,outcome};
  }
  return {t,signed,amount,scope,day,period,included,answered,details,outgoing,looked,starters,welcome,headline,puzzleLine,limit,unanswered,comparison,plan};
}

type Budget=NonNullable<AskAnswer['budget']>;
function budgetBasis({mode,planned}:Budget,{total,opening}:{total:number;opening:number}):(keyof typeof copy)[]{
  const funded=mode==='envelope';
  if(!opening&&total>=0&&total<=planned)return [funded?'spentFund':'spentPlan'];
  const lines:(keyof typeof copy)[]=[funded?'assignment':'target',total<0?'refund':'net'];
  if(opening)lines.push('opening');
  return lines;
}
