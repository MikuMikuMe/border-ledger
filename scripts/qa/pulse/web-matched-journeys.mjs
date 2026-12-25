import {drag,scrub,typeDuringRead} from './web-matched-motion.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {arm} from './web-matched-observe.mjs';
import {labels} from './web-matched-summary.mjs';

const routes=[
  ['AI analysis','.analysis-setup > .budget-form select'],
  ['Budget','.budget-form select','.budget-error'],
  ['Recurring payments','.recurring-state-panel:not(.is-error) button','.recurring-state-panel.is-error'],
  ['Wealth','.wealth-state-actions button','.wealth-state.is-error'],
  ['Import & review','#statement-import select'],
  ['Accounts & settings','.account-card button'],
  ['Overview','.overview-ledger .merchant-name, .home-primary .pulse-hero','.page-content [role=alert]'],
  ['Transactions','.activity-record .transaction-open'],
];
const slug=route=>route.toLowerCase().replace(/[^a-z]+/g,'-');

async function click(page,target){
  const spot=await target.evaluate(el=>{
    const point=()=>{
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2,y=r.top+r.height/2;
      if(el.contains(document.elementFromPoint(x,y)))return {x,y};
    };
    if(!point())el.scrollIntoView({block:'center',behavior:'instant'});
    return point();
  });
  if(spot)return page.mouse.click(spot.x,spot.y);
  await target.click();
}

async function capture(ctx,name){
  const {page,dir,variant}=ctx;
  const path=join(dir,variant+'-'+name);
  await page.screenshot({path:path+'.png'});
  writeFileSync(path+'.txt',await page.locator('.main-column').ariaSnapshot());
}

async function measure(ctx,name,spec,perform){
  const {page,route,trial,network,state,observations}=ctx;
  const start=state.requests.length;
  await page.evaluate(arm,{route,event:'pointerdown',offline:network==='offline',...spec});
  await perform();
  const sample=await page.evaluate(()=>window.observation);
  const row={name,trial,route,start,end:state.requests.length,...sample};
  observations.push(row);
  if(ctx.capture&&trial===1)await capture(ctx,name);
  if(sample.error&&sample.error!=='offline'){
    await capture(ctx,name+'-error');
    throw Error(ctx.variant+' '+name+' '+JSON.stringify(row).slice(0,1200));
  }
  return row;
}

async function tab(ctx,[route,selector,alert]){
  ctx.route=route;
  const {page}=ctx;
  if(ctx.width===320)await click(page,page.locator('.mobile-menu'));
  const target=page.locator('.nav-item').filter({hasText:route});
  const contains=route==='Transactions'?ctx.firstMerchant:undefined;
  return measure(ctx,slug(route)+'-tab',{tab:true,selector,alert,contains},()=>click(page,target));
}

async function scroll(ctx){
  const {page}=ctx;
  const selector='.activity-record';
  const top=await page.locator(selector).first().evaluate(el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});
    return el.getBoundingClientRect().top;
  });
  await page.mouse.move(ctx.width/2,page.viewportSize().height/2);
  await measure(ctx,'scroll',{event:'wheel',top,selector},async()=>{
    for(let i=0;i<6;i++)await page.mouse.wheel(0,55);
  });
}

async function openPicker(ctx,old,selector){
  const {page,network}=ctx;
  if(old){
    await click(page,page.locator('.category-picker-extra summary'));
    if(network==='offline')return;
    await page.waitForFunction(css=>document.querySelector(css)?.disabled===false,selector);
  }
  await click(page,page.locator(selector));
}

function optionLocation(button){
  const {top,bottom,left,right}=button.getBoundingClientRect();
  const x=(left+right)/2,y=(top+bottom)/2;
  const active=document.activeElement.getAttribute('aria-activedescendant')===button.id;
  const inView=Math.min(top,left,innerHeight-bottom,innerWidth-right)>=0;
  const hit=button.contains(document.elementFromPoint(x,y));
  return {active,inView,hit,x,y,top,bottom,height:innerHeight};
}

async function chooseRent({page,trial,capture,width,observations}){
  const option=page.locator('.draft-category').getByRole('option',{name:'Rent',exact:true});
  const point=await option.evaluate(optionLocation);
  const method=capture&&width===320?'tap':trial%2?'keyboard':'mouse';
  observations.at(-1).selection={...point,method};
  if(![point.active,point.inView,point.hit].every(Boolean))throw Error('Rent is not ready '+JSON.stringify(point));
  if(method==='keyboard')return page.keyboard.press('Enter');
  if(method==='tap')return page.touchscreen.tap(point.x,point.y);
  return page.mouse.click(point.x,point.y);
}

