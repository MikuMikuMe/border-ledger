import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,realpathSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {assertNativeResult} from '../../../mobile/qa/pulse-native.mjs';
import {parseFrames,quantiles} from '../../../mobile/qa/performance.mjs';
import {filesRequestOnly,packageName,probeNodes,seedIdentity,verifyObservation} from './native-baseline.mjs';
import {serial} from './native-baseline-device.mjs';
import {stressSeed} from './native-baseline-stress.mjs';

const root=resolve('.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6');
assert.equal(root,realpathSync(root));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=name=>readFileSync(join(root,name),'utf8');
const json=name=>JSON.parse(read(name));
const exists=name=>existsSync(join(root,name));
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
const [apk,source]=json('native-bundle-hashes.json');
const buildSha256=sha(readFileSync(apk.Path));
assert.equal(buildSha256,apk.Hash.toLowerCase());

function evidence(dir) {
  const path=join(root,dir);
  assert.equal(realpathSync(path),path);
  return readdirSync(path).map(name=>{
    const file=join(path,name);
    assert.equal(realpathSync(file),file);
    assert(statSync(file).isFile() && statSync(file).size>0,'Missing evidence '+dir+'/'+name);
    return dir+'/'+name;
  });
}

function checkResult(ctx,{route,action},raw,tree) {
  if(raw.error)return;
  const {expected,ime}=raw.result;
  if(action==='scroll')return assert.notEqual(raw.result.before[0].id,raw.result.after[0].id);
  if(['review','more'].includes(route))return assert(tree.includes(raw.result.enabled));
  const query={open:'',query:'R','query-complete':'Rent'}[action];
  assertNativeResult({...ctx.screen,tree,packageName,route,expected,ime,query});
}

function series(ctx,group) {
  const {route,action,samples}=group;
  const prefix=route+'-'+action+'-';
  const belongs=new RegExp('^'+prefix+'(?:warm|\\d+)[.-]');
  const common=['provenance.json','installed-sha256.txt','fixture.json','chooser.xml','launch.json','first-result.json','trials.json'];
  const artifacts=ctx.artifacts.filter(name=>common.includes(name.split('/')[1])||belongs.test(name.split('/')[1]));
  const frames=[];
  for(const sample of samples){
    assert.equal(sample.id,prefix+sample.trial);
    const file=ctx.dir+'/'+sample.id;
    const raw=json(file+'.json');
    verifyObservation(sample,raw);
    const tree=read(file+'.xml');
    probeNodes(tree);
    checkResult(ctx,group,raw,tree);
    const rows=parseFrames(read(file+'.txt'),packageName);
    assert.equal(sample.frames,rows.length);
    frames.push(...rows);
  }
  return {...group,...ctx.fixture,artifacts,environment:'emulator-api36',network:'synthetic-local',
    frameDurationMs:quantiles(frames.map(frame=>frame.durationMs)),
    framesWithDeadline:frames.filter(frame=>frame.missed!==null).length,missed:frames.filter(frame=>frame.missed).length};
}

function fixture(dir) {
  const identity=json(dir+'/fixture.json');
  if(identity.rows!==3001)return seedIdentity(identity);
  const data=stressSeed(identity.date);
  assert.equal(data.id,identity.checksum);
  assert.equal(sha(JSON.stringify(data)),identity.fixtureSha256);
  return identity;
}

function staticDescription(dir,item) {
  if(item.route!=='files')return item;
  const path=dir+'/files-pull.json';
  if(!exists(path)||!filesRequestOnly(json(path)))return item;
  return {route:'files',action:'refresh',
    sources:['mobile/qa/services.js:100','mobile/src/features/tools/ToolsController.ts:55'],
    reason:'The shared account snapshot emitted PX_REQUEST without a matching Files result or a visible revision.',
    nextMeasurement:'Tag the file snapshot and verify a changed import preview on screen.'};
}

