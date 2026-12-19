import {test} from 'node:test';
import assert from 'node:assert/strict';
import {joinTrial,compare} from './report.mjs';
import {fixture,adapt,adaptSource} from './bundle.mjs';

test('timed native trials require a matching drawn and presented frame after the gesture', async()=>{
  const tap={down:1e6,up:2e6,draw:4e6,observed:9e6,frame:10,result:'Rent'};
  const presented={id:10,start:3e6,end:8e6,display:18,missed:false};
  assert.equal(joinTrial(tap,[presented]).contentMs,7);
  for(const mismatch of [{id:11},{start:5e6},{end:3e6},{display:0},{dropped:true}]){
    assert.equal(joinTrial(tap,[{...presented,...mismatch}]).contentMs,null);
  }
  assert.equal(joinTrial({...tap,error:'wrong row'},[presented]).contentMs,null);
  assert.equal(joinTrial(tap,[presented,presented]).contentMs,null);
});

test('matched stats count interrupted and unmatched observations without a ratio',async()=>{
  const samples=Array.from({length:20},(_,i)=>({trial:i+1,contentMs:i+1}));
  const both=compare(samples,samples,20);
  assert.equal(both.before.median,10.5);
  assert.equal(both.before.p95,19);
  assert.equal(both.before.worst,20);
  assert.equal(both.ratio.p95,1);
  assert.equal(compare(samples,samples.slice(1),20).ratio,null);
  assert.equal(compare(samples,[...samples.slice(1),samples[1]],20).ratio,null);
  samples[1].error='wrong row';
  samples[2].contentMs=null;
  const failed=compare(samples,samples,20);
  assert.equal(failed.before.errors,1);
  assert.equal(failed.before.unmatched,1);
  assert.equal(failed.ratio,null);
});

test('synthetic timing uses the retained fixture, fixed time, and fail-closed bundle adapter',async()=>{
  for(const size of [50,500,3001]){
    const data=fixture(size);
    assert.equal(data.transactions.length,size);
    assert.equal(data.transactions[0].occurredAt,'2026-12-15T16:00:00.000Z');
    assert.throws(()=>adapt('function SeedChooser(){}',data,'normal'),/Synthetic/);
  }
  assert.throws(()=>fixture(40));
  const registration='x.registerAsset({__packager_asset:!0,httpServerLocation:"/assets/assets/icons/category",name:"food",type:"png"})';
  const adapted=adapt("global.__pulseTiming;"+registration,fixture(50),'slow');
  assert.match(adapted,/"__packager_asset":true,"httpServerLocation":/);
  assert.throws(()=>adaptSource('services.js','unexpected'),/Synthetic/);
});

test('offline retained rows never end the refreshed content clock',()=>{
  const frame={id:10,start:3e6,end:8e6,display:18};
  const pull={offline:true,down:1e6,up:6e6,draw:4e6,observed:9e6,frame:10,result:'Unavailable offline'};
  assert.equal(joinTrial(pull,[frame]).contentMs,null);
  assert.equal(joinTrial(pull,[frame]).observedMs,null);
});

test('a dropped draw cannot end timing but a later verified display can',()=>{
  const frames=[{id:10,start:3e6,end:8e6,display:18,dropped:true},{id:11,start:6e6,end:12e6,display:19}];
  const tap={down:1e6,up:2e6,draws:[[10,4e6],[11,8e6]],observed:9e6,result:'Rent'};
  assert.equal(joinTrial(tap,frames).contentMs,11);
  assert.equal(joinTrial(tap,frames).contentId,11);
});

test('selected vsync replaces preferred token only for a unique main-window callback',()=>{
  const frames=[{id:12,start:3e6,end:10e6,display:19}];
  const timed={down:1e6,up:2e6,draws:[[10,4e6,123]],observed:6e6,result:'Rent'};
  const actual={id:12,vsync:123};
  assert.equal(joinTrial(timed,frames,[actual]).contentMs,9);
  assert.equal(joinTrial(timed,frames,[actual,actual]).contentMs,null);
  assert.equal(joinTrial(timed,frames,[{id:12,vsync:155}]).contentMs,null);
});

