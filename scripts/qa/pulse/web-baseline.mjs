import {writeFileSync, mkdirSync, mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as latency} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {createFixture} from './fixture.mjs';
import {projection, responses, sha256} from './web-baseline-data.mjs';
import {journeys} from './web-baseline-journeys.mjs';

const root = resolve('.omo/evidence/pulse-phase-6/run1/task-4-pulse-phase-6');
const smoke = process.argv.includes('--smoke');
const recovery = process.argv.includes('--recovery');
const folder = recovery ? 'web-recovery' : smoke ? 'web-smoke' : 'web';
const flags = ['--recovery','--smoke','--resume'].filter(flag=>process.argv.includes(flag));
const save = (file, data) => writeFileSync(join(root,file), JSON.stringify(data,null,2)+'\n');

async function bundle() {
  const {output} = await build({configFile:false, envDir:false, publicDir:false, logLevel:'error',
    define:{'import.meta.env.VITE_API_BASE_URL':'""'}, build:{write:false}});
  const assets = new Map(output.map(file=>['/'+file.fileName, file.code ?? file.source]));
  const file = folder+'/build.json';
  save(file, Object.fromEntries([...assets].map(([path,source])=>[path,sha256(source)])));
  return {assets, buildSha256:sha256(readFileSync(join(root,file)))};
}

