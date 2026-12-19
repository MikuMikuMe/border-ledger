import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={ledgerId:'personal',userId:'owner'};
const day='2026-03-09';
const merchant='Cinema pass';
const planRoot='/api/recurring-plans';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const write=(ctx,name,value)=>writeFileSync(join(ctx.output,name),value);

async function seed(run,adverse){
  await run("INSERT INTO accounts(id,name,institution,currency,kind,status) VALUES('acct','Everyday','Example','CAD','chequing','connected')");
  await run("INSERT INTO account_currencies(account_id,currency) VALUES('acct','CNY')");
  await run("INSERT INTO plaid_items(item_id,access_token_ciphertext,access_token_iv) VALUES('source','fixture','fixture')");
  await run("INSERT INTO recurring_sync_state(item_id,history_complete,last_success_at,lifecycle) VALUES('source',?,?,'active')",adverse?0:1,new Date().toISOString());
  async function stream(id,name,currency,average,next){
    await run(`INSERT INTO recurring_streams(id,item_id,stream_id,account_id,merchant_name,currency,source_status,source_frequency,
      frequency,is_outflow,first_date,last_date,predicted_next_date,average_amount_minor,last_amount_minor,predicted_amount_minor)
      VALUES(?,'source',?,'acct',?,?,'MATURE','MONTHLY','MONTHLY',1,'2026-02-08','2026-03-08',?,?,?,?)`,
    id,id,name,currency,next,average,id==='cinema'?-1500:average,average);
  }
  async function charge(id,streamId,name,date,amount,currency){
    await run(`INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
      VALUES(?,'acct',?,?,?,?,'Entertainment','expense','confirmed','statement',?)`,id,date,name,amount,currency,id);
    await run(`INSERT INTO recurring_stream_transactions(recurring_stream_id,item_id,provider_transaction_id,transaction_id,account_id,date,amount_minor,currency,kind,is_outflow)
      VALUES(?,'source',?,?,'acct',?,?,?,'expense',1)`,streamId,id,id,date,amount,currency);
  }
  await stream('cinema',merchant,'CAD',-1350,'2026-04-07');
  await charge('feb','cinema',merchant,'2026-02-08',-1200,adverse?'CNY':'CAD');
  await charge('mar','cinema',merchant,'2026-03-08',-1500,'CAD');
  await stream('ignored','Archived bill','CAD',-9999,null);
  await charge('ignored-mar','ignored','Archived bill','2026-03-02',-9999,'CAD');
  await run("INSERT INTO recurring_classifications(recurring_stream_id,classification) VALUES('ignored','excluded')");
  if(adverse){
    for(const currency of ['CAD','CNY']){
      const name='Unknown '+currency;
      await stream(currency,name,currency,null,null);
      await charge('other-'+currency,currency,name,'2026-02-10',-800,currency);
    }
  }
}

async function removeRate(vite,db,ctx,log){
  const {computeFxSnapshotDigest,readLedgerReport}=await vite.ssrLoadModule('/worker/ledger-reports.ts');
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const covered=createSqliteD1Fixture();
  const date='2026-02-08',rates='{"CNY":"10","CAD":"1.9"}';
  const digest=await computeFxSnapshotDigest(date,rates);
  const read=async db=>{
    const result=await readLedgerReport(db,owner,{from:date,to:date,reportingCurrency:'CAD'},{fetcher:async()=>{throw Error('offline');}});
    const row=result.rows.find(item=>item.id==='feb');
    log.rates.push(row);
    return row;
  };
  // Published rates are immutable. Compare identical ledgers with and without the dated rate.
  try{
    await seed((sql,...args)=>covered.db.prepare(sql).bind(...args).run(),true);
    await covered.db.prepare("INSERT INTO fx_rate_snapshots VALUES(?,?,'frankfurter',?,?,?)").bind(date,date,rates,digest,ctx.fixture.clock).run();
    ctx.check('dated conversion with the rate',(await read(covered.db)).convertedMinorUnits,228);
  }finally{covered.close();}
  const unavailable=await read(db);
  ctx.check('removed rate leaves unconverted original',[unavailable.convertedMinorUnits,unavailable.reason],[null,'snapshot_unavailable']);
}

