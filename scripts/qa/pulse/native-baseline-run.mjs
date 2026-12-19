import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {click,observeContent} from '../../../mobile/qa/performance.mjs';
import {currentResult} from '../../../mobile/qa/pulse-native.mjs';
import {seedLedger} from '../../../mobile/qa/seed.mjs';
import {packageName,seedIdentity} from './native-baseline.mjs';
import {device,launch,serial,serve,verifyHost} from './native-baseline-device.mjs';
import {faults,trials} from './native-baseline-trials.mjs';
import {stressSeed} from './native-baseline-stress.mjs';
import {staticPulls} from './native-baseline-static.mjs';
import {directJourney} from './native-baseline-journeys.mjs';

const evidence=resolve('.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6');
assert.equal(realpathSync(evidence),evidence);
const read=name=>JSON.parse(readFileSync(join(evidence,name),'utf8'));
const [apk,source]=read('native-bundle-hashes.json');
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
const media=['entry','discovery','navigation'];
const normal=['tabs','refresh','scroll','picker','directory'];
const direct=['categories','account'];
const faultModes={fault:'Fault',activityfault:'Activity',recurringfault:'Recurring'};

async function start(ctx,rows,flow) {
  const mode=direct.includes(flow)?'Synthetic':faultModes[flow]??'Timing';
  const chooser=new RegExp('^'+mode+' ledger '+rows+' (\\d{4}-\\d\\d-\\d\\d) ([a-f\\d]{8})$','i');
  const button=await launch(ctx,chooser);
  const [,date,checksum]=button['content-desc'].toLowerCase().match(chooser);
  ctx.data=rows===3001?stressSeed(date):seedLedger(rows,date);
  assert.equal(ctx.data.id,checksum,'Unexpected fixture');
  const identity=rows===3001
    ? {rows,date,checksum,fixtureSha256:createHash('sha256').update(JSON.stringify(ctx.data)).digest('hex')}
    : seedIdentity({rows,date,checksum});
  ctx.identity=identity;
  ctx.json('fixture.json',identity);
  const at=performance.now();
  click(ctx,button);
  const {tree}=await observeContent(ctx,tree=>currentResult(ctx.options(tree,'spending')));
  ctx.json('first-result.json',{spendingObservedUpperBoundMs:performance.now()-at});
  ctx.capture('spending',tree);
  ctx.tree=tree;
}

function journey(ctx,flow,rows) {
  const command=['scripts/measure-android-ux.mjs','--serial',serial,'--package',packageName,'--rows',String(rows),
    '--scenario',flow,'--variant','candidate','--out',ctx.output];
  ctx.json('command.json',command);
  execFileSync(process.execPath,command,{stdio:'ignore',windowsHide:true,timeout:900000});
}

async function runFlow(ctx,rows,flow) {
  if(media.includes(flow))return journey(ctx,flow,rows);
  await start(ctx,rows,flow);
  if(faultModes[flow])return faults(ctx,flow);
  if(direct.includes(flow))return directJourney(ctx,flow);
  if(flow==='static')return staticPulls(ctx);
  return trials(ctx,flow);
}

async function execute(meta,rows,flow,attempt) {
  const flows=rows===3001?normal:[...normal,...media,...direct,...Object.keys(faultModes),'static'];
  assert([50,500,3001].includes(rows) && flows.includes(flow),'Unknown input');
  assert(/^[1-9]\d?$/.test(attempt),'Unknown attempt');
  assert.equal(verifyHost(apk),meta.buildSha256);
  const output=join(evidence,['native',rows,flow,attempt].join('-'));
  mkdirSync(output);
  const ctx=device(output);
  const receipt={...meta,rows,flow,attempt,screen:ctx.screen,started:new Date().toISOString(),
    command:'node scripts/qa/pulse/native-baseline-run.mjs '+[rows,flow,attempt].join('-')};
  ctx.save('installed-sha256.txt',meta.buildSha256);
  ctx.json('provenance.json',receipt);
  try{
    await runFlow(ctx,rows,flow);
    receipt.result='pass';
  }catch(error){
    receipt.result='failed';
    receipt.error=error.code==='ERR_ASSERTION'||error.message.startsWith('Warm-up failed')?error.message.split('\n')[0]:'Probe operation failed';
    receipt.location=error.stack.split('\n').filter(line=>line.includes('native-baseline-')).map(line=>line.split('native-baseline-').at(-1));
    console.log(rows,flow,receipt.error,receipt.location);
    process.exitCode=1;
  }finally{
    receipt.finished=new Date().toISOString();
    ctx.json('provenance.json',receipt);
  }
}

const jobs=process.argv.slice(2);
const supplemental=job=>/^3001-|^\d+-[a-z]*fault-/.test(job);
assert(jobs.length && jobs.every(job=>supplemental(job)===supplemental(jobs[0])),'Separate supplemental runs');
const bundle=supplemental(jobs[0])?read('native-stress-hash.json'):source;
await serve(apk,bundle,async (buildSha256,bundleSha256)=>{
  const meta={revision,host:'android-probe',serial,packageName,buildSha256,bundleSha256};
  for(const job of jobs){
    const [rows,flow,attempt]=job.split('-');
    await execute(meta,Number(rows),flow,attempt);
  }
});
