import {localeTags,type Locale} from './locales';
import {formatDate,formatMoney,formatSigned} from '../../src/domain/format';
import type {Point} from '../pulse-home';

const words={
  spending:['Spending','支出','支出','支出','Dépenses','Gastos'],
  quick:['Quick look','速览','速覽','ひと目で確認','Aperçu','Vista rápida'],
  chart:['Chart','图表','圖表','グラフ','Graphique','Gráfico'],
  ask:['Ask','提问','提問','質問','Demander','Preguntar'],
  through:['Through @','截至@','截至@','@まで','Jusqu’au @','Hasta el @'],
  only:['@ only','仅@','僅@','@のみ','Le @ uniquement','Solo el @'],
  previous:['vs @','相比@','相比@','@との比較','contre @','frente a @'],
  increase:['Why the @ increase?','为何增加了@？','為何增加了@？','なぜ@増えた？','Pourquoi cette hausse de @ ?','¿Por qué aumentó @?'],
  decrease:['Why the @ decrease?','为何减少了@？','為何減少了@？','なぜ@減った？','Pourquoi cette baisse de @ ?','¿Por qué disminuyó @?'],
  compareWeek:['Compare this week’s payments','对比本周付款','比較本週付款','今週の支払いを比較','Comparer les paiements de cette semaine','Comparar los pagos de esta semana'],
  compare:['Compare payments','对比付款','比較付款','支払いを比較','Comparer les paiements','Comparar pagos'],
  other:['Other changes','其他变化','其他變化','その他の変化','Autres variations','Otros cambios'],
  more:['Show more payments','显示更多付款','顯示更多付款','支払いをもっと見る','Afficher plus de paiements','Mostrar más pagos'],
  latest:['Latest payments','最近付款','最近付款','最近の支払い','Derniers paiements','Últimos pagos'],
  all:['See all','查看全部','查看全部','すべて見る','Tout voir','Ver todo'],
  table:['See spending as a table','以表格查看支出','以表格查看支出','支出を表で見る','Voir les dépenses en tableau','Ver los gastos en una tabla'],
  total:['Total so far','目前累计','目前累計','ここまでの合計','Total jusqu’ici','Total hasta ahora'],
  priorTotal:['Earlier total','之前的累计','先前累計','前の期間の累計','Total précédent','Total anterior'],
  earlier:['Earlier','上一页','上一頁','前へ','Précédent','Anterior'],
  later:['Later','下一页','下一頁','次へ','Suivant','Siguiente'],
  daily:['Daily','每天','每天','日別','Jour','Día'],
  weekly:['Weekly','每周','每週','週別','Semaine','Semana'],
  monthly:['Monthly','每月','每月','月別','Mois','Mes'],
  period:['Period','时段','期間','期間','Période','Período'],
  amount:['Amount','金额','金額','金額','Montant','Importe'],
  source:['Source currency','原币种','原幣別','元の通貨','Devise initiale','Moneda original'],
  any:['All currencies','所有币种','所有幣別','すべての通貨','Toutes les devises','Todas las monedas'],
  original:['See original amounts','查看原币金额','查看原幣金額','元の金額を見る','Voir les montants initiaux','Ver importes originales'],
  convert:['Convert to @','换算为@','換算為@','@に換算','Convertir en @','Convertir a @'],
  filters:['Filters','筛选','篩選','絞り込み','Filtres','Filtros'],
  provisional:['Include provisional alerts','包括暂记提醒','包括暫記提醒','仮の通知を含める','Inclure les alertes provisoires','Incluir alertas provisionales'],
  pending:['Provisional','暂记','暫記','仮計上','Provisoire','Provisional'],
  provisionalHelp:['Provisional: a payment from a bank alert that is not confirmed yet.','暂记：来自银行提醒、尚未确认的付款。','暫記：來自銀行提醒、尚未確認的付款。','仮計上：銀行の通知から取り込んだ、未確定の支払いです。','Provisoire : un paiement signalé par une alerte bancaire, pas encore confirmé.','Provisional: un pago de un aviso bancario que aún no está confirmado.'],
  partial:['Total is not complete','合计不完整','合計不完整','合計は一部のみ','Total incomplet','Total incompleto'],
  unavailable:['Can’t convert these amounts yet','暂时无法换算这些金额','暫時無法換算這些金額','これらの金額はまだ換算できません','Conversion impossible pour l’instant','Aún no se pueden convertir estos importes'],
  gap:['No exchange rate','没有汇率','沒有匯率','為替レートなし','Pas de taux de change','Sin tipo de cambio'],
  error:['Could not load spending','无法加载支出','無法載入支出','支出を読み込めません','Chargement impossible','No se pudieron cargar los gastos'],
  loading:['Loading spending…','正在加载支出…','正在載入支出…','支出を読み込み中…','Chargement…','Cargando gastos…'],
  empty:['No spending in this period','此时段无支出','此期間無支出','この期間の支出はありません','Aucune dépense sur la période','Sin gastos en este período'],
  refresh:['Refresh','刷新','重新整理','更新','Actualiser','Actualizar'],
  retry:['Retry','重试','重試','再試行','Réessayer','Reintentar'],
  back:['Back','返回','返回','戻る','Retour','Volver'],
  noComparison:['No earlier period to compare','没有可比较的更早时段','沒有可比較的較早期間','比較できる過去の期間なし','Aucune période antérieure à comparer','No hay período anterior para comparar'],
  missedComparison:['The comparison could not be loaded. Refresh to try again.','无法加载对比，请刷新重试。','無法載入比較，請重新整理再試。','比較を読み込めませんでした。更新してもう一度お試しください。','Comparaison non chargée. Actualisez pour réessayer.','No se pudo cargar la comparación. Actualiza para reintentar.'],
  activity:['View payments','查看付款','查看付款','支払いを見る','Voir les paiements','Ver pagos'],
  refund:['Refund','退款','退款','返金','Remboursement','Reembolso'],
  noPayment:['No payments','无付款','沒有付款','支払いなし','Aucun paiement','Sin pagos'],
  highest:['Highest day','支出最高的一天','支出最高的一天','支出が最も多い日','Jour le plus élevé','Día de mayor gasto'],
  everything:['All activity on this date','当天全部交易','當天全部交易','この日のすべての取引','Toute l’activité de cette date','Toda la actividad de esta fecha'],
  everythingRange:['All activity for these dates','这些日期的全部交易','這些日期的全部交易','この期間のすべての取引','Toute l’activité de ces dates','Toda la actividad de estas fechas'],
  whatChanged:['What changed?','有什么变化？','有什麼變化？','何が変わった？','Qu’est-ce qui a changé ?','¿Qué cambió?'],
  included:['Included spending','计入的支出','計入的支出','対象の支出','Dépenses incluses','Gastos incluidos'],
  rose:['@ spending rose by #.','@支出增加了#。','@支出增加了#。','@の支出が#増えました。','@ : dépenses en hausse de #.','@: el gasto subió #.'],
  fell:['@ spending fell by #.','@支出减少了#。','@支出減少了#。','@の支出が#減りました。','@ : dépenses en baisse de #.','@: el gasto bajó #.'],
  otherFlat:['Other spending was flat overall.','其他支出总体持平。','其他支出整體持平。','その他の支出は全体で横ばいです。','Les autres dépenses sont restées stables.','El resto del gasto se mantuvo estable.'],
  otherRose:['Other spending rose by @.','其他支出增加了@。','其他支出增加了@。','その他の支出は@増えました。','Les autres dépenses ont augmenté de @.','El resto del gasto subió @.'],
  otherFell:['Other spending fell by @.','其他支出减少了@。','其他支出減少了@。','その他の支出は@減りました。','Les autres dépenses ont baissé de @.','El resto del gasto bajó @.'],
  see:['See payments','查看付款','查看付款','支払いを見る','Voir les paiements','Ver pagos'],
  compareBelow:['Compare the payments below.','对比以下付款。','比較以下付款。','下の支払いを比べてください。','Comparez les paiements ci-dessous.','Compara los pagos de abajo.'],
  difference:['@ difference','@差额','@差額','@の差額','Écart : @','Diferencia: @'],
  askAbout:['Ask about it','问问详情','問問詳情','これについて質問','Poser une question','Preguntar sobre esto'],
  followUp:['Ask a follow-up','继续提问','繼續提問','続けて質問','Poser une autre question','Hacer otra pregunta'],
  done:['Done for now','先到这里','先到這裡','今はここまで','Terminé','Listo por ahora'],
  hidden:['Amounts hidden','金额已隐藏','金額已隱藏','金額を隠しています','Montants masqués','Importes ocultos'],
  unchanged:['Your records are unchanged.','你的记录没有变化。','你的紀錄沒有變化。','記録は変わっていません。','Vos données sont inchangées.','Tus registros no han cambiado.'],
  show:['Show amounts','显示金额','顯示金額','金額を表示','Afficher les montants','Mostrar importes'],
  updated:['Report updated @','报表更新于@','報表更新於@','レポート更新 @','Rapport mis à jour à @','Informe actualizado a las @'],
} as const satisfies Record<string,readonly [string,string,string,string,string,string]>;

