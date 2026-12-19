import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {click} from '../../../mobile/qa/performance.mjs';
import {device,launch,serial,serve,verifyHost} from './native-baseline-device.mjs';
import {probeNodes,seedIdentity} from './native-baseline.mjs';
import {target} from './native-controls.mjs';
import {assertShell,checkBundle,retained,search,text} from './native-journey.mjs';
import {symbols} from './native-symbol-journey.mjs';

const [flow,number,attempt]=process.argv.slice(2);
assert(['before','light','dark','symbols','fallback'].includes(flow));
assert(/^[1-9]\d?$/.test(attempt));
const task=['symbols','fallback'].includes(flow)?15:14;
const proof=resolve('.omo/evidence/pulse-phase-6/run1/task-'+task+'-pulse-phase-6');
assert.equal(realpathSync(proof),proof);
const relative='native-'+attempt;
const output=join(proof,relative);
const source=Number(number);
assert(Number.isInteger(source)&&source>=1&&source<=99);
const [apk,bundle]=JSON.parse(readFileSync(join(proof,'native-bundle-'+source+'.json'),'utf8'));
checkBundle(apk,bundle,source);
for(const file of [apk,bundle])assert.equal(realpathSync(file.Path),resolve(file.Path));
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
const theme=ctx=>ctx.shell('cmd','uimode','night').match(/Night mode: (yes|no|auto)/)?.[1];
const scale=ctx=>ctx.shell('settings','get','system','font_scale');
const preferences=ctx=>({night:theme(ctx),scale:scale(ctx)});
const key=(ctx,code)=>ctx.gesture('keyevent','KEYCODE_'+code);
const has=(ctx,regex)=>probeNodes(ctx.tree).some(n=>regex.test(text(n)));
const tap=(ctx,regex)=>click(ctx,target(ctx.tree,ctx.screen,regex));

function appearance(ctx,prefs) {
  assert(['yes','no','auto'].includes(prefs.night)&&/^\d+(\.\d+)?$/.test(prefs.scale));
  ctx.shell('cmd','uimode','night',prefs.night);
  ctx.shell('settings','put','system','font_scale',prefs.scale);
}

async function readTree(ctx,name) {
  try{return ctx.dump();}
  catch(error){
    if(error.message!=='No hierarchy')throw error;
    console.warn('Hierarchy unavailable, rechecking the same state',name);
    await ctx.pause(1500);
    return ctx.dump();
  }
}

async function observe(ctx,name,active) {
  await ctx.pause(550);
  ctx.tree=await readTree(ctx,name);
  ctx.capture(name,ctx.tree);
  const stage={name,ime:ctx.ime()};
  if(active)stage.shell=assertShell(ctx.tree,ctx.screen,active);
  ctx.json(name+'.json',stage);
  ctx.stages.push(stage);
  ctx.artifacts.push(...['png','xml','json'].map(ext=>relative+'/'+name+'.'+ext));
  console.log(flow,name);
  return stage;
}

async function press(ctx,pattern,name,active) {
  tap(ctx,pattern);
  return observe(ctx,name,active);
}

async function back(ctx,name,active) {
  key(ctx,'BACK');
  return observe(ctx,name,active);
}

async function openLedger(ctx) {
  const pattern=/^Synthetic ledger 50 (\d{4}-\d\d-\d\d) ([a-f\d]{8})$/i;
  const button=await launch(ctx,pattern);
  const [,date,checksum]=text(button).toLowerCase().match(pattern);
  ctx.fixture=seedIdentity({rows:50,date,checksum});
  ctx.json('fixture.json',ctx.fixture);
  click(ctx,button);
  await ctx.pause(1600);
  const first=ctx.dump();
  ctx.capture('first-layout',first);
  await ctx.pause(700);
  await observe(ctx,'home',flow==='before'?null:'Pulse');
}

async function scrollTo(ctx,pattern) {
  const {width,height}=ctx.screen;
  for(let pass=0;pass<9;pass++){
    try{return target(ctx.tree,ctx.screen,pattern);}
    catch(error){if(!(error instanceof assert.AssertionError))throw error;}
    ctx.gesture('swipe',width*.47,height*.69,width*.47,height*.38,350);
    await ctx.pause(450);
    ctx.tree=ctx.dump();
  }
  throw Error('Could not reach '+pattern.source);
}

