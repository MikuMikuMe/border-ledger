import type {CatalogRow} from './i18n';
import {localeTags,type Locale} from './i18n/locales';

const copy={
  left:['Left in the monthly plan','本月计划剩余','本月計畫剩餘','月間予算の残り','Reste du budget mensuel','Disponible del plan mensual'],
  over:['Over the monthly plan','已超出本月计划','已超出本月計畫','月間予算超過','Dépassement du budget mensuel','Exceso del plan mensual'],
  spent:['Spent','已花费','已花費','支出','Dépensé','Gastado'],
  planned:['Planned','计划','計畫','計画','Prévu','Previsto'],
  upcoming:['Expected payments across all categories','所有类别的预计付款','所有類別的預計付款','全カテゴリーの支払予定','Paiements prévus toutes catégories confondues','Pagos previstos de todas las categorías'],
  missing:['Expected payments unavailable','无法获取预计付款','無法取得預計付款','支払予定を取得できません','Paiements prévus indisponibles','Pagos previstos no disponibles'],
  days:['{n} days left','还剩 {n} 天','還剩 {n} 天','残り{n}日','{n} jours restants','Quedan {n} días'],
  tomorrow:['1 day left','还剩 1 天','還剩 1 天','残り1日','1 jour restant','Queda 1 día'],
  today:['Last day','最后一天','最後一天','最終日','Dernier jour','Último día'],
  ended:['Month ended','月份已结束','月份已結束','終了した月','Mois terminé','Mes finalizado'],
  future:['Upcoming month','未来月份','未來月份','今後の月','Mois à venir','Mes futuro'],
  starts:['Your budget starts in {month}. Earlier spending is not counted here.','预算从 {month} 开始，此前的支出不计入。','預算從 {month} 開始，此前的支出不計入。','予算は{month}に始まります。それより前の支出は含まれません。','Votre budget commence en {month}. Les dépenses antérieures ne sont pas comptées ici.','Tu presupuesto empieza en {month}. Los gastos anteriores no se cuentan aquí.'],
  failed:['Could not verify these payments. Refresh and try again.','无法核实这些付款，请刷新后重试。','無法核實這些付款，請重新整理後再試。','支払いを確認できません。更新して再試行してください。','Impossible de vérifier ces paiements. Actualisez et réessayez.','No se pudieron verificar estos pagos. Actualiza y vuelve a intentarlo.'],
  funding:['Envelope balance including carryover','含结转的信封余额','含結轉的信封餘額','繰越を含む封筒残高','Solde de l’enveloppe avec report','Saldo del sobre con remanente'],
  rules:['Target and rollover','目标和结转','目標和結轉','目標と繰越','Objectif et report','Objetivo y remanente'],
  categoryLeft:['Left in the {category} plan','{category} 计划剩余','{category} 計畫剩餘','{category}の予算の残り','Reste du budget {category}','Disponible del plan de {category}'],
  categoryOver:['Over plan for {category}','{category} 超出计划','{category} 超出計畫','{category}の予算超過','Dépassement pour {category}','Exceso en {category}'],
} satisfies Record<string,CatalogRow>;

function progressLabel(remaining:number|null,category?:string){
  const over=remaining!==null&&remaining<0;
  if(category)return over?'categoryOver':'categoryLeft';
  return over?'over':'left';
}
export function budgetCopy(locale:Locale){
  const text=(key:keyof typeof copy)=>copy[key][localeTags.indexOf(locale)];
  function time(period:{days:number|null;today:string;last:string}){
    if(period.days===null)return text('future');
    if(period.today>period.last)return text('ended');
    if(period.days===0)return text('today');
    if(period.days===1)return text('tomorrow');
    return text('days').replace('{n}',String(period.days));
  }
  function heading(remaining:number|null,category?:string){
    return text(progressLabel(remaining,category)).replace('{category}',()=>category??'');
  }
  const starts=(month:string)=>text('starts').replace('{month}',new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')));
  return {text,time,heading,starts};
}
