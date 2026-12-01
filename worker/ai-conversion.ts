import type {ConversionSource} from '../shared/analysis-currency';
import type {D1Database} from './db-types';
import {convertMinorUnits,isFxProviderError,isSupportedFxDate,type ValidatedFxRates} from './fx-rates';
import {warmFxSnapshot} from './ledger-reports';

type Entry={amountMinor:number;currency:string;kind:string;lockDate:string};
const spendingKinds=new Set(['expense','fee','refund']);
const countsAsSpending=(kind:string)=>spendingKinds.has(kind);

async function analysisRate(db:D1Database,date:string) {
  if(!isSupportedFxDate(date)) return null;
  try {return await warmFxSnapshot(db,date);}
  catch(error) {if(isFxProviderError(error))return null;throw error;}
}

function recordConversion(audit:Map<string,ConversionSource>,row:Entry,converted:number|null) {
  const {currency,kind,amountMinor}=row;
  const source=audit.get(currency)??{currency,sourceMinor:0,convertedMinor:0,convertedCount:0,excludedCount:0};
  if(converted===null)source.excludedCount++;
  else {
    const sign=kind==='refund'?-1:1;
    source.sourceMinor+=Math.abs(amountMinor)*sign;
    source.convertedMinor+=Math.abs(converted)*sign;
    source.convertedCount++;
  }
  if(![source.sourceMinor,source.convertedMinor].every(Number.isSafeInteger))throw new RangeError('Analysis amount exceeds safe range');
  audit.set(currency,source);
}

export async function convertAnalysisSpending<T extends Entry>(db:D1Database,input:T[],target:string|null|undefined) {
  const rows:T[]=[],audit=new Map<string,ConversionSource>();
  if(!target)return {rows:input,fx:[]};
  const rates=new Map<string,ValidatedFxRates|null>();
  for(const row of input) {
    if(row.currency===target || !countsAsSpending(row.kind)){rows.push(row);continue;}
    if(!rates.has(row.lockDate))rates.set(row.lockDate,await analysisRate(db,row.lockDate));
    const snapshot=rates.get(row.lockDate);
    const amountMinor=snapshot?convertMinorUnits({amountMinorUnits:row.amountMinor,sourceCurrency:row.currency,targetCurrency:target,rates:snapshot}):null;
    recordConversion(audit,row,amountMinor);
    if(amountMinor!==null)rows.push({...row,amountMinor,currency:target});
  }
  return {rows,fx:[...audit.values()].sort((a,b)=>a.currency.localeCompare(b.currency))};
}
