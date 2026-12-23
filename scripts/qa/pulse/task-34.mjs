import {createServer} from 'vite';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={userId:'owner',ledgerId:'personal'},month='2026-03',category='Entertainment';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const focusRow=page=>page.locator('.budget-ledger-row').filter({hasText:category});
const panel=page=>focusRow(page).locator('.budget-guide');

async function seed(db,write,adverse){
  const run=(sql,...values)=>db.prepare(sql).bind(...values).run();
  await run("INSERT INTO accounts(id,name,institution,currency,kind,status,ledger_id) VALUES('acct','Everyday','Bank','CAD','chequing','connected','personal')");
  await run("INSERT INTO account_currencies(account_id,currency,ledger_id) VALUES('acct','CNY','personal')");
  const add=(id,date,amount,status='confirmed',name=category,currency='CAD')=>run(`INSERT INTO transactions
    (id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id)
    VALUES(?,'acct',?,?,?,?,?,?,?,'manual',?,'personal')`,id,date,id,amount,currency,name,amount>0?'refund':'expense',status,id);
  await add('Stage','2026-03-09',-31000);
  await add('Refund','2026-03-09',1000);
  await add('Theatre','2026-03-08',-5000);
  await add('Pending','2026-03-08',-3200,'provisional');
  await add('Winter','2026-02-07',-5000);
  if(adverse){
    await add('Foreign','2026-03-07',-8800,'confirmed','Books','CNY');
    await add('Open','2026-03-07',-3300,'confirmed','Dining');
  }else{
    await add('Festival','2026-01-21',-20000);
    await add('Play','2025-12-15',-7000);
  }
  await write('settings',{currency:'CAD',startMonth:'2026-02'});
  await write('cash',{id:'funding',accountId:'acct',name:'Everyday',currency:'CAD',amountMinor:8000});
  await write('allocations',{month,category,assignedMinor:50000});
  const plans=[{category,direction:'expense',plannedMinor:50000},{category:'Salary',direction:'income',plannedMinor:123456789}];
  for(const plan of plans){
    const state=await db.prepare("SELECT revision FROM budget_planning_state WHERE ledger_id='personal'").first();
    await write('tracking-plans',{month,...plan,operationId:plan.direction,expectedRevision:state.revision});
  }
  return add;
}

function calendar(assess,transactions,state){
  const common={accountId:'acct',currency:'CAD',frequency:'monthly',endDate:null,enabled:true,revision:1};
  const plans=[{...common,id:'bill',merchant:'Cinema pass',direction:'expense',amountMinor:6000,startDate:'2026-03-14'},
    {...common,id:'pay',merchant:'Salary',direction:'income',amountMinor:90000,startDate:'2026-03-20'}];
  const occurrences=assess({plans,transactions,freshness:{},from:month+'-01',to:month+'-31',today:'2026-03-09'});
  if(state.ambiguous)occurrences[0].date='2026-03-14?';
  return {plans,occurrences};
}

