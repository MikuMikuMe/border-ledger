import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {Worker} from 'node:worker_threads';
import {packageName as pkg,probeNodes,selectNode} from './native-baseline.mjs';

export const serial='emulator-5588';
const adb=(...parts)=>execFileSync('adb',['-s',serial,...parts],{windowsHide:true,timeout:45000,maxBuffer:24000000});
const shell=(...parts)=>adb('shell',...parts).toString().trim();
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');

export function verifyHost(apk) {
  assert(adb('emu','avd','name').toString().trim().split(/\s+/).join(' ')==='bl-everyday-api36 OK','Unexpected AVD');
  assert(shell('getprop','ro.kernel.qemu')==='1' && shell('getprop','ro.build.version.sdk')==='36','Unexpected OS');
  const base=shell('pm','path',pkg).replace(/^package:/,'');
  assert(/^\/data\/app\/[\w.~+/=-]+\.apk$/.test(base),'Expected one isolated APK');
  const hash=shell('sha256sum',base).split(/\s+/)[0];
  assert(hash===apk.Hash.toLowerCase() && digest(apk.Path)===hash,'Unexpected package digest');
  return hash;
}

export async function serve(artifact,source,run) {
  const hash=verifyHost(artifact);
  const workerData={bundle:source.Path,sha256:source.Hash.toLowerCase()};
  const server=new Worker(new URL('./native-baseline-server.mjs',import.meta.url),{workerData});
  let active=false;
  try{
    const [port]=await once(server,'message');
    assert.equal(port,8081);
    adb('reverse','--no-rebind','tcp:8081','tcp:8081');
    active=true;
    await run(hash,workerData.sha256);
  }finally{
    await server.terminate();
    if(active){
      assert.equal(verifyHost(artifact),hash);
      if(adb('reverse','--list').toString().includes('tcp:8081 tcp:8081'))adb('reverse','--remove','tcp:8081');
    }
  }
}

function foreground() {
  const focus=shell('dumpsys','window').split('\n').find(line=>line.includes('mCurrentFocus='));
  assert(focus?.includes(' '+pkg+'/'),'Foreground changed');
}

export async function movie(ctx,id,action) {
  foreground();
  const remote='/sdcard/pulse-'+process.pid+'-'+Date.now()+'.mp4';
  const args=['-s',serial,'shell','screenrecord','--size','540x1200','--bit-rate','1800000','--time-limit','60',remote];
  const child=spawn('adb',args,{stdio:'ignore',windowsHide:true});
  const done=once(child,'close');
  try{
    await pause(550);
    return await action();
  }finally{
    for(const line of shell('ps','-A','-o','PID,NAME,ARGS').split('\n')){
      const [pid,name]=line.trim().split(/\s+/);
      if(name==='screenrecord' && line.includes(remote))shell('kill','-2',pid);
    }
    await done;
    const file=join(ctx.output,id+'.mp4');
    try{
      foreground();
      adb('pull',remote,file);
      assert(statSync(file).size>1024,'Empty recording');
    }finally{shell('rm','-f',remote);}
  }
}

function dump() {
  foreground();
  const raw=hierarchy();
  foreground();
  const tree=raw.match(/<hierarchy\b.*<\/hierarchy>/s)?.[0];
  assert(tree,'No hierarchy');
  probeNodes(tree);
  return tree;
}

function hierarchy() {
  for(let attempt=0;attempt<3;attempt++){
    foreground();
    const direct=adb('exec-out','uiautomator','dump','/proc/self/fd/1').toString();
    if(direct.includes('</hierarchy>'))return direct;
  }
  throw Error('No hierarchy');
}

function gesture(...parts) {
  foreground();
  const at=performance.now();
  shell('input',...parts.map(value=>typeof value==='number'?String(Math.round(value)):value));
  return at;
}

function metadata() {
  const [width,height]=shell('wm','size').match(/\d+x\d+/g).at(-1).split('x').map(Number);
  const state=(service,pattern)=>shell('dumpsys',service).split(/\r?\n/).filter(line=>pattern.test(line)).map(line=>line.trim());
  return {width,height,fingerprint:shell('getprop','ro.build.fingerprint'),api:36,
    locale:shell('getprop','ro.product.locale'),fontScale:shell('settings','get','system','font_scale'),
    night:shell('cmd','uimode','night'),density:shell('wm','density'),
    power:state('battery',/powered:|level:|temperature:/),thermal:state('thermalservice',/Thermal Status:/),
    display:state('display',/mActiveSfDisplayMode=|mActiveModeId=|mRefreshRate=|mDefaultDisplayRefreshRate=/)};
}

export function device(output) {
  const screen=metadata();
  const save=(name,body)=>writeFileSync(join(output,name),body);
  const ctx={output,pkg,adb,shell,gesture,dump,pause,save,screen};
  ctx.options=(tree,route)=>({...screen,tree,route,packageName:pkg});
  ctx.json=(name,data)=>save(name,JSON.stringify(data,null,2));
  ctx.pull=()=>gesture('swipe',screen.width/2,screen.height*.32,screen.width/2,screen.height*.73,350);
  ctx.ime=()=>/mInputShown=true/.test(shell('dumpsys','input_method'));
  ctx.capture=(id,tree)=>{
    probeNodes(tree);
    foreground();
    const png=adb('exec-out','screencap','-p');
    foreground();
    assert.equal(png.readUInt32BE(0),0x89504e47);
    save(id+'.png',png);
    save(id+'.xml',tree);
  };
  return ctx;
}

export async function launch(ctx,pattern) {
  shell('am','force-stop',pkg);
  const started=performance.now();
  const result=shell('am','start','-W','-n',pkg+'/com.lofuyu.borderledger.react.ReactNativeActivity');
  assert(result.includes('Status: ok'),'Failed to launch probe');
  await pause(2000);
  const observed=await waitForChooser(ctx,pattern);
  ctx.json('launch.json',{chooserObservedUpperBoundMs:performance.now()-started,screen:ctx.screen,startedAt:new Date().toISOString()});
  ctx.capture('chooser',observed.tree);
  return observed.value;
}

async function waitForChooser(ctx,pattern) {
  const deadline=performance.now()+90000;
  do{
    const tree=ctx.dump();
    try{return {tree,value:selectNode(tree,pattern,ctx.screen)};}
    catch(error){if(!(error instanceof assert.AssertionError))throw error;}
    await pause(300);
  }while(performance.now()<deadline);
  throw Error('Missing signed-out chooser');
}
