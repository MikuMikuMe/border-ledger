import {localeTags,type Locale} from './locales';

const labels={
  rescan:['Scan again','重新扫描','重新掃描','もう一度スキャン','Numériser à nouveau','Volver a escanear'],
  review:['On the receipt','收据上的信息','收據上的資訊','レシートの内容','Sur le reçu','En el recibo'],
  verify:['Check amount','核对金额','核對金額','金額を確認','Vérifier le montant','Revisar el importe'],
} as const;

export function receiptLabel(locale:Locale,key:keyof typeof labels) {
  return labels[key][localeTags.indexOf(locale)];
}
