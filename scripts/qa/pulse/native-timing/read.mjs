import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {packageName} from '../native-baseline.mjs';
import {assess,checkRefresh,checkWarmPicker,compare,controlStats,focusState,frameStats,joinTrial,stages} from './report.mjs';

const parser='D:/AndroidCache/perfetto/v59.1/trace_processor_shell.exe';
const query=`SELECT a.surface_frame_token id,a.display_frame_token display,a.ts,a.dur,d.ts+d.dur presented,
a.present_type,a.on_time_finish,d.present_type,d.on_time_finish
FROM actual_frame_timeline_slice a JOIN process p ON p.upid=a.upid
LEFT JOIN actual_frame_timeline_slice d ON a.display_frame_token=d.display_frame_token
AND d.surface_frame_token IS NULL AND d.dur>0
WHERE a.layer_name LIKE 'TX - ${packageName}/com.lofuyu.borderledger.react.ReactNativeActivity#%'
AND (p.name IS NULL OR p.name='${packageName}') AND a.surface_frame_token IS NOT NULL ORDER BY a.ts`;
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const write=(file,data)=>writeFileSync(file,JSON.stringify(data,null,2));
const tasks={
  tabs:['activity-tab','review-tab','more-tab','spending-tab'],
  picker:['picker-open','picker-query','picker-query-complete','picker-return'],
  scroll:['activity-scroll'],spending:['spending-refresh'],activity:['activity-refresh'],recurring:['recurring-refresh'],
};

tasks['warm-picker']=tasks.picker;

function frame(line){
  const [id,display,start,dur,end,type,timely,shown,onTime]=line.replaceAll('"','').split(',');
  const presented=/^(Early|Late|On-time) Present$/;
  return {id:+id,display:+display,start:+start,durationMs:+dur/1e6,end:+end,late:type==='Late Present',
    displayLate:shown==='Late Present',displayMissed:/^[01]$/.test(onTime)?onTime==='0':null,
    dropped:!presented.test(type)||!presented.test(shown),missed:timely==='0'};
}

function frames(dir,flow){
  const trace=join(dir,flow+'.perfetto-trace');
  const csv=execFileSync(parser,['query','--format','csv',trace,query],{encoding:'utf8',maxBuffer:12e6,windowsHide:true,timeout:30000,stdio:['ignore','pipe','pipe']});
  writeFileSync(join(dir,flow+'-timeline.csv'),csv);
  return csv.trim().split(/\r?\n/).slice(1).map(frame);
}

function movement(all,row,next){
  const stop=row.name==='activity-scroll'?row.up+650e6:Math.max(row.observed,row.up,row.presented??0);
  const limit=next?.down?Math.min(next.down,stop):stop;
  return all.filter(f=>f.start>=row.down && f.start<=limit);
}

function mainFrames(text){
  const batches=Array.from(text.matchAll(/^INSTRUMENTATION_STATUS: px_frames=(\[.+\])\r?$/gm),m=>JSON.parse(m[1]));
  return batches.flat().filter(row=>row[2]>0 && row[3]>0).map(([id,start,duration,deadline,input,layout,draw,lost,vsync])=>({
    id,start,durationMs:duration/1e6,missed:duration>deadline,input,layout,draw,lost,vsync,
  }));
}

function serviceStatus(dir,flow,run){
  const path=join(dir,flow+'-service.json');
  if(!existsSync(path))return {valid:false,reason:'No scoped service receipts'};
  const {markers}=read(path);
  if(flow==='warm-picker'){
    assert.equal(run.profile,'offline');
    assert.deepEqual(run.flows,['warm-picker','activity']);
    const companion=serviceStatus(dir,'activity',run);
    if(!read(join(dir,'activity.json')).completed)companion.valid=false;
    return checkWarmPicker(markers,companion);
  }
  if(['tabs','picker','scroll'].includes(flow)){
    const port=markers.filter(line=>line.includes('PX_PORT '+run.profile+' '));
    return {valid:port.length>0,profileReads:port.length};
  }
  return checkRefresh(markers,flow,run.profile,(run.loops||10)+1);
}

function control(dir,flow,run,text){
  const samples=Array.from(text.matchAll(/^INSTRUMENTATION_STATUS: px_control=(\{.+\})\r?$/gm),m=>JSON.parse(m[1]));
  const count=run.loops||10;
  const main=mainFrames(text);
  const trace=flow==='plain'?null:frames(dir,flow);
  const valid=samples.length===2*count+1 && samples.every((row,i)=>row.trial===i && row.active===(i%2===1) && row.down<=row.up && row.up<row.end);
  const summary={valid:valid && read(join(dir,flow+'.json')).completed,mainWindow:controlStats(samples,main),
    surface:trace?controlStats(samples,trace):null};
  write(join(dir,flow+'-observations.json'),{samples,main,summary});
  return summary;
}

