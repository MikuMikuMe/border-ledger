import {localeTags,type Locale} from './locales';
import {analysisPeriodLabel} from '../spending-comparison';
import {budgetSum} from '../../src/domain/budget-tracking';
import {formatDate,formatMoney,formatSigned} from '../../src/domain/format';
import {getReportWindows,type ReportingTimezone} from '../../src/domain/reporting';
import {isExclusion,isPart,type AskAnswer} from '../pulse-ask';
import type {EvidenceScope} from '../pulse-navigation';
import type {AskReply} from '../pulse-operations';
import {consentCopy} from './ask-consent';
import {askedTotal} from './ask-when';
import {scopeCopy,scopeLabel} from './ask-scope';

const copy={
  ...scopeCopy,
  title:['Ask your ledger','问问账本','問問帳本','家計簿に聞く','Interroger le registre','Pregunta al registro'],
  changed:['What changed?','有哪些变化？','有哪些變化？','何が変わった？','Qu’est-ce qui a changé ?','¿Qué cambió?'],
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
  consentFailed:['This could not be saved, so your question was not sent. Please try again.','未能保存，因此问题没有发送。请重试。','未能儲存，因此問題沒有傳送。請重試。','保存できなかったため、質問は送信していません。もう一度お試しください。','Enregistrement impossible, votre question n’a donc pas été envoyée. Réessayez.','No se pudo guardar, así que tu pregunta no se envió. Inténtalo de nuevo.'],
  allowAsk:['Allow and ask','允许并提问','允許並提問','許可して質問','Autoriser et demander','Permitir y preguntar'],
  notNow:['Not now','暂不','暫不','今はしない','Pas maintenant','Ahora no'],
  settings:['Your AI settings could not be read, so nothing was sent. Check the connection and try again.','无法读取 AI 设置，因此没有发送。请检查网络后重试。','無法讀取 AI 設定，因此沒有傳送。請檢查網路後重試。','AI の設定を読み込めなかったため、送信していません。接続を確認して、もう一度お試しください。','Vos réglages d’IA n’ont pas pu être lus, rien n’a donc été envoyé. Vérifiez la connexion et réessayez.','No se pudieron leer tus ajustes de IA, así que no se envió nada. Revisa la conexión e inténtalo de nuevo.'],
  spentYesterday:['What did I spend yesterday?','我昨天花了多少？','我昨天花了多少？','昨日いくら使った？','Combien ai-je dépensé hier ?','¿Cuánto gasté ayer?'],
  spentLastWeek:['How much did I spend last week?','我上周花了多少？','我上週花了多少？','先週いくら使った？','Combien ai-je dépensé la semaine dernière ?','¿Cuánto gasté la semana pasada?'],
  nothingSpent:['No payments in this period.','这段时间没有付款。','這段時間沒有付款。','この期間の支払いはありません。','Aucun paiement sur cette période.','No hay pagos en este periodo.'],
  also:['Also {}','另有 {}','另有 {}','ほかに {}','Aussi {}','También {}'],
  reading:['Checking the ledger…','正在核对账本…','正在核對帳本…','記録を確認中…','Vérification du registre…','Comprobando el registro…'],
  waiting:['Waiting for a reply…','等待回复…','等待回覆…','応答を待っています…','En attente de la réponse…','Esperando respuesta…'],
  stopped:['Stopped.','已停止。','已停止。','停止しました。','Arrêté.','Detenido.'],
  done:['Results ready','结果已就绪','結果已就緒','結果を表示しました','Résultats disponibles','Resultados listos'],
  scope:['The records changed. Reopen Ask from the updated view.','记录已更改，请从更新后的页面重新提问。','記錄已變更，請從更新後的頁面重新提問。','記録が変わりました。最新の画面から開き直してください。','Les données ont changé. Rouvrez la question depuis la vue actualisée.','Los datos cambiaron. Vuelve a preguntar desde la vista actualizada.'],
  coverage:['Choose one currency with complete rates before comparing.','请选择汇率完整的单一币种再比较。','請選擇匯率完整的單一幣別再比較。','レートが揃った通貨を一つ選んでください。','Choisissez une devise avec des taux complets.','Elige una sola divisa con todos los tipos de cambio.'],
  merchant:['Choose a single merchant from the payments to exclude.','请选择一个要排除的商户。','請選擇一個要排除的商戶。','除外する加盟店を一つ選んでください。','Choisissez un seul commerçant à exclure.','Elige un solo comercio para excluir.'],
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
  failed:['That did not work. Please try again.','未能完成，请重试。','未能完成，請重試。','うまくいきませんでした。もう一度お試しください。','Cela n’a pas fonctionné. Réessayez.','No ha funcionado. Inténtalo de nuevo.'],
  notSent:['Your question was not sent. Please try again.','问题未发送，请重试。','問題未傳送，請重試。','質問は送信されませんでした。もう一度お試しください。','Votre question n’a pas été envoyée. Réessayez.','Tu pregunta no se envió. Inténtalo de nuevo.'],
  unknown:['No answer came back. You can ask again.','没有收到回答，可以再问一次。','沒有收到回答，可以再問一次。','回答が届きませんでした。もう一度質問できます。','Aucune réponse n’est arrivée. Vous pouvez reposer la question.','No llegó ninguna respuesta. Puedes volver a preguntar.'],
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
  puzzleNote:['A purchase puzzle','消费小谜题','消費小謎題','お買い物クイズ','Une énigme sur vos achats','Un acertijo de compras'],
  twoWays:['{}, two ways','{}，两种凑法','{}，兩種湊法','{} になる2つの組み合わせ','{}, de deux façons','{}, de dos formas'],
  sumLine:['{a} + {b} = {c}. This compares amounts only.','{a} + {b} = {c}。仅比较金额。','{a} + {b} = {c}。僅比較金額。','{a} + {b} = {c}。金額だけの比較です。','{a} + {b} = {c}. Seuls les montants sont comparés.','{a} + {b} = {c}. Solo se comparan los importes.'],
  busiestLine:['{n} purchases, {total} in all.','共 {n} 笔，合计 {total}。','共 {n} 筆，合計 {total}。','{n}件、合計 {total}。','{n} achats, {total} au total.','{n} compras, {total} en total.'],
  remember:['Remember this about you?','要记住这一点吗？','要記住這一點嗎？','これを覚えておきますか？','Retenir ceci à votre sujet ?','¿Recordar esto sobre ti?'],
  rememberYes:['Remember','记住','記住','覚える','Retenir','Recordar'],
  rememberNo:['No thanks','不用了','不用了','いいえ','Non merci','No, gracias'],
  rememberSaved:['Remembered.','已记住。','已記住。','覚えました。','C’est retenu.','Guardado.'],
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
  searchAsk:['Search the web for: {}','在网上搜索：{}','在網路上搜尋：{}','ウェブで検索：{}','Chercher sur le web : {}','Buscar en la web: {}'],
  thinking:['Looking through your ledger…','正在查看你的账本…','正在查看你的帳本…','家計簿を確認しています…','Consultation de votre registre…','Consultando tu registro…'],
  numbers:['Check the numbers','核对金额','核對金額','金額を確認','Vérifier les montants','Comprobar las cifras'],
  categories:['Compare categories','比较类别','比較類別','カテゴリーを比べる','Comparer les catégories','Comparar categorías'],
  composer:['Ask about your spending','询问你的支出','詢問你的支出','支出について聞く','Une question sur vos dépenses','Pregunta sobre tus gastos'],
  sendQuestion:['Send question','发送问题','傳送問題','質問を送信','Envoyer la question','Enviar pregunta'],
  explain:['Ask AI to explain','请 AI 解释','請 AI 解釋','AI に説明してもらう','Demander à l’IA d’expliquer','Pedir a la IA que lo explique'],
  monthly:['Monthly analysis with AI','AI 月度分析','AI 月度分析','AI による月次分析','Analyse mensuelle avec l’IA','Análisis mensual con IA'],
  week:['This week','本周','本週','今週','Cette semaine','Esta semana'],
  month:['This month','本月','本月','今月','Ce mois-ci','Este mes'],
  lastMonth:['Last month','上个月','上個月','先月','Le mois dernier','El mes pasado'],
  period:['Ask about a period','选择询问的时间范围','選擇詢問的時間範圍','質問する期間を選択','Choisir la période','Elegir el periodo'],
  unanswered:['Your ledger can’t work that out by itself, so it shows no amount. It can show your spending for today, yesterday, a week or a month, what changed, or the total without one shop.','账本无法自行回答这个问题，因此不显示金额。它可以显示今天、昨天、某周或某月的支出、有哪些变化，或排除某个商户后的总额。','帳本無法自行回答這個問題，因此不顯示金額。它可以顯示今天、昨天、某週或某月的支出、有哪些變化，或排除某個商戶後的總額。','家計簿だけではこの質問に答えられないため、金額は表示しません。今日、昨日、週や月の支出、変化、店を一つ除いた合計なら確認できます。','Votre registre ne peut pas répondre seul à cette question et n’affiche donc aucun montant. Il peut montrer vos dépenses d’aujourd’hui, d’hier, d’une semaine ou d’un mois, ce qui a changé ou le total sans un commerçant.','Tu registro no puede responder a eso por sí solo, así que no muestra ningún importe. Puede mostrar tu gasto de hoy, de ayer, de una semana o de un mes, lo que cambió o el total sin un comercio.'],
  unansweredPlan:['Your ledger can’t work that out by itself, so it shows no amount. Here it can show what is left.','账本无法自行回答这个问题，因此不显示金额。在这里它可以显示剩余金额。','帳本無法自行回答這個問題，因此不顯示金額。在這裡它可以顯示剩餘金額。','家計簿だけではこの質問に答えられないため、金額は表示しません。ここでは残額を確認できます。','Votre registre ne peut pas répondre seul à cette question et n’affiche donc aucun montant. Ici, il peut montrer ce qui reste.','Tu registro no puede responder a eso por sí solo, así que no muestra ningún importe. Aquí puede mostrar lo que queda.'],
  leftHere:['How much is left?','还剩多少？','還剩多少？','残りはいくら？','Combien reste-t-il ?','¿Cuánto queda?'],
  onlyTotals:['Without AI, your ledger can only show this total and what changed.','未使用 AI 时，账本只能显示此总额及其变化。','未使用 AI 時，帳本只能顯示此總額及其變化。','AI を使わない場合、家計簿が示せるのはこの合計と変化だけです。','Sans l’IA, votre registre ne peut montrer que ce total et ce qui a changé.','Sin IA, tu registro solo puede mostrar este total y lo que cambió.'],
} satisfies Record<string,[string,string,string,string,string,string]>;

