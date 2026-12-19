import {refreshResult} from '../../../../mobile/qa/pulse-native.mjs';
import {quantiles} from '../../../../mobile/qa/performance.mjs';

function presentation(frames,id,draw,down){
  const matching=frames.filter(frame=>frame.id===id && frame.display>0 && !frame.dropped);
  if(matching.length!==1)return null;
  const frame=matching[0];
  if(!(down>0 && draw>=down))return null;
  if(!(frame.start<=draw && frame.end>=draw))return null;
  return frame;
}

function resolvedId([preferred,,vsync],main){
  if(!vsync)return preferred;
  const actual=main.filter(window=>window.vsync===vsync);
  if(!actual.length)return preferred;
  return actual.length===1?actual[0].id:null;
}

function firstPresented(frames,attempts,down,main){
  const matches=attempts.map(item=>{
    const frame=presentation(frames,resolvedId(item,main),item[1],down);
    return frame?{...frame,signal:item[3]}:null;
  }).filter(Boolean);
  return matches.sort((a,b)=>a.end-b.end)[0]??null;
}

function elapsed(start,end){
  return start>0 && end>=start ? (end-start)/1e6 : null;
}

function drawCandidates(sample){
  const {frame,draw,feedbackFrame,feedbackDraw}=sample;
  return {
    draws:sample.draws??[[frame,draw]],
    signals:sample.signals??[[feedbackFrame,feedbackDraw]],
  };
}

function contentTrace(sample,content){
  return {display:content?.display??null,presented:content?.end??null,contentId:content?.id??null,
    contentMs:elapsed(sample.down,content?.end),releaseMs:elapsed(sample.up,content?.end)};
}

function feedbackTrace(down,feedback){
  return {feedbackId:feedback?.id??null,feedbackSignal:feedback?.signal??null,feedbackMs:elapsed(down,feedback?.end)};
}

export function joinTrial(sample,frames,main=[]){
  const {down,up,observed}=sample;
  const {draws,signals}=drawCandidates(sample);
  const valid=!sample.error && sample.result && up>=down;
  const usable=valid && !sample.offline;
  const content=usable?firstPresented(frames,draws,down,main):null;
  const feedback=valid?firstPresented(frames,signals,down,main):null;
  return {...sample,...contentTrace(sample,content),...feedbackTrace(down,feedback),observedMs:usable?elapsed(down,observed):null};
}

export function describe(samples,expected,metric='contentMs'){
  const valid=samples.filter(row=>!row.error);
  const {count,median,p95,slowest}=quantiles(valid.map(row=>row[metric]));
  const indices=new Set(samples.map(row=>row.trial));
  const complete=indices.size===expected && Array.from(indices).every(n=>Number.isInteger(n) && n>=1 && n<=expected);
  return {expected,attempted:samples.length,errors:samples.length-valid.length,missing:Math.max(0,expected-indices.size),
    unmatched:valid.length-count,complete:complete&&count===expected&&samples.length===expected,count,median,p95,worst:slowest};
}

function delta(before,after,compute){
  const stats=['median','p95','worst'];
  if(!before.complete||!after.complete)return null;
  if(!stats.every(stat=>before[stat]>0 && after[stat]>0))return null;
  return Object.fromEntries(stats.map(stat=>[stat,compute(before[stat],after[stat])]));
}

export function compare(left,right,expected,{metric='contentMs',comparable=true}={}){
  const before=describe(left,expected,metric),after=describe(right,expected,metric);
  if(!comparable)return {before,after,ratio:null,deltaMs:null};
  return {before,after,ratio:delta(before,after,(a,b)=>a/b),deltaMs:delta(before,after,(a,b)=>b-a)};
}

function verifyPull(group,profile,route,prior){
  const [port,...lines]=group.split('\n');
  if(port!==profile+' '+prior)return false;
  if(profile==='offline')return !lines.some(line=>line.startsWith('PX_REQUEST '));
  try{return refreshResult(lines.join('\n'),route,prior).revision===prior+1;}
  catch{return false;}
}

export function checkRefresh(markers,route,profile,expected){
  const raw=markers.filter(line=>line.includes('PX_')).map(line=>line.slice(line.indexOf('PX_'))).join('\n');
  const pulls=raw.split('PX_PORT ').slice(1).filter(part=>!part.startsWith('initial '));
  const valid=pulls.length===expected && pulls.every((part,i)=>verifyPull(part,profile,route,profile==='offline'?1:i+1));
  return {valid,expected,pulls:pulls.length,offline:profile==='offline'};
}

