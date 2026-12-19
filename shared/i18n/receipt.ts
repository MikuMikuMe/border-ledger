import {localeTags,type Locale} from './locales';

const labels={
  privacy:['Scans stay on this device unless you choose to share them.','除非你选择分享，否则扫描内容只留在此设备上。','除非你選擇分享，否則掃描內容只留在此裝置上。','共有を選ぶまで、スキャン内容はこの端末内に留まります。','Les reçus restent sur cet appareil sauf si vous choisissez de les partager.','Los recibos se quedan en este dispositivo hasta que decidas compartirlos.'],
  rescan:['Scan again','重新扫描','重新掃描','もう一度スキャン','Numériser à nouveau','Volver a escanear'],
  review:['On the receipt','收据上的信息','收據上的資訊','レシートの内容','Sur le reçu','En el recibo'],
  verify:['Check amount','核对金额','核對金額','金額を確認','Vérifier le montant','Revisar el importe'],
} as const;

export function receiptLabel(locale:Locale,key:keyof typeof labels) {
  return labels[key][localeTags.indexOf(locale)];
}
