// PROFILEDATA is per window. Discard special frames, unfinished frames and
// unlabelled windows instead of combining them with the app's rendering.
function presentation(get,finish) {
  const present=get('DisplayPresentTime'),id=get('FrameTimelineVsyncId');
  const frameId=Number.isSafeInteger(id)&&id>0?String(id):undefined;
  const presentedNs=frameId&&Number.isSafeInteger(present)&&present>=finish?present:undefined;
  return {frameId,presentedNs};
}
function finishedFrame(header,line,window) {
  const fields=line.split(',');
  const get=key=>{
    const value=fields[header.indexOf(key)];
    return /^\d+$/.test(value)?Number(value):NaN;
  };
  if(get('Flags')!==0)return null;
  const start=get('IntendedVsync'),finish=get('FrameCompleted'),deadline=get('FrameDeadline');
  if(!(start>0))return null;
  if(!(finish>start)||!Number.isSafeInteger(finish))return null;
  const missed=deadline>start&&Number.isSafeInteger(deadline)?finish>deadline:null;
  return {window,...presentation(get,finish),durationMs:(finish-start)/1e6,missed};
}
export function parseFrames(raw,pkg) {
  let window='',header=[],inside=false;
  const frames=[];
  for(const line of raw.split(/\r?\n/).map(value=>value.trim())) {
    if(line.startsWith('Window:')){window=line.slice(7).trim();inside=false;continue;}
    if(line==='---PROFILEDATA---'){inside=!inside;header=[];continue;}
    if(!inside||window.split('/')[0]!==pkg)continue;
    if(line.startsWith('Flags,')){header=line.split(',');continue;}
    const frame=finishedFrame(header,line,window);
    if(frame)frames.push(frame);
  }
  return frames;
}