type Period={from:string;to:string};
const dayNumber=(day:string)=>Number(day.slice(8));

function severalYears(...days:string[]){
  return new Set(days.map(day=>day.slice(0,4))).size>1;
}

function sameMonth(locale:Locale,from:string,to:string,withYear:boolean){
  const label=(day:string)=>formatDate(day,withYear?{year:'numeric'}:undefined,locale);
  if(locale==='fr'||locale==='es')return dayNumber(from)+'–'+label(to);
  if(locale==='en')return formatDate(from,undefined,locale)+'–'+dayNumber(to)+(withYear?', '+from.slice(0,4):'');
  return label(from)+(locale==='ja'?'～':'至')+dayNumber(to)+'日';
}

function compactDates(locale:Locale,scope?:Period){
  return (from:string,to:string)=>{
    const showYear=severalYears(from,to,...(scope?[scope.from,scope.to]:[]));
    const label=(day:string)=>formatDate(day,showYear?{year:'numeric'}:undefined,locale);
    if(from===to)return label(from);
    if(from.slice(0,7)!==to.slice(0,7))return label(from)+' – '+label(to);
    return sameMonth(locale,from,to,showYear);
  };
}

function chartDates(locale:Locale,scope?:Period){
  const shortDate=(day:string)=>formatDate(day,undefined,locale);
  const dated=(day:string)=>formatDate(day,{year:'numeric'},locale);
  const date=scope&&severalYears(scope.from,scope.to)?dated:shortDate;
  const period=(from:string,to:string)=>severalYears(from,to)
    ?dated(from)+' – '+dated(to):from===to?date(from):date(from)+' – '+date(to);
  const monthYear=(day:string)=>formatDate(day,{year:'numeric',day:undefined},locale);
  const compactPeriod=compactDates(locale,scope);
  return {date,shortDate,dated,period,compactPeriod,monthYear,dayNumber};
}

