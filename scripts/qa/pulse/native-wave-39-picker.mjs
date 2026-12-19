import assert from 'node:assert/strict';
import {bounds} from './native-controls.mjs';
import {scrollSwipe} from './native-wave.mjs';
import {compactDump} from './native-wave-21.mjs';
import {imeEdge} from './native-wave-ime.mjs';

const amount=/^Amount$/;
const search=/^Search or add a category$/;
const target={'':/^Food$/,r:/^Food \/ Groceries$/,rent:/^Rent$/};

export function checkSearch(ui,ime,edge,query){
  const field=ui.find(search);
  assert(ime&&field.focused==='true','Missing focused search keyboard');
  if(query)assert.equal(field.text.toLowerCase(),query);
  else assert(!field.text||search.test(field.text),'Stale initial query');
  if(query==='r')assert(ui.seen(/^Create “r”$/i),'Missing current create action');
  else assert(!ui.seen(/^Create /),'Stale create action');
  const row=ui.find(target[query]);
  assert(bounds(field)[3]<=bounds(row)[1]&&bounds(row)[3]<=edge,'Picker row obscured');
  return {query,edge,field:field.bounds,row:row.bounds};
}

async function choose(ctx,ui){
  const opened=await ui.seek('picker',/^Choose category,/);
  const edge=()=>imeEdge(ctx.shell('dumpsys','window','displays'),ctx.screen.width);
  const layouts=[checkSearch(ui,opened.ime,edge(),'')];
  for(const [query,keys] of [['r','r'],['rent','ent']]){
    const stage=await ui.perform('query-'+query,'text',keys);
    layouts.push(checkSearch(ui,stage.ime,edge(),query));
  }
  ctx.json('search-layout.json',layouts);
  const returned=await ui.press('selected',target.rent);
  assert(!returned.ime&&ui.seen(/^Add transaction$/)&&!ui.seen(search),'Picker did not close');
}

async function reveal(ctx,ui,pattern,reverse=false){
  const id=reverse?'return':'reveal';
  for(let i=1;i<=4;i++){
    try{return ui.find(pattern);}
    catch(error){if(!(error instanceof assert.AssertionError))throw error;}
    await ui.perform(id+'-'+i,...scrollSwipe(ctx.tree,reverse));
  }
  return ui.find(pattern);
}

export async function run(ctx,ui){
  ctx.dump=()=>compactDump(ctx);
  const draft=await ui.press('draft',/^Add transaction$/);
  assert(draft.ime&&ui.find(amount).focused==='true','Initial amount not focused');
  await ui.perform('amount','text','19');
  assert.equal(ui.find(amount).text,'19');
  await ui.back('ready');
  await choose(ctx,ui);
  await reveal(ctx,ui,/^Choose category, Rent$/);
  const restored=await reveal(ctx,ui,amount,true);
  assert.equal(restored.text,'19');
  assert(!ctx.ime()&&ui.seen(/^Save transaction$/),'Unexpected keyboard or missing Save');
}
