import {localeTags,type Locale} from './locales';
import {analysisPeriodLabel} from '../spending-comparison';
import type {EvidenceScope} from '../pulse-navigation';

// Apart from the rest of Ask's text, because the web's first download needs only this.
export const scopeCopy={
  envelope:['Envelope','信封','信封','封筒','Enveloppe','Sobre'],
  tracking:['Tracking','跟踪','追蹤','追跡','Suivi','Seguimiento'],
  payment:['One payment','一笔付款','一筆付款','支払い1件','Un seul paiement','Un solo pago'],
  provisional:['Includes provisional payments','含暂定付款','含暫定付款','未確定分を含む','Paiements provisoires inclus','Incluye pagos provisionales'],
} satisfies Record<string,[string,string,string,string,string,string]>;

export function scopeLabel(locale:Locale,{selection,budgetMode,day,throughDay,paymentId}:EvidenceScope){
  if(!selection)return '';
  const t=(key:keyof typeof scopeCopy)=>scopeCopy[key][localeTags.indexOf(locale)];
  const dates=analysisPeriodLabel(day??selection.from,throughDay??day??selection.to,locale);
  return [paymentId&&t('payment'),selection.filters.category,budgetMode&&t(budgetMode),dates,
    selection.lens==='with_provisional'&&t('provisional')].filter(Boolean).join(' · ');
}
