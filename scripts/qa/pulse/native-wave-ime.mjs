import assert from 'node:assert/strict';
import {join} from 'node:path';
import sharp from 'sharp';
import {probeNodes} from './native-baseline.mjs';
import {bounds} from './native-controls.mjs';
import {sha} from './native-wave.mjs';
import {compactDump} from './native-wave-21.mjs';
export {seed,verifyScanner as verifyFixture} from './native-wave-21.mjs';

function flag(raw,key){
  const value=raw.match(new RegExp('\\b'+key+'=(true|false)\\b'))?.[1];
  return value===undefined?null:value==='true';
}

export function imeSignals(raw,pkg){
  const editor=raw.split('\n').find(line=>/mCurAttribute.*packageName=|packageName=.*fieldId=/.test(line));
  return {shown:flag(raw,'mInputShown'),requested:flag(raw,'mShowRequested'),
    explicit:flag(raw,'mShowExplicitlyRequested'),served:editor?.includes(pkg)??null};
}

const current=raw=>raw.split('\n').find(line=>line.includes('mCurrentFocus='));
export function windowRole(raw,original,pkg){
  const focus=current(raw);
  if(!focus||focus.includes('mCurrentFocus=null'))return null;
  assert(focus.includes(' '+pkg+'/'),'Foreground changed');
  return focus.trim()===current(original)?.trim()?'original':'dialog';
}

function eventOrigin(body,client){
  const caller=body.match(/\bORIGIN_[A-Z_]{1,60}\b/)?.[0]??null;
  const reason=body.match(/\breason (?:= )?([A-Z_]{1,75})\b/)?.[1]??null;
  return {origin:client?'client':'other',caller,reason};
}

