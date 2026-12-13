import { systemMessage } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import type {AnalysisReportData} from '../../shared/analysis-report';
import {analysisPeriodLabel,spendingComparisonText} from '../../shared/spending-comparison';
import {analysisBlocks,observationParts,type AnalysisBlock} from '../../shared/analysis-format';
export type AnalysisPreview={provider:'openai'|'anthropic'|'deepseek';endpoint:string;model:string;configurationRevision:string;from:string;to:string;detail:boolean;mode:'budget'|'ledger';summary:unknown} & AnalysisReportData;
export function AnalysisError({message}:{message:string}) {
  const { t } = useWebLanguage();
  return message?<p role="alert" className="budget-error">{systemMessage(t, message)}</p>:null;
}
function Observation({block}:{block:AnalysisBlock}) {
  if(block.kind==='heading') return <h3>{block.text}</h3>;
  return <p className={block.kind==='bullet'?'analysis-bullet':undefined}>
    <span>{observationParts(block).map((part,index)=>part.bold?<strong key={index}>{part.text}</strong>:part.text)}</span>
  </p>;
}

export function AnalysisResult({answer}:{answer:string}) {
  const { t } = useWebLanguage();
  return <section className="analysis-observations" aria-live="polite">
    <h2>{t("AI observations")}</h2>
    <div className="analysis-result">{analysisBlocks(answer).map((block,index)=><Observation key={index} block={block}/>)}</div>
    <p className="analysis-muted">{t("These observations are advisory.")}</p>
  </section>;
}

function PeriodAmount({label,amount}:{label:string;amount:string}) {
  return <div className="analysis-period-amount"><span className="analysis-muted">{label}</span><strong>{amount}</strong></div>;
}

function CurrencySpending({line}:{line:ReturnType<typeof spendingComparisonText>[number]}) {
  const { t } = useWebLanguage();
  return <section className="analysis-currency">
    <h3>{line.currency} {t("spending")}</h3>
    <div className="analysis-period-totals">
      <PeriodAmount label={t("This period")} amount={line.current}/>
      {line.previous===null
        ? <span className="analysis-muted">{t("No spending recorded last period")}</span>
        : <PeriodAmount label={t("Previous period")} amount={line.previous}/>}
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
  const { t, language } = useWebLanguage();
  if(!preview?.comparison) return null;
  const {comparison,from,to}=preview;
  const summaries=spendingComparisonText(comparison,language);
  return <section className="analysis-changes">
    <header>
      <h2>{t("Spending changes")}</h2>
      <p className="analysis-muted">{analysisPeriodLabel(from,to,language)} {t("vs")} {analysisPeriodLabel(comparison.from,comparison.to,language)}</p>
    </header>
    {summaries.length===0 && <p>{t("No confirmed spending in these periods.")}</p>}
    {summaries.map(line=><CurrencySpending key={line.currency} line={line}/>)}
  </section>;
}
