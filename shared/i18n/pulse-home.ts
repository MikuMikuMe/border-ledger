import {localeTags,type Locale} from './locales';
import {formatDate,formatMoney} from '../../src/domain/format';
import type {Point} from '../pulse-home';

const words={
  spending:['Spending','支出','支出','支出','Dépenses','Gastos'],
  quick:['Quick look','速览','速覽','概要','Aperçu','Resumen'],
  chart:['Chart','图表','圖表','グラフ','Graphique','Gráfico'],
  ask:['Ask','提问','提問','質問','Demander','Preguntar'],
  through:['Through @','截至@','截至@','@まで','Jusqu’au @','Hasta el @'],
  only:['@ only','仅@','僅@','@のみ','Le @ uniquement','Solo el @'],
  previous:['vs @','相比@','相比@','@との比較','contre @','frente a @'],
  increase:['Why the @ increase?','为何增加了@？','為何增加了@？','なぜ@増えた？','Pourquoi cette hausse de @ ?','¿Por qué aumentó @?'],
  decrease:['Why the @ decrease?','为何减少了@？','為何減少了@？','なぜ@減った？','Pourquoi cette baisse de @ ?','¿Por qué disminuyó @?'],
  compare:['Compare payments','对比付款','比較付款','支払いを比較','Comparer les paiements','Comparar pagos'],
  other:['Other changes','其他变化','其他變化','その他の変化','Autres variations','Otros cambios'],
  more:['Show more payments','显示更多付款','顯示更多付款','支払いをもっと見る','Afficher plus de paiements','Mostrar más pagos'],
  latest:['Latest payments','最近付款','最近付款','最近の支払い','Derniers paiements','Últimos pagos'],
  all:['See all','查看全部','查看全部','すべて見る','Tout voir','Ver todo'],
  table:['View spending data table','查看支出明细表','查看支出明細表','支出の表を見る','Afficher le tableau','Ver tabla de gastos'],
  total:['Cumulative','累计','累計','累計','Cumul','Acumulado'],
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
  filters:['Report filters','报表筛选','報表篩選','レポートの絞り込み','Filtres du rapport','Filtros del informe'],
  provisional:['Include provisional alerts','包括暂记提醒','包括暫記提醒','仮の通知を含める','Inclure les alertes provisoires','Incluir alertas provisionales'],
  pending:['Provisional','暂记','暫記','仮計上','Provisoire','Provisional'],
  partial:['Partial conversion','部分已换算','部分已換算','一部のみ換算済み','Conversion partielle','Conversión parcial'],
  unavailable:['Conversion unavailable','无法换算','無法換算','換算できません','Conversion indisponible','Conversión no disponible'],
  gap:['Rate unavailable','汇率缺失','匯率缺失','レートなし','Taux indisponible','Tipo no disponible'],
  error:['Could not load spending','无法加载支出','無法載入支出','支出を読み込めません','Chargement impossible','No se pudieron cargar los gastos'],
  loading:['Loading spending…','正在加载支出…','正在載入支出…','支出を読み込み中…','Chargement…','Cargando gastos…'],
  empty:['No spending in this period','此时段无支出','此期間無支出','この期間の支出はありません','Aucune dépense sur la période','Sin gastos en este período'],
  refresh:['Refresh','刷新','重新整理','更新','Actualiser','Actualizar'],
  retry:['Retry','重试','重試','再試行','Réessayer','Reintentar'],
  back:['Back','返回','返回','戻る','Retour','Volver'],
  noComparison:['No comparable period','无可对比时段','沒有可比較的期間','比較できる期間なし','Pas de période comparable','Sin período comparable'],
  activity:['View payments','查看付款','查看付款','支払いを見る','Voir les paiements','Ver pagos'],
  refund:['Refund','退款','退款','返金','Remboursement','Reembolso'],
  noPayment:['No payments','无付款','沒有付款','支払いなし','Aucun paiement','Sin pagos'],
  updated:['Updated @','更新于@','更新於@','@に更新','Mis à jour à @','Actualizado a las @'],
} as const satisfies Record<string,readonly [string,string,string,string,string,string]>;

type Period={from:string;to:string};
const dayNumber=(day:string)=>Number(day.slice(8));

function sameMonth(locale:Locale,from:string,to:string,withYear:boolean){
  const label=(day:string)=>formatDate(day,withYear?{year:'numeric'}:undefined,locale);
  if(locale==='fr'||locale==='es')return dayNumber(from)+'–'+label(to);
  if(locale==='en')return formatDate(from,undefined,locale)+'–'+dayNumber(to)+(withYear?', '+from.slice(0,4):'');
  return label(from)+(locale==='ja'?'～':'至')+dayNumber(to)+'日';
}

function compactDates(locale:Locale,scope?:Period){
  return (from:string,to:string)=>{
    const year=from.slice(0,4);
    const showYear=year!==to.slice(0,4)||!!scope&&(!scope.from.startsWith(year)||!scope.to.startsWith(year));
    const label=(day:string)=>formatDate(day,showYear?{year:'numeric'}:undefined,locale);
    if(from===to)return label(from);
    if(from.slice(0,7)!==to.slice(0,7))return label(from)+' – '+label(to);
    return sameMonth(locale,from,to,showYear);
  };
}

function chartDates(locale:Locale,scope?:Period){
  const shortDate=(day:string)=>formatDate(day,undefined,locale);
  const dated=(day:string)=>formatDate(day,{year:'numeric'},locale);
  const date=scope&&scope.from.slice(0,4)!==scope.to.slice(0,4)?dated:shortDate;
  const period=(from:string,to:string)=>from.slice(0,4)!==to.slice(0,4)
    ?dated(from)+' – '+dated(to):from===to?date(from):date(from)+' – '+date(to);
  const monthYear=(day:string)=>formatDate(day,{year:'numeric',day:undefined},locale);
  const compactPeriod=compactDates(locale,scope);
  return {date,shortDate,dated,period,compactPeriod,monthYear,dayNumber};
}

export function homeCopy(locale:Locale,scope?:Period){
  const index=localeTags.indexOf(locale);
  const text=(key:keyof typeof words,value='')=>words[key][index].replace('@',()=>value);
  const dates=chartDates(locale,scope),{date,period}=dates;
  const amount=(value:number,unit:string)=>formatMoney(value,unit,{style:'decimal'},locale);
  const money=(value:number|null,unit:string)=>value===null?'—':amount(value,unit)+' '+unit;
  const signed=(value:number,unit:string)=>(value>0?'+':value<0?'−':'')+unit+' '+amount(Math.abs(value),unit);
  const summary=(point:Point,unit:string)=>[
    text('through',date(point.end))+' · '+money(point.throughMinor,unit),
    (point.date===point.end?text('only',date(point.date)):period(point.date,point.end))+' · '+money(point.amountMinor,unit),
  ];
  return {text,...dates,amount,money,signed,summary};
}
export type HomeCopy=ReturnType<typeof homeCopy>;
