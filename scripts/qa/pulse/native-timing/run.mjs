import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {device,serve,serial} from '../native-baseline-device.mjs';
import {packageName} from '../native-baseline.mjs';
import {startTrace,finishTrace} from '../../../../mobile/qa/performance.mjs';
import {fixture,hash,materialize} from './bundle.mjs';

const temp='D:/Temp/pulse6-w11-timing';
const root='.omo/evidence/pulse-phase-6/run1/task-39-pulse-phase-6/native-timing';
const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'BF7CB8BBAADB866F6530400A21606651863419448A96C2B9CA1371E03E0FA655'};
const baseline={Path:'D:/Temp/pulse6-native-w04-task4/index.android.bundle',Hash:'74592EFF34CE59A7B467D6600ACDA569207AC8CBA422907A12CAC2C4185BF293'};
const traceConfig='buffers { size_kb: 16384 fill_policy: RING_BUFFER }\nduration_ms: 300000\n'+
  'data_sources { config { name: "android.surfaceflinger.frametimeline" } }\n'+
  'data_sources { config { name: "linux.process_stats" process_stats_config { scan_all_processes_on_start: true } } }\n';

function productionSource(id){
  assert(/^prod-[a-z0-9-]+$/.test(id),'Unknown timing build');
  const bundle=JSON.parse(readFileSync(join(root,id+'-hash.json')));
  assert.equal(bundle.Path,join(temp,id+'.android.bundle'));
  return bundle;
}

function sources(build,candidate,previous){
  const test=JSON.parse(readFileSync(join(temp,build,'apk.json')));
  const file=join(temp,candidate+'.android.bundle');
  assert.equal(hash(readFileSync(test.Path)),test.Hash.toLowerCase(),'Unexpected instrumentation');
  const dev=candidate==='w11-setup';
  const after=dev?{Path:file,Hash:hash(readFileSync(file))}:productionSource(candidate);
  const before=dev?baseline:productionSource(previous);
  assert.notEqual(after.Hash.toLowerCase(),before.Hash.toLowerCase(),'Identical JS variants');
  return {test,before,after};
}

function verifyTest(ctx,test){
  const path=ctx.shell('pm','path',packageName+'.test').replace(/^package:/,'');
  assert(/^\/data\/app\/[\w.~+/=-]+\.apk$/.test(path),'Expected one test APK');
  assert.equal(ctx.shell('sha256sum',path).split(/\s+/)[0],test.Hash.toLowerCase(),'Unexpected installed instrumentation');
}

function initialTotal(size){
  return fixture(size).transactions.filter(item=>item.status==='confirmed' && item.currency==='CAD' && item.occurredAt.startsWith('2026-12'))
    .reduce((sum,item)=>sum+Number(item.signedMinorUnits),325);
}

function instrument(run,flow){
  const {bundle,loops}=run;
  const mode=['tabs','picker','scroll','control','plain','focus'].includes(flow)?'local':'refresh';
  const chooser=[mode,'ledger',bundle.rows,bundle.profile,bundle.seed].join(' ');
  const scenario=flow==='warm-picker'?'picker':flow;
  const count=loops||(['tabs','picker'].includes(scenario)?20:10);
  const command=['-s',serial,'shell','am','instrument','-w','-r','-e','chooser',"'"+chooser+"'",
    '-e','flow',scenario,'-e','loops',String(count),'-e','total',String(initialTotal(bundle.rows)),
    packageName+'.test/.PulseTiming'];
  const log=execFileSync('adb',command,{encoding:'utf8',windowsHide:true,timeout:270000,maxBuffer:5e6});
  run.ctx.save(flow+'.log',log);
  const pid=log.match(/^INSTRUMENTATION_STATUS: px_pid=(\d+)\r?$/m)?.[1];
  if(pid){
    const service=run.ctx.adb('logcat','-d','--pid='+pid,'-v','epoch','ReactNativeJS:I','*:S').toString();
    const markers=service.split(/\r?\n/).filter(line=>/\b(?:PX_REQUEST|PX_PORT|PX_RESULT|UX_PROBE_READ) /.test(line));
    run.ctx.json(flow+'-service.json',{pid,markers});
  }
  return log.includes('INSTRUMENTATION_RESULT: timing=complete')&&log.includes('INSTRUMENTATION_CODE: -1');
}

async function capture(run,flow){
  const {ctx,config}=run;
  const trace=flow==='plain'?null:startTrace(ctx,'timing-'+process.pid+'-'+flow,{config});
  if(trace)assert(trace.pid,trace.error);
  const result={flow,startedAt:new Date().toISOString()};
  try{
    result.completed=instrument(run,flow);
  }catch(error){
    ctx.save(flow+'.log',String(error.stdout??error.message));
    result.error=error.message;
    throw error;
  }finally{
    result.trace=trace?await finishTrace(ctx,trace,flow):{available:false,reason:'Deliberately untraced control'};
    ctx.json(flow+'.json',result);
    console.log(ctx.output,flow,result.completed,result.trace.available);
  }
  if(trace)assert(result.trace.available,result.trace.error);
  return result.completed;
}

async function block(run){
  await serve(apk,run.bundle,async()=>{
    const ctx=device(run.output);
    verifyTest(ctx,run.sources.test);
    const config='/data/local/tmp/pulse-timing-'+process.pid+'.pbtxt';
    ctx.json('device.json',ctx.screen);
    ctx.save('trace.pbtxt',traceConfig);
    ctx.adb('push',join(ctx.output,'trace.pbtxt'),config);
    try{
      for(const flow of run.flows){
        const complete=await capture({...run,ctx,config},flow);
        if(!complete)process.exitCode=1;
      }
    }finally{
      ctx.shell('rm','-f',config);
      verifyTest(ctx,run.sources.test);
    }
  });
}

function options([build,id,candidate,count,profile,selection,loops,previous='prod-before1']){
  for(const name of [build,id,candidate])assert(/^[a-z0-9-]{1,48}$/.test(name),'Invalid identifier');
  const flows=selection.split(',');
  if(flows.includes('warm-picker'))assert.equal([profile,selection,loops].join('/'),'offline/warm-picker,activity/0');
  const allowed=['tabs','picker','warm-picker','scroll','spending','activity','recurring','control','plain','focus'];
  assert(flows.length===new Set(flows).size && flows.every(name=>allowed.includes(name)));
  assert(['50','500','3001'].includes(count) && ['normal','slow','offline'].includes(profile));
  assert(['0','1','2','5'].includes(loops),'Expected 0 for full or limited pilot count');
  return {id,flows,loops:Number(loops),rows:Number(count),profile,sources:sources(build,candidate,previous)};
}

async function pair(run){
  const attempt=join(root,run.id);
  mkdirSync(attempt);
  for(const variant of ['before','after']){
    const output=join(attempt,variant);
    mkdirSync(output);
    const file=join(temp,run.id+'-'+variant+'.bundle');
    const bundle=materialize(run.sources[variant],run.rows,run.profile,file);
    try{
      const command=process.argv.slice(1);
      writeFileSync(join(output,'run.json'),JSON.stringify({...run,command,variant,bundle,apk,serial},null,2));
      if(process.env.PULSE_PREPARE_ONLY!=='1')await block({...run,output,bundle});
    }finally{
      assert.equal(hash(readFileSync(file)),bundle.Hash);
      unlinkSync(file);
    }
  }
}

await pair(options(process.argv.slice(2)));
