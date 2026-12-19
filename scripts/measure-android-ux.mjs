import {groupedJourney,receiptDate} from '../mobile/qa/grouped-journey.mjs';
import {performanceJourney} from '../mobile/qa/performance.mjs';
import {timingJourney,createCaptureDir} from '../mobile/qa/pulse-capture.mjs';
import {replayNative} from '../mobile/qa/pulse-native.mjs';
import {navigation as secondaryNavigation} from '../mobile/qa/secondary-journeys.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {mkdirSync, writeFileSync, statSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {seedLedger} from '../mobile/qa/seed.mjs';

const {values} = parseArgs({options:{
  serial:{type:'string'}, out:{type:'string'}, scenario:{type:'string',default:'all'},
  source:{type:'string'},apk:{type:'string'},reuse:{type:'boolean',default:false},flows:{type:'string'},routes:{type:'string'},package:{type:'string'},variant:{type:'string',default:'candidate'}, rows:{type:'string',default:'500'}, profile:{type:'boolean',default:false},
}});
assert(/^emulator-\d+$/.test(values.serial),'Select an explicit emulator');
assert(values.out,'Choose an evidence directory');
assert(['all','entry','categories','refresh','scroll','navigation','discovery','grouped','appearance','timing'].includes(values.scenario),'Unknown journey');
const timing=values.scenario==='timing';
const flows=values.flows?.split(',');
if(flows){
  assert.equal(values.scenario,'scroll','--flows requires --scenario scroll');
  assert(flows.every(name=>['scroll','tabs','picker','refresh'].includes(name)),'Unknown performance flow');
}
if(values.reuse)assert(values.scenario==='navigation' && !values.profile,'--reuse is for debug navigation only');
const routes=values.routes?.split(',');
const previewLogin=values.scenario==='navigation' && (!routes || routes.includes('login'));
const source=path.resolve(values.source??process.cwd());
const output=path.resolve(values.out), pkg=values.package??(values.profile?'com.lofuyu.borderledger.probeprofile':'com.lofuyu.borderledger.probe');
assert(['com.lofuyu.borderledger.probe','com.lofuyu.borderledger.probeprofile','com.lofuyu.borderledger.languageqa'].includes(pkg),'Only an isolated probe package is permitted');
if(timing)assert(values.apk,'Provide the exact installed QA APK');
if(timing)createCaptureDir(output);else mkdirSync(output,{recursive:true});
const adb=(...args)=>execFileSync('adb',['-s',values.serial,...args],{maxBuffer:24*1024*1024,timeout:45000});
const shell=(...args)=>adb('shell',...args).toString().trim();
const log={source:timing?'signed-out QA host':source,package:pkg,variant:values.variant,serial:values.serial,scenario:values.scenario,rows:Number(values.rows),gestures:[],captures:[],runAt:new Date().toISOString()};
const save=(name,body)=>writeFileSync(path.join(output,name),body);
const json=(name,value)=>save(name,JSON.stringify(value,null,2));
const emptyHierarchy={tree:null,at:-Infinity};
let lastTree=emptyHierarchy;
function inspectHierarchy(file){
  if(timing)assertForeground();
  try{
    shell('rm','-f',file);
    shell('uiautomator','dump',file);
    const tree=shell('cat',file);
    if(timing){
      assertForeground();
      assert(nodes(tree).every(node=>node.package===pkg),'Unexpected package in timing hierarchy');
    }
    return tree;
  }finally{shell('rm','-f',file);}
}
function missingHierarchy(status){
  if(timing)throw Error('No foreground probe hierarchy');
  const foreground=shell('dumpsys','activity','activities').split('\n').find(line=>line.includes('mResumedActivity') || line.includes('topResumedActivity'));
  if(foreground?.includes(pkg+'/'))save('hierarchy-unavailable.png',adb('exec-out','screencap','-p'));
  throw Error('UIAutomator failed to capture a fresh hierarchy: '+status);
}
const dump=()=>{
  if(performance.now()-lastTree.at<220)return lastTree.tree;
  const file='/sdcard/ux-journey-'+process.pid+'.xml';
  let status='';
  for(let attempt=0;attempt<3;attempt++){
    try{
      const tree=inspectHierarchy(file);
      if(tree.includes('</hierarchy>')){
        lastTree={tree,at:performance.now()};
        return tree;
      }
    }catch(error){status+=' '+error.message;}
  }
  return missingHierarchy(status);
};
const attributes=node=>Object.fromEntries([...node.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
const nodes=tree=>[...tree.matchAll(/<node\b[^>]*>/g)].map(m=>attributes(m[0]));
function visible(node){
  const [left,top,right,bottom]=node.bounds.match(/-?\d+/g).map(Number);
  return right-left>=20 && bottom-top>=20 && right>0 && bottom>0;
}
function locate(tree,pattern,editable=false) {
  const candidates=nodes(tree).filter(n=>visible(n) && (!editable||n.class==='android.widget.EditText'));
  return candidates.find(n=>n['content-desc']&&pattern.test(n['content-desc']))
    ?? candidates.find(n=>n.clickable==='true'&&n.class!=='android.widget.EditText'&&n.text&&pattern.test(n.text))
    ?? candidates.find(n=>n.class!=='android.widget.EditText'&&n.text&&pattern.test(n.text));
}
function capture(name,tree=dump()) {
  assert(tree.includes('package="'+pkg+'"')&&!tree.includes('Service content is tested separately'),'Stub screen or incorrect package');
  if(timing){
    assertForeground();
    if(log.seed)save(name+'.xml',tree);
    return;
  }
  const png=adb('exec-out','screencap','-p');
  assert.equal(png.readUInt32BE(0),0x89504e47);
  save(name+'.png',png);save(name+'.xml',tree);log.captures.push(name);
}
function gesture(...args) {
  if(timing)assertForeground();
  lastTree=emptyHierarchy;
  log.gestures.push({at:performance.now(),action:args});
  shell('input',...args.map(String));
}
function tapNode(node) {
  const [x,y,right,bottom]=node.bounds.match(/\d+/g).map(Number);
  gesture('tap',Math.round((right+x)/2),Math.round((bottom+y)/2));
}
const swipe=(back=false)=>gesture('swipe',log.width/2,log.height*(back?.32:.73),log.width/2,log.height*(back?.73:.32),350);
async function search(pattern,{swipes=0,editable=false}={}) {
  let tree='';
  for(let index=0;index<=swipes;index++){
    const deadline=Date.now()+(swipes===0?15000:index===0?2500:0);
    do{
      tree=dump();
      const node=locate(tree,pattern,editable);
      if(node)return node;
      if(Date.now()>=deadline)break;
      await pause(300);
    }while(true);
    if(index<swipes){swipe();await pause(280);}
  }
  capture('missing-'+log.captures.length,tree);
  throw Error('Could not find '+pattern);
}
async function tap(pattern,options) { const node=await search(pattern,options);tapNode(node);await pause(300); }
const back=async()=>{gesture('keyevent','KEYCODE_BACK');await pause(400);};

async function hideIme(){
  if(!/mInputShown=true/.test(shell('dumpsys','input_method')))return;
  gesture('tap',Math.round(log.width*.16),Math.round(log.height*.974));
  await pause(350);
  assert(!/mInputShown=true/.test(shell('dumpsys','input_method')),'IME did not dismiss through its system affordance');
}
const matches=(tree,text)=>Boolean(locate(tree,text));
async function openSeed(seedNode){
  const started=performance.now();
  tapNode(seedNode);
  const financialTotal=/^CAD\s+[\d,]+\.\d{2}$/;
  let spending=dump();
  while(!matches(spending,financialTotal) && performance.now()-started<30000){
    await pause(250);
    spending=dump();
  }
  assert(matches(spending,financialTotal),'First financial amount did not load');
  log.firstFinancialAmountObservedMs=performance.now()-started;
  capture('spending',spending);
}
async function returnToSeed(){
  if(!values.reuse || !log.seed)return false;
  try{
    const tree=dump();
    if(!tree.includes('package="'+pkg+'"'))return false;
    if(matches(tree,/^Synthetic ledger /i))return true;
    if(!matches(tree,/^More$/i))return false;
    await tap(/^More$/i);
    await tap(/^Sign out$/i,{swipes:6});
    return matches(dump(),/^Synthetic ledger /i);
  }catch(error){
    (log.recoveryFailures??=[]).push(error.message);
    return false;
  }
}
function recordProbeDevice() {
  assert.match(shell('getprop','ro.kernel.qemu'),/1/);
  assert.match(shell('pm','path',pkg),/^package:/);
  log.device=shell('getprop','ro.build.fingerprint');log.night=shell('cmd','uimode','night');log.locale=shell('getprop','ro.product.locale');log.api=shell('getprop','ro.build.version.sdk');
  log.size=shell('wm','size');log.density=shell('wm','density');log.fontScale=shell('settings','get','system','font_scale');
  [log.width,log.height]=log.size.match(/(\d+)x(\d+)/g).at(-1).split('x').map(Number);
  log.version=shell('dumpsys','package',pkg).split('\n').filter(v=>/versionName=|versionCode=|PROFILEABLE_BY_SHELL|DEBUGGABLE|flags=\[/.test(v)).join('\n');
  if(timing){
    assert(adb('get-state').toString().trim()==='device','Selected emulator disconnected');
    assert(adb('emu','avd','name').toString().trim().split(/\s+/).join(' ')==='bl-everyday-api36 OK','Unexpected AVD');
    log.buildSha256=verifyApk();
    save('installed-sha256.txt',log.buildSha256);
    log.revision=execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
  }
  if(values.profile)verifyProfile();
}
function assertForeground(){
  const focused=shell('dumpsys','window').split('\n').find(line=>line.includes('mCurrentFocus='));
  assert(focused?.includes(' '+pkg+'/'),'Selected probe is not foreground');
}
async function launchProbe() {
  if(await returnToSeed())return;
  shell('am','force-stop',pkg);
  const launch=shell('am','start','-W','-n',pkg+(values.profile?'/com.lofuyu.borderledger.MainActivity':'/com.lofuyu.borderledger.react.ReactNativeActivity'));
  save('launch.txt',launch);
}
function verifyApk(){
  const installed=shell('pm','path',pkg).replace(/^package:/,'');
  assert(/^\/data\/app\/[\w.~+/=-]+\.apk$/.test(installed),'Expected a single installed base APK');
  const digest=createHash('sha256').update(readFileSync(values.apk)).digest('hex');
  assert.equal(shell('sha256sum',installed).split(/\s+/)[0],digest,'Installed package differs from the supplied APK');
  return digest;
}
function verifyProfile(){
  assert(!/\bDEBUGGABLE\b/.test(log.version),'Debuggable packages cannot supply timings');
  if(/\bPROFILEABLE_BY_SHELL\b/.test(log.version))return;
  assert(values.apk && process.env.UX_AAPT2,'Provide the installed APK and UX_AAPT2 to verify its binary manifest');
  const digest=verifyApk();
  const manifest=execFileSync(process.env.UX_AAPT2,['dump','xmltree',values.apk,'--file','AndroidManifest.xml'],{encoding:'utf8'});
  const profile=manifest.match(/E: profileable[^\n]*(?:\n\s*A:[^\n]*)+/)?.[0]??'';
  assert(/android:shell[^\n]*=true/.test(profile),'Binary manifest does not permit shell profiling');
  assert(!/android:debuggable[^\n]*=true/.test(manifest),'Binary manifest permits debugging');
  log.profileVerifiedApkSha256=digest;
}
async function begin({skipLogin=false,mode='Synthetic'}={}) {
  recordProbeDevice();
  await launchProbe();
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){
    const tree=dump();
    const option=locate(tree,new RegExp('^'+mode+' ledger '+values.rows+' (\\d{4}-\\d{2}-\\d{2}) ([a-f0-9]{8})$','i'));
    if(option){
      const label=option['content-desc']||option.text;
      const [,date,checksum]=label.match(/(\d{4}-\d{2}-\d{2}) ([a-f0-9]{8})$/i);
      const data=seedLedger(log.rows,date);
      assert.equal(data.id,checksum.toLowerCase(),'Seed checksum differs');
      assert.equal(data.transactions.length,log.rows);
      log.seed={date,checksum:checksum.toLowerCase(),categories:data.categories.length,transactions:data.transactions.length};
      log.fixtureDigest=createHash('sha256').update(['seed.mjs','categoryStore.js','services.js','JourneyHost.jsx','language.js','secondary-services.js','metro.config.cjs'].map(file=>readFileSync(path.join(source,'mobile','qa',file))).map(bytes=>bytes.toString('hex')).join(':')).digest('hex');
      capture('seed',tree);
      if(!skipLogin && previewLogin){
        await tap(/^Preview signed-out Login$/i);
        await search(/^Login options$/i);capture('login',lastTree.tree);
        await pause(750);await tap(/^Login options$/i);await search(/^Close login options$/i);capture('login-options');
        await tap(/^Close login options$/i);
        const preference=await search(/^Stay signed in for up to 30 days$/i);
        tapNode(preference);await pause(450);
        const changed=await search(/^Stay signed in for up to 30 days$/i);
        assert.notEqual(changed.checked,preference.checked,'Stay signed in did not change');
        capture('login-preference',lastTree.tree);await back();await pause(700);
      }
      const seedNode=previewLogin && !skipLogin?await search(new RegExp('^Synthetic ledger '+values.rows+' ','i')):option;
      await openSeed(seedNode);
      return;
    }
  }
  capture('launch-failed');throw Error('Signed-out synthetic host did not start');
}
async function activity() {await tap(/^Activity$/i);await pause(450);}
async function navigation(){
  await secondaryNavigation({capture,tap,back,search,dump,matches,swipe,activity,pause,gesture,variant:values.variant,routes,fresh:()=>begin({skipLogin:true})});
}
async function entry(){
  let tree=dump();
  if(!matches(tree,/^Add transaction$/i))await activity();
  await tap(/^Add transaction$/i);
  tree=dump();
  if(matches(tree,/^Enter manually$/i)){capture('entry-menu',tree);await tap(/^Enter manually$/i);}
  capture('entry-draft');
  await tap(/^Amount$/i,{editable:true});gesture('text','12.34');await pause(350);await hideIme();
  await tap(/^Description$/i,{swipes:3,editable:true});gesture('text','QA%spurchase');await pause(350);await hideIme();
  await tap(/^Choose category(?:$|,)/i,{swipes:7});await tap(/^Search or add a category$/i,{swipes:3,editable:true});
  gesture('text','Rent');await pause(300);await hideIme();capture('entry-rent');await tap(/^Rent$/i,{swipes:2});
  await tap(/^Save transaction$/i,{swipes:8});await pause(600);
  await tap(/^(Spending|Overview)$/i);await activity();
  const purchase=/^Open activity: QA purchase · CAD\s+12\.34 · .* · Rent · /i;
  const row=await search(purchase,{swipes:2});
  const saved=dump();
  assert.equal(nodes(saved).filter(node=>purchase.test(node['content-desc'])).length,1);
  capture('entry-saved',saved);
  tapNode(row);await search(/^Activity detail$/i);
  await search(/^QA purchase(?:$| · CAD\s+12\.34$)/i);await search(/(?:^| · )CAD\s+12\.34$/i);capture('entry-saved-detail');
}
function center(node){
  const [x,y,right,bottom]=node.bounds.match(/-?\d+/g).map(Number);
  return [Math.round((x+right)/2),Math.round((y+bottom)/2)];
}
const expectReadout=(date,amount)=>new RegExp('^(?:Selected day|Highest day) \\u00b7 '+date+', CAD '+amount.replace('.','\\.')+'$');
async function scrubChart(){
  const initial=dump(),summary=/^(?:Selected day|Highest day) \u00b7 (\d{4}-\d{2}-\d{2}), CAD ([\d,]+\.\d{2})$/;
  const initialReadout=locate(initial,summary)['content-desc'].match(summary);
  const marks=nodes(initial).filter(n=>visible(n)&&/^[A-Z][a-z]{2} \d+, \d{4}, CAD, [\d,]+\.\d{2}/.test(n['content-desc']));
  function value(node){
    const [date,amount]=node['content-desc'].split(', CAD, ');
    return {date:new Date(date+' UTC').toISOString().slice(0,10),amount:amount.split(', ')[0]};
  }
  const mark=marks.find(n=>value(n).date!==initialReadout[1] && value(n).amount!==initialReadout[2] && value(n).amount!=='0.00');
  assert(mark,'Need a distinct nonzero day in the chart');
  const scrubbed=value(mark);
  const origin=marks.find(n=>value(n).date===initialReadout[1]);
  assert(origin,'Selected day is absent from the visible chart');
  gesture('swipe',...center(origin),...center(mark),320);await pause(450);
  await search(expectReadout(scrubbed.date,scrubbed.amount));capture('day-scrub');
  return {initialReadout,scrubbed};
}
async function selectDifferentDay(initialReadout,scrubbed){
  await tap(/^Daily breakdown(?:$|,)/i);
  const choice=nodes(dump()).find(n=>{
    const match=n['content-desc'].match(/^(\d{4}-\d{2}-\d{2}), CAD, ([\d,]+\.\d{2})(?:,|$)/);
    return visible(n) && match && ![initialReadout[1],scrubbed.date].includes(match[1]) && ![initialReadout[2],scrubbed.amount,'0.00'].includes(match[2]);
  });
  assert(choice,'Need another nonzero day with a different total in Daily breakdown');
  const [selectedDate,,amount]=choice['content-desc'].split(', ');
  tapNode(choice);await pause(400);
  const selector=expectReadout(selectedDate,amount);
  for(let i=0;i<4&&!matches(dump(),selector);i++)swipe(true);
  await search(selector);capture('day-selection-changed');
  return {selector,selectedDate,amount};
}
async function discovery(){
  const {initialReadout,scrubbed}=await scrubChart();
  const {selector,selectedDate,amount}=await selectDifferentDay(initialReadout,scrubbed);
  const expected=seedLedger(log.rows,log.seed.date).transactions.filter(row=>row.currency==='CAD' && row.occurredAt.startsWith(selectedDate));
  const day=await search(/^Open activity:/i,{swipes:8}),savedLabel=day['content-desc'];
  const linked=expected.find(row=>savedLabel.startsWith('Open activity: '+row.merchant+' \u00b7 CAD') && savedLabel.includes((Number(row.signedMinorUnits)/100).toFixed(2)+' \u00b7'));
  assert(linked,'Linked purchase does not match the selected day and currency');
  tapNode(day);await search(/^Activity detail$/i);
  await search(receiptDate(selectedDate));capture('day-purchase-detail');
  log.daySelection={initial:initialReadout[0],scrubbed,selectedDate,amount,linkedPurchaseId:linked.id,savedLabel};
  await back();const returnRow=await search(/^Open activity:/i,{swipes:2});
  assert.equal(returnRow['content-desc'],savedLabel);capture('day-purchase-back');
  for(let i=0;i<4&&!matches(dump(),selector);i++)swipe(true);
  await search(selector);capture('day-restored');
  await tap(/^Choose spending category(?:$|,)/i,{swipes:12});
  await tap(/^Search spending categories$/i,{editable:true});gesture('text','Rent');await hideIme();
  await tap(/^Rent$/i);
  const dated=await search(/^Open activity: .* \u00b7 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:/i,{swipes:10});
  const label=dated['content-desc'];
  const rent=seedLedger(log.rows,log.seed.date).transactions.find(row=>
    row.category==='Rent' && label.startsWith('Open activity: '+row.merchant+' \u00b7 '+row.currency)
    && label.includes((Number(row.signedMinorUnits)/100).toFixed(2)+' \u00b7 '+row.occurredAt.slice(0,10)));
  assert(rent,'Dated category activity did not match a seeded Rent purchase');
  log.rentPurchase={id:rent.id,label};
  capture('rent-spending-and-activity');
  tapNode(dated);await search(/^Activity detail$/i);
  await search(receiptDate(rent.occurredAt.slice(0,10)));capture('rent-purchase-detail');
}
async function appearance(){
  capture('large-spending');
  await activity();capture('large-activity');
  await tap(/^Add transaction$/i);capture('large-draft');await back();
}
async function categories(){
  await tap(/^More$/i);let tree=dump();
  if(!matches(tree,/^Categories(?:$|,)/i))await tap(/^Settings(?:$|,)/i,{swipes:4});
  await tap(/^Categories(?:$|,)/i,{swipes:6});capture('categories');
  if(values.variant==='baseline'){
    await tap(/^More actions for Rent$/i,{swipes:16});capture('rent-actions');
    await tap(/^Move Rent$/i);capture('rent-move');await back();capture('rent-back');
    return;
  }
  await tap(/^Manage Rent$/i,{swipes:12});capture('rent-editor');
  await tap(/^Move Rent(?:$|,)/i,{swipes:5});capture('rent-parent-picker');
  await tap(/^Move Rent to Food$/i,{swipes:3});await pause(450);
  await tap(/^More$/i);await tap(/^Categories(?:$|,)/i,{swipes:6});
  if(matches(dump(),/^Collapse Food$/i))await tap(/^Collapse Food$/i);
  await tap(/^Expand Food$/i,{swipes:5});
  await search(/^Manage Rent$/i,{swipes:5});
  await tap(/^Collapse Food$/i);
  assert(!matches(dump(),/^Manage Rent$/i),'Rent stayed visible after collapsing Food');
  await tap(/^Expand Food$/i);await search(/^Manage Rent$/i);capture('rent-move-persisted');
  await tap(/^Manage Rent$/i);
  await tap(/^Move Rent(?:$|,)/i,{swipes:3});await tap(/^Move Rent to Top level$/i);
  await tap(/^Search categories$/i,{editable:true,swipes:3});gesture('text','Rent');await pause(300);await hideIme();
  await tap(/^Manage Rent$/i);await tap(/^More actions for Rent$/i,{swipes:5});capture('rent-actions');
  await tap(/^Remove Rent$/i);await tap(/^Remove$/i);await pause(400);
  await search(/^Restore Rent$/i,{swipes:5});capture('rent-removed');
  await tap(/^Restore Rent$/i);await search(/^Manage Rent$/i,{swipes:5});capture('rent-restored');
}
async function refresh(){
  capture('before-refresh');swipe(true);await pause(100);capture('after-pull');
  if(values.variant==='candidate'){
    await tap(/^More options$/i);
    await search(/^Refresh$/i);capture('refresh-menu');
    await tap(/^Refresh$/i);await search(/^CAD\s+[\d,]+\.\d{2}$/);capture('after-refresh-control');
    return;
  }
  const button=await search(/^Refresh report$/i,{swipes:12});
  tapNode(button);await pause(250);capture('after-refresh-control');
}
async function scroll(){
  const execute=timing?timingJourney:performanceJourney;
  await execute({capture,tap,back,search,dump,hideIme,matches,swipe,activity,pause,gesture,shell,adb,log,save,json,output,pkg,
    serial:values.serial,profile:values.profile,variant:values.variant,flows});
}
const grouped=()=>groupedJourney({log,tap,gesture,search,dump,matches,nodes,hideIme,capture,tapNode,pause,swipe,back});
const journeys={entry,categories,refresh,scroll,timing:scroll,navigation,discovery,grouped,appearance};
async function record(name,run){
  const prefix='/sdcard/ux-'+name+'-'+process.pid+'-'+Date.now();
  const stop=prefix+'.stop';
  const command='n=1; while [ ! -e '+stop+' ]; do screenrecord --size 540x1200 --bit-rate 1800000 --time-limit 180 '+prefix+'-$n.mp4 || exit; n=$((n+1)); done';
  const recording=spawn('adb',['-s',values.serial,'shell',command],{stdio:'ignore'});
  const stopped=new Promise(resolve=>recording.once('close',resolve));
  try {await run();}
  finally {
    shell('touch',stop);
    const processes=shell('ps','-A','-o','PID,NAME,ARGS').split('\n');
    for(const line of processes){
      const fields=line.trim().split(/\s+/);
      if(fields[1]==='screenrecord' && line.includes(prefix))shell('kill','-2',fields[0]);
    }
    await stopped;
    const files=shell('ls',prefix+'-*.mp4').split(/\s+/);
    assert(files.every(file=>file.startsWith(prefix+'-')),'Missing screen recording');
    for(const file of files){
      const number=Number(file.slice(prefix.length+1,-4));
      assert(Number.isInteger(number)&&number>0,'Unexpected segment number');
      const artifact=name+(number===1?'':'-'+number)+'.mp4';
      adb('pull',file,path.join(output,artifact));assert(statSync(path.join(output,artifact)).size>1024,'Empty recording');
      (log.recordings??=[]).push(artifact);
      shell('rm','-f',file);
    }
    shell('rm','-f',stop);
  }
}
async function main(){
  for(const name of values.scenario==='all'?['entry','categories','refresh','scroll','navigation']:[values.scenario]){
    await begin({mode:timing||name==='scroll'?'Timing':'Synthetic'});
    if(name==='scroll'||timing)await journeys[name]();else await record(name,journeys[name]);
    (log.completed??=[]).push(name);
  }
}
try{
  await main();log.result='pass';
  if(timing){
    json('manifest.json',log);
    json('native-trace.json',replayNative(output));
  }
}catch(error){
  log.result='fail';
  log.error=timing?'Probe verification failed':error.message;
  process.exitCode=1;
  console.error(timing?error.stack.match(/(?:pulse-native|pulse-capture|measure-android-ux|performance)\.mjs:\d+:\d+/g)??log.error:error.message);
}
finally{json('manifest.json',log);}
