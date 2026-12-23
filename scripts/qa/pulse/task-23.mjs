import {createServer} from 'vite';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={userId:'owner',ledgerId:'personal'};
const month='2026-03';
const entertainment='Entertainment';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const row=(page,category)=>page.locator('.budget-ledger-row').filter({has:page.locator('summary .budget-row-name',{hasText:category})});
const selectCategory=(page,category)=>row(page,category).locator('summary').first().press('Enter');
const hero=page=>page.locator('.budget-lead .budget-progress');

async function seed(db,adverse){
  const run=(sql,...values)=>db.prepare(sql).bind(...values).run();
  await run("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Everyday','Bank','CAD','chequing','connected','personal')");
  await run("INSERT INTO lunchflow_accounts(provider_account_id,account_id,name,institution,currency,kind) VALUES('funding','acct','Everyday','Bank','CAD','chequing')");
  await run("INSERT INTO lunchflow_account_balances SELECT 'personal','acct',id,generation,'funding',1,'CAD',100000,?,0 FROM lunchflow_connections WHERE ledger_id='personal'",adverse?'2026-03-04T12:00:00Z':'2026-03-09T12:00:00Z');
  await run("INSERT INTO account_currencies(account_id,currency,ledger_id) VALUES('acct','CNY','personal')");
  const entry=(id,date,amount,category,currency='CAD',kind='expense')=>run(`INSERT INTO transactions
    (id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
    VALUES(?,'acct',?,?,?,?,?,?,'confirmed','manual',?,'personal')`,id,date,id,amount,currency,category,kind,id);
  await entry('Cinema','2026-03-08',-5000,entertainment);
  await entry('Theatre','2026-03-01',-30000,entertainment);
  await entry('Pay','2026-03-02',200000,'Salary','CAD','income');
  if(adverse)await entry('Foreign','2026-03-07',-8800,'Books','CNY');
}

async function preparePlans(write,read,adverse){
  await write('settings',{currency:'CAD',startMonth:'2026-02'});
  await write('allocations',{month,category:entertainment,assignedMinor:adverse?10000:52500});
  await write('allocations',{month,category:'Food',assignedMinor:0});
  await write('allocations',{month:'2026-04',category:entertainment,assignedMinor:1000});
  for(const [selected,direction,category,plannedMinor] of [['2026-02','expense',entertainment,50000],['2026-02','income','Salary',220000],[month,'expense',entertainment,10000]]){
    const {revision:expectedRevision}=(await read()).settings;
    await write('tracking-plans',{month:selected,direction,category,plannedMinor,expectedRevision,operationId:'seed-'+expectedRevision});
  }
}

async function database(vite,ctx,adverse,log){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {handleBudgetApi}=await vite.ssrLoadModule('/worker/budget-http.ts');
  const {readBudgetView}=await vite.ssrLoadModule('/worker/budget-view.ts');
  const {readTrackingView,readRolloverPreview}=await vite.ssrLoadModule('/worker/budget-planning-view.ts');
  const {readLedgerReport}=await vite.ssrLoadModule('/worker/ledger-reports.ts');
  const {db,close}=createSqliteD1Fixture();
  const deps={now:()=>new Date(ctx.fixture.clock),fetcher:async()=>new Response(null,{status:503})};
  const request=async(path,body,method='PUT')=>handleBudgetApi(new Request(ctx.origin+'/api/budget'+path,{
    method,body:JSON.stringify(body),headers:{'content-type':'application/json'}}),db,owner,'/api/budget');
  const write=async(path,body)=>{
    const result=await request('/'+path,body);
    if(!result.ok)throw Error(path+' '+await result.text());
  };
  const read=async(mode='envelope',selected=month)=>{
    const data=await (mode==='tracking'?readTrackingView:readBudgetView)(db,owner,selected,deps);
    log.views.push({mode,revision:data.settings.revision,summary:data.summary});
    return {...data,mode};
  };
  const preview=params=>readRolloverPreview(db,owner,params,deps);
  const report=async params=>{
    const result=await readLedgerReport(db,owner,{...params,includeProvisional:params.includeProvisional==='true'},deps);
    log.reports.push(result.scope);
    return result;
  };
  try{
    await seed(db,adverse);
    await preparePlans(write,read,adverse);
    return {db,request,write,read,preview,report,close};
  }catch(error){close();throw error;}
}