async function picker(ctx){
  const {page,variant,fixture}=ctx;
  const old=variant==='baseline';
  const selector=old?'.category-picker-extra input':'.draft-category input';
  // The candidate picker renders the bounded prefix of the full match list;
  // the baseline arm (unbounded <select>) still renders every row. Pass the
  // full expected list plus the bound flag so readiness compares against the
  // right shape for each arm.
  const expected=query=>labels(fixture.categories,query);
  const open=await measure(ctx,'picker-open',{selector,query:'',expected:expected(''),bounded:!old},()=>openPicker(ctx,old,selector));
  for(const query of ['r','re','ren']){
    const name='picker-'+query;
    if(open.error){
      ctx.observations.push({name,trial:ctx.trial,route:ctx.route,error:'blocked by offline picker'});
      continue;
    }
    await measure(ctx,name,{event:'keydown',selector,query,expected:expected(query),bounded:!old},()=>page.keyboard.press(query.at(-1)));
  }
  if(open.error)return;
  if(old)await page.locator('.category-picker > select').press('ArrowDown');
  else await chooseRent(ctx);
  await page.waitForFunction(selector=>document.querySelector(selector).value==='Rent',old?'.category-picker > select':selector);
}

async function entry(ctx){
  const {page}=ctx;
  await measure(ctx,'add',{selector:'.manual-form input[inputmode=decimal]',focus:true},
    ()=>page.getByRole('button',{name:'Add transaction',exact:true}).click());
  await typeDuringRead(ctx,measure);
  await picker(ctx);
  await click(page,page.locator('.manual-form .manual-actions .quiet-button'));
  await page.locator('.manual-form').waitFor({state:'detached'});
}

function verifyReads(state,result,legacy){
  const calls=state.requests.slice(result.start,result.end).map(r=>r.path);
  const paths=legacy?['/api/recurring']:['/api/transactions','/api/accounts'];
  for(const path of paths){
    if(calls.filter(call=>call===path).length!==1)throw Error(result.name+' '+path+' request count mismatch: '+calls.join(','));
  }
}

async function refresh(ctx){
  const {page,route,trial,state,variant}=ctx;
  const name=slug(route)+'-refresh';
  const legacy=variant==='baseline';
  const feed=route==='Recurring payments';
  if(legacy&&!feed){
    ctx.observations.push({name,trial,route,error:'no baseline web command'});
    return;
  }
  const selector=legacy?'.recurring-state-panel button':'.workspace-refresh';
  if(!legacy)await page.waitForFunction(()=>document.querySelector('.workspace-refresh')?.getAttribute('aria-busy')==='false');
  const recurring=feed?state.revision+1:null;
  const count=state.count=1-state.count;
  const result=await measure(ctx,name,{selector,legacy,count,recurring},()=>click(page,page.locator(selector)));
  verifyReads(state,result,legacy);
}

export async function journey(ctx){
  for(const route of routes){
    await tab(ctx,route);
    if(ctx.trial>10)continue;
    await refresh(ctx);
    if(ctx.route==='Accounts & settings')await dragAfterRefresh(ctx);
    if(ctx.route==='Overview')await scrub(ctx,measure);
  }
  if(ctx.trial<=10)await scroll(ctx);
  await entry(ctx);
}

async function counters(session){
  const {metrics}=await session.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(({name,value})=>[name,value]));
}

export async function traceActivity(ctx){
  if(ctx.trial>0)await tab(ctx,routes[6]);
  const before=await counters(ctx.session);
  const row=await tab(ctx,routes[7]);
  const after=await counters(ctx.session);
  row.chromeMs={};
  for(const key of ['ScriptDuration','LayoutDuration','RecalcStyleDuration','TaskDuration']){
    row.chromeMs[key]=1000*(after[key]-before[key]);
  }
  row.rendered=await ctx.page.locator('.activity-record').count();
  row.records=await ctx.page.locator('.activity-record-count').textContent();
}
export async function tracePicker(ctx){
  if(ctx.trial>0)await tab(ctx,routes[6]);
  await tab(ctx,routes[7]);
  if(ctx.trial<=10)await scroll(ctx);
  await entry(ctx);
}
async function dragAfterRefresh(ctx){
  const {state,observations}=ctx;
  const check=observations.at(-1);
  if(!check.error){
    check.pendingCategories=state.requests.slice(check.start,check.end).filter(r=>r.path==='/api/categories'&&!r.end).length;
    check.gripReady=await ctx.page.locator('[data-category-name="Food"] .category-grip').isVisible();
  }
  await drag(ctx,measure);
}

export async function traceDrag(ctx){
  if(ctx.trial>0)await tab(ctx,routes[6]);
  await tab(ctx,routes[5]);
  if(ctx.trial<=10){
    await refresh(ctx);
    await dragAfterRefresh(ctx);
  }
}

export async function traceRecurring(ctx){
  await tab(ctx,routes[1]);
  await tab(ctx,routes[2]);
  if(ctx.trial<=10)await refresh(ctx);
}