test('per-route service replay rejects a wrong revision, missed pull and offline write',async()=>{
  const {checkRefresh}=await import('./report.mjs');
  const warm=['PX_PORT normal 1','PX_REQUEST {"revision":2}','PX_RESULT {"route":"spending","revision":2,"expected":"CAD 4.00"}'];
  const valid=['PX_PORT normal 2','PX_REQUEST {"revision":3}','PX_RESULT {"route":"spending","revision":3,"expected":"CAD 4.01"}'];
  const check=markers=>checkRefresh(markers,'spending','normal',2);
  assert.equal(check([...warm,...valid]).valid,true);
  assert.equal(check([...warm,...warm]).valid,false);
  assert.equal(check([...warm,...valid.slice(0,2)]).valid,false);
  assert.equal(check(warm).valid,false);
  const offline=['PX_PORT offline 1','PX_RESULT {"route":"spending","revision":1,"expected":"CAD 3.99"}'];
  assert.equal(checkRefresh(offline,'spending','offline',1).valid,true);
  assert.equal(checkRefresh([...offline,warm[1]],'spending','offline',1).valid,false);
});
test('feedback ends on the earliest displayed indication, independently from content',()=>{
  const tap={down:1e6,up:2e6,draws:[[12,14e6]],signals:[[10,4e6,0,'lost'],[11,8e6,0,'Ripple'],[12,14e6,0,'Rent']],observed:15e6,result:'Rent'};
  const frames=[{id:10,start:2e6,end:7e6,display:17,dropped:true},{id:11,start:7e6,end:10e6,display:18},{id:12,start:12e6,end:17e6,display:19}];
  const result=joinTrial(tap,frames);
  assert.equal(result.feedbackMs,9);
  assert.equal(result.feedbackSignal,'Ripple');
  assert.equal(result.contentMs,16);
  assert.equal(result.releaseMs,15);
});

test('control separates sampled and passive re-taps and discards setup frames',async()=>{
  const {controlStats}=await import('./report.mjs');
  const timed=[{trial:0,down:1,up:3,end:6},{trial:1,active:true,down:10,up:11,end:15,scanNanos:2000000,scans:2},
    {trial:2,active:false,down:20,up:21,end:25,scanNanos:0,scans:0}];
  const window=[{start:1,missed:true},{start:12,missed:true,durationMs:45},{start:16,missed:true},
    {start:21,missed:false,durationMs:15}];
  const result=controlStats(timed,window);
  assert.equal(result.sampled.frames,1);
  assert.equal(result.sampled.missed,1);
  assert.equal(result.passive.frames,1);
  assert.equal(result.passive.missed,0);
  assert.equal(result.meanScanMs,1);
});
test('frame comparisons expose late presentation, callback loss and real deadline misses separately',async()=>{
  const {frameStats}=await import('./report.mjs');
  const frames=frameStats([{id:1,missed:true,late:true,durationMs:34,display:7,displayLate:true,displayMissed:false,lost:2},
    {id:2,missed:false,late:true,durationMs:19,display:7,displayLate:true,displayMissed:false,lost:0},
    {id:3,missed:false,late:false,durationMs:15,display:8,displayLate:false,displayMissed:false,lost:0}]);
  assert.equal(frames.missed,1);
  assert.equal(frames.late,2);
  assert.equal(frames.lostCallbacks,2);
  assert.equal(frames.display.frames,2);
  assert.equal(frames.display.missed,0);
  assert.equal(frames.display.late,1);
});
test('critical path retains separate unpresented observations and scan cost without synthesizing joins',async()=>{
  const {stages}=await import('./report.mjs');
  const first={down:1e6,up:3e6,draw:8e6,presented:14e6,scans:3,scanNanos:0.9e6};
  const second={down:10e6,up:15e6,draw:21e6,presented:null,scans:1,scanNanos:1.1e6};
  const result=stages([first,second]);
  assert.equal(result.gesture.median,3.5);
  assert.equal(result.releaseToFirstDraw.median,5.5);
  assert.equal(result.firstDrawToPresentation.count,1);
  assert.equal(result.firstDrawToPresentation.median,6);
  assert.equal(result.meanScanMs,0.5);
});
test('throughput claims require complete matched observations and every independent latency gate',async()=>{
  const {assess}=await import('./report.mjs');
  const good={complete:true,p95:99};
  const metric={before:good,after:good};
  const frames={frames:12,durations:{p95:32},missedPct:4.7,frozen:0,display:{frames:11,missedPct:2}};
  const base={valid:true,content:metric,feedback:metric,motion:{before:frames,after:frames},
    mainWindow:{after:{frozen:0}},service:{after:{valid:true}}};
  assert.equal(assess('picker-query',base).passed,true);
  for(const mutate of [
    result=>result.environmentIssue='Control failed',
    result=>result.feedback.after.p95=101,
    result=>result.content.after.p95=201,
    result=>result.content.before.complete=false,
    result=>result.motion.after.missedPct=5,
    result=>result.motion.after.display.missedPct=5,
    result=>result.motion.after.frozen=1,
    result=>result.motion.after.durations.p95=33.4,
  ]){
    const result=JSON.parse(JSON.stringify(base));
    mutate(result);
    assert.equal(assess('picker-query',result).passed,false);
  }
  const {displayMovement}=await import('./report.mjs');
  const appLate=structuredClone(base);
  appLate.motion.after.missedPct=90;
  assert.equal(displayMovement(appLate),true);
  assert.equal(assess('picker-query',appLate).frames,false);
  for(const change of [
    result=>result.motion.after.display.frames=0,
    result=>result.motion.after.display.missedPct=5,
    result=>result.motion.after.durations.p95=33.31,
    result=>result.motion.after.frozen=1,
    result=>result.mainWindow.after.frozen=1,
  ]){
    const result=structuredClone(appLate);
    change(result);
    assert.equal(displayMovement(result),false);
  }
  const regression={...base,content:{before:good,after:{complete:true,p95:101}}};
  assert.deepEqual(assess('picker-query',regression).worseTails,['content']);
  const offline={...base,content:{before:{complete:false},after:{complete:false}},
    service:{after:{valid:true,offline:true}}};
  assert.equal(assess('spending-refresh',offline).content,'offline, no new revision');
});

