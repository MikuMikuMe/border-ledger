import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {createFixture} from './fixture.mjs';
import {projection} from './web-baseline-data.mjs';
import {bundle,interception} from './web-matched-host.mjs';
import {journey,traceActivity,tracePicker,traceDrag,traceRecurring} from './web-matched-journeys.mjs';
import {compare} from './web-matched-summary.mjs';

const [id,requested='matrix',size,width,network]=process.argv.slice(2);
const control=new Map([
  ['drag-css','.category-tree-item{content-visibility:auto;contain-intrinsic-block-size:auto 60px}'],
  ['drag-clip','.category-manager .category-tree .category-tree-item{content-visibility:auto!important;contain-intrinsic-block-size:auto 68px!important;overflow-clip-margin:8px}'],
]).get(requested);
const mode=control?'drag':requested;
assert.match(id,/^[a-z0-9-]+$/);
const traces={trace:traceActivity,picker:tracePicker,drag:traceDrag,recurring:traceRecurring};
assert(['matrix','smoke','sample',...Object.keys(traces)].includes(mode));
const root=resolve('.omo/evidence/pulse-phase-6/run1/task-39-pulse-phase-6/web-timing',id);
assert.match(root,/^D:/i);
mkdirSync(root);
Object.assign(process.env,{TEMP:root,TMP:root,TMPDIR:root});
const save=(dir,name,data)=>writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,2));

function pageOptions({width,dir,fixture}){
  const viewport={width,height:width===320?640:1080};
  const options={viewport,locale:'en-CA',timezoneId:fixture.reportingTimezone,serviceWorkers:'block'};
  if(mode!=='smoke')return options;
  const size=width===320?viewport:{width:960,height:720};
  return {...options,hasTouch:width===320,recordVideo:{dir,size}};
}

function freezeClock(clock){
  const fixed=Date.parse(clock);
  window.Date=new Proxy(Date,{
    apply:Original=>new Original(fixed).toString(),
    construct:(Original,args)=>new Original(...(args.length?args:[fixed])),
    get:(Original,key)=>key==='now'?()=>fixed:Original[key],
  });
  function tick(at){
    window.lastPulseFrame=at;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

async function ready(cell,build){
  const {browser,fixture,origin,network}=cell;
  const state={network:'normal',requests:[],blocked:[],errors:[],count:0,revision:fixture.revision};
  const page=await browser.newPage(pageOptions(cell));
  page.on('pageerror',error=>state.errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',interception(cell,build,state));
  // Playwright's clock replaces rAF and performance.now too. Freeze only the ledger date.
  await page.addInitScript(freezeClock,fixture.clock);
  await page.goto(origin+'/app',{waitUntil:'domcontentloaded'});
  await page.locator('.overview-ledger .merchant-name,.home-primary .pulse-hero').first().waitFor();
  const cold=await page.evaluate(()=>({ms:performance.now(),date:new Date().toISOString(),
    nativeFrames:String(requestAnimationFrame).includes('[native code]'),
    nativePerformance:String(performance.now).includes('[native code]')}));
  assert(cold.nativeFrames&&cold.nativePerformance&&cold.date===fixture.clock);
  if(control&&build.variant==='candidate')await page.addStyleTag({content:control});
  state.network=network;
  let session;
  if(mode==='trace'){
    session=await page.context().newCDPSession(page);
    await session.send('Performance.enable');
  }
  return {...cell,session,page,state,cold,variant:build.variant,observations:[],capture:mode==='smoke'};
}

function summary(arms){
  const names=new Set(arms.flatMap(arm=>arm.observations.map(row=>row.name)));
  return Object.fromEntries([...names].map(name=>{
    const samples=arms.map(arm=>arm.observations.filter(row=>row.name===name&&row.trial>0));
    const n=['drag','scrub','scroll'].includes(name)||name.endsWith('-refresh')?10:20;
    return [name,compare(...samples,n)];
  }));
}

async function saveArm(dir,{page,state,cold,variant,observations}){
  save(dir,variant,{state,cold,observations});
  const video=page.video();
  await page.close();
  if(video){
    await video.saveAs(join(dir,variant+'.webm'));
    await video.delete();
  }
}

async function finishCell(dir,meta,arms){
  save(dir,'meta',meta);
  for(const arm of arms)await saveArm(dir,arm);
  if(arms.length===2)save(dir,'report',summary(arms));
}

async function runPairs(arms,meta){
  const run=traces[mode]??journey;
  const count=['sample','smoke'].includes(mode)?1:20;
  for(let trial=0;trial<=count;trial++){
    for(const arm of arms){
      meta.order.push([trial,arm.variant]);
      await run({...arm,trial});
    }
    console.log(new Date().toISOString(),meta.rows,meta.width,meta.network,trial);
  }
}

async function matrixCell(options,rows,width,network){
  const fixture=createFixture({rows,seed:'baseline'}),data=projection(fixture);
  for(const row of data.transactions)row.amount_minor=-row.amount_minor;
  const dir=join(root,[width,rows,network].join('-'));
  mkdirSync(dir);
  const firstMerchant=data.transactions.reduce((a,b)=>a.date<b.date?b:a).merchant;
  const cell={...options,fixture,data,dir,width,network,firstMerchant};
  const meta={rows,width,network,visibleRows:data.transactions.length,fixtureSha256:data.fixtureSha256,
    clock:fixture.clock,dates:fixture.rates.length,categories:fixture.categories.length,order:[]};
  const arms=[];
  try{
    for(const build of options.builds)arms.push(await ready(cell,build));
    await runPairs(arms,meta);
  }finally{
    await finishCell(dir,meta,arms);
  }
  for(const {state} of arms){
    assert.deepEqual(state.errors,[]);
    assert.deepEqual(state.blocked,[]);
    assert.deepEqual(state.requests.filter(r=>r.status===404),[]);
  }
}

function filter(values,wanted){
  if(!wanted)return values;
  const subset=values.filter(value=>String(value)===wanted);
  assert.equal(subset.length,1);
  return subset;
}

async function main(){
  process.env.PLAYWRIGHT_BROWSERS_PATH=resolve('../w04/.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6/web-tools');
  const bundled=join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/index.mjs');
  const {chromium}=await import('playwright-core').catch(()=>import(pathToFileURL(bundled).href));
  const builds=[await bundle('baseline'),await bundle('candidate')];
  const server=createServer(socket=>socket.destroy()).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true,downloadsPath:root,
      args:['--disable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    save(root,'manifest',{candidateStyleControl:control,command:['node','scripts/qa/pulse/web-matched.mjs',...process.argv.slice(2)].join(' '),
      revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),browser:browser.version(),origin,
      builds:builds.map(({variant,hashes})=>({variant,hashes}))});
    for(const rows of filter([50,500,3001],size)){
      for(const viewport of filter([1440,320],width)){
        for(const condition of filter(['normal','slow','offline'],network)){
          await matrixCell({browser,builds,origin},rows,viewport,condition);
        }
      }
    }
  }finally{
    await browser?.close();
    server.close();
  }
}
await main();
