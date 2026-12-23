import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {click,readLog} from '../../../mobile/qa/performance.mjs';
import {device,launch,serial,serve,verifyHost} from './native-baseline-device.mjs';
import {probeNodes} from './native-baseline.mjs';
import {amount,bounds,checkReturn,checkSave,measureFooter,measureHeadings,paymentDay,readState,target,validateHost} from './native-controls.mjs';

const proof=resolve(process.env.PULSE_CONTROLS_CAPTURE??'.omo/evidence/pulse-phase-6/run1/task-9-pulse-phase-6');
assert.equal(realpathSync(proof),proof);
const [apk,bundle]=JSON.parse(readFileSync(join(proof,'native-bundle-hashes.json'),'utf8'));
validateHost(apk,bundle);
for(const file of [apk,bundle])assert.equal(realpathSync(file.Path),resolve(file.Path));
const attempt=process.argv[2];
assert(/^[1-9]\d?$/.test(attempt));
const relative='native-'+attempt;
const output=join(proof,relative);
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}).trim();
const settings={accelerometer_rotation:'system',user_rotation:'system',font_scale:'system',transition_animation_scale:'global',animator_duration_scale:'global',auto_time_zone:'global'};
const zone=ctx=>ctx.shell('getprop','persist.sys.timezone');
const set=(ctx,key,value)=>ctx.shell('settings','put',settings[key],key,String(value));
const key=(ctx,keycode)=>ctx.gesture('keyevent',keycode);
const choose=(ctx,pattern)=>click(ctx,target(ctx.tree,ctx.screen,pattern));
const rotate=(ctx,value)=>ctx.shell('wm','user-rotation','lock',String(value));

function snapshot(ctx) {
  const state=Object.fromEntries(Object.entries(settings).map(([key,table])=>[key,ctx.shell('settings','get',table,key)]));
  assert(Object.values(state).every(value=>/^(null|\d+(\.\d+)?)$/.test(value)));
  assert(/^[\w/+.-]+$/.test(zone(ctx)));
  return {...state,zone:zone(ctx)};
}

function restore(ctx,before) {
  verifyHost(apk);
  ctx.shell('am','force-stop',ctx.pkg);
  if(before.accelerometer_rotation==='1')ctx.shell('wm','user-rotation','free');
  if(zone(ctx)!==before.zone)ctx.shell('cmd','alarm','set-timezone',before.zone);
  for(const name of Object.keys(settings)){
    if(before[name]==='null')ctx.shell('settings','delete',settings[name],name);
    else set(ctx,name,before[name]);
  }
  const after=snapshot(ctx);
  ctx.json('restored.json',after);
  assert.deepEqual(after,before);
}

const sheetTargets={
  months:'November 2026',editor:'Choose Date',calendar:'November 1, 2026',
  reopened:'November 1, 2026',year:'Calendar year','calendar-closed':'Choose Date',
};

async function observe(ctx,name) {
  const id=ctx.mode+'-'+name;
  await ctx.pause(600);
  const expected=sheetTargets[name];
  ctx.tree=ctx.dump();
  if(expected){
    const deadline=performance.now()+15000;
    while(!ctx.tree.includes('content-desc="'+expected)&&performance.now()<deadline){
      await ctx.pause(300);
      ctx.tree=ctx.dump();
    }
    assert(ctx.tree.includes('content-desc="'+expected),'Missing sheet control: '+expected);
  }
  ctx.capture(id,ctx.tree);
  const state=readState(readLog(ctx));
  const row={id,state,ime:ctx.ime(),zone:zone(ctx)};
  if(ctx.tree.includes('content-desc="Save"'))row.footer=measureFooter(ctx.tree,ctx.screen,ctx.shell('dumpsys','window','displays'),row.ime);
  if(['calendar','keyboard-opened-calendar'].includes(name))row.headings=measureHeadings(ctx.tree,ctx.screen,state.fontScale,name==='keyboard-opened-calendar');
  ctx.json(id+'.json',row);
  ctx.artifacts.push(...['png','xml','json'].map(ext=>relative+'/'+id+'.'+ext));
  console.log(id,JSON.stringify(row));
  return row;
}