function eventLine(line,pkg,pid,epoch){
  const match=line.match(/^\s*(\d+\.\d+)\s+(\d+)\s+\d+\s+\w\s+(ImeTracker|InsetsController|InputMethodManager|WindowManager)\s*:\s*(.*)$/);
  if(!match)return;
  const [,time,process,,body]=match;
  const tagged=body.includes(pkg+':')||body.includes(pkg+'/');
  if(process!==pid&&!tagged)return;
  const ms=Math.round(Number(time)*1000-epoch);
  if(ms<0)return;
  const event=body.match(/\b(onRequestShow|onRequestHide|onShown|onHidden|onCancelled|onFailed|onTimeout|showSoftInput|hideSoftInputFromWindow|startInput|startInputInner|show\(\w*ime\(\)|hide\(\w*ime\(\))/)?.[1];
  if(!event)return;
  const phase=body.match(/\bPHASE_[A-Z_]{1,75}\b/)?.[0]??null;
  return {ms,event,phase,...eventOrigin(body,process===pid)};
}

export function imeEvents(raw,pkg,pid,epoch){
  return raw.split(/\r?\n/).map(line=>eventLine(line,pkg,pid,epoch)).filter(Boolean);
}

function events(ctx,pid,epoch){
  try{
    const logs=ctx.adb('logcat','-d','-t','7000','-v','epoch','ImeTracker:V','InsetsController:V','InputMethodManager:V','WindowManager:V','*:S');
    return imeEvents(logs.toString(),ctx.pkg,pid,epoch);
  }catch{return null;}
}

function windowInfo(ctx){return ctx.shell('dumpsys','window');}
function frame(ctx,name,original){
  const png=ctx.adb('exec-out','screencap','-p');
  const role=windowRole(windowInfo(ctx),original,ctx.pkg);
  if(!role)return null;
  assert.equal(png.readUInt32BE(0),0x89504e47);
  ctx.save(name,png);
  return {file:name,sha256:sha(join(ctx.output,name)),role};
}

function sample(ctx,clock,index){
  const {start,original,id}=clock;
  const beginMs=Math.round(performance.now()-start);
  const window=windowInfo(ctx);
  const role=windowRole(window,original,ctx.pkg);
  const ime=imeSignals(ctx.shell('dumpsys','input_method'),ctx.pkg);
  const inset=window.split('\n').find(line=>line.includes('type=ime ')&&line.includes('visible='));
  const measuredMs=Math.round(performance.now()-start);
  const image=role?frame(ctx,id+'-frame-'+index+'.png',original):null;
  return {beginMs,role,ime,inset:flag(inset??'','visible'),measuredMs,image,endMs:Math.round(performance.now()-start)};
}

function tap(ctx,ui,id){
  const [x,y,r,b]=bounds(ui.find(/^Add transaction$/));
  const original=windowInfo(ctx);
  assert.equal(windowRole(original,original,ctx.pkg),'original');
  const pid=ctx.shell('pidof',ctx.pkg);
  assert(/^\d+$/.test(pid));
  const epoch=Math.round(Number(ctx.shell('date','+%s.%N'))*1000);
  assert(Number.isSafeInteger(epoch),'Device clock unavailable');
  const action=['tap',Math.round((x+r)/2),Math.round((y+b)/2)];
  const start=ctx.gesture(...action);
  return {id,pid,original,epoch,action,start};
}

export function imeEdge(display,width){
  const frames=[...display.matchAll(/type=ime frame=\[0,(\d+)\]\[(\d+),\d+\](?: visibleFrame=\S+)? visible=true/g)];
  return Number(frames.find(frame=>Number(frame[2])===width)?.[1]);
}

export function imeLayout(display,width,amount,save){
  const imeTop=imeEdge(display,width);
  const amountBottom=amount[3],saveTop=save[1],saveBottom=save[3];
  assert(amountBottom>amount[1]&&saveTop>=amountBottom&&saveBottom>saveTop&&saveBottom<=imeTop,'Unclear field, footer or keyboard');
  return {amountBottom,saveTop,saveBottom,imeTop,clearance:imeTop-saveBottom};
}

export function amountLabel(node,scale){
  // The pinned reference at 360dpi has 81px (200%) and 54px (100%) Amount labels.
  const [left,top,right,bottom]=node?bounds(node):[0,0,0,0];
  const height=bottom-top,width=right-left;
  return {left,top,width,height,complete:height===(scale==='2.0'?81:54)};
}

const contrast=scale=>scale==='2.0'?value=>value>150:value=>value<105;
const greyscale=(path,box)=>sharp(path).extract(box).removeAlpha().greyscale().raw().toBuffer();

export function textLines(pixels,width,scale){
  const ink=contrast(scale);
  const spans=[];
  for(let row=0;row<pixels.length/width;row++){
    if(!pixels.subarray(row*width,(row+1)*width).some(ink))continue;
    const last=spans.at(-1);
    if(last&&row-last[1]<5)last[1]=row;
    else spans.push([row,row]);
  }
  return spans;
}

export async function titlePixels(path,tree,scale){
  const title=probeNodes(tree).find(node=>node.text==='Add transaction');
  const [left,top,right,bottom]=bounds(title);
  const width=right-left,height=bottom-top;
  const pixels=await greyscale(path,{left,top,width,height});
  return {left,top,width,height,lines:textLines(pixels,width,scale)};
}

export async function labelPixels(path,tree,scale){
  const label=probeNodes(tree).find(node=>node.text==='Amount');
  const box=amountLabel(label,scale);
  const {left,top,width,height}=box;
  if(height<=0||width<=0)return {...box,ink:0};
  const pixels=await greyscale(path,{left,top,width,height});
  const ink=pixels.filter(contrast(scale)).length;
  return {...box,ink};
}

async function inspection(ctx,ui,clock,suffix){
  const stage=await ui.snap(clock.id+'-'+suffix);
  const field=ui.find(/^Amount$/);
  const focused=field.focused==='true';
  const elapsedMs=Math.round(performance.now()-clock.start);
  const layout=stage.ime?imeLayout(ctx.shell('dumpsys','window','displays'),ctx.screen.width,bounds(field),bounds(ui.seen(/^Save transaction$/))):null;
  const path=join(ctx.output,stage.id+'.png');
  const label=await labelPixels(path,ctx.tree,ctx.screen.fontScale);
  const title=await titlePixels(path,ctx.tree,ctx.screen.fontScale);
  return {stage:stage.id,focused,ime:stage.ime,elapsedMs,layout,label,title};
}

async function observe(ctx,ui,id){
  const clock=tap(ctx,ui,id);
  const {action,pid,epoch}=clock;
  const samples=[];
  for(const offset of [0,800,2200]){
    await ctx.pause(Math.max(0,clock.start+offset-performance.now()));
    samples.push(sample(ctx,clock,samples.length));
  }
  const first=await inspection(ctx,ui,clock,'first');
  const delayed=await inspection(ctx,ui,clock,'delayed');
  const signals=events(ctx,pid,epoch);
  const ready=first.focused&&first.ime&&delayed.focused&&delayed.ime;
  const report={id,action,pid,epoch,samples,first,delayed,signals,ready};
  ctx.json(id+'-trace.json',report);
  console.log(id,JSON.stringify({first,delayed,signals,ready}));
  return report;
}

export async function run(ctx,ui){
  if(ctx.mode.endsWith('activity'))await ui.press('activity',/^Activity$/);
  ctx.dump=()=>compactDump(ctx);
  const cold=await observe(ctx,ui,'cold');
  await ui.press('closed',/^Close$/);
  const warm=await observe(ctx,ui,'warm');
  assert.equal(warm.pid,cold.pid,'Unexpected process restart');
  const labels=[cold.first,cold.delayed,warm.first,warm.delayed].map(stage=>stage.label);
  assert(labels.every(label=>label.complete&&label.ink>0),'Amount label clipped or blank');
  assert(cold.ready&&warm.ready,'The focused editor must retain the visible keyboard in both observations');
}