async function store(vite,db,ctx,state){
  const load=path=>vite.ssrLoadModule('/'+path+'.ts');
  const {handleBudgetApi}=await load('worker/budget-http');
  const {readBudgetView}=await load('worker/budget-view');
  const {readTrackingView,readRolloverPreview}=await load('worker/budget-planning-view');
  const {readLedgerReport}=await load('worker/ledger-reports');
  const {assessOccurrences}=await load('src/domain/recurring-plan-matching');
  const deps={now:()=>new Date(ctx.fixture.clock),fetcher:async()=>new Response(null,{status:503})};
  async function request(url,body){
    const response=await handleBudgetApi(new Request(url,body?{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),db,owner,'/api/budget');
    if(!response.ok)throw Error(await response.text());
    return response.json();
  }
  const write=(path,body)=>request(ctx.origin+'/api/budget/'+path,body);
  const add=await seed(db,write,state.adverse);
  return {write,add,data:routes({db,state,request,readBudgetView,readTrackingView,readRolloverPreview,readLedgerReport,assessOccurrences,deps})};
}
function routes({db,state,request,readBudgetView,readTrackingView,readRolloverPreview,readLedgerReport,assessOccurrences,deps}){
  return async function data(url,body){
    const {pathname:path,searchParams}=url,params=Object.fromEntries(searchParams);
    if(path==='/api/budget/view'){
      const read=params.mode==='tracking'?readTrackingView:readBudgetView;
      return {...await read(db,owner,params.month,deps),mode:params.mode};
    }
    if(path==='/api/budget/rollover-preview')return readRolloverPreview(db,owner,params,deps);
    if(path.startsWith('/api/budget'))return request(url,body);
    if(path==='/api/reports/summary'&&params.evidence){
      const result=await readLedgerReport(db,owner,{...params,includeProvisional:params.includeProvisional==='true'},deps);
      state.reports.push({scope:result.scope,rows:result.rows.map(row=>row.id)});
      return result;
    }
    if(path.startsWith('/api/recurring-plans')){
      const {results}=await db.prepare("SELECT id,account_id AS accountId,date,merchant,amount_minor AS amountMinor,currency,kind,status FROM effective_transactions WHERE ledger_id='personal'").all();
      return calendar(assessOccurrences,results,state);
    }
    if(path==='/api/account/language')return {language:state.locale,revision:state.languageRevision};
  };
}

async function open(session){
  const {page,ctx,state}=session;
  await page.goto(ctx.origin+'/app?view=budget');
  await page.locator('html[lang="'+state.locale+'"]').waitFor();
  await focusRow(page).locator('summary').first().press('Enter');
}
async function checkNumbers({page}){
  const trigger=focusRow(page).locator('button[aria-expanded]').first();
  await trigger.press('Enter');
  await panel(page).waitFor();
}
async function capture({page,ctx},label){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,label+'.png'),animations:'disabled',fullPage:true});
  writeFileSync(join(ctx.output,label+'.txt'),await page.locator('body').ariaSnapshot());
}

