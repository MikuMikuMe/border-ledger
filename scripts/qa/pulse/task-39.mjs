import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';
import * as spending from './task-19.mjs';
import {duringSearch} from './task-36.mjs';
import {changedData,marker} from './task-39-data.mjs';

const routes={
  overview:['/api/reports/summary'],analysis:['/api/analysis'],budget:['/api/budget','/api/budget/view'],
  recurring:['/api/recurring','/api/recurring/summary','/api/recurring-plans','/api/recurring-plans/occurrences'],
  wealth:['/api/wealth/snapshot','/api/wealth/report'],transactions:['/api/transactions','/api/categories'],
  imports:['/api/review/alerts'],accounts:['/api/accounts'],
};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const refresh=page=>page.locator('.workspace-refresh');
const idle=page=>page.locator('.workspace-refresh[aria-busy="false"]').waitFor();
const navigate=(page,view)=>page.locator('nav [data-focus="'+view+'"]').click();
const write=(ctx,name,value)=>writeFileSync(join(ctx.output,name),value);

async function capture({page,ctx},name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

function gate(path){
  let release,seen;
  const held=new Promise(resolve=>{release=resolve;});
  const started=new Promise(resolve=>{seen=resolve;});
  async function waitForStart(){
    let timeout;
    const missing=new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Missing '+path)),5000);});
    try{await Promise.race([started,missing]);}finally{clearTimeout(timeout);}
  }
  return {waitForStart,release,wait:()=>{seen();return held;}};
}

function respondToWrite({request,event,reply,log,route}){
  if(event.path==='/api/imports/commit')return reply({accepted:request.postDataJSON().transactions.length,duplicates:0,needsReview:0});
  if(event.path==='/api/plaid/sync')return reply({queued:['demo']});
  if(event.path==='/api/analysis/pulse'&&request.postDataJSON().operation==='read')return reply({version:1,operation:'read',
    settings:{userId:event.owner,ledgerId:'ledger-0',revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}});
  log.errors.push('Unexpected operation '+event.path);
  return route.abort();
}

function ownerRows(event,data){
  if(event.owner==='owner-a')return data.transactions;
  return [{...data.transactions[0],id:'second',merchant:'New owner shop'}];
}

async function fixture({page,ctx,log}){
  const data=projection(ctx.fixture);
  const source=new Map(ctx.fixture.transactions.map(row=>[row.id,Number(row.sourceAmountMinor)]));
  for(const row of data.transactions)row.amount_minor=source.get(row.id);
  const lookup=responses(ctx.fixture,data);
  Object.assign(data.accounts[0],{name:'Everyday CAD',provider:'plaid',status:'connected',plaid_item_id:'demo'});
  await page.goto('about:blank');
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const headers={'X-Ledger-Session':'session-'+log.owner,'X-Ledger-User':log.owner,'X-Ledger-Id':'ledger-0'};
    const reply=json=>route.fulfill({headers,json});
    const event={path,method:request.method(),owner:log.owner,revision:log.version};
    log.requests.push(event);
    const pause=log.hold.get(path);
    if(pause){log.hold.delete(path);await pause.wait();}
    if(log.drop===path)return route.abort('internetdisconnected');
    if(request.method()!=='GET')return respondToWrite({request,event,reply,log,route});
    if(log.changed)return reply(changedData(url,event.revision,lookup(url,log)??{},data));
    if(path==='/api/transactions')return reply({transactions:ownerRows(event,data),reviewCount:event.revision});
    if(path==='/api/review/alerts')return reply({items:[],page:{nextCursor:null,limit:50},reviewCount:event.revision});
    return reply(lookup(url,log)??{});
  });
}

async function assertChanged(run,view,path){
  const {page,log,check}=run;
  const old=marker(page,view,log.version);
  await old.waitFor();
  const pending=pause(log,path);
  log.version++;
  await refresh(page).press('Enter');
  await pending.waitForStart();
  check(view+' keeps old content during check',await old.isVisible(),true);
  check(view+' remains busy until route result',await refresh(page).getAttribute('aria-busy'),'true');
  await capture(run,view+'-pending');
  pending.release();
  const updated=marker(page,view,log.version);
  await updated.waitFor();
  await idle(page);
  check(view+' shows the new route value',await updated.isVisible(),true);
  check(view+' retires the old value',await old.isVisible(),false);
  log.changed[view]={revision:log.version,value:await updated.innerText()};
}

async function refreshEveryRoute(run){
  const {ctx,page,log,check}=run;
  log.changed={};
  await page.goto(ctx.origin+'/app');
  for(const [view,paths] of Object.entries(routes)){
    if(view!=='overview')await navigate(page,view);
    if(view==='analysis')await page.getByText('Provider setup and privacy',{exact:true}).click();
    await idle(page);
    const first=log.requests.length;
    await assertChanged(run,view,paths[0]);
    const calls=log.requests.slice(first).map(row=>row.path);
    for(const path of new Set(['/api/accounts','/api/transactions',...paths])){
      check(view+' '+path.split('/').at(-1)+' read',calls.filter(value=>value===path).length,1);
    }
    check(view+' revision',await page.locator('.nav-count').innerText(),String(log.version));
    check(view+' retained focus',await refresh(page).evaluate(node=>node===document.activeElement),true);
    await capture(run,view);
  }
}