export function checkWarmPicker(markers,companion){
  const sequence=markers.filter(line=>/PX_(PORT|REQUEST) /.test(line)).map(line=>line.slice(line.indexOf('PX_')));
  const expected=['PX_PORT initial 0','PX_REQUEST {"revision":1}','PX_PORT initial 1','PX_REQUEST {"revision":1}'];
  const startupOnly=sequence.length===expected.length && sequence.every((line,i)=>line===expected[i]);
  const rejected=companion.valid && companion.offline && companion.pulls===11;
  return {valid:Boolean(startupOnly && rejected),startupOnly,companion};
}

function displays(frames){
  const known=frames.filter(f=>f.display>0 && typeof f.displayMissed==='boolean');
  const unique=[...new Map(known.map(f=>[f.display,f])).values()];
  const missed=unique.filter(f=>f.displayMissed).length;
  const late=unique.filter(f=>f.displayLate).length;
  return {frames:unique.length,missed,late,missedPct:unique.length?100*missed/unique.length:null};
}

export function frameStats(frames){
  const missed=frames.filter(f=>f.missed).length;
  const late=frames.filter(f=>f.late).length;
  const dropped=frames.filter(f=>f.dropped).length;
  const durations=quantiles(frames.map(f=>f.durationMs));
  const lostCallbacks=frames.reduce((total,frame)=>total+(frame.lost??0),0);
  return {frames:frames.length,dropped,missed,late,lostCallbacks,display:displays(frames),missedPct:frames.length?100*missed/frames.length:null,
    durations,frozen:frames.filter(frame=>frame.durationMs>=700).length};
}

function scanCost(rows){
  const scans=rows.reduce((n,row)=>n+(row.scans??0),0);
  const nanos=rows.reduce((n,row)=>n+(row.scanNanos??0),0);
  return {scans,meanScanMs:scans?nanos/scans/1e6:null};
}

export function stages(rows){
  const successful=rows.filter(row=>!row.error);
  const span=(start,end)=>quantiles(successful.map(row=>elapsed(row[start],row[end])));
  const window=successful.flatMap(row=>row.windowFrames??[]);
  const cost=metric=>quantiles(window.map(frame=>frame[metric]/1e6));
  return {gesture:span('down','up'),releaseToFirstDraw:span('up','draw'),
    firstDrawToPresentation:span('draw','presented'),input:cost('input'),layout:cost('layout'),draw:cost('draw'),
    ...scanCost(successful)};
}

export function controlStats(rows,window){
  const timed=rows.filter(row=>row.trial>0);
  const group=active=>timed.filter(row=>row.active===active);
  const frames=active=>frameStats(group(active).flatMap(row=>window.filter(f=>f.start>=row.down && f.start<row.end)));
  return {sampled:frames(true),passive:frames(false),sampleCount:group(true).length,passiveCount:group(false).length,
    ...scanCost(timed)};
}

function worsening(before,after){
  return Number.isFinite(before.p95) && Number.isFinite(after.p95) && after.p95>before.p95;
}

function checkTail(result){
  const worse=[];
  for(const metric of ['content','feedback']){
    if(worsening(result[metric].before,result[metric].after))worse.push(metric);
  }
  if(worsening(result.motion.before.durations,result.motion.after.durations))worse.push('surface frame');
  return worse;
}

function deadlines(frames){
  return frames.frames>0 && Number.isFinite(frames.missedPct) && frames.missedPct<5;
}

export function displayMovement(result){
  const motion=result.motion.after;
  return deadlines(motion.display) && motion.durations.p95>0 && motion.durations.p95<=33.3
    && motion.frozen===0 && result.mainWindow.after.frozen===0;
}

function contentGate(name,result){
  if(result.service.after.offline)return 'offline, no new revision';
  const {before,after}=result.content;
  if(!before.complete || !after.complete)return 'incomplete';
  const warmTask=name.startsWith('picker-')||name.endsWith('-tab');
  if(warmTask && after.p95>200)return 'over 200 ms';
  return 'verified';
}

export function assess(name,result){
  const feedback=result.feedback.before.complete && result.feedback.after.complete && result.feedback.after.p95<=100;
  const content=contentGate(name,result);
  const frames=deadlines(result.motion.after) && displayMovement(result);
  const worseTails=checkTail(result);
  const acceptable=content==='verified'||content==='offline, no new revision';
  const passed=[result.valid,!result.environmentIssue,feedback,acceptable,frames,worseTails.length===0].every(Boolean);
  return {feedback,content,frames,worseTails,passed};
}

function obscured(view){
  return view.alpha===0 || view.visibility!==0 || view.importantForAccessibility===4 || !view.shown || !view.onScreen;
}

export function focusState(row){
  if(!row.activityFocused || !row.rootAgrees)return 'unverified';
  if(!row.focused)return 'unassigned';
  if(!row.ancestors.length)return 'unverified';
  return row.ancestors.some(obscured)?'hidden':'visible';
}