function changeCopy(text:(key:keyof typeof words,value?:string)=>string,round:(value:number,unit:string)=>string){
  const headline=({name,deltaMinor}:{name:string;deltaMinor:number},unit:string)=>
    // The amount goes in first: a shop name can hold a # of its own.
    text(deltaMinor<0?'fell':'rose','@').replace('#',()=>round(deltaMinor,unit)).replace('@',()=>name);
  const others=(value:number,unit:string)=>value?text(value<0?'otherFell':'otherRose',round(value,unit)):text('otherFlat');
  return {headline,others};
}

export function homeCopy(locale:Locale,scope?:Period){
  const index=localeTags.indexOf(locale);
  const text=(key:keyof typeof words,value='')=>words[key][index].replace('@',()=>value);
  const dates=chartDates(locale,scope),{date,period}=dates;
  const amount=(value:number,unit:string)=>formatMoney(value,unit,{style:'decimal'},locale);
  const headlineAmount=(value:number,unit:string)=>amount(value,unit).replace(/[.,]00$/,'');
  const money=(value:number|null,unit:string)=>value===null?'—':amount(value,unit)+' '+unit;
  const signed=(value:number,unit:string)=>formatSigned(value,unit,locale);
  const summary=(point:Point,unit:string)=>[
    text('through',date(point.end))+' · '+money(point.throughMinor,unit),
    (point.date===point.end?text('only',date(point.date)):period(point.date,point.end))+' · '+money(point.amountMinor,unit),
  ];
  const highest=(day:{date:string;amountMinor:number},unit:string)=>[text('highest'),date(day.date),amount(day.amountMinor,unit)+'\u00a0'+unit].join(' · ');
  const lane=(unit:string,totals?:Readonly<Record<string,number|null>>|null)=>totals&&totals[unit]!==null?unit+'\u00a0·\u00a0'+amount(totals[unit]??0,unit):unit;
  const round=(value:number,unit:string)=>unit+'\u00a0'+headlineAmount(Math.abs(value),unit);
  return {text,...changeCopy(text,round),...dates,amount,headlineAmount,money,signed,summary,highest,lane};
}
export type HomeCopy=ReturnType<typeof homeCopy>;