async function press(ctx,pattern,id) {
  choose(ctx,pattern);
  return observe(ctx,id);
}

async function back(ctx,id) {
  key(ctx,'KEYCODE_BACK');
  return observe(ctx,id);
}

function yearVisible(tree) {
  return probeNodes(tree).find(n=>n['content-desc']==='Calendar year'&&n.text==='2026'&&n.enabled==='true');
}

async function dismissYear(ctx) {
  const start=await press(ctx,/^Choose year\b/,'year');
  assert(start.ime&&yearVisible(ctx.tree)?.focused==='true','Year field did not receive keyboard focus');
  rotate(ctx,1);
  const rotated=await observe(ctx,'landscape');
  assert(rotated.ime&&rotated.state.width>rotated.state.height,'Rotation lost keyboard');
  assert.equal(yearVisible(ctx.tree)?.focused,'true');
  rotate(ctx,0);
  const portrait=await observe(ctx,'portrait');
  assert(portrait.ime&&portrait.state.width<portrait.state.height,'Portrait lost keyboard');
  assert.equal(yearVisible(ctx.tree)?.focused,'true');
  const hidden=await back(ctx,'keyboard-closed');
  assert(!hidden.ime&&yearVisible(ctx.tree),'Back must close the keyboard first');
  await back(ctx,'year-closed');
  assert(!yearVisible(ctx.tree));
  target(ctx.tree,ctx.screen,/^Choose year\b/);
  const editor=await back(ctx,'calendar-closed');
  return checkReturn(ctx.tree,ctx.screen,editor.ime);
}

async function selectPoint(ctx) {
  const selector=probeNodes(ctx.tree).find(node=>node['content-desc']?.includes('Spending'));
  assert(selector,'Missing selector');
  const [x,y,r,b]=bounds(selector);
  const mid=(y+b)/2;
  ctx.gesture('tap',r-12,mid);
  assert.equal((await observe(ctx,'point')).state.index,2);
  const inset=(r-x)*.2;
  ctx.gesture('swipe',r-inset,mid,x+inset,mid,420);
  assert.equal((await observe(ctx,'scrub')).state.index,0);
}

async function selectors(ctx) {
  await selectPoint(ctx);
  await press(ctx,/^Choose Month\b/,'months');
  const month=target(ctx.tree,ctx.screen,/^November 2026\b/);
  assert.equal(month.checked,'true');
  const next=await press(ctx,/^December 2026\b/,'month-selected');
  assert.equal(next.state.month,'2026-12');
}

async function exerciseCalendar(ctx) {
  await editorKeyboard(ctx,'keyboard');
  await press(ctx,/^Choose Date\b/,'calendar');
  assert.equal(target(ctx.tree,ctx.screen,/^November 1, 2026\b/).checked,'true');
  await dismissYear(ctx);
  key(ctx,'KEYCODE_ENTER');
  await observe(ctx,'keyboard-opened-calendar');
  await press(ctx,/^Today\b/,'today');
  const day=ctx.shell('date','+%Y-%m-%d');
  const label=new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day));
  const current=target(ctx.tree,ctx.screen,new RegExp('^'+label+'\\b'));
  assert.equal(current.checked,String(day===paymentDay));
  await back(ctx,'today-closed');
  await press(ctx,/^Choose Date\b/,'reopened');
  const draft=await press(ctx,/^November 2, 2026\b/,'draft');
  assert.equal(draft.state.draft,'2026-11-02');
  return {day,focus:true,rotate:true,back:true,keyboard:true};
}

