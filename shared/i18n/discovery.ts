import {askCopy} from './ask';
import {settingsCopy} from './pulse-settings';
import {localeTags,type Locale} from './locales';
import type {AskDiscoveries} from '../ask-discovery-session';
import type {DiscoveryResult} from '../ask-discovery';
import type {ReportEvidenceRow} from '../report-evidence';

const labels={
  invite:['Did one payment change your top category?','一笔付款改变了支出最多的类别吗？','一筆付款改變了支出最多的類別嗎？','支払い1件で支出の首位が変わった？','Un paiement a-t-il changé la catégorie en tête ?','¿Un pago cambió tu categoría principal?'],
  basis:['Without {payment}, {category} would total {before}.','不计这笔 {payment} 的付款，{category} 总计为 {before}。','不計這筆 {payment} 的付款，{category} 總計為 {before}。','{payment} の支払いを除くと、{category} は {before} です。','Sans ce paiement de {payment}, le total pour {category} serait de {before}.','Sin ese pago de {payment}, el total de {category} sería {before}.'],
  ahead:['{a} leads {b}.','{a} 超过了 {b}。','{a} 超過了 {b}。','{a} が {b} を上回っています。','{a} devance {b}.','{a} supera a {b}.'],
  updated:['Your saved comparison changed','你保存的对比有变化','你儲存的比較有變化','保存した比較が変わりました','Votre comparaison a changé','Tu comparación ha cambiado'],
  evidence:['Check the numbers','核对金额','核對金額','金額を確認','Vérifier les montants','Comprobar las cifras'],
  save:['See if it holds','看看能否保持领先','看看能否保持領先','首位が続くか確認','Suivre ce classement','Seguir la comparación'],
  savedQuestion:['Saved comparison','已保存的对比','已儲存的比較','保存した比較','Comparaison enregistrée','Comparación guardada'],
  until:['Show one update here if the totals change before {}. No notifications.','{} 前若总额有变化，在此显示一次。不会发送通知。','{} 前若總額有變化，在此顯示一次。不會傳送通知。','{} までに合計が変わると、ここに一度だけ表示します。通知はありません。','Afficher ici un seul changement des totaux avant le {}, sans notification.','Mostrar aquí un cambio de totales antes del {}, sin notificaciones.'],
  help:['Compare spending after refunds, here in Ask. Your choice lasts 90 days across devices. No AI request.','在此比较扣除退款后的支出。选择会跨设备保存 90 天。不会调用 AI。','在此比較扣除退款後的支出。選擇會跨裝置儲存 90 天。不會呼叫 AI。','返金後の支出をここで比較します。設定は端末間で90日間有効です。AIには送信しません。','Comparez vos dépenses nettes ici. Ce choix reste actif 90 jours sur vos appareils. Aucun envoi à une IA.','Compara aquí tus gastos tras los reembolsos. Tu elección dura 90 días en tus dispositivos. No se envía nada a la IA.'],
  less:['Fewer like this','减少此类内容','減少這類內容','この種類を減らす','Voir moins de suggestions','Ver menos sugerencias'],
  dismiss:['Dismiss','忽略','略過','閉じる','Masquer','Descartar'],
  dismissed:['Hidden for this visit','本次访问不再显示','本次瀏覽不再顯示','今回は非表示','Masqué pour cette visite','Oculto durante esta visita'],
  forgotten:['Comparison forgotten','已忘记对比','已忘記比較','比較を削除しました','Comparaison oubliée','Comparación olvidada'],
} satisfies Record<string,[string,string,string,string,string,string]>;

export const discoveryModes=['question','fact','fewer','off'] as const;
export function discoveryCopy(locale:Locale){
  const index=localeTags.indexOf(locale);
  const label=(key:keyof typeof labels)=>labels[key][index];
  const {text}=settingsCopy(locale);
  const {amount,signed,t}=askCopy(locale);
  const date=(seconds:number)=>new Date(seconds*1000).toLocaleString(locale);
  function details({first,second,purchase,without,currency}:DiscoveryResult){
    const headline=label('ahead').replace('{a}',first.name).replace('{b}',second.name);
    const baseline=purchase&&without!==undefined?label('basis').replace('{payment}',amount(purchase.convertedMinorUnits!,currency))
      .replace('{category}',first.name).replace('{before}',amount(without,currency)):null;
    const totals=[first,second].map(item=>item.name+' · '+amount(item.amount,currency));
    return {headline,baseline,totals};
  }
  function row(item:ReportEvidenceRow,currency:string){
    const original=signed(-item.spendingMinorUnits,item.currency);
    const converted=item.currency===currency?'':' · '+signed(-item.convertedMinorUnits!,currency);
    return [item.date,item.merchant,item.category,original+converted].join(' · ');
  }
  function status({status}:AskDiscoveries){
    if(!status)return '';
    return status==='dismissed'||status==='forgotten'?label(status):text(status);
  }
  return {label,text,details,row,status,more:t('more'),until:(seconds:number)=>label('until').replace('{}',date(seconds)),
    expires:(seconds:number)=>text('expires')+' · '+date(seconds)};
}
