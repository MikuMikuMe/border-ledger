import {spendingComparisonText,type SpendingComparison} from '../../shared/spending-comparison';
import {analysisBlocks} from '../../shared/analysis-format';
export type AnalysisPreview={provider:'openai'|'anthropic'|'deepseek';endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';comparison?:SpendingComparison|null;summary:unknown};
export function AnalysisReview({preview,busy,onSend}:{preview:AnalysisPreview|null;busy:boolean;onSend(preview:AnalysisPreview):void}) {
  if(!preview) return busy?<p role="status">Preparing the request…</p>:null;
  return <div className="budget-form"><h3>Review before sending</h3><p>{preview.provider} · {preview.model}</p><p>{preview.endpoint}</p><p>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</p><p>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</p><button type="button" disabled={busy} onClick={()=>onSend(preview)}>{busy?'Generating observations…':'Send for analysis'}</button></div>;
}
export function AnalysisError({message}:{message:string}) {
  return message?<p role="alert" className="budget-error">{message}</p>:null;
}
export function AnalysisResult({answer}:{answer:string}) {
  return answer?<div aria-live="polite"><h2>AI observations</h2><div className="analysis-result">{analysisBlocks(answer).map((block,index)=>block.kind==='heading'?<h3 key={index}>{block.text}</h3>:<p key={index}>{block.kind==='bullet'?'• ':''}{block.text}</p>)}</div><p>These observations are advisory.</p></div>:null;
}

export function SpendingChanges({preview}:{preview:AnalysisPreview|null}) {
  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const summaries=spendingComparisonText(comparison);
  return <section className="analysis-changes">
    <h2>What changed</h2>
    <p>{from} to {to} vs {comparison.from} to {comparison.to}</p>
    {summaries.length===0 && <p>No confirmed spending recorded in these periods.</p>}
    {summaries.map(({currency,total,changes})=><div key={currency} className="analysis-currency">
      <h3>{currency} spending</h3><p>{total}</p>
      {changes.length>0 && <ul>{changes.map(row=><li key={row.category}>
        <div><strong>{row.category}</strong><span>{row.change}</span></div>
        <p>{row.amounts}</p>
      </li>)}</ul>}
    </div>)}
  </section>;
}