async function visit(ctx,pattern,name,active) {
  click(ctx,await scrollTo(ctx,pattern));
  return observe(ctx,name,active);
}

async function baseline(ctx) {
  assert(has(ctx,/^Spending$/)&&has(ctx,/^Overview$/));
  assert.throws(()=>assertShell(ctx.tree,ctx.screen,'Pulse'));
  await press(ctx,/^More$/,'more');
  assert(has(ctx,/^AI analysis/));
}

async function activity(ctx) {
  await press(ctx,/^Activity$/,'activity','Activity');
  tap(ctx,search);
  await ctx.pause(650);
  ctx.gesture('text','Juniper');
  const filtered=await observe(ctx,'filtered');
  assert(filtered.ime&&ctx.tree.includes('text="Juniper"'));
  await back(ctx,'filter-closed','Activity');
  retained(ctx.tree);
  await press(ctx,/^Review$/,'review','Review');
  await press(ctx,/^Activity$/,'returned','Activity');
  retained(ctx.tree);
}

async function directory(ctx) {
  await press(ctx,/^More$/,'more','More');
  await visit(ctx,/^Ask your ledger/,'ask','More');
  assert(has(ctx,/^Back to More/));
  await back(ctx,'ask-returned','More');
  await visit(ctx,/^Settings/,'settings','More');
  await visit(ctx,/^Notification capture/,'capture','More');
  assert(has(ctx,/^Back to Settings/));
  await back(ctx,'capture-returned','More');
  await visit(ctx,/^About Border Ledger/,'about');
  assert(has(ctx,/Version .*build/i));
  await back(ctx,'about-returned','More');
  await back(ctx,'more-returned','More');
}

async function closeDraft(ctx,sheet) {
  assert(has(ctx,/^Close/));
  if(sheet.ime){
    const closed=await back(ctx,sheet.name+'-keyboard-closed');
    assert(!closed.ime&&has(ctx,/^Close/),'Keyboard Back lost draft');
  }
  await back(ctx,sheet.name+'-closed','Pulse');
  assert.equal(target(ctx.tree,ctx.screen,/^Add transaction$/).focused,'true');
  if(ctx.ime())throw Error('Keyboard still active');
}

async function journey(ctx) {
  await openLedger(ctx);
  if(flow==='before')return baseline(ctx);
  await closeDraft(ctx,await press(ctx,/^Add transaction$/,'entry'));
  if(flow==='dark'){
    key(ctx,'ENTER');
    await closeDraft(ctx,await observe(ctx,'hardware-entry'));
  }
  await activity(ctx);
  if(flow==='light')await directory(ctx);
}

async function execute(ctx,meta) {
  assert(meta.before.night&&meta.before.scale,'Unrecognized Android preferences');
  const dark=['dark','fallback'].includes(flow);
  try{
    appearance(ctx,{night:dark?'yes':'no',scale:dark?'2.0':'1.0'});
    await ctx.pause(1000);
    ctx.screen=device(output).screen;
    assert.equal(theme(ctx),dark?'yes':'no');
    assert.equal(Number(scale(ctx)),dark?2:1);
    if(task===15)await symbols(ctx,{has,press,observe,back,tap,visit,key},dark);
    else await journey(ctx);
    ctx.json('result.json',{...meta,screen:ctx.screen,fixture:ctx.fixture,stages:ctx.stages,artifacts:ctx.artifacts});
  }finally{
    verifyHost(apk);
    ctx.shell('am','force-stop',ctx.pkg);
    appearance(ctx,meta.before);
    const restored=preferences(ctx);
    ctx.json('restored.json',restored);
    assert.deepEqual(restored,meta.before);
  }
}

await serve(apk,bundle,async(buildSha256,bundleSha256)=>{
  mkdirSync(output);
  const ctx={...device(output),stages:[],artifacts:[]};
  const meta={task,source,flow,host:'android-probe',serial,packageName:ctx.pkg,revision,buildSha256,bundleSha256,before:preferences(ctx)};
  ctx.json('provenance.json',meta);
  await execute(ctx,meta);
  writeFileSync(join(proof,'native-'+flow+'.json'),readFileSync(join(output,'result.json')));
});