async function database(vite,ctx,adverse,log){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const store=await vite.ssrLoadModule('/worker/recurring-store.ts');
  const {handlePlanApi}=await vite.ssrLoadModule('/worker/recurring-plans-http.ts');
  const {createPlan,listPlans}=await vite.ssrLoadModule('/worker/recurring-plans.ts');
  const {readPlanOccurrences}=await vite.ssrLoadModule('/worker/recurring-plan-projection.ts');
  const {db,close}=createSqliteD1Fixture();
  const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
  const plans=()=>listPlans(db,owner);
  const summary=query=>store.readRecurringSummary(db,owner,{today:day,startDate:'2026-03-01',endDate:day,...query});
  const occurrences=()=>readPlanOccurrences(db,owner,{from:'2026-02-07',to:'2026-04-08',today:day,now:new Date(ctx.fixture.clock)});
  try{
    await seed(run,adverse);
    if(adverse)await removeRate(vite,db,ctx,log);
    await createPlan(db,owner,'cinema-plan',{accountId:'acct',merchant,currency:'CAD',amountMinor:1500,frequency:'monthly',direction:'expense',startDate:'2026-03-08',endDate:null});
    return {db,close,store,plans,summary,run,occurrences,planApi:request=>handlePlanApi(request,db,owner,planRoot)};
  }catch(error){close();throw error;}
}

async function replyDetail({api,log,request,path,params,reply}){
  const id=decodeURIComponent(path.split('/')[3]);
  if(path.endsWith('/classification')){
    const {classification}=request.postDataJSON();
    const changed=await api.store.setRecurringClassification(api.db,owner,id,classification);
    log.writes.push({id,classification,changed});
    return reply({id,classification},changed?200:409);
  }
  const detail=await api.store.readRecurringDetail(api.db,owner,id,params);
  log.details.push(detail);
  return reply(detail);
}

async function routeServices({page,ctx,api,log}){
  const data=projection(ctx.fixture);
  data.accounts=[{id:'acct',name:'Everyday',institution:'Example',currency:'CAD',kind:'chequing'}];
  data.transactions=[];
  const fallback=responses(ctx.fixture,data);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname,params=Object.fromEntries(url.searchParams);
    const reply=(json,status=200)=>route.fulfill({json,status,headers});
    try{
      if(path==='/api/account/language')return reply({language:log.language,revision:log.revision});
      if(path===planRoot+'/occurrences'){
        const occurrences=await api.occurrences();
        log.occurrences.push(occurrences);
        return reply({occurrences});
      }
      if(path.startsWith(planRoot)){
        const result=await api.planApi(new Request(url,{method:request.method(),headers:{'content-type':'application/json'},body:request.postData()}));
        if(request.method()!=='GET')log.writes.push({path,status:result.status});
        return reply(await result.json(),result.status);
      }
      if(path==='/api/recurring')return reply(await api.store.readRecurringPage(api.db,owner,{...params,limit:1}));
      if(path==='/api/recurring/summary'){
        const summary=await api.summary({...params,startDate:params.start,endDate:params.end});
        log.costs.push({actual:summary.actualCostByCurrency.CAD,missing:summary.missingMonthlyEstimateCurrencies});
        return reply(summary);
      }
      if(path.startsWith('/api/recurring/'))return await replyDetail({api,log,request,path,params,reply});
      return reply(fallback(url,log)??{});
    }catch(error){log.errors.push(String(error.stack));return reply({},500);}
  });
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  await page.goto(ctx.origin+'/app?view=recurring');
  await page.locator('.recurring-next').waitFor();
  await page.locator('.recurring-plan-row').waitFor();
}