test('the native matrix refuses a missing condition, duplicate stratum or mixed candidate pin',async()=>{
  const {validateMatrix}=await import('./matrix.mjs');
  const runs=[50,500,3001].flatMap(rows=>['normal','slow','offline'].map(profile=>({
    rows,profile,flows:['tabs','picker','scroll','spending','activity','recurring'],loops:0,
    sources:{before:'baseline',after:'candidate',test:'driver'},serial:'probe',apk:{Hash:'host'},
  })));
  assert.doesNotThrow(()=>validateMatrix(runs));
  assert.throws(()=>validateMatrix(runs.slice(0,8)));
  const changed=structuredClone(runs);
  changed[8].sources.after='different';
  assert.throws(()=>validateMatrix(changed));
  assert.throws(()=>validateMatrix([...runs.slice(0,8),runs[0]]));
  assert.throws(()=>validateMatrix([{...runs[0],loops:5},...runs.slice(1)]));
});

test('direct focus distinguishes hidden ancestors from an unassigned keyboard focus',async()=>{
  const {focusState}=await import('./report.mjs');
  const target={alpha:1,visibility:0,importantForAccessibility:1,shown:true,onScreen:true};
  const inspect=(parent={})=>focusState({activityFocused:true,rootAgrees:true,focused:true,ancestors:[target,{...target,...parent}]});
  assert.equal(inspect(),'visible');
  assert.equal(inspect({alpha:0}),'hidden');
  assert.equal(inspect({importantForAccessibility:4}),'hidden');
  assert.equal(inspect({visibility:8}),'hidden');
  assert.equal(focusState({activityFocused:true,rootAgrees:true,focused:false,ancestors:[]}),'unassigned');
  assert.equal(focusState({activityFocused:false}),'unverified');
});

test('an independently confirmed environment shift keeps observed times but blocks comparison',async()=>{
  const {compare}=await import('./report.mjs');
  const left=[{trial:1,contentMs:10}],right=[{trial:1,contentMs:12}];
  const comparison=compare(left,right,1,{comparable:false});
  assert.equal(comparison.before.median,10);
  assert.equal(comparison.after.median,12);
  assert.equal(comparison.ratio,null);
  assert.equal(comparison.deltaMs,null);
  assert.equal(compare(left,right,1,{comparable:true}).ratio.median,10/12);
});

test('warm offline picker requires two authorized startup reads and independent rejected pulls',async()=>{
  const {checkWarmPicker}=await import('./report.mjs');
  const initial=['PX_PORT initial 0','PX_REQUEST {"revision":1}','PX_PORT initial 1','PX_REQUEST {"revision":1}'];
  const rejection={valid:true,offline:true,pulls:11,expected:11};
  const verified=checkWarmPicker(initial,rejection);
  assert.equal(verified.valid,true);
  assert.equal(verified.startupOnly,true);
  assert.equal(verified.offline,undefined);
  for(const altered of [initial.slice(2),[...initial,'PX_REQUEST {"revision":2}'],[...initial,'PX_PORT offline 1']]){
    assert.equal(checkWarmPicker(altered,rejection).valid,false);
  }
  for(const bad of [{valid:false},{offline:false},{pulls:10}]){
    assert.equal(checkWarmPicker(initial,{...rejection,...bad}).valid,false);
  }
});
