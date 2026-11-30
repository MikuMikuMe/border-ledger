import {analysisBlocks} from '../../shared/analysis-format';
export type AnalysisPreview={provider:'openai'|'anthropic'|'deepseek';endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';comparison?:{from:string;to:string}|null;summary:unknown};
export function AnalysisReview({preview,busy,onSend}:{preview:AnalysisPreview|null;busy:boolean;onSend():void}) {
  if(!preview) return null;
  return <div className="budget-form"><h3>Review before sending</h3><p>{preview.provider} · {preview.model}</p><p>{preview.endpoint}</p><p>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</p><p>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</p><button type="button" disabled={busy} onClick={onSend}>Send for analysis</button></div>;
}
export function AnalysisError({message}:{message:string}) {
  return message?<p role="alert" className="budget-error">{message}</p>:null;
}
export function AnalysisResult({answer}:{answer:string}) {
  return answer?<div aria-live="polite"><h3>Analysis</h3><div className="analysis-result">{analysisBlocks(answer).map((block,index)=>block.kind==='heading'?<h4 key={index}>{block.text}</h4>:<p key={index}>{block.kind==='bullet'?'• ':''}{block.text}</p>)}</div><p>These observations are advisory.</p></div>:null;
}
