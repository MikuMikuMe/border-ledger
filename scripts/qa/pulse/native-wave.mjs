import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {probeNodes,selectNode} from './native-baseline.mjs';
import {bounds,target} from './native-controls.mjs';
import {text} from './native-journey.mjs';

const validId=id=>/^[1-9]\d?$/.test(id);
const validSource=id=>validId(id)||/^1\d\d$/.test(id);
const imeModes=['ime-phone','ime-activity','ime-compact','ime-standard','ime-regular-activity'];
export const sha=file=>createHash('sha256').update(readFileSync(file)).digest('hex');

export function previousSize(value) {
  const current=value.match(/^Physical size: \d+x\d+(?:\r?\nOverride size: (\d+x\d+))?$/);
  assert(current,'Unrecognized emulator display');
  return current[1]??'reset';
}

export function narrowSize(value,target='720x1600') {
  previousSize(value);
  assert(['720x1600','810x1800','810x1440'].includes(target));
  return value.split(/\r?\n/)[0]==='Physical size: '+target?'reset':target;
}

const archiveModes=['rent','restore','purge','purge-large','purge-stale'];
const serviceModes=['baseline','phone','failure'];
const modes={'18':['languages'],'19':['before','failure','reference','groups','periods'],
  '21':['narrow','compact','phone'],'22':['narrow','edge','conflict',...archiveModes],
  '23':['failure'],'24':['failure'],'25':['failure'],'27':['failure'],'28':['failure'],
  '29':['capture-before','failure'],'31':['header','header-fr','baseline','baseline-compact','draft','activity','phone','compact','rotate',...imeModes],
  '32':['failure'],'33':serviceModes,'34':serviceModes,'35':serviceModes,'36':['lookup-before','phone','failure','alias','offers'],'37':serviceModes,'38':['phrase-before','phone','failure','cancel','offline','duplicate','injection','conflict','compact'],
  '39':['budget-before','budget','tracking','phone','return-before','header-en','header-cn','header-tw','header-ja','header-fr','header-es','refresh-main','refresh-ledger','refresh-settings','refresh-tools','refresh-ask','overlap-sync','overlap-shop','overlap-search','picker','tab-focus','surface-light','surface-dark']};

function targetSize(task,mode) {
  if(task===39)return /^(refresh|overlap|tab|surface)-/.test(mode)?null:[810,1440];
  if(['phone','rotate','header','header-fr','ime-phone','ime-activity'].includes(mode))return [810,1440];
  if(['compact','baseline-compact','ime-compact'].includes(mode))return [720,1600];
  if(mode==='narrow')return task===22?[720,1600]:[810,1800];
  return null;
}

export function display(task,mode) {
  const size=targetSize(task,mode);
  const large=mode==='dark'||mode==='purge-large'||(task!==22&&size!==null);
  const night=large||mode==='reference'||mode==='surface-dark'?'yes':'no';
  const scale=large||mode==='languages'?'2.0':'1.0';
  return {night,scale,size};
}

const beforeSources={'return-before':'115','budget-before':'115','phrase-before':'111','lookup-before':'99'};
const minimumBuild={'36':100,'38':112,'39':116};
function requiredBuild(task,mode){
  if(task!=='39')return minimumBuild[task];
  assert(modes['39'].includes(mode));
  return {phone:115,picker:123,'tab-focus':129,'refresh-ask':135}[mode]??116;
}

const acceptedSources={surface:['127','132'],overlap:['122','125','128','131']};
function checkSource(task,mode,source){
  assert(validSource(source));
  const pins=acceptedSources[mode.split('-')[0]];
  if(pins)return assert(pins.includes(source));
  if(beforeSources[mode])return assert.equal(source,beforeSources[mode]);
  if(minimumBuild[task])return assert(Number(source)>=requiredBuild(task,mode));
  if(mode==='rotate')return assert(Number(source)>=100);
  if(imeModes.includes(mode))return assert(Number(source)>=99);
  if(Number(source)>=100)assert.equal(task,'31');
  if(nextJourney(task,mode))assert(mode.startsWith('baseline')?source==='84':Number(source)>=85);
  assert.equal(mode==='before',source==='1');
}

export function waveSpec(...args) {
  assert.equal(args.length,4);
  const [task,mode,source,attempt]=args;
  assert(['18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','39'].includes(task));
  assert((task!=='31'&&['light','dark'].includes(mode))||modes[task]?.includes(mode));
  assert(validId(attempt));
  checkSource(task,mode,source);
  const root=archiveModes.includes(mode)?'purge/native':'task-'+task+'-pulse-phase-6';
  const proof=resolve('.omo/evidence/pulse-phase-6/run1',root,task==='39'?'native':'');
  return {task:Number(task),mode,source:Number(source),proof,folder:'native-'+attempt};
}

export function nextJourney(task,mode){
  return Number(task)>=33||(Number(task)===31&&!mode.startsWith('header'));
}

function sourceWave(source){
  if(source>=116)return 'w11';
  return source>=100?'w10':'w08';
}