async function reserve(session,mode){
  const {page,ctx}=session;
  await checkNumbers(session);
  const history=panel(page).locator('.budget-history summary');
  await history.press('Enter');
  const facts=panel(page).locator('.budget-guide-facts summary');
  await facts.press('Enter');
  const summary=await panel(page).innerText();
  ctx.check(mode+' distinct plan and funding',summary.includes(mode==='Envelope'?'100.00 CAD':'Tracking shows a forecast'),true);
  ctx.check(mode+' dated income refund and pending',[/Salary.*900.00 CAD/,/Refunds deducted.*10.00 CAD/,/Pending payments excluded.*1/].every(re=>re.test(summary)),true);
  ctx.check(mode+' full months with supporting payment',/2025-12.*70.00 CAD/.test(summary)&&summary.includes('Festival'),true);
  await capture(session,mode+'-history');
  await history.press('Enter');
  await facts.press('Enter');
  const reserveButton=panel(page).getByRole('button',{name:/Reserve.*Cinema pass/});
  await reserveButton.focus();
  ctx.check(mode+' visible keyboard focus',await reserveButton.evaluate(node=>getComputedStyle(node).outlineStyle!=='none'),true);
  await reserveButton.press('Enter');
  // The scenario starts from what the row shows as left: the fund (100) or the monthly plan (150), less the 60 bill.
  const after=mode==='Envelope'?'40.00 CAD':'90.00 CAD';
  await panel(page).getByText('Balance in this scenario · '+after).waitFor();
  ctx.check(mode+' recent 50 included in spent 350 leaves 150',await focusRow(page).innerText().then(text=>[/50.00 CAD from .* is included/,/350.00/,/150.00/,/500.00/].every(re=>re.test(text))),true);
  ctx.check(mode+' scenario shows 90 from 150',await panel(page).getByRole('status').innerText().then(t=>t.includes(after)),true);
  await capture(session,mode+'-reserve');
  await button(page,'Discard scenario').press('Enter');
  await panel(page).locator('.budget-scenario').waitFor({state:'hidden'});
  await panel(page).getByRole('button',{name:/Leave out/}).waitFor();
  ctx.check(mode+' discard returns focus to the chosen scenario',await reserveButton.evaluate(node=>node===document.activeElement),true);
  ctx.check(mode+' discard restores actual plan',await focusRow(page).locator('.budget-amount').innerText().then(t=>t.includes('150.00')),true);
}
async function trackingValues(page){
  return page.locator('.budget-totals-table tbody td').evaluateAll(cells=>cells.map(cell=>{
    const walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
    const range=new Range();
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(!/[0-9]/.test(node.textContent))continue;
      range.selectNodeContents(node);
      return range.getClientRects().length;
    }
    return 0;
  }));
}
async function rotateScenario(session){
  const {page,ctx,state}=session;
  await page.emulateMedia({colorScheme:'light',forcedColors:'none',reducedMotion:'reduce'});
  await page.evaluate(()=>{document.documentElement.style.fontSize='100%';});
  await page.setViewportSize({width:360,height:640});
  await capture(session,'light-'+state.locale);
  const controls=panel(page).locator('button,summary');
  ctx.check('scenario touch sizes '+state.locale,await controls.evaluateAll(nodes=>nodes.length>=4&&nodes.every(node=>node.getBoundingClientRect().height>=48)),true);
  await page.setViewportSize({width:640,height:360});
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await capture(session,'high-contrast-'+state.locale);
  const buttons=panel(page).locator('button[aria-pressed=true]');
  ctx.check('high contrast button boundary '+state.locale,await buttons.evaluate(node=>getComputedStyle(node).borderTopStyle!=='none'),true);
  ctx.check('selection survives rotation '+state.locale,[await buttons.count(),await panel(page).getByRole('status').count()],[1,1]);
  ctx.check('high contrast reflow '+state.locale,await page.evaluate(()=>matchMedia('(forced-colors: active)').matches&&document.documentElement.scrollWidth<=innerWidth),true);
  await page.emulateMedia({colorScheme:'dark',forcedColors:'none',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:720});
}
async function languages(session){
  const {ctx,page,state}=session;
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:720});
  for(const locale of ['zh-Hans','zh-Hant','ja','fr','es','en']){
    state.locale=locale;state.languageRevision++;
    await open(session);
    await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
    await checkNumbers(session);
    await panel(page).getByRole('button').first().press('Enter');
    await panel(page).locator('.budget-scenario').waitFor();
    ctx.check('large text reflow '+locale,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await capture(session,'dark-'+locale);
    const bill=await page.locator('.budget-expected strong').innerText();
    ctx.check('one currency label '+locale,/^60[.,]00 CAD$/.test(bill),true);
    const totals=page.locator('.budget-tracking-summary');
    ctx.check('Tracking header semantics '+locale,await totals.getByRole('columnheader').count(),3);
    ctx.check('long income kept in full '+locale,(await totals.locator('td').first().innerText()).replace(/\D/g,''),'123456789');
    ctx.check('whole Tracking values '+locale,await trackingValues(page),[1,1,1,1,1,1]);
    if(locale==='en'||locale==='zh-Hans')await rotateScenario(session);
  }
  await page.setViewportSize({width:1440,height:1080});
}
async function happyPath(session){
  const {ctx,page,state,store}=session;
  await reserve(session,'Envelope');
  await panel(page).getByRole('button',{name:/Leave out/}).press('Enter');
  await panel(page).getByText('Balance in this scenario · 410.00 CAD').waitFor();
  ctx.check('one fewer purchase scenario leaves actual unchanged',(await focusRow(page).locator('.budget-amount').innerText()).includes('150.00'),true);
  await capture(session,'omit');
  ctx.check('no automatic budget writes',state.writes,[]);
  await button(page,'Tracking').click();
  await button(page,'Copy previous month').waitFor();
  await focusRow(page).locator('summary').first().press('Enter');
  await reserve(session,'Tracking');
  ctx.check('no save acknowledgement in a newly opened plan',await focusRow(page).getByText('Saved',{exact:true}).count(),0);
  await languages(session);
  await store.add('Cinema pass','2026-03-09',-6000);
  await open(session);await checkNumbers(session);
  ctx.check('matched bill removed from choices',await panel(page).getByRole('button',{name:/Reserve/}).count(),0);
  ctx.check('posted bill leaves 90 once',(await focusRow(page).locator('.budget-amount').innerText()).includes('90.00'),true);
  await capture(session,'posted');
  await store.add('Extra','2026-03-09',1000);
  await open(session);await checkNumbers(session);
  ctx.check('additional 350 plus earlier 50 leaves 100',(await focusRow(page).locator('.budget-amount').innerText()).includes('100.00'),true);
  ctx.check('additional purchase has its own dates',/50.00 CAD from .* is included/.test(await panel(page).innerText())&&(await focusRow(page).innerText()).includes('400.00'),true);
  await capture(session,'additional');
  ctx.check('only user mode switch was saved',state.writes,['/api/budget/mode']);
}
async function adversePath(session){
  const {ctx,page,state,store}=session;
  await checkNumbers(session);
  ctx.check('short history clearly marked',(await panel(page).innerText()).includes('three complete months'),true);
  for(const [name,copy] of [['Books','Check the missing rates'],['Dining','Set a monthly amount']]){
    const row=page.locator('.budget-ledger-row').filter({hasText:name});
    await row.locator('summary').first().press('Enter');
    ctx.check(name+' abstains with recovery',(await row.innerText()).includes(copy)&&await button(row,'Check the numbers').count()===0,true);
  }
  const books=page.locator('.budget-ledger-row').filter({hasText:'Books'});
  await books.getByText('View counted transactions').press('Enter');
  const original=await books.locator('.budget-balance').getByText(/Original/).innerText();
  ctx.check('original currency and a single missing rate',[/88[.,]00/.test(original),original.match(/unavailable/gi)?.length,original.endsWith('Rate unavailable')],[true,1,true]);
  await capture(session,'limited');
  await store.write('allocations',{month,category,assignedMinor:43000});
  await panel(page).getByRole('button',{name:/Reserve/}).press('Enter');
  await focusRow(page).getByRole('alert').waitFor();
  ctx.check('stale proposal withdrawn',await panel(page).count(),0);
  await capture(session,'stale');
  state.ambiguous=true;
  await open(session);
  await button(focusRow(page),'Check the numbers').press('Enter');
  await focusRow(page).getByRole('alert').waitFor();
  ctx.check('ambiguous date cannot reserve',await panel(page).count(),0);
  await focusRow(page).getByText('Target and rollover').press('Enter');
  await button(page,'Preview rollover').click();
  await button(page,'Save rollover policy').waitFor();
  await capture(session,'reject');
  await button(focusRow(page),'Cancel').press('Enter');
  ctx.check('normal preview discarded without mutation',[await button(page,'Save rollover policy').count(),state.writes],[0,[]]);
}

