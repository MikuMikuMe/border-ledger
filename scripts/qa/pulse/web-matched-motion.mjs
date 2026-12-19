import assert from 'node:assert/strict';

function blocked(ctx,name,error){
  ctx.observations.push({name,error,trial:ctx.trial,route:ctx.route});
}

export function dropResponse(sample,box){
  const inside=sample.moves.find(({x,y})=>x>=box.x&&x<box.x+box.width&&
    y>=box.y+.3*box.height&&y<=box.y+.7*box.height);
  assert(inside,'Pointer never reached the drop zone');
  return sample.press+sample.usableMs-inside.at;
}

export async function drag(ctx,measure){
  const {page}=ctx;
  const source=page.locator('[data-category-name="Food"] '+(ctx.variant==='baseline'?'.category-row-label':'.category-grip'));
  await page.locator('[data-category-name="Food"], .category-manager [role=alert]').first().waitFor();
  if(!await source.count())return blocked(ctx,'drag',ctx.network+' category list unavailable');
  await source.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const start=await source.boundingBox();
  await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
  const hold=await page.evaluate(()=>performance.now());
  await page.mouse.down();
  await page.waitForFunction(()=>document.querySelector('.category-tree-row.is-dragging')!==null);
  const lifted=await page.evaluate(()=>performance.now());
  const target=await page.locator('[data-category-name="Rent"]').boundingBox();
  const spec={event:'pointermove',selector:'[data-category-name="Rent"].is-drop-inside'};
  const sample=await measure(ctx,'drag',spec,()=>page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:6}));
  sample.holdMs=lifted-hold;
  sample.dropResponseMs=dropResponse(sample,target);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  sample.cancelled=await page.locator('.category-tree-row.is-dragging').count()===0;
  assert(sample.cancelled);
}

export async function scrub(ctx,measure){
  if(ctx.variant==='baseline')return blocked(ctx,'scrub','no baseline chart point');
  const {page}=ctx,slider=page.locator('.pulse-selector');
  if(!await slider.count())return blocked(ctx,'scrub','offline chart unavailable');
  await slider.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const box=await slider.boundingBox(),y=box.y+box.height/2;
  const previous=await page.locator('.home-axis .is-active').textContent();
  await page.mouse.move(box.x+.88*box.width,y);
  const spec={selector:'.home-point',contains:'Through Mar 2',previous};
  const sample=await measure(ctx,'scrub',spec,async()=>{
    await page.mouse.down();
    await page.mouse.move(box.x+.125*box.width,y,{steps:8});
    await page.mouse.up();
  });
  sample.point=await slider.getAttribute('aria-valuenow');
  assert.equal(sample.point,'1');
}

export async function typeDuringRead(ctx,measure){
  const {page,state}=ctx;
  const selector='.manual-form input[inputmode=decimal]';
  const lookup=state.requests.slice().reverse().find(row=>row.path==='/api/categories');
  const pending=lookup&&!lookup.end&&lookup.network==='slow';
  const sample=await measure(ctx,'type-amount',{event:'keydown',selector,focus:true,input:'1'},()=>page.keyboard.press('1'));
  sample.inFlightAtPress=!!pending;
  sample.stillPending=!!pending&&!lookup.end;
  assert.equal(await page.locator(selector).inputValue(),'1');
}
