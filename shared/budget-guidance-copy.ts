import {formatMoney,formatDate} from '../src/domain/format';
import {analysisPeriodLabel} from './spending-comparison';
import type {CatalogRow} from './i18n';
import {localeTags,type Locale} from './i18n/locales';
import type {Guide} from './budget-guidance';

const labels={
  check:['Check the numbers','核对金额','核對金額','金額を確認','Vérifier les montants','Revisar las cifras'],
  saved:['Saved','已保存','已儲存','保存済み','Enregistré','Guardado'],
  checking:['Checking the plan and payments…','正在核对计划和付款…','正在核對計畫和付款…','予算と支払いを確認中…','Vérification du budget et des paiements…','Revisando el plan y los pagos…'],
  changed:['Reopen this month to check the latest plan and payments.','请重新打开本月预算，核对最新计划和付款。','請重新開啟本月預算，核對最新計畫和付款。','今月の予算を開き直し、最新の計画と支払いを確認してください。','Rouvrez ce mois pour vérifier le budget et les paiements à jour.','Vuelve a abrir este mes para verificar el plan y los pagos actualizados.'],
  goal:['Set a monthly amount to try a scenario.','请先设置月度金额，再试算。','請先設定月度金額，再試算。','試算するには月額を設定してください。','Fixez un montant mensuel pour simuler un changement.','Define una cantidad mensual para probar un escenario.'],
  fx:['Check the missing rates in counted transactions before trying a scenario.','请先在计入的交易中核对缺失的汇率。','請先在計入的交易中核對缺少的匯率。','試算の前に集計対象取引の不足レートを確認してください。','Vérifiez les taux manquants dans les opérations comptabilisées avant de simuler.','Revisa los tipos de cambio que faltan en las transacciones incluidas antes de simular.'],
  recent:['Already included','已计入','已計入','計上済み','Déjà inclus','Ya incluido'],
  refund:['Refunds deducted','已扣除退款','已扣除退款','返金を差し引き済み','Remboursements déduits','Reembolsos descontados'],
  pending:['Pending payments excluded','未计入待处理的付款','未計入待處理的付款','保留中の支払いは除外','Paiements en attente exclus','Pagos pendientes excluidos'],
  forecast:['Tracking shows a forecast. It does not measure available cash.','跟踪模式仅显示预测，不代表可用现金。','追蹤模式僅顯示預測，不代表可用現金。','追跡モードは予測です。利用可能な現金とは異なります。','Le suivi donne une prévision. Les liquidités disponibles peuvent différer.','El seguimiento muestra una previsión. El efectivo disponible puede variar.'],
  carried:['Envelope with carryover','含结转的信封余额','含結轉的信封餘額','繰越を含む封筒残高','Enveloppe avec report','Sobre con remanente'],
  cash:['Cash across all categories','所有类别的现金','所有類別的現金','全カテゴリーの現金','Liquidités toutes catégories','Efectivo de todas las categorías'],
  unknown:['Current cash unavailable','暂无当前现金余额','目前現金餘額無法取得','現金残高を取得できません','Liquidités indisponibles','Efectivo actual no disponible'],
  income:['Next expected income','下次预计收入','下次預計收入','次の収入予定','Prochaine rentrée prévue','Próximo ingreso previsto'],
  uncertain:['Unconfirmed bills are excluded. Check Recurring payments.','未计入未确认的账单，请核对定期付款。','未計入未確認的帳單，請核對定期付款。','未確定の請求は除外しています。定期支払いをご確認ください。','Factures non confirmées exclues. Vérifiez les paiements récurrents.','Se excluyen las facturas sin confirmar. Revisa los pagos recurrentes.'],
  foreign:['Different currency, kept separate','币种不同，单独列出','幣別不同，分開列出','異なる通貨のため別に表示','Autre devise, montant séparé','Otra moneda, importe separado'],
  short:['A comparison needs three complete months of confirmed payments.','需要三个完整月的已确认付款才能比较。','需要三個完整月的已確認付款才能比較。','比較には確定した支払いが3か月分必要です。','La comparaison nécessite trois mois complets de paiements confirmés.','La comparación requiere tres meses completos de pagos confirmados.'],
  history:['Previous full months','前三个完整月','前三個完整月','直近3か月の実績','Derniers mois complets','Últimos meses completos'],
  peak:['Largest payment in the highest month','最高支出月的最大付款','最高支出月的最大付款','支出が最も多い月の最大の支払い','Plus gros paiement du mois le plus élevé','Mayor pago del mes de mayor gasto'],
  what:['What if…','试算','試算','もしも…','Et si…','¿Y si…?'],
  reserve:['Reserve a separate bill here','在此类别为另一笔账单预留','在此類別為另一筆帳單預留','このカテゴリーで別の請求に取り置く','Réserver ici pour une facture distincte','Reservar aquí para otra factura'],
  omit:['Leave out one purchase','少算一笔消费','少算一筆消費','購入を1件除く','Retirer un achat','Excluir una compra'],
  left:['Plan balance in this scenario','试算后的计划余额','試算後的計畫餘額','試算後の予算残高','Solde prévu dans ce scénario','Saldo del plan en este escenario'],
  unchanged:['Your plan and payments stay unchanged.','计划和付款保持不变。','計畫和付款維持不變。','予算と支払いは変更されません。','Le budget et les paiements restent inchangés.','El plan y los pagos no cambian.'],
  discard:['Discard scenario','放弃试算','捨棄試算','試算を破棄','Annuler la simulation','Descartar escenario'],
} satisfies Record<string,CatalogRow>;

