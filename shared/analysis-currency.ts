import {formatMoney} from '../src/domain/format';

export type ConversionSource = {currency:string;sourceMinor:number;convertedMinor:number;convertedCount:number;excludedCount:number};
export type AnalysisFx = {current:ConversionSource[];previous:ConversionSource[]};

function periodNote(label:string,sources:ConversionSource[],target:string) {
  const money=(amount:number,currency:string)=>formatMoney(amount,currency,{currencyDisplay:'code'});
  const converted=sources.filter(source=>source.convertedCount>0)
    .map(source=>money(source.sourceMinor,source.currency)+' → '+money(source.convertedMinor,target));
  const missing=sources.filter(source=>source.excludedCount>0).map(source=>source.currency);
  return [
    ...(converted.length?[label+': '+converted.join(' · ')+' at dated rates.']:[]),
    ...(missing.length?[label+': entries in '+missing.join(', ')+' without a rate are excluded.']:[]),
  ];
}

export function analysisFxNotes(fx:AnalysisFx|undefined,currency:string|null|undefined) {
  if(!fx || !currency) return [];
  return [...periodNote('This period',fx.current,currency),...periodNote('Previous period',fx.previous,currency)];
}

export function hasExcludedConversion(sources:ConversionSource[]) {
  return sources.some(source=>source.excludedCount>0);
}