function pause(log,path){
  const hold=gate(path);
  log.hold.set(path,hold);
  log.held.add(hold);
  return hold;
}

async function warmReturn({page,log,check}){
  for(const view of ['budget','recurring','wealth']){
    const [path]=routes[view];
    const pending=pause(log,path);
    await navigate(page,view);
    await pending.waitForStart();
    check(view+' authorized return before new response',await marker(page,view,log.changed[view].revision).isVisible(),true);
    pending.release();
    await idle(page);
  }
}

async function categoryMenu(run){
  const {page,check}=run;
  const target=button(page,'More actions for Food');
  const rendering=()=>target.evaluate(node=>getComputedStyle(node.closest('.category-tree-item')).contentVisibility);
  check('idle category can skip offscreen rendering',await rendering(),'auto');
  await target.press('Enter');
  const menu=page.locator('.category-action-menu');
  await menu.waitFor();
  await menu.scrollIntoViewIfNeeded();
  check('open menu has no paint containment',await rendering(),'visible');
  check('all menu actions fit',await menu.evaluate(node=>node.scrollWidth<=node.clientWidth&&node.scrollHeight<=node.clientHeight),true);
  await capture(run,'category-menu');
  await page.keyboard.press('Escape');
  await menu.waitFor({state:'hidden'});
}

async function picker(run){
  const {page,check}=run;
  await navigate(page,'transactions');
  await button(page,'Add transaction').click();
  const field=page.locator('.draft-category input');
  await field.click();
  const rent=page.locator('.draft-category').getByRole('option',{name:'Rent',exact:true});
  for(const text of ['r','re','ren']){
    await page.keyboard.press(text.at(-1));
    await rent.waitFor();
    check(text+' focused picker',await field.evaluate(el=>el===document.activeElement&&el.value),text);
    check(text+' exact Rent row',await rent.count(),1);
  }
  await capture(run,'picker');
  await rent.click();
  check('selected picker row',await field.inputValue(),'Rent');
}

async function droppedRead(run){
  const {page,ctx,log,check}=run;
  await page.goto(ctx.origin+'/app?view=transactions');
  const row=page.locator('.transaction-open').first();
  await row.waitFor();
  const before=await row.innerText();
  const search=page.getByRole('textbox',{name:'Search transactions'});
  const stop=pause(log,'/api/transactions');
  log.drop='/api/transactions';
  const first=log.requests.length;
  await refresh(page).evaluate(node=>{for(let n=0;n<20;n++)node.click();});
  await stop.waitForStart();
  const query=before.split('\n').find(line=>line.length>2).slice(0,3);
  await search.fill(query);
  check('refresh acknowledged',await refresh(page).getAttribute('aria-busy'),'true');
  stop.release();
  await page.locator('.workspace-refresh-error').waitFor();
  check('one read on flood',log.requests.slice(first).filter(row=>row.path==='/api/transactions').length,1);
  check('row retained after disconnect',await row.innerText(),before);
  check('typing retained after disconnect',await search.inputValue(),query);
  await capture(run,'dropped');
  log.drop=null;
  log.version++;
  await page.locator('.workspace-refresh-error button').click();
  await idle(page);
  check('retry revises data',await page.locator('.nav-count').innerText(),String(log.version));
}

