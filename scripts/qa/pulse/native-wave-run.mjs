import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {click} from '../../../mobile/qa/performance.mjs';
import {device,launch,serial,serve,verifyHost} from './native-baseline-device.mjs';
import {seedIdentity} from './native-baseline.mjs';
import {assertShell,search,text} from './native-journey.mjs';
import {bounds} from './native-controls.mjs';
import {controls,display,narrowSize,nextJourney,previousSize,sha,verifiedHost,waveSpec} from './native-wave.mjs';

const spec=waveSpec(...process.argv.slice(2));
const {task,mode,source,proof,folder}=spec;
const output=join(proof,folder);
const [apk,bundle]=verifiedHost(spec);
const routeId=mode.startsWith('ime-')?'ime':nextJourney(task,mode)&&task===31?'draft':task;
if(mode.startsWith('baseline'))assert.equal(bundle.Hash.toLowerCase(),'6faa24dd91527ccbf25d72b7857f771d1de843487d8f66715004e293af8ed927');
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
const ledger=/^Synthetic ledger 50 (\d{4}-\d\d-\d\d) ([a-f\d]{8})$/i;

function settings(ctx) {
  const night=ctx.shell('cmd','uimode','night').match(/Night mode: (yes|no|auto)/)?.[1];
  const scale=ctx.shell('settings','get','system','font_scale');
  assert(night&&/^\d+(\.\d+)?$/.test(scale),'Unrecognized display settings');
  if(display(task,mode).size)return {night,scale,size:previousSize(ctx.shell('wm','size'))};
  return {night,scale};
}

function configure(ctx,{night,scale,size}) {
  if(size)ctx.shell('wm','size',size);
  ctx.shell('cmd','uimode','night',night);
  ctx.shell('settings','put','system','font_scale',scale);
}

async function baseline(ctx,ui) {
  assert(!ui.seen(/^Quick look$/),'Baseline already includes Quick look');
  await ui.press('activity',/^Activity$/);
  assertShell(ctx.tree,ctx.screen,'Activity');
  await ui.press('search',search);
  await ui.perform('filtered','text','Juniper');
  assert(ctx.tree.includes('text="Juniper"'));
  await ui.back('filter-returned');
  assert(ui.seen(/^Open activity: Juniper Bakery/));
  await ui.press('more',/^More$/);
  for(const [id,pattern] of [['categories',/^Categories/],['ask',/^Ask your ledger/],['settings',/^Settings/]]){
    await ui.seek(id,pattern);
    assert(ui.seen(/^Back to More/),'Missing More return');
    await ui.back(id+'-returned');
  }
}

function checkFixture(route) {
  if(task===21)route.verifyScanner(readFileSync(bundle.Path,'utf8'));
  if(task===25)route.checkPreviewHost(readFileSync(bundle.Path,'utf8'));
  if(task===26)route.verifyAccountsHost(readFileSync(bundle.Path,'utf8'));
  if(route?.verifyFixture)route.verifyFixture(readFileSync(bundle.Path,'utf8'),mode);
}

function selectFixture(ctx,button){
  if(mode!=='phone'&&task!==31)return click(ctx,button);
  // The top of the enlarged debug chooser is behind the status bar.
  const [left,top,right,bottom]=bounds(button);
  ctx.gesture('tap',(left+right)/2,bottom-(bottom-top)/4);
}

async function journey(ctx) {
  const ui=controls(ctx);
  const route=mode==='before'?null:await import('./native-wave-'+routeId+'.mjs');
  checkFixture(route);
  const button=await launch(ctx,route?.seed(mode)??ledger);
  const standard=text(button).toLowerCase().match(ledger);
  ctx.fixture=standard?seedIdentity({rows:50,date:standard[1],checksum:standard[2]}):{name:text(button)};
  ctx.json('fixture.json',ctx.fixture);
  selectFixture(ctx,button);
  await ctx.pause(1700);
  await ui.snap('home');
  assertShell(ctx.tree,ctx.screen,'Pulse');
  if(route)await route.run(ctx,ui);
  else await baseline(ctx,ui);
}

async function execute(ctx,meta) {
  const {night,scale,size}=display(task,mode);
  const prefs={night,scale};
  if(size)prefs.size=narrowSize(ctx.shell('wm','size'),size.join('x'));
  try{
    configure(ctx,prefs);
    await ctx.pause(1000);
    ctx.screen=device(output).screen;
    assert.deepEqual(settings(ctx),prefs);
    if(size)assert.deepEqual([ctx.screen.width,ctx.screen.height],size);
    if(mode==='phone'||task===31)assert.equal(ctx.screen.density.match(/\d+/g).at(-1),'360');
    await journey(ctx);
    ctx.json('result.json',{...meta,screen:ctx.screen,fixture:ctx.fixture,stages:ctx.stages,artifacts:ctx.artifacts});
  }finally{
    verifyHost(apk);
    ctx.shell('am','force-stop',ctx.pkg);
    configure(ctx,meta.before);
    const restored=settings(ctx);
    ctx.json('restored.json',restored);
    assert.deepEqual(restored,meta.before);
  }
}

await serve(apk,bundle,async(buildSha256,bundleSha256)=>{
  mkdirSync(output);
  const ctx={...device(output),task,mode,folder,stages:[],artifacts:[]};
  const inputFile='native-source-'+source+'.json';
  const inputsSha256=sha(join(proof,inputFile));
  const meta={task,mode,source,folder,host:'android-probe',serial,packageName:ctx.pkg,revision,
    buildSha256,bundleSha256,inputFile,inputsSha256,before:settings(ctx)};
  ctx.json('provenance.json',meta);
  await execute(ctx,meta);
});
const result=join(output,'result.json');
writeFileSync(join(proof,'native-'+mode+'.json'),readFileSync(result));