async function budgetRequest(request,url,store,log){
  const path=url.pathname;
  const body=request.postData()===null?undefined:request.postDataJSON();
  const method=request.method();
  const result=await store.request(path.slice(11)+url.search,body,method);
  if(method==='PUT'||method==='DELETE')log.writes.push({path,method,body,status:result.status});
  return result;
}
async function routeBudget({page,ctx,store,log}){
  const data=projection(ctx.fixture);
  data.accounts=[{id:'acct',name:'Everyday',institution:'Bank',currency:'CAD',kind:'chequing'}];
  data.transactions=[];
  const fallback=responses(ctx.fixture,data);
  const extra=new Map([
    ['/api/recurring-plans',{plans:[{id:'pass',enabled:true,direction:'expense',merchant:'Cinema pass',amountMinor:2000,currency:'CAD'}]}],
    ['/api/recurring-plans/occurrences',{occurrences:[{planId:'pass',status:'expected',date:'2026-03-21',candidateCount:0}]}],
    ['/api/preferences',{reportingTimezone:'America/Toronto',preferredCurrency:'CAD',weekStart:1,revision:7}],
  ]);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname,params=Object.fromEntries(url.searchParams);
    const reply=(json,status=200)=>route.fulfill({json,status,headers});
    try{
      if(path==='/api/budget/view')return reply(await store.read(params.mode,params.month));
      if(path==='/api/budget/rollover-preview')return reply(await store.preview(params));
      if(path==='/api/reports/summary'&&params.evidence)return reply(await store.report(params));
      if(path.startsWith('/api/budget')){
        const result=await budgetRequest(request,url,store,log);
        return reply(await result.json(),result.status);
      }
      return reply(extra.get(path)??fallback(url,log)??{});
    }catch(error){log.errors.push(String(error.stack));return reply({},500);}
  });
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  await page.goto(ctx.origin+'/app?view=budget');
  await hero(page).waitFor();
}
async function capture({page,ctx},label){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,label+'.png'),animations:'disabled',fullPage:true});
  writeFileSync(join(ctx.output,label+'.txt'),await page.locator('body').ariaSnapshot());
}