export function guideCopy(locale:Locale){
  const text=(key:keyof typeof labels)=>labels[key][localeTags.indexOf(locale)];
  const money=(n:number,unit:string)=>formatMoney(n,unit,{style:'decimal'},locale)+' '+unit;
  const item=(row:{merchant:string;date:string;amount:number},unit:string)=>[row.merchant,formatDate(row.date,undefined,locale),money(row.amount,unit)].join(' · ');
  const option=(row:Guide['choices'][number],unit:string)=>text(row.kind)+' · '+item(row,unit);
  function history({history,currency}:Guide){
    if(history.length!==3)return [text('short')];
    const lines=history.map(month=>month.month+' · '+money(month.amount,currency));
    const top=history.reduce((a,b)=>a.amount>b.amount?a:b);
    const row=top.largest;
    if(row.convertedMinorUnits!>0&&history.some(m=>m.amount<top.amount)){
      lines.push(text('peak')+' · '+item({...row,amount:row.convertedMinorUnits!},currency));
    }
    return [text('history'),...lines];
  }
  function basis({cash,currency,plan}:Guide){
    if(plan.mode==='tracking')return [text('forecast')];
    const funds=cash==null?text('unknown'):text('cash')+' · '+money(cash,currency);
    return [text('carried')+' · '+money(plan.remaining,currency),funds];
  }
  function facts(guide:Guide){
    const {recent,refunds,pending,currency,from,to,zone,income,foreign,uncertain}=guide;
    const lines=[analysisPeriodLabel(from,to,locale)+' · '+zone];
    if(recent)lines.push(text('recent')+' · '+analysisPeriodLabel(recent.from,recent.to,locale)+' · '+money(recent.amount,currency));
    if(refunds)lines.push(text('refund')+' · '+money(refunds,currency));
    if(pending)lines.push(text('pending')+' · '+pending);
    lines.push(...basis(guide));
    if(income)lines.push(text('income')+' · '+item(income,income.currency));
    if(uncertain)lines.push(text('uncertain'));
    for(const bill of foreign)lines.push(text('foreign')+' · '+item(bill,bill.currency));
    return lines;
  }
  return {text,money,option,facts,history};
}