const plain=(text:string)=>text.toLowerCase().replace(/[\s?？¿.!。！’']+/gu,' ').trim();
function coversThisMonth({to,timeZone}:NonNullable<EvidenceScope['selection']>){
  return to.startsWith(getReportWindows(new Date(),timeZone as ReportingTimezone)[0].end.slice(0,7));
}
function knownQuestions({budgetMode,selection}:EvidenceScope){
  if(!budgetMode)return [copy.changed,copy.highest];
  const thisMonth=selection&&coversThisMonth(selection);
  return [copy.left,copy.leftHere,copy.spent,...(thisMonth?[copy.canSpend]:[])];
}
// A day, week or month in the question is answered for those dates, also on the page of a plan.
function asksTotal(question:string,{budgetMode}:EvidenceScope){
  const total=askedTotal(question);
  return Boolean(total)&&(!budgetMode||Boolean(total!.when));
}
// Only these questions are answered by the total or the plan. Showing either under any other question would mislead.
export function understands(question:string,evidence:EvidenceScope){
  if(isExclusion(question))return true;
  if(!evidence.budgetMode&&isPart(question))return true;
  if(asksTotal(question,evidence))return true;
  const category=evidence.selection?.filters.category??'';
  return knownQuestions(evidence).some(row=>row.some(text=>plain(text.replace('{}',()=>category))===plain(question)));
}

type AmountText=(value:number,currency:string)=>string;

export function askCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  const t=(key:keyof typeof copy)=>copy[key][index];
  const separator=locale.startsWith('zh')||locale==='ja'?'、':', ';
  const signed:AmountText=(value,currency)=>formatSigned(value,currency,locale);
  const day=(date:string)=>formatDate(date,date.slice(0,4)===String(new Date().getFullYear())?undefined:{year:'numeric'},locale);
  const period=({from,to}:{from:string;to:string})=>analysisPeriodLabel(from,to,locale);
  const amount:AmountText=(value,currency)=>formatMoney(value,currency,{style:'decimal'},locale)+' '+currency;
  const stepNames={spending:'sSpending',payments:'sPayments',income:'sIncome',bills:'sBills',cash:'sCash',plan:'sPlan',web:'sWeb'} as const;
  // What the AI really opened, in the order it did.
  function looked(reply:AskReply){
    const parts=reply.steps.map(step=>t(stepNames[step.what])+(step.about?' ('+step.about+')':''));
    return parts.length?t('looked').replace('{}',()=>[...new Set(parts)].join(separator)):'';
  }
  // Every starter is answered on this device, with or without a key.
  function starters({selection,budgetMode,day,paymentId}:EvidenceScope){
    const category=selection?.filters.category;
    if(budgetMode)return category?[t('left').replace('{}',()=>category)]:[];
    if(paymentId)return [t('spent')];
    if(day)return [t('spent'),...(category?[]:[t('highest')])];
    return [t('changed'),t('spentYesterday'),t('spentLastWeek'),...(category?[]:[t('highest')])];
  }
  function welcome({selection,day,throughDay}:EvidenceScope){
    if(!day)return t('welcome');
    return t('welcomeDay').replace('{}',analysisPeriodLabel(day,throughDay??day,locale)||selection!.from);
  }
  // One short line above the numbers. The total alone needs none.
  function headline({focus,currency,total,rows,scenario}:AskAnswer){
    if(!focus)return rows.length||scenario?'':t('nothingSpent');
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
  const unanswered=(evidence:EvidenceScope)=>t(evidence.budgetMode?'unansweredPlan':'unanswered');
  // Payments in other currencies that are not in the total. Without this line the total would read as everything.
  const others=(answer:AskAnswer)=>answer.others.length?t('also').replace('{}',()=>answer.others.map(item=>item.total===null?item.currency:amount(item.total,item.currency)).join(separator)):'';
  const consent=(provider:string)=>consentCopy(locale,provider);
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
  return {t,signed,amount,scope,day,period,answered,others,consent,details,looked,starters,welcome,headline,puzzleLine,limit,unanswered,comparison,plan};
}

type Budget=NonNullable<AskAnswer['budget']>;
function budgetBasis({mode,planned}:Budget,{total,opening}:{total:number;opening:number}):(keyof typeof copy)[]{
  const funded=mode==='envelope';
  if(!opening&&total>=0&&total<=planned)return [funded?'spentFund':'spentPlan'];
  const lines:(keyof typeof copy)[]=[funded?'assignment':'target',total<0?'refund':'net'];
  if(opening)lines.push('opening');
  return lines;
}