const headers = {'X-Ledger-Session':'synthetic','X-Ledger-Id':'ledger-0','X-Ledger-User':'owner-a'};
const types = {html:'text/html',css:'text/css',js:'text/javascript',ttf:'font/ttf'};
function asset(route, path, assets) {
  const file = path === '/app' ? '/index.html' : path;
  if (!assets.has(file)) return route.fulfill({status:404});
  const source = assets.get(file);
  return route.fulfill({body:typeof source === 'string'?source:Buffer.from(source),contentType:types[file.split('.').at(-1)],
    headers:{'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'"}});
}

function layoutFor(width) {
  return width === 320
    ? {environment:'narrow-320x640',viewport:{width,height:640}}
    : {environment:'desktop-1440x1080',viewport:{width,height:1080}};
}

async function handleApiRoute(route, url, state, lookup) {
  const item = {path:url.pathname,network:state.network,started:performance.now()};
  state.requests.push(item);
  if (item.network === 'offline') return route.abort('internetdisconnected');
  if (item.network === 'slow') await latency(180);
  const json = lookup(url,state);
  item.status = json ? 200 : 404;
  item.response = performance.now();
  return route.fulfill({headers,status:item.status,json:json ?? {}});
}

function interception({origin,assets,fixture,data,state}) {
  const lookup = responses(fixture,data);
  return async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin || request.method() !== 'GET') {
      state.blocked++;
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return asset(route,url.pathname,assets);
    return handleApiRoute(route,url,state,lookup);
  };
}

async function finishScenario(context, video, dir, state) {
  await context.close();
  await video.saveAs(join(root,dir,'journey.webm'));
  await video.delete();
  save(dir+'/network.json',state);
  if (state.errors.length || state.blocked) throw Error('Unexpected page or egress failure');
}

async function scenario({browser,origin,assets,result},rows,width,network) {
  const {environment,viewport} = layoutFor(width);
  const fixture = createFixture({rows,seed:'baseline'}), data = projection(fixture);
  const dir = folder+'/'+width+'-'+rows+'-'+network;
  const path = join(root,dir);
  mkdirSync(path,{recursive:true});
  const state = {network:'normal',revision:fixture.revision,requests:[],blocked:0,errors:[]};
  const context = await browser.newContext({viewport,locale:'en-CA',timezoneId:fixture.reportingTimezone,
    serviceWorkers:'block',recordVideo:{dir:path,size:viewport}});
  const page = await context.newPage();
  const video = page.video();
  await context.route('**/*',interception({origin,assets,fixture,data,state}));
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>state.errors.push(error.name));
  const meta = {rows,environment,network,fixtureSha256:data.fixtureSha256,visibleRows:data.transactions.length};
  try {
    await page.clock.setFixedTime(new Date(fixture.clock));
    await page.goto(origin+'/app',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('.overview-ledger .merchant-name');
    const cold = await page.evaluate(()=>performance.now());
    result.cold.push({...meta,documentToOverviewMs:cold});
    state.network = network;
    const ctx = {page,meta,path,state,dir,smoke,runs:result.runs,save,recovery};
    if (recovery) await (await import('./web-baseline-recovery.mjs')).replay(ctx,result);
    else await journeys(ctx);
  } finally {
    await finishScenario(context,video,dir,state);
  }
}

function restoreCell(cell, previous, result) {
  const data = projection(createFixture({rows:cell.rows,seed:'baseline'}));
  assert.equal(cell.fixtureSha256,data.fixtureSha256);
  const runs = previous.runs.filter(run=>run.rows===cell.rows && run.environment===cell.environment && run.network===cell.network);
  assert.equal(runs.length,16);
  for (const run of runs) {
    assert.equal(run.fixtureSha256,cell.fixtureSha256);
    assert.equal(run.samples.length,['scroll','refresh'].includes(run.action)?10:20);
    result.runs.push({...run,origin:run.origin ?? previous.origin});
  }
  result.cold.push({...cell,origin:cell.origin ?? previous.origin});
}

function resume(result) {
  const previous = JSON.parse(readFileSync(join(root,folder,'progress.json'),'utf8'));
  for (const key of ['host','revision','buildSha256','browser','clock']) assert.equal(previous[key],result[key]);
  for (const cell of previous.cold) restoreCell(cell,previous,result);
}

function pending(cold,rows,width) {
  const networks = smoke ? ['normal','offline'] : ['normal','slow','offline'];
  const {environment} = layoutFor(width);
  const finished = cold.filter(cell=>cell.rows===rows && cell.environment===environment);
  return (recovery ? ['offline'] : networks).filter(name=>!finished.some(cell=>cell.network===name));
}

async function matrix(args) {
  for (const rows of smoke ? [50] : [50,500,3001]) {
    for (const width of [1440,320]) {
      for (const network of pending(args.result.cold,rows,width)) {
        console.log('Begin',rows,width,network);
        await scenario(args,rows,width,network);
        save(folder+'/progress.json',args.result);
      }
    }
  }
}
async function run() {
  if (!/^D:/i.test(root)) throw Error('D drive required');
  mkdirSync(join(root,folder),{recursive:true});
  const profile = mkdtempSync(join(root,'web-profile-'));
  Object.assign(process.env,{TEMP:profile,TMP:profile,TMPDIR:profile,PLAYWRIGHT_BROWSERS_PATH:join(root,'web-tools')});
  const server = createServer(socket=>socket.destroy()).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    const {assets,buildSha256} = await bundle();
    const bundled = join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core/index.mjs');
    const {chromium} = await import('playwright-core').catch(()=>import(pathToFileURL(bundled).href));
    browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
    const revision = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
    const result = {task:4,command:['node scripts/qa/pulse/web-baseline.mjs',...flags].join(' '),revision,buildSha256,host:'web',
      browser:browser.version(),origin,clock:'2026-03-09T16:00:00.000Z',cold:[],runs:[],gaps:[
        'Local pending web build only. Deployed and paired candidate performance unknown.',
        'Animation frame and DOM probes only. No display presentation or physical keyboard evidence.',
        'No chart point action in this build. Detail opens via Transactions. Only recurring feed exposes a read-only revision refresh.',
        'Two-owner fixture sizes include out-of-scope and reversed rows. Counts in visibleRows are authorized confirmed rows.',
        'Disabled providers. Budget and wealth setup states. Slow adds 180 ms to GET. Offline starts after shell load.',
      ]};
    if (process.argv.includes('--resume')) resume(result);
    await matrix({browser,origin,assets,result});
    save(folder==='web'?'web-baseline.json':folder+'.json',result);
  } finally {
    server.close();
    await browser?.close();
    rmSync(profile,{recursive:true,force:true,maxRetries:5});
  }
}
await run();
