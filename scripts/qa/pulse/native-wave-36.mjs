import assert from 'node:assert/strict';
import {imeEdge} from './native-wave-ime.mjs';
import {probeNodes} from './native-baseline.mjs';
import {bounds} from './native-controls.mjs';
import {scrollSwipe} from './native-wave.mjs';
import {checkHeading} from './native-wave-30.mjs';
export {seed} from './native-wave-30.mjs';

const lookup=/^Look up a shop$/;
const exact=/^Exact request$/;
const result=/^pageone\.example\.org$/;
const alias=/^metro\.example\.org$/;
const names={failure:'Test',alias:'Metro'};
const input=mode=>names[mode]??'Page One';

export function verifyFixture(bundle,mode){
  assert(!bundle.includes('NativeAnalysisModule'));
  assert.equal(bundle.includes('createPublicProbe'),mode!=='lookup-before');
  if(mode!=='lookup-before')assert(/\bpageone\.example\.org\b/.test(bundle));
  if(mode==='alias')assert(/\bmetro\.example\.org\b/.test(bundle));
}

export function checkRequest(xml){
  const payload=xml.replaceAll('&quot;','"').match(/\{"name":".*?"\}/)?.[0];
  assert(payload,'Missing public request');
  assert.deepEqual(JSON.parse(payload),{name:'Page One',region:'Canada',topic:'history',purpose:'learn'});
}

async function open(ctx,ui){
  if(ctx.mode==='alias'){
    await ui.press('review',/^Review$/);
    await ui.seek('suggestions',/^Find suggestions$/);
    await ui.seek('proposal',/Metro Inc → Metro/);
    await ui.seek('identity',/^Check a public name$/);
    assert(!ui.seen(/^Current offers$/));
    return;
  }
  await ui.press('ask',/^Ask$/);
  checkHeading(ctx.tree);
  if(ctx.mode==='lookup-before')return assert(!ui.seen(lookup));
  await ui.seek('shop',lookup,16);
  if(ctx.mode==='offers')await ui.seek('topic',/^Current offers$/);
}

async function optIn(ctx,ui){
  const label='Show offers this time';
  const find=()=>probeNodes(ctx.tree).find(n=>n['content-desc']===label);
  for(let i=1;i<=4&&!find();i++)await ui.perform('consent-'+i,...scrollSwipe(ctx.tree));
  const node=find();
  assert(node,'Missing offer switch');
  const [x,y,r,b]=bounds(node);
  ctx.json('offer-target.json',{checked:node.checked,width:r-x,height:b-y});
  assert.equal(node.checked,'false');
  await ui.seek('allowed',/^Show offers this time$/,2);
  assert.equal(find()?.checked,'true');
}

export function checkInput(node,expected,top){
  assert(node&&node.focused==='true','Shop field lost focus');
  assert.equal(node.text,expected);
  const [,start,,bottom]=bounds(node);
  assert(bottom>start&&bottom<=top,'Shop field covered by keyboard');
}

function inspectInput(ctx,file,expected){
  const node=probeNodes(ctx.tree).find(n=>n['content-desc']==='Public shop name');
  const top=imeEdge(ctx.shell('dumpsys','window','displays'),ctx.screen.width);
  ctx.json(file,{top,bounds:node?.bounds,focused:node?.focused});
  checkInput(node,expected,top);
}

async function entry(ctx,ui){
  await ui.seek('name',/^Public shop name$/);
  const name=probeNodes(ctx.tree).find(n=>n['content-desc']==='Public shop name');
  assert(name&&['Public shop name',''].includes(name.text),'Prefilled public name');
  inspectInput(ctx,'name-layout.json',name.text);
  await ui.perform('typed','text',input(ctx.mode).replace(' ','%s'));
  inspectInput(ctx,'typing.json',input(ctx.mode));
  await ui.back('filled');
  await ui.seek('regions',/^Choose a region$/);
  await ui.seek('canada',/^Canada$/);
  if(ctx.mode==='offers')await optIn(ctx,ui);
  await ui.seek('preview',/^Review search$/);
}

async function review(ctx,ui){
  if(ctx.mode==='light'){
    await ui.seek('request',exact);
    checkRequest(ctx.tree);
    await ui.press('collapsed',exact);
  }
  await ui.seek('submitted',/^Search once$/);
}

function checkAlias(ui){
  assert(ui.seen(/^Metro · Canada · Checked /));
  assert(ui.seen(/public match cannot identify a payment/));
  assert(ui.seen(/^Preview change$/));
  assert(!ui.seen(/^Decision saved/));
}

async function readTo(ctx,ui,id,pattern){
  for(let i=1;i<=8&&!ui.seen(pattern);i++)await ui.perform(id+'-'+i,...scrollSwipe(ctx.tree));
  assert(ui.seen(pattern),'Missing '+id);
}

async function verifyResult(ctx,ui){
  const failure=ctx.mode==='failure';
  const citation=ctx.mode==='alias'?alias:result;
  const expected=failure?/verify the source.*billed/:citation;
  await readTo(ctx,ui,'outcome',expected);
  if(failure)return assert(!ui.seen(result));
  if(ctx.mode==='alias'){
    assert.equal(ui.find(alias).clickable,'true');
    return checkAlias(ui);
  }
  await readTo(ctx,ui,'dated',/^Page One · Canada · Checked /);
  assert.equal(ui.find(citation).clickable,'true');
  if(ctx.mode==='phone'){
    assert(ui.seen(/^Founded · 1976$/));
    await ui.perform('full-date',...scrollSwipe(ctx.tree));
    return assert(ui.seen(/^Page One · Canada · Checked .* UTC$/));
  }
  if(ctx.mode==='offers')return assert(ui.seen(/^10% off regular prices · Everyone/));
  assert(ui.seen(/^Founded · 1976$/));
}

export async function submit(ctx,ui){
  await open(ctx,ui);
  if(ctx.mode==='lookup-before')return;
  await entry(ctx,ui);
  await review(ctx,ui);
}

export async function run(ctx,ui){
  await submit(ctx,ui);
  if(ctx.mode!=='lookup-before')await verifyResult(ctx,ui);
}
