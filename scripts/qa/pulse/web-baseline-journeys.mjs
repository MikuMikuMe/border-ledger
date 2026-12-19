import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {statistics} from './web-baseline-data.mjs';

const routes = {
  analysis:['AI analysis','.analysis-setup > .budget-form select'],
  budget:['Budget','.budget-form select'],
  recurring:['Recurring payments','.recurring-state-panel button'],
  wealth:['Wealth','.wealth-state-actions button'],
  imports:['Import & review','#statement-import select'],
  accounts:['Accounts & settings','.account-card button'],
  overview:['Overview','.overview-ledger .merchant-name'],
  transactions:['Transactions','.activity-record .transaction-open'],
};

function arm({event,release,route,selector,action}) {
  const mark = window.timing = {frames:[]};
  document.addEventListener(event, e=>{
    if (!e.isTrusted) return;
    mark.start = performance.now();
    const frame = time=>{
      if (mark.done) return;
      mark.frames.push(time);
      const active = document.querySelector('.nav-item[aria-current]')?.textContent === route;
      const target = document.querySelector(selector);
      const feedback = action === 'tab' || target?.getClientRects().length;
      if (active && feedback) mark.feedback ??= performance.now();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  },{once:true,capture:true});
  if (release) document.addEventListener(release,()=>{mark.release=performance.now();},{once:true,capture:true});
}

async function sample(ctx, {action, selector, event='pointerdown', failed=null}, perform) {
  const release = {pointerdown:'pointerup',keydown:'keyup'}[event];
  const {page,route}=ctx;
  const start = ctx.state.requests.length;
  await page.evaluate(arm,{event,release,route:routes[route][0],action,selector});
  await perform();
  const result = await page.evaluate(async ({selector,failed,label})=>{
    const m = window.timing;
    await new Promise(requestAnimationFrame);
    m.done = true;
    const active = document.querySelector('.nav-item[aria-current]')?.textContent === label;
    const target = document.querySelector(selector);
    const ready = target?.getClientRects().length && !target.matches(':disabled');
    const error = failed ?? (active && ready ? null : 'wrong destination or missing control');
    const end = performance.now();
    return {press:m.start,release:m.release??null,frames:m.frames,feedbackMs:m.feedback == null ? null : m.feedback-m.start,
      usableMs:error ? null : end-m.start,error};
  },{selector,failed,label:routes[route][0]});
  assert(Number.isFinite(result.press),'unmatched trusted event '+action);
  result.requests=[start,ctx.state.requests.length];
  return result;
}

export async function capture(ctx,action) {
  const {page,path,dir,route} = ctx;
  const prefix = route+'-'+action;
  await page.screenshot({path:join(path,prefix+'.png')});
  const aria = await page.locator('body').ariaSnapshot();
  writeFileSync(join(path,prefix+'.aria.txt'),aria);
  return ['journey.webm','network.json',prefix+'.png',prefix+'.aria.txt'].map(name=>dir+'/'+name);
}

async function record(ctx,action,observation) {
  const {runs,route,meta,trial} = ctx;
  if (!trial) return;
  if (trial===1) {
    const artifacts = await capture(ctx,action);
    runs.push({...meta,route,action,artifacts,samples:[]});
  }
  const run = runs.findLast(r=>r.route===route && r.action===action);
  run.samples.push({trial,...observation});
  run.statistics = statistics(run.samples);
}

export async function navigate(page,route) {
  if (page.viewportSize().width===320) await page.click('.mobile-menu');
  await page.click('.nav-item:has-text("'+routes[route][0]+'")');
}

async function tab(ctx) {
  const {page,route,meta} = ctx;
  const [,selector] = routes[route];
  const offline = meta.network==='offline' && ['budget','recurring','wealth'].includes(route);
  const target = offline ? '.page-content [role=alert]' : selector;
  if (meta.environment.startsWith('narrow')) await page.click('.mobile-menu');
  const row = await sample(ctx,{action:'tab',selector,failed:offline?'offline response unavailable':null},async()=>{
    await page.click('.nav-item:has-text("'+routes[route][0]+'")');
    await page.locator(target).first().waitFor();
  });
  await record(ctx,'tab',row);
}

async function refresh(ctx) {
  const {page,state,meta} = ctx;
  const selector = '.recurring-state-panel button';
  const offline = meta.network==='offline';
  const next = state.revision+1;
  const row = await sample(ctx,{action:'refresh',selector,failed:offline?'offline refresh rejected':null},async()=>{
    const request = page.waitForRequest(r=>new URL(r.url()).pathname==='/api/recurring');
    await page.click(selector);
    await request;
    if (offline) await page.waitForSelector('.recurring-state-panel.is-error button');
    else await page.getByText('Synthetic revision '+next,{exact:true}).waitFor();
  });
  await record(ctx,'refresh',row);
}

async function scroll(ctx) {
  const {page} = ctx;
  await page.locator('.activity-record button').first().evaluate(el=>el.scrollIntoView({block:'center'}));
  const previous = await page.evaluate(()=>document.querySelector('.activity-record').getBoundingClientRect().top);
  await page.mouse.move(page.viewportSize().width/2,page.viewportSize().height/2);
  const row = await sample(ctx,{action:'scroll',selector:'.activity-record',event:'wheel'},async()=>{
    await page.mouse.wheel(0,340);
    await page.waitForFunction(top=>document.querySelector('.activity-record').getBoundingClientRect().top!==top,previous);
  });
  await record(ctx,'scroll',row);
}

async function openEntry(ctx) {
  const {page} = ctx;
  const add = await sample(ctx,{action:'add',selector:'.manual-form input'},async()=>{
    await page.getByRole('button',{name:'Add transaction',exact:true}).click();
    await page.waitForSelector('.manual-form input:focus');
  });
  await record(ctx,'add',add);
  const account = await sample(ctx,{action:'account',selector:'.manual-form select',event:'keydown'},async()=>{
    await page.locator('.manual-form select:has(option[value=ledger-0-bank])').press('ArrowDown');
    await page.waitForFunction(()=>document.querySelector('.manual-form select').value==='CNY');
  });
  await record(ctx,'account',account);
}

async function picker(ctx) {
  const {page,meta} = ctx;
  const field = '.category-picker-extra input';
  const rows = '.category-picker > select';
  const offline = meta.network==='offline';
  const open = await sample(ctx,{action:'picker',selector:field,failed:offline?'categories offline':null},async()=>{
    await page.click('.category-picker-extra summary');
    if (offline) return page.waitForSelector('.category-picker [role=alert]');
    await page.click(field+':enabled');
    await page.waitForFunction(()=>document.querySelector('.category-picker > select')?.options[1]?.value==='Food');
  });
  if (!offline) assert(await page.locator(field+':focus').count());
  await record(ctx,'picker',open);
  if (offline) return record(ctx,'query',{feedbackMs:null,usableMs:null,error:'search unavailable after failed picker',blocked:true});
  await incrementalQuery(ctx,field,rows);
}

async function incrementalQuery(ctx,field,rows) {
  const {page} = ctx;
  await page.keyboard.press('r');
  await page.waitForFunction(()=>document.querySelector('.category-picker > select')?.options[1]?.label==='Food / Groceries');
  const query = await sample(ctx,{action:'query',selector:rows,event:'keydown'},async()=>{
    await page.keyboard.press('e');
    await page.waitForFunction(()=>document.querySelector('.category-picker > select')?.options[1]?.value.startsWith('Weekend breakfast'));
  });
  assert(await page.locator(field+':focus').count());
  await record(ctx,'query',query);
  await page.locator(rows).press('ArrowDown');
  assert((await page.locator(rows).inputValue()).startsWith('Weekend breakfast'));
}

export async function recover(ctx) {
  const {state,page,dir,save} = ctx;
  state.network='normal';
  await page.click('.category-picker [role=alert] button');
  await page.click('.category-picker-extra input:enabled');
  await page.keyboard.type('ren');
  await page.locator('.category-picker > select').press('ArrowDown');
  await page.waitForFunction(()=>document.querySelector('.category-picker > select').value==='Rent');
  const artifacts = await capture(ctx,'retry');
  if (!ctx.recovery) save(dir+'/recovery.json',{trigger:'offline category read',action:'Retry',selected:'Rent',artifacts});
  state.network='offline';
  return artifacts;
}

async function transactions(ctx) {
  const {page,trial,meta} = ctx;
  if (trial<=10) await scroll(ctx);
  const merchant = await page.locator('.activity-record button').first().textContent();
  const detail = await sample(ctx,{action:'detail',selector:'dialog[open] .detail-amount'},async()=>{
    await page.locator('.activity-record button').first().click();
    await page.getByRole('dialog',{name:merchant,exact:true}).waitFor();
  });
  await record(ctx,'detail',detail);
  await page.click('.transaction-detail-header button');
  await openEntry(ctx);
  await picker(ctx);
  if (meta.network==='offline' && trial===1) await recover(ctx);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
}

async function recurringStep(ctx) {
  if (ctx.trial<=10) await refresh(ctx);
}

async function overviewChart(ctx) {
  const chart = await sample(ctx,{action:'chart',selector:'.chart-data-table tbody tr'},()=>ctx.page.click('.chart-data-details summary'));
  await record(ctx,'chart',chart);
}

const routeSteps = {recurring:recurringStep,transactions,overview:overviewChart};

export async function journeys(ctx) {
  const lastTrial = ctx.smoke?1:20;
  for (ctx.trial=0;ctx.trial<=lastTrial;ctx.trial++) {
    for (ctx.route of Object.keys(routes)) {
      await tab(ctx);
      const step = routeSteps[ctx.route];
      if (step) await step(ctx);
    }
  }
}