async function overlap(run){
  const {page,log,check}=run;
  await navigate(page,'accounts');
  await button(page,'Open Everyday CAD options').click();
  const sync=pause(log,'/api/plaid/sync');
  await button(page.getByLabel('Accounts',{exact:true}),'Refresh Plaid bank data').click();
  await sync.waitForStart();
  await navigate(page,'imports');
  const csv='Posted Date,Details,Value,CCY,BankSourceId,BankRowId\n2026-03-08,Maple Cafe,-12.95,CAD,bank,one';
  await page.locator('#statement-import input').setInputFiles({name:'statement.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  const commit=button(page,'Commit 1 row');
  await commit.waitFor();
  const before=pause(log,'/api/transactions');
  await refresh(page).click();
  await before.waitForStart();
  log.version++;
  await commit.click();
  await page.locator('.nav-count').filter({hasText:String(log.version)}).waitFor();
  before.release();
  sync.release();
  await idle(page);
  await page.waitForLoadState('networkidle');
  check('late read cannot overwrite committed revision',await page.locator('.nav-count').innerText(),String(log.version));
  check('no repeat import',log.requests.filter(r=>r.path==='/api/imports/commit').length,1);
  check('no repeat sync',log.requests.filter(r=>r.path==='/api/plaid/sync').length,1);
  await capture(run,'overlap');
}

async function switchOwner(run){
  const {page,log,check}=run;
  await navigate(page,'transactions');
  const search=page.getByRole('textbox',{name:'Search transactions'});
  await search.fill('private first owner');
  const stale=pause(log,'/api/transactions');
  await refresh(page).click();
  await stale.waitForStart();
  log.owner='owner-b';
  log.version++;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('.nav-count').filter({hasText:String(log.version)}).waitFor();
  stale.release();
  await page.waitForLoadState('networkidle');
  check('owner change drops draft',await search.inputValue(),'');
  check('owner change shows only new rows',await page.locator('.transaction-open').count(),1);
  check('owner change keeps new merchant',await page.locator('.transaction-open').innerText().then(text=>text.includes('New owner shop')),true);
  check('old response cannot replace new owner',await page.locator('.nav-count').innerText(),String(log.version));
  await capture(run,'owner-changed');
}

async function execute(ctx,steps){
  return withWebApp(ctx,async page=>{
    const log={requests:[],errors:[],observations:[],owner:'owner-a',version:1,revision:1,hold:new Map(),held:new Set()};
    const run={ctx,page,log,check(name,actual,expected){
      log.observations.push({name,actual,expected});
    }};
    try{
      await fixture(run);
      page.on('pageerror',error=>log.errors.push(error.message));
      for(const step of steps)await step(run);
      run.check('no browser or unexpected operation errors',log.errors,[]);
      for(const {name,actual,expected} of log.observations)ctx.check(name,actual,expected);
    }catch(error){
      write(ctx,'error.log',String(error.stack));
      await capture(run,'error');
      throw error;
    }finally{
      for(const pending of log.held)pending.release();
      write(ctx,'observations.json',JSON.stringify(log,null,2));
    }
  });
}
function nested(ctx,name){
  const output=join(ctx.output,name);
  mkdirSync(output);
  return {...ctx,output};
}

async function typeDuringSearch(run){
  const {ctx,page,log}=run;
  const ask=page.locator('.pulse-ask textarea');
  await ask.pressSequentially('Private visit');
  ctx.check('typing while search is held',await ask.inputValue(),'Private visit');
  ctx.check('retains input focus',await ask.evaluate(el=>el===document.activeElement),true);
  ctx.check('single tool request',log.outbound.length,1);
  await capture(run,'held');
  return ask;
}

async function concurrentSearch(run){
  const {page,ctx,log}=run;
  const ask=await typeDuringSearch(run);
  log.release();
  await page.getByText('Founded · 1976').waitFor();
  ctx.check('search result does not replace private text',await ask.inputValue(),'Private visit');
  await capture(run,'settled');
}

async function settingsFailure(run){
  const {ctx,page}=run;
  const endpoint=ctx.origin+'/api/analysis';
  const disconnect=route=>route.abort('internetdisconnected');
  await page.route(endpoint,disconnect);
  await refresh(page).click();
  await page.getByText('Analysis settings are unavailable.').waitFor();
  ctx.check('private draft survives settings failure',await page.locator('.pulse-ask textarea').inputValue(),'Private visit');
  ctx.check('shop draft survives settings failure',await page.locator('.public-shop input[type=text]').inputValue(),'Page One');
  ctx.check('old approvals unavailable',await button(page,'Search once').count(),0);
  await capture(run,'settings-offline');
  await page.unroute(endpoint,disconnect);
  await refresh(page).click();
  await page.getByText('Analysis settings are unavailable.').waitFor({state:'hidden'});
  ctx.check('draft survives provider recovery',await page.locator('.pulse-ask textarea').inputValue(),'Private visit');
}

async function switchDuringSearch(run){
  const {ctx,page,log}=run;
  const ask=await typeDuringSearch(run);
  const data=projection(ctx.fixture),fallback=responses(ctx.fixture,data);
  const headers={'X-Ledger-Session':'new','X-Ledger-User':'other','X-Ledger-Id':'ledger-0'};
  await page.route(ctx.origin+'/api/**',route=>{
    const url=new URL(route.request().url());
    const json=url.pathname==='/api/transactions'?{transactions:[],reviewCount:11}:fallback(url,log)??{};
    return route.fulfill({headers,json});
  });
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('.nav-count').filter({hasText:'11'}).waitFor();
  log.release();
  await page.waitForLoadState('networkidle');
  ctx.check('completed original lookup',log.calls.filter(call=>call.operation==='confirm').length,1);
  ctx.check('new owner sees no prior draft',await ask.inputValue(),'');
  ctx.check('late search result is absent',await page.getByText('Founded · 1976').count(),0);
  await page.locator('.public-toggle').click();
  ctx.check('new owner sees no prior shop',await page.locator('.public-shop input[type=text]').inputValue(),'');
  await capture(run,'switched');
}

export async function happy(ctx){
  await execute(ctx,[refreshEveryRoute,categoryMenu,warmReturn,picker]);
  await duringSearch(nested(ctx,'lookup'),concurrentSearch);
  await spending.happy(nested(ctx,'spending'));
}
export async function failure(ctx){
  await execute(ctx,[droppedRead,overlap,switchOwner]);
  await duringSearch(nested(ctx,'lookup'),switchDuringSearch);
  await duringSearch(nested(ctx,'settings'),async run=>{await concurrentSearch(run);await settingsFailure(run);});
  await spending.failure(nested(ctx,'spending'));
}