export function verifyBundle(files,source) {
  assert.equal(files.length,2);
  const [apk,bundle]=files;
  assert.equal(apk.Path.replaceAll('\\','/'),'D:/Temp/pulse6-native-w05-task7/emulator.apk');
  assert.equal(apk.Hash.toLowerCase(),'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655');
  assert(validSource(source));
  const wave=sourceWave(Number(source));
  assert.equal(bundle.Path.replaceAll('\\','/'),'D:/Temp/pulse6-native-'+wave+'/index-'+source+'.android.bundle');
  if(Number(source)===115)assert.equal(bundle.Hash.toLowerCase(),'7b5cf2847756b5db23a445ad9e67ed1badbc681e54ffd8ec781cf2bbf88715ba');
  if(Number(source)===99)assert.equal(bundle.Hash.toLowerCase(),'4b1a1d4963bf1b3d7caec17158262342fc225059f6973d1b0b8f5f2130b08e5d');
  assert(/^[0-9a-f]{64}$/i.test(bundle.Hash));
}

export function verifiedHost({proof,source}) {
  assert.equal(realpathSync(proof),proof);
  const input=join(proof,'native-bundle-'+source+'.json');
  assert.equal(realpathSync(input),input);
  const files=JSON.parse(readFileSync(input,'utf8'));
  verifyBundle(files,source);
  for(const file of files){
    assert.equal(realpathSync(file.Path),resolve(file.Path));
    assert.equal(sha(file.Path),file.Hash.toLowerCase());
  }
  return files;
}

export function visible(tree,screen,pattern) {
  return probeNodes(tree).find(node=>{
    if(node['visible-to-user']==='false'||!pattern.test(text(node)))return false;
    const [l,t,r,b]=bounds(node);
    return Math.min(r,screen.width)>Math.max(0,l)&&Math.min(b,screen.height)>Math.max(0,t);
  });
}

async function tree(ctx) {
  try{return ctx.dump();}
  catch(error){
    if(!['No hierarchy','No compact hierarchy'].includes(error.message))throw error;
    console.warn('Missing hierarchy, rechecking the same state');
    await ctx.pause(1400);
    return ctx.dump();
  }
}

export function checkStage(stages,id){
  assert(/^[a-z][a-z0-9-]*$/.test(id)&&!stages.some(stage=>stage.id===id));
  assert(!['launch','fixture','provenance','result','restored'].includes(id),'Reserved run metadata');
}

function capture(ctx,id,metadata) {
  checkStage(ctx.stages,id);
  ctx.capture(id,ctx.tree);
  const stage={id,ime:ctx.ime(),observedAt:Date.now(),...metadata};
  ctx.json(id+'.json',stage);
  ctx.stages.push(stage);
  for(const extension of ['png','xml','json']){
    const name=id+'.'+extension;
    ctx.artifacts.push({file:ctx.folder+'/'+name,sha256:sha(join(ctx.output,name))});
  }
  console.log(ctx.task,ctx.mode,id);
  return stage;
}

async function observe(ctx,id,metadata) {
  await ctx.pause(500);
  const started=performance.now();
  ctx.tree=await tree(ctx);
  return capture(ctx,id,{...metadata,readMs:Math.round(performance.now()-started)});
}

export function scrollSwipe(tree,reverse=false){
  const owner=probeNodes(tree).find(node=>node.class==='android.widget.ScrollView'&&node.scrollable==='true');
  assert(owner,'Missing scroll area');
  const [left,top,right,bottom]=bounds(owner);
  const x=Math.round((left+right)/2),margin=Math.round((bottom-top)*.15);
  const [from,to]=reverse?[top+margin,bottom-margin]:[bottom-margin,top+margin];
  return ['swipe',x,from,x,to,410];
}

function searchSwipe(ctx){
  if(ctx.task!==31&&ctx.task<33){
    const {width,height}=ctx.screen;
    return ['swipe',width*.48,height*.73,width*.48,height*.37,360];
  }
  const swipe=scrollSwipe(ctx.tree);
  const short=ctx.task===39?['phone','picker'].includes(ctx.mode):[31,36,38].includes(ctx.task);
  if(short){
    swipe[2]=Math.round((swipe[2]+swipe[4])/2);
    swipe[5]=500;
  }
  return swipe;
}

export function controls(ctx) {
  const find=pattern=>ctx.mode==='before'?selectNode(ctx.tree,pattern,ctx.screen):target(ctx.tree,ctx.screen,pattern);
  const seen=pattern=>visible(ctx.tree,ctx.screen,pattern);
  const perform=async(id,...args)=>{
    const started=ctx.gesture(...args);
    const commandMs=Math.round(performance.now()-started);
    return observe(ctx,id,{action:args,commandMs});
  };
  const press=(id,pattern)=>{
    const [l,t,r,b]=bounds(find(pattern));
    return perform(id,'tap',Math.round((l+r)/2),Math.round((t+b)/2));
  };
  const key=(id,keyCode)=>perform(id,'keyevent','KEYCODE_'+keyCode);
  const seek=async(id,pattern,limit=8)=>{
    for(let pass=1;pass<=limit;pass++){
      try{find(pattern);return press(id,pattern);}
      catch(error){if(!(error instanceof assert.AssertionError))throw error;}
      await perform(id+'-scroll-'+pass,...searchSwipe(ctx));
    }
    throw Error('Missing '+id);
  };
  return {find,seen,perform,press,key,seek,back:id=>key(id,'BACK'),snap:id=>observe(ctx,id)};
}