function focus(dir,text){
  const observations=Array.from(text.matchAll(/^INSTRUMENTATION_STATUS: px_focus=(\{.+\})\r?$/gm),m=>JSON.parse(m[1]));
  const states=observations.map(row=>({step:row.step,state:focusState(row)}));
  const valid=read(join(dir,'focus.json')).completed && sequenceVisible(states);
  write(join(dir,'focus-observations.json'),{observations,states,valid});
  return {valid,states};
}

function sequenceVisible(states){
  const actual=states.map(row=>row.step).join(',');
  return actual==='before,tab-1,tab-2,tab-3,shift-tab' && states.slice(1).every(row=>row.state==='visible');
}

function parse(dir,flow,run){
  const text=readFileSync(join(dir,flow+'.log'),'utf8');
  if(flow==='focus')return focus(dir,text);
  if(['control','plain'].includes(flow))return control(dir,flow,run,text);
  const all=frames(dir,flow);
  const samples=Array.from(text.matchAll(/^INSTRUMENTATION_STATUS: px_trial=(\{.+\})\r?$/gm),m=>JSON.parse(m[1]));
  const service=serviceStatus(dir,flow,run);
  const main=mainFrames(text);
  const rows=samples.map(sample=>joinTrial({...sample,offline:service.offline===true},all,main));
  const data={service,coldMs:Number(text.match(/px_cold=(\d+)/)?.[1])/1e6,frameCount:all.length,rows};
  rows.forEach((row,i)=>{
    row.motion=movement(all,row,rows[i+1]);
    row.windowFrames=movement(main,row,rows[i+1]);
  });
  write(join(dir,flow+'-observations.json'),data);
  return {coldMs:data.coldMs,rows,service,complete:service.valid&&read(join(dir,flow+'.json')).completed};
}

function inputs(path,variant){
  const dir=join(path,variant);
  const run=read(join(dir,'run.json'));
  assert.equal(variant,run.variant);
  const device=read(join(dir,'device.json'));
  const sessions=Object.fromEntries(run.flows.map(flow=>[flow,parse(dir,flow,run)]));
  return {run,device,sessions};
}

function assertPair(left,right){
  for(const key of ['flows','rows','profile','loops','apk','serial','sources'])assert.deepEqual(left.run[key],right.run[key],key);
  for(const key of ['fixture','day','seed'])assert.deepEqual(left.run.bundle[key],right.run.bundle[key],key);
  for(const key of ['width','height','fingerprint','density','locale','fontScale','night','display','power','thermal'])assert.deepEqual(left.device[key],right.device[key],key);
  assert.notEqual(left.run.bundle.Hash,right.run.bundle.Hash);
}

function task(session,name){
  const samples=session.rows.filter(row=>row.name===name);
  const warm=samples.filter(row=>!row.trial);
  const timed=samples.filter(row=>row.trial>0);
  return {warm:warm.length===1&&!warm[0].error,complete:session.complete,timed,
    service:session.service,motion:frameStats(timed.flatMap(row=>row.motion)),mainWindow:frameStats(timed.flatMap(row=>row.windowFrames))};
}

function pair(left,right,count,environmentIssue=null){
  const complete=side=>side.warm&&side.complete&&side.timed.length===count&&!side.timed.some(row=>row.error);
  const valid=complete(left)&&complete(right);
  const stats=metric=>compare(left.timed,right.timed,count,{metric,comparable:valid && !environmentIssue});
  return {valid,environmentIssue,content:stats('contentMs'),feedback:stats('feedbackMs'),release:stats('releaseMs'),
    service:{before:left.service,after:right.service},motion:{before:left.motion,after:right.motion},
    mainWindow:{before:left.mainWindow,after:right.mainWindow},stages:{before:stages(left.timed),after:stages(right.timed)}};
}

function environmentalIssues(path){
  const file=join(path,'environment-issues.json');
  if(!existsSync(file))return {};
  const issues=read(file);
  for(const [flow,reason] of Object.entries(issues)){
    assert(Object.hasOwn(tasks,flow),'Unrecognized flow');
    assert(typeof reason==='string' && reason.trim(),'Missing environment diagnosis');
  }
  return issues;
}

function summarize(path){
  const issues=environmentalIssues(path);
  const left=inputs(path,'before'),right=inputs(path,'after');
  assertPair(left,right);
  const {rows,profile,flows,loops}=left.run;
  const report={rows,profile,loops,cold:{},controls:{},tasks:{}};
  for(const flow of flows){
    const a=left.sessions[flow],b=right.sessions[flow];
    if(!tasks[flow]){
      report.controls[flow]={before:a,after:b};
      continue;
    }
    report.cold[flow]={before:a.coldMs,after:b.coldMs};
    const count=loops||(['tabs','picker','warm-picker'].includes(flow)?20:10);
    for(const name of tasks[flow]){
      const result=pair(task(a,name),task(b,name),count,issues[flow]);
      report.tasks[name]={...result,gates:assess(name,result)};
      const {before,after}=result.content;
      console.log(rows,profile,name,before.count,after.count,before.p95,after.p95);
    }
  }
  write(join(path,'report.json'),report);
}

for(const path of process.argv.slice(2))summarize(path);