async function run(ctx,adverse){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const state={adverse,locale:'en',languageRevision:7,operations:[],writes:[],reports:[],errors:[]};
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const fixture=createSqliteD1Fixture();
  try{
    const ledger=await store(vite,fixture.db,ctx,state);
    await withWebApp(ctx,page=>journey({page,ctx,state,store:ledger}),{singleProcess:false});
  }catch(error){state.errors.push(String(error.stack));throw error;}
  finally{
    writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(state,null,2));
    fixture.close();
    await vite.close();
  }
}
async function journey(session){
  const {ctx,page,state,store:ledger}=session;
  const projectionData=projection(ctx.fixture);
  projectionData.accounts=[{id:'acct',name:'Everyday',currency:'CAD',kind:'chequing',institution:'Bank'}];
  projectionData.transactions=[];
  const fallback=responses(ctx.fixture,projectionData);

  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route(ctx.origin+'/api/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
    if(req.method()!=='GET'){
      if(url.pathname==='/api/analysis/pulse')state.operations.push(req.postDataJSON());
      else state.writes.push(url.pathname);
    }
    try{
      const json=await ledger.data(url,req.postDataJSON())??fallback(url,state)??{};
      return route.fulfill({json,headers});
    }catch(error){state.errors.push(String(error.stack));return route.fulfill({json:{},headers,status:500});}
  });
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  try{
    await open(session);
    await (state.adverse?adversePath:happyPath)(session);
    for(const operation of state.operations)ctx.check('only read Pulse preferences',operation,{version:1,operation:'read'});
    ctx.check('no hidden service errors',state.errors,[]);
  }catch(error){
    if(!page.isClosed())await capture(session,'failed');
    throw error;
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