function addStatic(receipt,dir,identity,files) {
  for(const raw of json(dir+'/static.json')){
    const item=staticDescription(dir,raw);
    if(item.error){
      receipt.gaps.push(dir+' '+item.route+' '+item.error);
      continue;
    }
    const common=['installed-sha256.txt','fixture.json','provenance.json','static.json'];
    const artifacts=files.filter(name=>common.includes(name.split('/')[1])||name.startsWith(dir+'/'+item.route));
    receipt.staticAttempts.push({...identity,...item,artifacts});
  }
}

function journey(dir,meta,artifacts) {
  const manifest=json(dir+'/manifest.json');
  const identity=seedIdentity({rows:meta.rows,...manifest.seed});
  assert.equal(manifest.package,packageName);
  assert.equal(manifest.serial,serial);
  assert.equal(manifest.scenario,meta.flow);
  assert.equal(manifest.result,'pass');
  return {...identity,route:meta.flow,artifacts,error:null};
}

function add(receipt,dir,meta) {
  const {rows,flow,screen}=meta;
  const artifacts=evidence(dir);
  if(exists(dir+'/manifest.json')){
    receipt.journeys.push(journey(dir,meta,artifacts));
    return;
  }
  const identity=fixture(dir);
  receipt.cold.push({...identity,dir,...json(dir+'/launch.json'),...json(dir+'/first-result.json')});
  if(flow.endsWith('fault')){
    const samples=json(dir+'/fault.json');
    receipt.faults.push({...identity,route:flow.replace('fault','')||'spending',artifacts,samples});
    return;
  }
  if(flow==='static')return addStatic(receipt,dir,identity,artifacts);
  const ctx={dir,screen,artifacts,fixture:identity};
  for(const group of json(dir+'/trials.json'))receipt.runs.push(series(ctx,group));
}

function status(dir,receipt) {
  const meta=json(dir+'/provenance.json');
  for(const key of ['revision','host','serial','packageName','buildSha256','bundleSha256']){
    assert.equal(meta[key],receipt[key],dir+' '+key);
  }
  assert.equal(read(dir+'/installed-sha256.txt'),buildSha256);
  assert.equal(dir,['native',meta.rows,meta.flow,meta.attempt].join('-'));
  return meta;
}

function collect(name,bundle,supplemental) {
  const bundleSha256=sha(readFileSync(bundle.Path));
  assert.equal(bundleSha256,bundle.Hash.toLowerCase());
  const receipt={revision,host:'android-probe',serial,packageName,buildSha256,bundleSha256,
    task:4,command:'node scripts/qa/pulse/native-baseline-report.mjs',runs:[],journeys:[],cold:[],faults:[],attempts:[],staticAttempts:[],
    gaps:['Signed debug emulator only. Feedback, presentation and release-equivalent timing remain unmeasured.',
      'Measured times are host upper bounds through UIAutomator. They include adb, hierarchy, readiness and focus checks.',
      'Synthetic service only. No real network timings, account writes or verified secondary-route refresh revisions.',
      'Unpaired baseline. No build alternation or speedup claim.']};
  const available=new Map();
  const dirs=readdirSync(root).filter(name=>/^native-(50|500|3001)-[a-z]+-\d+$/.test(name));
  for(const dir of dirs.sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
    if(/^native-(?:3001-|\d+-[a-z]*fault-)/.test(dir)!==supplemental)continue;
    const meta=status(dir,receipt);
    const {rows,flow,result,error}=meta;
    receipt.attempts.push({dir,rows,flow,result,error});
    if(result==='pass')available.set(rows+'-'+flow,{dir,meta});
  }
  for(const {dir,meta} of available.values())add(receipt,dir,meta);
  const failed=receipt.runs.reduce((sum,group)=>sum+group.failed,0);
  const total=receipt.runs.reduce((sum,group)=>sum+group.attempted,0);
  receipt.observed={total,failed,journeys:receipt.journeys.length,faults:receipt.faults.length};
  writeFileSync(join(root,name),JSON.stringify(receipt,null,2)+'\n');
  console.log(name,receipt.observed);
}

collect('native-baseline.json',source,false);
collect('native-stress.json',json('native-stress-hash.json'),true);
