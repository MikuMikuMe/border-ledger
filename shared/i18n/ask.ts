import {localeTags,type Locale} from './locales';
import {analysisPeriodLabel} from '../spending-comparison';
import {budgetSum} from '../../src/domain/budget-tracking';
import {formatMoney,formatOriginalAmount} from '../../src/domain/format';
import type {AskAnswer} from '../pulse-ask';
import type {EvidenceScope} from '../pulse-navigation';

const copy={
  ai:['AI','AI','AI','AI','IA','IA'],
  title:['Ask your ledger','问问账本','問問帳本','家計簿に聞く','Interroger le registre','Pregunta al registro'],
  changed:['What changed?','有哪些变化？','有哪些變化？','何が変わった？','Qu’est-ce qui a changé ?','¿Qué cambió?'],
  input:['Question about this spending','关于这笔支出的问题','關於這筆支出的問題','この支出についての質問','Question sur ces dépenses','Pregunta sobre estos gastos'],
  ask:['Ask locally','在本地询问','在本機詢問','端末で確認','Calculer ici','Calcular aquí'],
  actual:['Actual spending','实际支出','實際支出','実際の支出','Dépenses réelles','Gasto real'],
  scenario:['Scenario · Ledger unchanged','模拟 · 账本未更改','模擬 · 帳本未變更','試算 · 記録は変更なし','Scénario · Registre inchangé','Simulación · Registro sin cambios'],
  exclude:['Exclude','排除','排除','除外','Exclure','Excluir'],
  rows:['Check the payments','核对付款','核對付款','支払いを確認','Vérifier les paiements','Comprobar pagos'],
  more:['Show more payments','显示更多付款','顯示更多付款','支払いをもっと見る','Voir plus de paiements','Ver más pagos'],
  prior:['Compared with','对比','對比','比較対象','Par rapport à','Frente a'],
  other:['Other changes','其他变化','其他變化','その他の変化','Autres écarts','Otros cambios'],
  confirmed:['Confirmed','已确认','已確認','確定分','Confirmées','Confirmados'],
  provisional:['Includes provisional payments','含暂定付款','含暫定付款','未確定分を含む','Paiements provisoires inclus','Incluye pagos provisionales'],
  transfers:['Transfers excluded','不含转账','不含轉帳','振替を除く','Virements exclus','Sin transferencias'],
  missing:['No comparable previous period.','无可比较的上期。','無可比較的上期。','比較できる前期がありません。','Aucune période antérieure comparable.','No hay período anterior comparable.'],
  stop:['Stop','停止','停止','停止','Arrêter','Detener'],
  preview:['Review AI request','检查 AI 请求','檢查 AI 請求','AI への送信内容を確認','Vérifier la demande IA','Revisar solicitud de IA'],
  send:['Send once','仅发送一次','僅傳送一次','一度だけ送信','Envoyer une fois','Enviar una vez'],
  cancel:['Cancel','取消','取消','キャンセル','Annuler','Cancelar'],
  charge:['One request may incur a charge. Up to 2,048 output tokens and 30 seconds.','一次请求可能产生费用。最多输出 2,048 个令牌，限时 30 秒。','一次請求可能產生費用。最多輸出 2,048 個權杖，限時 30 秒。','1 回のリクエストに料金がかかる場合があります。出力は最大 2,048 トークン、30 秒まで。','Une requête peut être facturée. Maximum de 2 048 jetons en sortie et 30 secondes.','Una solicitud puede tener coste. Hasta 2048 tokens de salida y 30 segundos.'],
  summary:['Merchant summaries','商户摘要','商戶摘要','加盟店の概要','Résumés des commerçants','Resúmenes de comercios'],
  details:['Transaction details','交易详情','交易詳情','取引明細','Détails des opérations','Detalles de transacciones'],
  reading:['Checking the ledger…','正在核对账本…','正在核對帳本…','記録を確認中…','Vérification du registre…','Comprobando el registro…'],
  waiting:['Waiting for a reply…','等待回复…','等待回覆…','応答を待っています…','En attente de la réponse…','Esperando respuesta…'],
  stopped:['Stopped waiting. The provider may still charge for this request.','已停止等待，服务商仍可能收费。','已停止等候，服務商仍可能收費。','待機を停止しました。料金が発生する場合があります。','Attente interrompue. La demande peut être facturée.','Se detuvo la espera. La solicitud podría tener coste.'],
  done:['Answer ready','回答已就绪','回答已就緒','回答を表示しました','Réponse disponible','Respuesta lista'],
  scope:['The records changed. Reopen Ask from the updated view.','记录已更改，请从更新后的页面重新提问。','記錄已變更，請從更新後的頁面重新提問。','記録が変わりました。最新の画面から開き直してください。','Les données ont changé. Rouvrez la question depuis la vue actualisée.','Los datos cambiaron. Vuelve a preguntar desde la vista actualizada.'],
  coverage:['Choose one currency with complete rates before comparing.','请选择汇率完整的单一币种再比较。','請選擇匯率完整的單一幣別再比較。','レートが揃った通貨を一つ選んでください。','Choisissez une devise avec des taux complets.','Elige una sola divisa con todos los tipos de cambio.'],
  merchant:['Choose a single merchant from the payments to exclude.','请选择一个要排除的商户。','請選擇一個要排除的商戶。','除外する加盟店を一つ選んでください。','Choisissez un seul commerçant à exclure.','Elige un solo comercio para excluir.'],
  global:['Allow transaction details in provider settings before including them here.','请先在服务商设置中允许分享交易详情。','請先在服務商設定中允許分享交易詳情。','先にプロバイダー設定で取引明細を許可してください。','Autorisez les détails dans les réglages du fournisseur.','Permite los detalles en los ajustes del proveedor.'],
  tracking:['Tracking','跟踪','追蹤','追跡','Suivi','Seguimiento'],
  envelope:['Envelope','信封','信封','封筒','Enveloppe','Sobre'],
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
  unknown:['No verified reply. The provider may have charged for this request.','未收到已验证的回复，服务商可能已收费。','未收到已驗證的回覆，服務商可能已收費。','応答を確認できません。料金が発生した可能性があります。','Réponse non vérifiée. La demande a pu être facturée.','Respuesta sin verificar. Es posible que se haya cobrado.'],
} satisfies Record<string,[string,string,string,string,string,string]>;

