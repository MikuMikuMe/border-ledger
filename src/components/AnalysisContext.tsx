import {analysisFxNotes,hasExcludedConversion} from '../../shared/analysis-currency';
import {merchantHighlightRows} from '../../shared/merchant-patterns';
import type {AnalysisPreview} from './AnalysisReview';

function FxNote({preview}:{preview:AnalysisPreview}) {
  const notes=analysisFxNotes(preview.fx,preview.reportingCurrency);
  const excluded=hasExcludedConversion([...(preview.fx?.current??[]),...(preview.fx?.previous??[])]);
  if(!notes.length)return null;
  return <div className="analysis-fx-note analysis-muted">
    {notes.map(note=><p key={note}>{note}</p>)}
    {excluded&&preview.comparison?<p>Category changes need complete rates for both periods.</p>:null}
  </div>;
}

export function AnalysisContext({preview}:{preview:AnalysisPreview|null}) {
  if(!preview)return null;
  return <>
    <FxNote preview={preview}/>
    {preview.merchants?.length?<section className="analysis-changes">
      <h2>Where you spent</h2>
      {preview.merchants.map(group=><section key={group.currency} className="analysis-currency">
        <h3>Merchants · {group.currency}</h3>
        <ul>{merchantHighlightRows(group).map(row=><li key={JSON.stringify([row.label,row.name])}>
          <div><strong>{row.name}</strong>{row.label&&<span className="analysis-muted">{row.label}</span>}</div>
          <div className="analysis-movement"><strong>{row.value}</strong><span className="analysis-muted">{row.context}</span></div>
        </li>)}</ul>
      </section>)}
    </section>:null}
  </>;
}
