import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { resultSample, describeRun, selectNode, seedIdentity } from '../scripts/qa/pulse/native-baseline.mjs';

const pkg='com.lofuyu.borderledger.probe';
const node=(text:string, enabled='true')=>'<node package="'+pkg+'" clickable="true" class="android.widget.Button" enabled="'+enabled+'" content-desc="'+text+'" bounds="[20,10][150,70]"/>';
const seed = {rows:50,date:'2026-12-15',checksum:'e3a529e8'};

it('serves checked category PNGs from both Metro bundle formats',async()=>{
  const {categoryImages}=await import(new URL('../scripts/qa/pulse/native-symbol-assets.mjs',import.meta.url).href);
  const image=readFileSync('mobile/assets/icons/category/basket.png');
  const hash=createHash('md5').update(image).digest('hex');
  const path='/assets/assets/icons/category';
  const json=JSON.stringify({__packager_asset:true,httpServerLocation:path,scales:[1],hash,name:'basket',type:'png'});
  const minified=`{__packager_asset:!0,httpServerLocation:"${path}",width:88,height:88,scales:[1],hash:"${hash}",name:"basket",type:"png"}`;
  for(const record of [json,minified]){
    const bundle='r(d[0]).registerAsset('+record+')';
    expect(categoryImages(bundle).get(path+'/basket.png')).toEqual(image);
    expect(()=>categoryImages(bundle.replace(hash,'stale'))).toThrow('Stale Metro image');
  }
});
it('serves the Pulse icons but no other image from the shared icon folder',async()=>{
  const {categoryImages}=await import(new URL('../scripts/qa/pulse/native-symbol-assets.mjs',import.meta.url).href);
  const root='/assets/assets/icons';
  const record=(name:string,folder:string)=>{
    const file=readFileSync('mobile'+folder.slice('/assets'.length)+'/'+name+'.png');
    const hash=createHash('md5').update(file).digest('hex');
    return 'r.registerAsset('+JSON.stringify({__packager_asset:true,httpServerLocation:folder,scales:[1],hash,name,type:'png'})+')';
  };
  const bundle=[record('basket',root+'/category'),record('pulse-mark-dark',root),record('thread-arrow',root)].join(';');
  expect([...categoryImages(bundle).keys()]).toEqual([root+'/category/basket.png',root+'/pulse-mark-dark.png']);
});
it('checks the signed synthetic chooser before assigning date, size and fixture identity',()=>{
  const fixture=seedIdentity(seed);
  expect(fixture.rows).toBe(50);
  expect(fixture.fixtureSha256).toBe('c664a4dbd078ea69fd9677d43261292d94bbc648b9caa77b2016a4fec97b37ac');
  for(const changed of [{checksum:'00000000'},{rows:500},{rows:3001},{date:'2026-12-16'}]){
    expect(()=>seedIdentity({...seed,...changed})).toThrow();
  }
});

it('selects only visible enabled controls from a single isolated hierarchy',()=>{
  const tree=node('Activity','false')+node('Activity');
  expect(selectNode(tree,/^Activity$/,{width:900,height:2000}).bounds).toBe('[20,10][150,70]');
  for(const wrong of [node('Activity','false'),tree.replace(pkg,'other.package'),node('Activity').replace('[20,10]','[20,2200]'),node('Activity').replace('clickable="true"','clickable="false"')]){
    expect(()=>selectNode(wrong,/^Activity$/,{width:900,height:2000})).toThrow();
  }
});

it('retains failed trials and reports observation bounds separately from presentation',()=>{
  const run=describeRun([
    resultSample(1,10,130,null),resultSample(2,10,40,'wrong result'),resultSample(3,10,200,null),
  ]);
  expect(run).toMatchObject({attempted:3,failed:1,usableBounds:{count:2,median:155,p95:190,slowest:190}});
  expect(run.samples[0]).toMatchObject({feedbackMs:null,usableMs:120,presentedMs:null,error:null});
  expect(run.samples[1]).toMatchObject({trial:2,feedbackMs:null,usableMs:null,error:'wrong result'});
  expect(()=>describeRun([resultSample(1,1,4,null),resultSample(1,4,5,null)])).toThrow();
  expect(()=>resultSample(1,3,2,null)).toThrow();
  expect(()=>resultSample(1,1,Number.NaN,null)).toThrow();
});

it('does not turn absent warm runs into percentiles',()=>{
  expect(describeRun([resultSample(1,5,null,'dropped response')])).toMatchObject({
    attempted:1,failed:1,usableBounds:{count:0,p95:null,median:null,slowest:null},
  });
});

it('rejects rotated, missing, late and stale service responses while checking the new marker window',async()=>{
  const {observeRevision}=await import('../scripts/qa/pulse/native-baseline.mjs');
  const first=['PX_REQUEST {"revision":2}'];
  const next=['PX_REQUEST {"revision":3}','PX_RESULT {"route":"spending","revision":3,"expected":"CAD 44.12"}'];
  expect(observeRevision(first,first.concat(next),'spending','CAD 44.11')).toMatchObject({revision:3,expected:'CAD 44.12'});
  for(const after of [next,first,first.concat([...next].reverse()),first.concat(next,next)]){
    expect(()=>observeRevision(first,after,'spending','CAD 44.11')).toThrow();
  }
  expect(()=>observeRevision(first,first.concat(next),'spending','CAD 44.12')).toThrow();
});