async function save(page,name){
  const target=button(page,name);
  await Promise.all([page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().includes('/api/budget/')),target.click()]);
  await page.locator('.budget-pulse [role=status]').filter({hasText:/Saving|Loading/}).waitFor({state:'hidden'});
}
async function restoreLinkedBalance({page,ctx,store}){
  const before=await store.read();
  const funding=page.locator('section').filter({has:page.getByRole('heading',{name:'Funding balances'})});
  await funding.getByText('Add a custom balance').click();
  const form=page.locator('form').filter({has:button(page,'Save balance')});
  await form.getByRole('combobox',{name:'Account',exact:true}).selectOption('acct');
  await form.getByRole('textbox',{name:'Balance',exact:true}).fill('800');
  await save(page,'Save balance');
  ctx.check('custom balance replaces linked cash',(await store.read()).summary.cashMinor,80000);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().includes('/api/budget/cash/')),
    button(funding,'Remove').click(),
  ]);
  ctx.check('custom balance removed',response.status(),200);
  await funding.getByText(/^Lunch Flow balance/).waitFor();
  ctx.check('linked cash and allocations restored',(await store.read()).summary,before.summary);
}
async function moveMoney({page,ctx,store}){
  const before=await store.read();
  ctx.check('fresh eligible linked funding',before.summary.cashMinor,100000);
  await page.locator('.budget-add>summary').press('Enter');
  const form=page.locator('form').filter({has:button(page,'Move money')});
  await form.getByLabel('From').selectOption(entertainment);
  await form.getByRole('combobox',{name:'To',exact:true}).selectOption('Food');
  await form.getByLabel('Amount').fill('25');
  await save(page,'Move money');
  const after=await store.read();
  ctx.check('move reallocates without creating cash',after.summary.categories.map(r=>[r.category,r.assignedMinor]),[[entertainment,50000],['Food',2500]]);
  ctx.check('future assignments stay reserved',after.summary.unassignedMinor,81500);
  ctx.check('move conserves unassigned cash',before.summary.unassignedMinor,after.summary.unassignedMinor);
  await page.locator('.budget-add>summary').press('Enter');
}
async function policies(session,adverse){
  const {page,ctx,store}=session;
  const category=row(page,entertainment);
  await selectCategory(page,entertainment);
  await category.getByText('Target and rollover').press('Enter');
  for(const policy of ['carry_all','carry_positive','reset']){
    await category.getByLabel('Rollover for Entertainment').selectOption(policy);
    await button(category,'Preview rollover').press('Enter');
    await category.locator('.budget-preview').waitFor();
    const preview=await store.preview({effectiveMonth:month,policy,category:entertainment});
    const changed=policy==='reset'||(policy==='carry_positive'&&adverse);
    const before=adverse?-25000:15000;
    ctx.check('opening and closing projection '+policy,preview.changes.map(r=>[r.beforeOpeningMinor,r.afterOpeningMinor,r.beforeClosingMinor,r.afterClosingMinor]),changed?[[before,0,before+1000,1000]]:[]);
    ctx.check('visible projected balances '+policy,await category.locator('[role=cell]').count(),changed?4:0);
  }
  await capture(session,'rollover');
}
async function tracking(session,adverse){
  const {page,ctx,store}=session;
  await save(page,'Tracking');
  await button(page,'Copy previous month').click();
  await button(page,'Replace tracking plans').waitFor();
  ctx.check('copy waits for explicit approval',(await store.read('tracking')).summary.plannedExpenseMinor,10000);
  await capture(session,'copy');
  await save(page,'Replace tracking plans');
  const data=await store.read('tracking');
  ctx.check('replacement and actual savings',[data.summary.plannedExpenseMinor,data.summary.plannedSavingsMinor,data.summary.actualSavingsMinor],[50000,170000,adverse?null:165000]);
  ctx.check('no implicit tracking rollover',(await store.read('tracking','2026-04')).plans,[]);
  await selectCategory(page,entertainment);
  const details=row(page,entertainment);
  await details.getByText('View counted transactions').press('Enter');
  ctx.check('category lists exactly its two payments',await details.locator('.budget-balance').count(),2);
  await capture(session,'tracking');
  if(!adverse)await inspectAnswer(session,button(details,'Ask your ledger'),'Tracking');
  await save(page,'Envelope');
  await page.locator('.budget-funding-summary').waitFor();
  ctx.check('envelope survives tracking switch',(await store.read()).summary.categories.find(r=>r.category===entertainment).assignedMinor,adverse?10000:50000);
}
async function revise(session){
  const {page,ctx,store}=session;
  ctx.check('stale funding unavailable',(await store.read()).summary.cashMinor,null);
  ctx.check('missing dated FX leaves readable assignment',await hero(page).innerText().then(s=>s.includes('Unavailable')&&s.includes('100.00')),true);
  await store.write('cash',{id:'manual',accountId:'acct',name:'Everyday',currency:'CAD',amountMinor:100000});
  ctx.check('explicit manual balance replaces stale funding',(await store.read()).summary.cashMinor,100000);
  await save(page,'Save rollover policy');
  await page.getByRole('alert').filter({hasText:/changed elsewhere/}).waitFor();
  ctx.check('stale revision discards approval',await button(page,'Save rollover policy').count(),0);
  await capture(session,'conflict');
  await button(page,'Preview rollover').click();
  await button(page,'Save rollover policy').waitFor();
  await save(page,'Save rollover policy');
  const next=await store.read('envelope','2026-04');
  ctx.check('deficit reset opens at zero',next.summary.categories.find(r=>r.category===entertainment).openingMinor,0);
  ctx.check('reset cannot create funding',next.summary.cashMinor,100000);
}

async function budgetLabelReach(session){
  const {page,ctx}=session;
  const rules=row(page,entertainment).getByText('Target and rollover');
  await rules.press('Enter');
  const scale=await page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).fontSize));
  await capture(session,'budget-labels-'+scale);
  const labels=page.locator('.budget-ledger-row[open] .budget-row-editor>p:visible,.budget-rollover>p:visible,.budget-balance p:visible');
  const metrics=await labels.evaluateAll(nodes=>nodes.map(node=>({
    text:node.textContent,font:parseFloat(getComputedStyle(node).fontSize),
    fits:node.scrollWidth<=node.clientWidth+1,
  })));
  writeFileSync(join(ctx.output,'budget-labels-'+scale+'.json'),JSON.stringify(metrics,null,2));
  ctx.check('Budget supporting text scales and fits at '+scale,
    ['Carried','Applies when','Lunch Flow balance'].every(key=>metrics.some(row=>row.text.includes(key)&&row.font>=scale*.875&&row.fits)),true);
  await rules.press('Enter');
}