export function askCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  const t=(key:keyof typeof copy)=>copy[key][index];
  const signed=(amount:number,currency:string)=>formatOriginalAmount(amount,currency,locale);
  const amount=(value:number,currency:string)=>formatMoney(value,currency,{style:'decimal'},locale)+' '+currency;
  function suggestion(evidence:EvidenceScope){
    const category=evidence.selection?.filters.category;
    return evidence.budgetMode&&category?t('left').replace('{}',()=>category):t('changed');
  }
  function scope(evidence:EvidenceScope){
    const selected=evidence.selection;
    if(!selected)return '';
    const dates=analysisPeriodLabel(evidence.day??selected.from,evidence.day??selected.to,locale);
    return [selected.filters.category,evidence.budgetMode&&t(evidence.budgetMode),dates,
      selected.lens==='with_provisional'&&t('provisional')].filter(Boolean).join(' · ');
  }
  function details(evidence:EvidenceScope){
    const selected=evidence.selection;
    if(!selected)return '';
    return [selected.timeZone,selected.reportingCurrency,selected.filters.currency,t(selected.lens==='confirmed'?'confirmed':'provisional'),t('transfers')].filter(Boolean).join(' · ');
  }
  function comparison(answer:AskAnswer){
    const prior=answer.comparison?.previousScope;
    return prior && answer.delta!==null?signed(answer.delta,answer.currency)+' · '+t('prior')+' '+analysisPeriodLabel(prior.from,prior.to,locale):t('missing');
  }
  function plan(budget:NonNullable<AskAnswer['budget']>,total:number,unit:string){
    const {mode,planned,remaining}=budget;
    const funded=mode==='envelope';
    const opening=funded?budgetSum([remaining,total,-planned]):0;
    const basis=budgetBasis(funded,total,planned,opening).map(t).join(' ')
      .replace('{spent}',amount(Math.abs(total),unit)).replace('{planned}',amount(planned,unit)).replace('{opening}',amount(opening,unit));
    const balance=funded?['inFund','short'] as const:['inPlan','over'] as const;
    const outcome=t(balance[Number(remaining<0)]).replace('{remaining}',amount(Math.abs(remaining),unit));
    return {basis,outcome};
  }
  return {t,signed,amount,scope,details,suggestion,comparison,plan};
}

function budgetBasis(funded:boolean,total:number,planned:number,opening:number):(keyof typeof copy)[]{
  if(!opening&&total>=0&&total<=planned)return [funded?'spentFund':'spentPlan'];
  const lines:(keyof typeof copy)[]=[funded?'assignment':'target',total<0?'refund':'net'];
  if(opening)lines.push('opening');
  return lines;
}
