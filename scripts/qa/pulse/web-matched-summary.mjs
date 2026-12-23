import {quantiles} from '../../../mobile/qa/performance.mjs';

export function summary(arms){
  const names=new Set(arms.flatMap(arm=>arm.observations.map(row=>row.name)));
  return Object.fromEntries([...names].map(name=>{
    const samples=arms.map(arm=>arm.observations.filter(row=>row.name===name&&row.trial>0));
    const n=['drag','scrub','scroll'].includes(name)||name.endsWith('-refresh')?10:20;
    return [name,compare(...samples,n)];
  }));
}

export function labels(categories,query,parent=null,prefix=''){
  return categories.filter(row=>!row.archived&&row.parent===parent).flatMap(row=>{
    const label=prefix+row.name;
    return [...(label.toLowerCase().includes(query)?[label]:[]),...labels(categories,query,row.name,label+' / ')];
  });
}

function distribution(times){
  const {count,median,p95,slowest}=quantiles(times);
  return {count,p50:median,p95,worst:slowest};
}

function pairedInput(row){
  if(!Number.isFinite(row.press)||!(row.frames?.length>=2))return false;
  if(['wheel','pointermove'].includes(row.event))return true;
  return Number.isFinite(row.release)&&row.release>=row.press;
}

function stats(rows,n){
  const matches=rows.filter(pairedInput);
  const unmatched=n-matches.length;
  const success=matches.filter(row=>!row.error);
  const intervals=matches.flatMap(({frames})=>frames.slice(1).map((at,i)=>at-frames[i]));
  const slots=intervals.reduce((sum,ms)=>sum+Math.max(1,Math.round(ms*60/1000)),0);
  const missed=slots-intervals.length;
  return {n:rows.length,unmatched,errors:rows.filter(row=>row.error).length,slots,missed,
    missedPct:slots?100*missed/slots:null,frameMs:distribution(intervals),
    feedbackMs:distribution(matches.map(row=>row.feedbackMs)),usableMs:distribution(success.map(row=>row.usableMs))};
}

function differences(before,after){
  const change=key=>({delta:after[key]-before[key],ratio:before[key]/after[key]});
  return {p50:change('p50'),p95:change('p95')};
}

export function compare(before,after,n){
  const baseline=stats(before,n),candidate=stats(after,n);
  const complete=rows=>n>0&&rows.length===n&&rows.every((row,i)=>
    row.trial===i+1&&!row.error&&pairedInput(row)&&[row.feedbackMs,row.usableMs].every(ms=>Number.isFinite(ms)&&ms>0));
  const matched=complete(before)&&complete(after);
  const metric=field=>matched?differences(baseline[field],candidate[field]):null;
  return {baseline,candidate,feedbackMs:metric('feedbackMs'),usableMs:metric('usableMs')};
}
