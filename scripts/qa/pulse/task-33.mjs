import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={userId:'owner',ledgerId:'personal'};
const period={from:'2026-10-01',to:'2026-10-31',reportingCurrency:'CAD'};
const group='Group names · Metro Inc → Metro';
const category='Correct category · Sephora → Skin Care';
const duplicate='Possible duplicate · Bookshop';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const write=(ctx,name,data)=>writeFileSync(join(ctx.output,name),data);
const click=(page,name)=>button(page,name).click();

async function capture({ctx,page},name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled',fullPage:true});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

async function configure({db,vite,ctx,page,log}){
  const {seedHousekeeping}=await vite.ssrLoadModule('/tests/fixtures/housekeeping.ts');
  const {pulseOperation}=await vite.ssrLoadModule('/worker/pulse-operations.ts');
  const {readWebReview}=await vite.ssrLoadModule('/worker/web-review.ts');
  await seedHousekeeping(db);
  await db.prepare("INSERT INTO user_identities(issuer,subject,user_id) VALUES('qa','review','owner')").run();
  const config={db,context:owner,sessionKey:'synthetic-session',web:{issuer:'qa',subject:'review'}};
  const fallback=responses(ctx.fixture,projection(ctx.fixture));
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':owner.userId,'X-Ledger-Id':owner.ledgerId};
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const reply=(json,status=200)=>route.fulfill({status,json,headers});
    try{
      if(url.pathname==='/api/review/alerts')return reply(await readWebReview(db,owner,url.searchParams));
      if(url.pathname==='/api/account/language')return reply({language:log.language,revision:log.revision});
      if(url.pathname!=='/api/analysis/pulse')return reply(fallback(url,log)??{});
      const body=request.postDataJSON();
      if(body.operation!=='housekeeping')throw Error('Unexpected operation');
      const incoming=new Request(url,{method:'POST',headers:{'Cf-Access-Jwt-Assertion':'synthetic-'+log.session}});
      const result=await pulseOperation(incoming,config,body);
      log.calls.push({action:body.action,choice:body.choice,status:result.status});
      return reply(await result.json(),result.status);
    }catch(error){
      log.errors.push(String(error.stack));
      return reply({},500);
    }
  });
  await page.goto(ctx.origin+'/app?view=imports');
  await button(page,'Find suggestions').waitFor();
}

async function analyze({db,vite,log},name){
  const {readAiLedgerSummary}=await vite.ssrLoadModule('/worker/ai-summary.ts');
  const {readLedgerReport}=await vite.ssrLoadModule('/worker/ledger-reports.ts');
  const {askAnswer,askFacts}=await vite.ssrLoadModule('/shared/pulse-ask.ts');
  const {chartSeries}=await vite.ssrLoadModule('/shared/spending-series.ts');
  const summary=await readAiLedgerSummary(db,owner,{...period,currency:'CAD',detail:true,includeMerchants:true});
  const report=await readLedgerReport(db,owner,{...period,category:'Groceries'});
  const facts=await askFacts(owner,{selection:report.scope,periodKey:'month'},async selection=>{
    const evidence=await readLedgerReport(db,owner,{from:selection.from,to:selection.to,reportingCurrency:'CAD',category:'Groceries'});
    return chartSeries(evidence,selection);
  });
  const answer=askAnswer(facts,'How much did I spend on groceries?');
  const rows=(await db.prepare('SELECT id,merchant,amount_minor FROM transactions ORDER BY id').all()).results;
  const snapshot={rows,summary,answer,category:report};
  log[name]=snapshot;
  return snapshot;
}

async function suggestions(page){
  await click(page,'Find suggestions');
  await page.locator('dialog .pulse-row').first().waitFor();
}

async function preview(page,name){
  await suggestions(page);
  await click(page,name);
  await click(page,'Preview change');
  await button(page,'Confirm decision').waitFor();
}

async function confirm(page){
  await click(page,'Confirm decision');
  await page.locator('dialog').waitFor({state:'detached'});
}

async function undoPreview(page){
  await click(page,'Decision history');
  await page.locator('dialog .pulse-row').filter({hasText:'Metro Inc'}).click();
  await click(page,'Preview undo');
  await button(page,'Confirm decision').waitFor();
}

