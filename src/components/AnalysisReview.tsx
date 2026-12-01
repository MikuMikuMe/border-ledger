import type {AnalysisReportData} from '../../shared/analysis-report';
import {analysisPeriodLabel,spendingComparisonText} from '../../shared/spending-comparison';
import {analysisBlocks,observationParts,type AnalysisBlock} from '../../shared/analysis-format';
export type AnalysisPreview={provider:'openai'|'anthropic'|'deepseek';endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';summary:unknown} & AnalysisReportData;
export function AnalysisReview({preview,busy,onSend}:{preview:AnalysisPreview|null;busy:boolean;onSend(preview:AnalysisPreview):void}) {
  if(!preview) return busy?<p role="status">Preparing the request…</p>:null;
  return <div className="budget-form"><h3>Review before sending</h3><p>{preview.provider} · {preview.model}</p><p>{preview.endpoint}</p><p>{preview.from} to {preview.to} · {preview.detail?'Transaction details':'Aggregated summaries'}</p><p>Your selected provider will receive this financial information.{preview.comparison?` Includes category totals for ${preview.comparison.from} to ${preview.comparison.to} for comparison.`:''}{preview.merchantPatterns==='share'?' Includes merchant names, totals and payment counts from the selected dates.':''}{preview.detail?' Transaction details include dates, merchants, amounts, categories, accounts, notes, and sources.':''}</p><button type="button" disabled={busy} onClick={()=>onSend(preview)}>{busy?'Generating observations…':'Send for analysis'}</button></div>;
}
export function AnalysisError({message}:{message:string}) {
  return message?<p role="alert" className="budget-error">{message}</p>:null;
}
function Observation({block}:{block:AnalysisBlock}) {
  if(block.kind==='heading') return <h3>{block.text}</h3>;
  return <p className={block.kind==='bullet'?'analysis-bullet':undefined}>
    <span>{observationParts(block).map((part,index)=>part.bold?<strong key={index}>{part.text}</strong>:part.text)}</span>
  </p>;
}

export function AnalysisResult({answer}:{answer:string}) {
  return <section className="analysis-observations" aria-live="polite">
    <h2>AI observations</h2>
    <div className="analysis-result">{analysisBlocks(answer).map((block,index)=><Observation key={index} block={block}/>)}</div>
    <p className="analysis-muted">These observations are advisory.</p>
  </section>;
}

function PeriodAmount({label,amount}:{label:string;amount:string}) {
  return <div className="analysis-period-amount"><span className="analysis-muted">{label}</span><strong>{amount}</strong></div>;
}

function CurrencySpending({line}:{line:ReturnType<typeof spendingComparisonText>[number]}) {
  return <section className="analysis-currency">
    <h3>{line.currency} spending</h3>
    <div className="analysis-period-totals">
      <PeriodAmount label="This period" amount={line.current}/>
      {line.previous===null
        ? <span className="analysis-muted">No spending recorded last period</span>
        : <PeriodAmount label="Previous period" amount={line.previous}/>}
    </div>
    {line.changes.length>0 && <ul>{line.changes.map(row=><li key={row.category}>
      <div><strong>{row.category}</strong><span className="analysis-muted">{row.amounts}</span></div>
      <div className="analysis-movement">
        <strong className={row.rising?'analysis-up':'analysis-down'}>{row.change}</strong>
        <span className="analysis-muted">{row.difference}</span>
      </div>
    </li>)}</ul>}
  </section>;
}

export function SpendingChanges({preview}:{preview:AnalysisPreview|null}) {
  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const summaries=spendingComparisonText(comparison);
  return <section className="analysis-changes">
    <header>
      <h2>Spending changes</h2>
      <p className="analysis-muted">{analysisPeriodLabel(from,to)} vs {analysisPeriodLabel(comparison.from,comparison.to)}</p>
    </header>
    {summaries.length===0 && <p>No confirmed spending in these periods.</p>}
    {summaries.map(line=><CurrencySpending key={line.currency} line={line}/>)}
  </section>;
}