async function capture({page,ctx},name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled',fullPage:true});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

async function dimensions(session){
  const {page,ctx}=session;
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:640});
  const panel=page.locator('.pulse-recurring');
  const fits=()=>panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1);
  await capture(session,'dark-phone');
  ctx.check('320 CSS pixel page has no horizontal overflow',await fits(),true);
  const large=await page.addStyleTag({content:'html {font-size:200% !important}'});
  await capture(session,'large-text');
  ctx.check('200 percent text remains in one scroll column',await fits(),true);
  await large.evaluate(node=>node.remove());
  await page.setViewportSize({width:1440,height:1080});
}
async function languageAccess(session,language){
  const {page,ctx}=session;
  const panel=page.locator('.pulse-recurring');
  const fits=()=>panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1);
  const large=await page.addStyleTag({content:'html {font-size:200% !important}'});
  await capture(session,'large-'+language);
  ctx.check('large text fits '+language,await fits(),true);
  await large.evaluate(node=>node.remove());
  await page.emulateMedia({colorScheme:'light',forcedColors:'active',reducedMotion:'reduce'});
  await page.setViewportSize({width:640,height:320});
  await capture(session,'contrast-'+language);
  const media=await page.locator('.recurring-stream-row').first().evaluate(node=>({
    highContrast:matchMedia('(forced-colors: active)').matches,
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
    transition:getComputedStyle(node).transitionProperty,
    duration:getComputedStyle(node).transitionDuration,
  }));
  session.log.sizes[language].landscape=media;
  ctx.check('landscape high contrast reduced motion '+language,
    [await fits(),media.highContrast,media.reducedMotion,media.transition],[true,true,true,'none']);
  await page.emulateMedia({colorScheme:'light',forcedColors:'none',reducedMotion:'reduce'});
  await page.setViewportSize({width:1440,height:1080});
  await capture(session,'desktop-'+language);
  ctx.check('desktop fits '+language,await fits(),true);
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
}