async function happyPath(run){
  const {page,ctx,log}=run;
  await suggestions(page);
  ctx.check('three separate decisions without selection',[
    await page.locator('dialog .pulse-row').allTextContents(),
    await page.locator('dialog :checked').count(),await button(page,'Confirm decision').count(),
  ],[[group,category,duplicate],0,0]);
  await capture(run,'suggestions');
  await click(page,group);
  await page.locator('dialog input[type=checkbox]').uncheck();
  ctx.check('no empty selection or implicit rule',[await button(page,'Preview change').isDisabled(),await button(page,'Save for future matches too').count()],[true,0]);
  await page.getByLabel('Use name · Metro Inc',{exact:true}).check();
  await click(page,'Preview change');
  await button(page,'Confirm decision').waitFor();
  await capture(run,'edited');
  await page.keyboard.press('Escape');
  ctx.check('escape restores focus without saving',[await button(page,'Find suggestions').evaluate(node=>node===document.activeElement),log.calls.filter(c=>c.action==='apply').length],[true,0]);
  await preview(page,group);
  await capture(run,'group');
  ctx.check('explicit one time scope and unchanged spending',await page.locator('.review-impact').innerText().then(text=>text.includes('Only these payments')&&text.includes('Spending unchanged.')),true);
  await confirm(page);
  const {answer,summary,rows,category:report}=await analyze(run,'grouped');
  ctx.check('Ask and category report reconcile to two Metro purchases',[
    answer.currency,answer.total,answer.rows.map(row=>row.merchant),report.rows.map(row=>row.id).sort(),
    summary.merchants[0].topSpending.find(row=>row.merchant==='Metro'),
  ],['CAD',8000,['Metro','Metro'],['a','b'],{merchant:'Metro',amountMinor:8000,payments:2}]);
  ctx.check('retains bank originals and Metro Transit',[
    rows.slice(0,3).map(row=>row.merchant),summary.transactions.some(row=>row.merchant==='Metro Transit'),rows.length,
  ],[['Metro','Metro Inc','Metro Transit'],true,7]);
  log.session++;
  await page.reload();
  await undoPreview(page);
  await capture(run,'undo');
  await confirm(page);
  const after=await analyze(run,'undone');
  ctx.check('new session can reverse the group',after.answer.rows.map(row=>row.merchant).sort(),['Metro','Metro Inc']);
  await preview(page,duplicate);
  await capture(run,'duplicate');
  ctx.check('separate duplicate preview',await page.locator('.review-impact').innerText().then(text=>text.includes('Count once')&&text.includes('-7.50 CAD')),true);
  await confirm(page);
  const linked=await analyze(run,'linked');
  ctx.check('one counted book payment leaves all seven originals',[
    linked.summary.groups.find(row=>row.category==='Books').count,linked.rows.length,log.calls.filter(c=>c.action==='apply').map(c=>c.choice.decision)
  ],[1,7,['selected','undo','link']]);
}

async function conflict(run,name){
  const {page,ctx,log}=run;
  await click(page,'Confirm decision');
  await button(page,'Refresh evidence').waitFor();
  ctx.check(name,[log.calls.at(-1).status,await button(page,'Confirm decision').count()],[409,0]);
  await capture(run,name);
  await page.keyboard.press('Escape');
}

async function adverse(run){
  const {db,page,ctx}=run;
  const changeBudget=()=>db.prepare("UPDATE budget_planning_state SET revision=revision+1 WHERE ledger_id='personal'").run();
  await preview(page,group);
  await changeBudget();
  await conflict(run,'stale-group');
  const original=await analyze(run,'stale');
  ctx.check('stale grouping cannot write',original.answer.rows.map(row=>row.merchant).sort(),['Metro','Metro Inc']);
  await preview(page,group);
  await confirm(page);
  await undoPreview(page);
  await changeBudget();
  await conflict(run,'stale-undo');
  await undoPreview(page);
  await confirm(page);
  await suggestions(page);
  await click(page,group);
  await click(page,'Keep separate');
  await confirm(page);
  await db.prepare("INSERT INTO transactions(id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint,ledger_id) VALUES('u','a','2026-10-11','Metro Station',-420,'CAD','Transit','expense','confirmed','statement','u','personal')").run();
  await suggestions(page);
  ctx.check('rejects the grocery pair and never absorbs a station',await page.locator('dialog .pulse-row').allTextContents(),[category,duplicate]);
  await click(page,category);
  await click(page,'Preview change');
  await button(page,'Confirm decision').waitFor();
  await db.prepare("INSERT INTO annotation_revisions(id,ledger_id,transaction_id,author_subject_hash,revision,category,note) VALUES('edit','personal','s','owner',1,'Other',NULL)").run();
  await conflict(run,'stale-category');
  for(let read=1;read<=2;read++){
    await suggestions(page);
    ctx.check('explicit refresh preserves correction '+read,await page.locator('dialog .pulse-row').allTextContents(),[duplicate]);
    await page.keyboard.press('Escape');
  }
  await preview(page,duplicate);
  await changeBudget();
  await conflict(run,'stale-link');
  const {summary,answer}=await analyze(run,'protected');
  ctx.check('no overwritten correction or suppressed payment',[
    await db.prepare("SELECT category FROM effective_transactions WHERE id='s'").first('category'),
    summary.transactions.length,summary.transactions.some(row=>row.merchant==='Metro Station'),
    answer.rows.map(row=>row.merchant).sort(),
  ],['Other',8,true,['Metro','Metro Inc']]);
}

async function layouts(run){
  const {page,ctx,log}=run;
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  for(const language of ['en','zh-Hans','zh-Hant','ja','fr','es']){
    log.language=language;log.revision++;
    await page.reload();
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('.review-optional .review-alert').first().click();
    await page.locator('dialog .pulse-row').first().click();
    await page.locator('dialog .primary-button').click();
    await page.locator('.review-impact').waitFor();
    await page.addStyleTag({content:'html {font-size:200% !important}'});
    const fit=await page.locator('dialog').evaluate(node=>[node.scrollWidth-node.clientWidth,document.documentElement.scrollWidth-innerWidth]);
    ctx.check('fits enlarged narrow dark '+language,fit.every(n=>n<=1),true);
    await capture(run,'large-'+language);
    await page.keyboard.press('Escape');
  }
}

async function run(ctx,negative){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={errors:[],calls:[],session:1,revision:ctx.fixture.revision,language:'en'};
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const fixture=createSqliteD1Fixture();
  try{
    await withWebApp(ctx,async page=>{
      const run={ctx,page,db:fixture.db,vite,log};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await configure(run);
        await capture(run,'queue');
        if(negative)await adverse(run);
        else{await happyPath(run);await layouts(run);}
        ctx.check('no browser or service errors',log.errors,[]);
      }catch(error){await capture(run,'failed');throw error;}
    });
  }catch(error){write(ctx,'failed.log',String(error.stack));throw error;}
  finally{fixture.close();await vite.close();write(ctx,'observations.json',JSON.stringify(log,null,2));}
}

export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