async function adverse(ctx) {
  const first=zone(ctx);
  const second=first==='Pacific/Auckland'?'America/Toronto':'Pacific/Auckland';
  ctx.shell('cmd','alarm','set-timezone',second);
  const changed=await observe(ctx,'zone-change');
  assert.equal(changed.zone,second);
  assert.equal(changed.state.draft,paymentDay);
  await press(ctx,/^Choose Date\b/,'calendar');
  assert.equal(target(ctx.tree,ctx.screen,/^November 1, 2026\b/).checked,'true');
  const editor=await back(ctx,'calendar-closed');
  checkReturn(ctx.tree,ctx.screen,editor.ime);
  key(ctx,'KEYCODE_ENTER');
  await observe(ctx,'keyboard-opened-calendar');
  key(ctx,'KEYCODE_ENTER');
  const closed=await observe(ctx,'keyboard-reclosed');
  checkReturn(ctx.tree,ctx.screen,closed.ime);
  await editorKeyboard(ctx,'large-keyboard');
  return {zones:[first,second],large:true,reduced:true,focus:true};
}

async function editorKeyboard(ctx,id) {
  const editing=await press(ctx,/^Date$/,id);
  assert(editing.ime,'Editor keyboard did not open');
  assert.equal(target(ctx.tree,ctx.screen,/^Date$/).focused,'true','Date field lost focus');
  target(ctx.tree,ctx.screen,/^Save$/);
  assert(!(await back(ctx,'editor-keyboard-closed')).ime);
}

async function save(ctx,failure) {
  if(failure)return press(ctx,/^Save$/,'saved');
  key(ctx,'KEYCODE_DPAD_DOWN');
  await observe(ctx,'save-focused');
  assert.equal(target(ctx.tree,ctx.screen,/^Save$/).focused,'true','Save did not receive keyboard focus');
  key(ctx,'KEYCODE_ENTER');
  return observe(ctx,'saved');
}

async function run(ctx,mode) {
  ctx.mode=mode;
  ctx.artifacts=[];
  const failure=mode==='failure';
  const scale=failure?2:1;
  const animation=Number(!failure);
  set(ctx,'transition_animation_scale',animation);
  set(ctx,'animator_duration_scale',animation);
  set(ctx,'font_scale',scale);
  await ctx.pause(1000);
  await launch(ctx,/^Edit payment$/);
  writeFileSync(join(output,mode+'-launch.json'),readFileSync(join(output,'launch.json')),{flag:'wx'});
  const loaded=ctx.shell('run-as',ctx.pkg,'sha256sum','files/BridgelessReactNativeDevBundle.js').split(/\s+/)[0];
  ctx.json(mode+'-bundle.json',{loaded});
  assert.equal(loaded,bundle.Hash.toLowerCase(),'Loaded controls bundle differs from the served build');
  rotate(ctx,0);
  await ctx.pause(900);
  const {state}=await observe(ctx,'start');
  assert(state.height>state.width,'Expected portrait after launch');
  assert.equal(state.reduced,failure);
  assert.equal(state.fontScale,scale);
  assert(ctx.tree.includes(amount),'Missing signed refund');
  if(!failure)await selectors(ctx);
  await press(ctx,/^Edit payment$/,'editor');
  const result=failure?await adverse(ctx):await exerciseCalendar(ctx);
  const saved=await save(ctx,failure);
  assert(saved.state.saved&&!saved.state.open);
  checkSave(ctx.tree,ctx.screen,failure?paymentDay:'2026-11-02');
  const undone=await press(ctx,/^Undo$/,'undone');
  assert.equal(undone.state.date,paymentDay);
  assert(!undone.state.saved&&!ctx.tree.includes('Payment saved'));
  return {...result,save:true,undo:true,artifacts:ctx.artifacts};
}

await serve(apk,bundle,async(buildSha256,bundleSha256)=>{
  mkdirSync(output);
  const ctx=device(output);
  const before=snapshot(ctx);
  const meta={task:9,host:'android-probe',serial,packageName:ctx.pkg,revision,buildSha256,bundleSha256,before};
  ctx.json('provenance.json',meta);
  try {
    set(ctx,'accelerometer_rotation',0);
    set(ctx,'user_rotation',0);
    set(ctx,'auto_time_zone',0);
    const happy=await run(ctx,'happy');
    const failure=await run(ctx,'failure');
    ctx.json('result.json',{...meta,happy,failure});
  } finally {restore(ctx,before);}
  writeFileSync(join(proof,'native.json'),readFileSync(join(output,'result.json')),{flag:'wx'});
});
