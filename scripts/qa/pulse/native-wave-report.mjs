import assert from 'node:assert/strict';
import {readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {display,sha,verifiedHost,waveSpec} from './native-wave.mjs';

export function verifyManifest(folder,stages,artifacts) {
  assert(/^native-(?:before|[1-9]\d?)$/.test(folder));
  assert(stages.length&&new Set(stages.map(stage=>stage.id)).size===stages.length);
  const expected=stages.flatMap(({id})=>{
    assert(/^[a-z][a-z0-9-]*$/.test(id));
    return ['png','xml','json'].map(ext=>folder+'/'+id+'.'+ext);
  });
  assert.deepEqual(artifacts.map(item=>item.file),expected);
  for(const item of artifacts)assert(/^[a-f\d]{64}$/.test(item.sha256));
}

function read(dir,file) {
  const path=join(dir,file);
  assert.equal(realpathSync(path),path);
  return JSON.parse(readFileSync(path,'utf8'));
}

function checkFiles(dir,receipt) {
  verifyManifest(receipt.folder,receipt.stages,receipt.artifacts);
  for(const item of receipt.artifacts){
    const path=join(dir,item.file);
    assert.equal(realpathSync(path),path);
    assert.equal(sha(path),item.sha256);
  }
  for(const stage of receipt.stages)assert.deepEqual(read(dir,receipt.folder+'/'+stage.id+'.json'),stage);
}

export function checkRun(task,mode,proof,installation) {
  const run=read(proof,'native-'+mode+'.json');
  const spec=waveSpec(task,mode,String(run.source),run.folder.slice(7));
  assert.equal(run.task,spec.task);
  assert.equal(run.mode,mode);
  assert.equal(run.folder,spec.folder);
  assert.deepEqual(run,read(proof,run.folder+'/result.json'));
  assert.deepEqual(run.before,read(proof,run.folder+'/restored.json'));
  assert.equal(run.serial,'emulator-5588');
  assert.equal(run.packageName,'com.lofuyu.borderledger.probe');
  const [apk,bundle]=verifiedHost(spec);
  assert.equal(run.buildSha256,apk.Hash.toLowerCase());
  assert.equal(run.buildSha256,installation);
  assert.equal(run.bundleSha256,bundle.Hash.toLowerCase());
  assert.equal(run.inputFile,'native-source-'+run.source+'.json');
  assert.equal(sha(join(proof,run.inputFile)),run.inputsSha256);
  const {night,scale,size}=display(spec.task,mode);
  assert.equal(run.screen.fontScale,scale);
  if(size)assert.deepEqual([run.screen.width,run.screen.height],size);
  assert.equal(run.screen.night,'Night mode: '+night);
  checkFiles(proof,run);
  return {mode,folder:run.folder,bundleSha256:run.bundleSha256,inputFile:run.inputFile,inputsSha256:run.inputsSha256,
    first:run.stages[0].observedAt,last:run.stages.at(-1).observedAt,
    stages:run.stages.map(stage=>stage.id),artifacts:run.artifacts,fixture:run.fixture,
    command:'node scripts/qa/pulse/native-wave-run.mjs '+[task,mode,run.source,run.folder.slice(7)].join(' ')};
}

function before(dir,task,installation) {
  const old=read(dir,'native-before/index.json');
  assert.equal(old.task,Number(task));
  assert.equal(old.buildSha256,installation);
  const stages=[old.actions].flat().map(id=>({id}));
  verifyManifest('native-before',stages,old.artifacts);
  for(const item of old.artifacts)assert.equal(sha(join(dir,item.file)),item.sha256);
  return old;
}

const cases={
  2:{18:[],19:['reference','failure','periods','groups'],20:[],22:['narrow','edge'],30:[]},
  3:{18:['languages'],20:[],21:['narrow','compact'],22:['conflict'],23:['failure'],24:['failure'],30:[]},
  4:{25:['failure'],26:[],27:['failure'],28:['failure'],29:['failure'],32:['failure']},
};

export function sessionModes(task,session) {
  assert(Number.isInteger(session)&&Array.isArray(cases[session]?.[task]),'Invalid capture session');
  const primary=task==='22'&&session===3?['light']:['light','dark'];
  return [...primary,...cases[session][task]];
}

export function verifySession(task,session) {
  const {proof}=waveSpec(task,'light','2','1');
  const modes=sessionModes(task,session);
  const lifecycle=resolve(proof,'../task-19-pulse-phase-6/native-avd-'+session);
  const install=readFileSync(join(lifecycle,'installed-sha256.txt'),'utf8').trim();
  const runs=modes.map(mode=>checkRun(task,mode,proof,install));
  const prior=read(resolve(lifecycle,'../native-avd-'+(session-1)),'cleanup.json');
  assert(runs.every(run=>run.first>Date.parse(prior.finished)&&run.last>=run.first),'Stale capture');
  return {proof,install,lifecycle,runs};
}

export function report(task,session=2) {
  const {proof,install,lifecycle,runs}=verifySession(task,session);
  const cleanup=read(lifecycle,'cleanup.json');
  assert(runs.every(run=>run.last<=Date.parse(cleanup.finished)),'Wrong cleanup session');
  assert.equal(cleanup.reverseReleased,true);
  assert.equal(cleanup.serial,'emulator-5588');
  assert.deepEqual(cleanup.removed,{packageName:'com.lofuyu.borderledger.probe',sha256:install,result:'Success'});
  const result={task:Number(task),host:'android-probe',serial:cleanup.serial,packageName:cleanup.removed.packageName,
    buildSha256:install,session,before:cases[2][task]?before(proof,task,install):null,runs,cleanup,
    scope:'Synthetic in-memory QA services on an isolated debug emulator. No physical device, live backend or production latency measurements.'};
  writeFileSync(join(proof,'native-cleanup.json'),JSON.stringify(cleanup,null,2)+'\n');
  writeFileSync(join(proof,'native.json'),JSON.stringify(result,null,2)+'\n');
}