async function languageProof(session){
  const {page,ctx,log,api}=session;
  await api.run("UPDATE recurring_streams SET merchant_name=? WHERE id='cinema'",'Silver screen · 电影俱乐部 <script>test</script>');
  await page.setViewportSize({width:320,height:640});
  for(const language of ['zh-Hans','zh-Hant','fr','es','ja','en']){
    log.language=language;
    log.revision++;
    await page.reload();
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('.recurring-next').click();
    await page.locator('.recurring-comparison').waitFor();
    const region=page.locator('.pulse-recurring');
    const sizes=await region.evaluate(node=>({
      overflow:node.scrollWidth-node.clientWidth,
      small:[...node.querySelectorAll('button,summary,select')].filter(item=>item.offsetWidth>0&&
        (item.offsetWidth<48||item.offsetHeight<48)).map(item=>item.textContent.slice(0,40)),
    }));
    log.sizes[language]=sizes;
    ctx.check('320px fit and target size '+language,[sizes.overflow<=1,sizes.small],[true,[]]);
    ctx.check('merchant stays plain text '+language,await region.locator('script').count(),0);
    await capture(session,'locale-'+language);
    if(language==='zh-Hans'||language==='en')await languageAccess(session,language);
  }
}
async function positive(session){
  const {page,ctx,api,log}=session;
  const comparison=page.locator('.recurring-comparison');
  const trigger=page.locator('.recurring-changes button');
  await trigger.press('Enter');
  await comparison.waitFor();
  const text=await comparison.innerText();
  for(const expected of ['+3.00 CAD','-12.00 CAD','-15.00 CAD','Feb 8, 2026','Mar 8, 2026','Tax details']){
    ctx.check('comparison evidence '+expected.replace(/[^a-zA-Z0-9]/g,' '),text.includes(expected),true);
  }
  await capture(session,'charges');
  await dimensions(session);
  await page.locator('.recurring-details-panel').press('Escape');
  ctx.check('Escape restores comparison focus',await trigger.evaluate(node=>node===document.activeElement),true);
  await page.locator('.recurring-occurrences summary').click();
  const matched=page.locator('.recurring-occurrences p').filter({hasText:'Matched'});
  ctx.check('one posted cost replaces forecast',await matched.count(),1);
  ctx.check('one posted linked transaction',log.occurrences[0].filter(item=>item.status==='matched').map(item=>item.candidateIds),[['mar']]);
  ctx.check('confirmed cost counted once',log.costs[0].actual,1500);
  ctx.check('outstanding date skips posted charge',await page.locator('.recurring-plan-date time').getAttribute('datetime'),'2026-04-08');
  await capture(session,'matched');
  await button(page,'Edit').click();
  await page.getByLabel('Amount',{exact:true}).fill('17.50');
  await capture(session,'edit');
  await page.setViewportSize({width:320,height:640});
  await capture(session,'edit-compact');
  ctx.check('compact editor fits the viewport',await page.locator('.recurring-plan-form').evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
  await page.setViewportSize({width:1440,height:1080});
  ctx.check('editing alone has no write',log.writes.length,0);
  await button(page,'Save plan').click();
  await page.locator('.recurring-plan-amount').filter({hasText:'17.50 CAD'}).waitFor();
  ctx.check('explicit save changes only the plan',[(await api.plans())[0].amountMinor,(await api.summary()).actualCostByCurrency.CAD],[1750,1500]);
  ctx.check('one successful plan write',log.writes.map(entry=>entry.status),[200]);
  await button(page,'Load more streams').click();
  await page.locator('.recurring-stream-row').filter({hasText:'Archived bill'}).waitFor();
  ctx.check('paging retains the first stream',await page.locator('.recurring-stream-row').count(),2);
  await page.locator('.recurring-next').click();
  await page.getByLabel('Classification for Cinema pass').selectOption('subscription');
  await page.getByLabel('Classification for Cinema pass').and(page.locator(':enabled')).waitFor();
  ctx.check('explicit inclusion persisted',(await api.store.readRecurringDetail(api.db,owner,'cinema')).classification,'subscription');
  await button(page,'Close recurring details').click();
  await page.getByLabel('Recurring classification').selectOption('excluded');
  await page.locator('.recurring-stream-row').filter({hasText:'Archived bill'}).waitFor();
  ctx.check('exclusion filter scope',await page.locator('.recurring-stream-row').count(),1);
  await capture(session,'excluded');
  await languageProof(session);
}
async function negative(session){
  const {page,ctx,api,log}=session;
  const totals=await page.locator('.recurring-summary-cells').innerText();
  ctx.check('CAD monthly and yearly are partial',totals.split('partial estimate').length-1,2);
  ctx.check('CNY estimate unavailable',totals.includes('CNY · estimate unavailable'),true);
  await page.locator('.recurring-next').click();
  const comparison=page.locator('.recurring-comparison');
  await comparison.waitFor();
  const text=await comparison.innerText();
  ctx.check('no cross currency subtraction',await comparison.locator('strong').count(),0);
  ctx.check('both originals with missing rate',['-12.00 CNY','-15.00 CAD','No exchange rate'].every(token=>text.includes(token)),true);
  await capture(session,'missing-rate');
  await dimensions(session);
  await button(page,'Close recurring details').click();
  await button(page,'Edit').click();
  const input=page.getByLabel('Amount',{exact:true});
  await input.fill('999.00');
  await api.run("UPDATE recurring_streams SET last_amount_minor=-1600,source_updated_at='2026-03-09T17:00:00Z' WHERE id='cinema'");
  await button(page,'Refresh recurring feed').click();
  await page.locator('.recurring-next').filter({hasText:'16.00'}).waitFor();
  ctx.check('draft survives source update',await input.inputValue(),'999.00');
  await input.press('Escape');
  ctx.check('cancel restores the Edit trigger',await button(page,'Edit').evaluate(node=>node===document.activeElement),true);
  await button(page,'Edit').click();
  await input.fill('0');
  await button(page,'Save plan').click();
  await page.locator('[aria-labelledby="plans-title"] [role="alert"]').waitFor();
  ctx.check('invalid plan keeps the draft',await input.inputValue(),'0');
  await button(page,'Cancel').click();
  await page.locator('.recurring-plan-form').waitFor({state:'detached'});
  ctx.check('cancel retains the previous plan',[(await api.plans())[0].amountMinor,log.writes.length],[1500,0]);
  const archived=await api.store.readRecurringDetail(api.db,owner,'ignored');
  ctx.check('explicit exclusions retain posted history',[archived.classification,archived.history.length],['excluded',1]);
  await page.locator('.recurring-next').click();
  await page.locator('.recurring-history-row').first().waitFor();
  ctx.check('provider update leaves two original charges',await page.locator('.recurring-history-row').count(),2);
  await capture(session,'cancelled');
}

async function run(ctx,adverse){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={sizes:{},language:'en',revision:ctx.fixture.revision,rates:[],costs:[],occurrences:[],details:[],errors:[],writes:[]};
  let api;
  try{
    api=await database(vite,ctx,adverse,log);
    await withWebApp(ctx,async page=>{
      const session={ctx,page,api,log};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await routeServices(session);
        await capture(session,'overview');
        await (adverse?negative:positive)(session);
        ctx.check('no service or browser errors',log.errors,[]);
      }catch(error){await capture(session,'failed');throw error;}
    });
  }catch(error){write(ctx,'failed.log',String(error.stack));throw error;}
  finally{
    api?.close();
    await vite.close();
    write(ctx,'recurring-observations.json',JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