async function inspect(session){
  const {ctx,page}=session;
  await selectCategory(page,entertainment);
  const ask=button(row(page,entertainment),'Ask your ledger');
  ctx.check('category label distinguishes the monthly total',await row(page,entertainment).getByText(/Left in Entertainment/).isVisible(),true);
  ctx.check('less-used controls start closed',await page.locator('.budget-rules[open]').count(),0);
  await ask.focus();
  ctx.check('visible keyboard focus',await ask.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),true);
  await capture(session,'detail');
  await budgetLabelReach(session);
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:720});
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  await capture(session,'large-dark');
  await budgetLabelReach(session);
  await ask.focus();
  ctx.check('320 pixel large text reflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const unbroken=await page.locator('.budget-mode button,.budget-funding-summary td strong').evaluateAll(nodes=>nodes.every(node=>{
    const range=document.createRange();range.selectNodeContents(node);
    return range.getClientRects().length===1;
  }));
  ctx.check('large text keeps labels and signed cash amounts intact',unbroken,true);
  await inspectAnswer(session,ask,'Envelope');
}
async function inspectAnswer(session,ask,mode){
  const {ctx,page,log}=session;
  await ask.press('Enter');
  await page.locator('.pulse-ask').waitFor();
  ctx.check(mode+' Ask retains selected category',log.reports.at(-1).filters.category,entertainment);
  ctx.check(mode+' Ask excludes transfers',log.reports.at(-1).transferPolicy,'exclude');
  await button(page,'How much is left for Entertainment?').click();
  await page.locator('.pulse-ask article').waitFor();
  const answer=await page.locator('.pulse-ask article').innerText();
  const outcome=mode==='Tracking'?'150.00 CAD left in your plan':'150.00 CAD left in this envelope';
  ctx.check(mode+' authoritative budget answer',answer.includes('350.00 CAD')&&answer.includes('500.00 CAD')&&answer.includes(outcome),true);
  ctx.check(mode+' budget question keeps the current plan only',/Compared with|No comparable|Actual spending/.test(answer),false);
  ctx.check(mode+' and accounting dates remain visible',await page.locator('.ask-scope summary').innerText().then(text=>text.includes(mode)&&text.includes('Mar 1–9, 2026')),true);
  if(mode==='Envelope')await captureLargeAnswer(session);
  else await capture(session,'ask-tracking');
  await page.goBack();
  await hero(page).waitFor();
  ctx.check(mode+' return to the same open category',await row(page,entertainment).evaluate(node=>node.open),true);
  ctx.check(mode+' restore Ask button focus',await ask.evaluate(node=>node===document.activeElement),true);
}
async function captureLargeAnswer(session){
  const {ctx,page}=session;
  await capture(session,'ask');
  ctx.check('Large text keeps the category together',await page.locator('.pulse-ask article h3').evaluate(node=>{
    const start=node.textContent.indexOf('Entertainment');
    const range=document.createRange();
    range.setStart(node.firstChild,start);
    range.setEnd(node.firstChild,start+'Entertainment?'.length);
    return range.getClientRects().length;
  }),1);
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{document.documentElement.style.fontSize='100%';});
  await capture(session,'ask-phone');
  await page.setViewportSize({width:320,height:720});
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});

}
export {row as budgetRow,save as saveBudget};
export async function withBudgetApp(ctx,adverse,exercise){
  // Vite's SSR server otherwise selects development and StrictMode replays focus effects.
  process.env.NODE_ENV='production';
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={errors:[],writes:[],views:[],reports:[]};
  let store;
  try{
    store=await database(vite,ctx,adverse,log);
    await withWebApp(ctx,async page=>{
      const session={page,ctx,store,log};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await routeBudget(session);
        await exercise(session);
        ctx.check('no uncaught or service errors',log.errors,[]);
      }catch(error){await capture(session,'failed');throw error;}
    });
  }catch(error){writeFileSync(join(ctx.output,'failed.log'),String(error.stack));throw error;}
  finally{
    store?.close();
    await vite.close();
    writeFileSync(join(ctx.output,'budget-observations.json'),JSON.stringify(log,null,2));
  }
}
function run(ctx,adverse){
  return withBudgetApp(ctx,adverse,async session=>{
    await capture(session,'envelope');
    if(!adverse){
      await restoreLinkedBalance(session);
      await moveMoney(session);
    }
    await policies(session,adverse);
    if(adverse)await revise(session);
    else await save(session.page,'Save rollover policy');
    await tracking(session,adverse);
    if(!adverse)await inspect(session);
  });
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