it('keeps stress data distinct with 365 dates, unique rows, repeated merchants and a long deep path',async()=>{
  const {stressSeed}=await import('../scripts/qa/pulse/native-baseline-stress.mjs');
  const data=stressSeed(seed.date);
  expect(data).toEqual(stressSeed(seed.date));
  expect(data.transactions.length).toBe(3001);
  expect(new Set(data.transactions.map(row=>row.id)).size).toBe(3001);
  expect(new Set(data.transactions.map(row=>row.rateDate)).size).toBe(365);
  expect(new Set(data.transactions.map(row=>row.merchant)).size).toBeLessThan(30);
  expect(data.categories.at(-1)?.name.length).toBeGreaterThan(48);
  expect(data.categories.slice(-5).map(row=>row.parent)).toEqual(['Food','餐饮','Café','朝ごはん','주말']);
  expect(data.id).not.toBe(stressSeed('2026-12-14').id);
});

it('injects one delayed and one failed read after startup, then recovers without applying the drop',async()=>{
  const {faultPort}=await import('../scripts/qa/pulse/native-baseline-stress.mjs');
  const delays:number[]=[],markers:string[]=[];
  let revision=0;
  const refresh=faultPort(()=>++revision,async ms=>{delays.push(ms);},marker=>markers.push(marker));
  expect(await refresh()).toBe(1);
  expect(await refresh()).toBe(2);
  await expect(refresh()).rejects.toThrow('offline');
  expect(await refresh()).toBe(3);
  expect(markers).toEqual(['normal','delayed','offline','recovered']);
  expect(delays).toEqual([1200]);
});

it('does not reclassify failed, empty or physically timed samples while indexing a capture',async()=>{
  const {verifyObservation}=await import('../scripts/qa/pulse/native-baseline.mjs');
  const good={...resultSample(1,1,9,null),id:'picker-query-1'};
  const timing={id:good.id,at:1,observedAt:9,sentAt:3};
  expect(()=>verifyObservation(good,timing)).not.toThrow();
  for(const bad of [{usableMs:0},{id:'picker-query-2'},{presentedMs:5},{feedbackMs:3},{error:'late'}]){
    expect(()=>verifyObservation({...good,...bad},timing)).toThrow();
  }
  const failed={...resultSample(1,3,null,'dropped'),id:good.id};
  expect(()=>verifyObservation(failed,{...timing,error:'dropped'})).not.toThrow();
});

it('allows mounting a registered route before the fault sequence',async()=>{
  const {faultPort}=await import('../scripts/qa/pulse/native-baseline-stress.mjs');
  const markers:string[]=[];
  const refresh=faultPort(()=>true,async()=>{},mode=>markers.push(mode),2);
  for(let i=0;i<3;i++)await refresh();
  await expect(refresh()).rejects.toThrow('offline');
  await refresh();
  expect(markers).toEqual(['normal','normal','delayed','offline','recovered']);
});

it('distinguishes a shared Files account request from a completed refresh',async()=>{
  const {filesRequestOnly}=await import('../scripts/qa/pulse/native-baseline.mjs');
  const request='PX_REQUEST {"revision":3}';
  expect(filesRequestOnly({route:'files',markers:[request],menuVisible:true})).toBe(true);
  for(const markers of [[],[request,request],[request,'PX_RESULT {"route":"files","revision":3}'],['PX_REQUEST {"revision":0}']]){
    expect(filesRequestOnly({route:'files',markers,menuVisible:true})).toBe(false);
  }
  expect(filesRequestOnly({route:'budget',markers:[request],menuVisible:true})).toBe(false);
  expect(filesRequestOnly({route:'files',markers:[request],menuVisible:false})).toBe(false);
});

it('requires both the Food expansion state and its child visibility before accepting a Rent move',async()=>{
  const {verifyPlacement}=await import('../scripts/qa/pulse/native-baseline.mjs');
  const expanded=node('Collapse Food'),collapsed=node('Expand Food'),rent=node('Manage Rent');
  const screen={width:900,height:2000};
  expect(()=>verifyPlacement(expanded+rent,true,screen)).not.toThrow();
  expect(()=>verifyPlacement(collapsed,false,screen)).not.toThrow();
  for(const wrong of [expanded,collapsed+rent,node('Move Rent inside Food')]){
    expect(()=>verifyPlacement(wrong,true,screen)).toThrow();
  }
  expect(()=>verifyPlacement(collapsed+rent,false,screen)).toThrow();
});

it('requires an enabled and selected single synthetic account before reporting no alternate choice',async()=>{
  const {verifyAccount}=await import('../scripts/qa/pulse/native-baseline.mjs');
  const screen={width:900,height:2000};
  const account=node('Example Bank · Everyday · CAD · CNY').replace('android.widget.Button','android.widget.RadioButton').replace('enabled=','checked="true" enabled=');
  expect(verifyAccount(account,screen)).toEqual({choices:1,selected:'Example Bank · Everyday · CAD · CNY'});
  for(const wrong of [account+account,account.replace('checked="true"','checked="false"'),account.replace('Everyday','Other')]){
    expect(()=>verifyAccount(wrong,screen)).toThrow();
  }
});
