import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={ledgerId:'personal',userId:'owner'};
const path='/api/review/alerts';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const payment=(page,merchant)=>page.locator('.ledger-review-list .review-alert').filter({
  has:page.getByText(merchant,{exact:true}),
});
const write=(ctx,file,value)=>writeFileSync(join(ctx.output,file),value);
const bothTimes=['2026-12-12T19:42:09Z','2026-12-12T19:42:11Z'];

async function capture({ctx,page},name) {
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled',fullPage:true});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

async function database(vite,negative){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {seedReview,seedReversal}=await vite.ssrLoadModule('/tests/fixtures/pulse-review.ts');
  const {readWebReview,decideWebReview,reviewNoticeCount}=await vite.ssrLoadModule('/worker/web-review.ts');
  const aliases=await vite.ssrLoadModule('/worker/merchant-aliases.ts');
  const {db,close}=createSqliteD1Fixture();
  const read=(params=new URLSearchParams())=>readWebReview(db,owner,params);
  const decide=body=>decideWebReview(db,owner,body);
  const rows=async()=>(await db.prepare("SELECT * FROM effective_transactions WHERE ledger_id='personal' ORDER BY id").all()).results;
  const count=()=>reviewNoticeCount(db,owner);
  try{
    if(negative==='reverse')await seedReversal(db);
    else await seedReview(db,negative);
    return {db,close,read,decide,rows,count,aliases};
  }catch(error){close();throw error;}
}

async function start(session){
  const {page,ctx,log}=session;
  const data=projection(ctx.fixture);
  data.accounts=[{id:'owner-account',name:'Everyday',institution:'Example',currency:'CAD',kind:'chequing'}];
  const fallback=responses(ctx.fixture,data);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(ctx.origin+'/api/**',async route=>{
    const {api}=session;
    const request=route.request(),url=new URL(request.url());
    const reply=(json,status=200)=>route.fulfill({json,status,headers});
    try{
      if(url.pathname==='/api/account/language')return reply({language:log.language,revision:log.revision});
      if(url.pathname==='/api/transactions')return reply({transactions:await api.rows(),reviewCount:await api.count()});
      if(url.pathname!==path)return reply(fallback(url,log)??{});
      if(request.method()==='GET'){
        const result=await api.read(url.searchParams);
        log.reads.push(result);
        return reply(result);
      }
      const body=request.postDataJSON();
      log.writes.push(body);
      return reply(await api.decide(body));
    }catch(error){
      if(error.status===409){log.conflicts.push(error.code);return reply({code:error.code,error:error.message},409);}
      log.errors.push(String(error.stack));
      return reply({},500);
    }
  });
  await page.goto(ctx.origin+'/app?view=imports');
  await page.locator('.ledger-review-list .review-alert').waitFor();
  const drawer=button(page,'Open navigation');
  const narrow=await drawer.isVisible();
  if(narrow)await drawer.click();
  await page.locator('.nav-count').filter({hasText:/^1$/}).waitFor();
  if(narrow)await button(page,'Close navigation').click();
}

async function reversal(session){
  const {ctx,vite,log,page,api:original}=session;
  const api=await database(vite,'reverse');
  session.api=api;
  try{
    await page.reload();
    await payment(page,'Sephora').filter({hasText:/CAD\s*5\.00/}).click();
    await button(page,'Link candidate').click();
    await capture(session,'reversal');
    ctx.check('reversal shows the referenced purchase before confirmation',[
      await page.locator('.review-impact').innerText(),await page.locator('.review-comparison').innerText(),log.writes.length
    ],['Apply the bank reversal to this pending payment.','Sephora · 2026-12-12 · -30.00 CAD',1]);
    await button(page,'Confirm decision').click();
    await page.locator('dialog').waitFor({state:'detached'});
    await page.locator('.ledger-review-count').filter({hasText:'0 transactions need review'}).waitFor();
    await capture(session,'reversed');
    const decision=log.writes.at(-1);
    const record=(await api.rows()).find(item=>item.id==='owner-tx-1');
    const evidence=await api.read();
    log.reversal={decision,record,evidence};
    ctx.check('supported partial reversal retains 25 CAD',
      [decision.relation,record.amount_minor,evidence.reviewCount,await page.locator('.review-number').allTextContents().then(values=>values.includes('-25.00 CAD'))],['partially_reverses',-2500,0,true]);
    const replay=await api.decide(decision).catch(error=>error.status);
    ctx.check('reversal cannot apply twice',replay,409);
  }catch(error){await capture(session,'failed-reversal');throw error;}
  finally{session.api=original;api.close();}
}

async function happyPath(session){
  const {page,ctx,api,log}=session;
  const row=payment(page,'Sephora');
  ctx.check('one urgent notice with separate optional area',[
    await page.locator('.ledger-review-count').innerText(),await page.locator('.review-optional h3').innerText()
  ],['1 transaction needs review','Optional housekeeping']);
  await row.focus();
  await page.keyboard.press('Enter');
  await page.locator('dialog').waitFor();
  await page.locator('summary').filter({hasText:'Technical details'}).click();
  const original=await page.locator('dialog').innerText();
  ctx.check('original notification and capture visible',bothTimes.every(value=>original.includes(value)),true);
  await capture(session,'originals');
  await page.keyboard.press('Escape');
  ctx.check('escape returns focus without a write',[await row.evaluate(node=>node===document.activeElement),log.writes.length],[true,0]);
  await row.click();
  await button(page,'Link candidate').click();
  await capture(session,'preview');
  ctx.check('selected posted amount and consequence before write',
    [await page.locator('.review-comparison .review-number').innerText(),await page.locator('.review-impact').innerText(),log.writes.length],
    ['-30.00 CAD','Count the posted payment once. The original alert stays in history.',0]);
  await button(page,'Confirm decision').click();
  await page.locator('dialog').waitFor({state:'detached'});
  await page.locator('.ledger-review-count').filter({hasText:'0 transactions need review'}).waitFor();
  log.after=await api.rows();
  ctx.check('one effective payment and exactly one decision',
    [log.after.map(row=>[row.id,row.amount_minor,row.status]),log.writes.map(row=>row.decision)],[[['owner-tx-2',-3000,'confirmed']],['link']]);
  ctx.check('same queue and cleared notice',[new URL(page.url()).searchParams.get('view'),await page.locator('.nav-count,.notification-dot').count()],['imports',0]);
  await button(page,'Notifications').click();
  ctx.check('notice count excludes history and housekeeping',await page.locator('#notifications-panel').innerText().then(text=>text.includes('0 transactions need review')),true);
  await capture(session,'notices');
  await button(page,'Close notifications').click();
  await row.click();
  await page.locator('.review-originals summary').click();
  const history=await page.locator('dialog').innerText();
  ctx.check('source evidence remains after linking',bothTimes.every(time=>history.includes(time))&&history.includes('owner-tx-2'),true);
  await capture(session,'linked');
  await button(page,'Cancel').click();
  await reversal(session);
}

async function competingChoice({ctx,vite,log}){
  const api=await database(vite,true);
  try{
    const choice={eventId:'review-event',expectedRevision:1,decision:'keep_separate'};
    const receipt=await api.decide(choice);
    const stale=await api.decide({...choice,decision:'ignore'}).catch(error=>error.status);
    const page=await api.read();
    log.competition={receipt,stale,page};
    ctx.check('competing decision cannot overwrite a separate payment',
      [stale,page.items[0].state,page.items[0].reasonCodes,page.reviewCount],[409,'provisional',['kept_separate'],0]);
  }finally{api.close();}
}

async function adverse(session){
  const {page,ctx,api,log}=session;
  await api.aliases.saveMerchantAlias(api.db,owner,{alias:'Metro Transit',canonical:'Metro Market'});
  const linkedNames=await api.aliases.readMerchantAliases(api.db,owner);
  const grouped=api.aliases.applyMerchantAliases(await api.rows(),linkedNames);
  const before=await api.read();
  ctx.check('alias groups names without suppressing an alert',
    [grouped.map(item=>item.merchant),before.items[0].linkAction,before.reviewCount],[['Metro Market','Metro Market'],null,1]);
  await payment(page,'Metro Transit').click();
  ctx.check('similar names stay distinct without an eligible target',[
    await page.locator('dialog h2').innerText(),await page.locator('.review-comparison strong').innerText(),await button(page,'Link candidate').count()
  ],['Metro Transit','Metro Market',0]);
  await button(page,'Keep separate').click();
  await api.db.prepare("UPDATE alert_projections SET revision=revision+1,reason_codes_json='[\"unresolved_time\"]' WHERE ledger_id='personal'").run();
  await button(page,'Confirm decision').click();
  await button(page,'Refresh evidence').waitFor();
  ctx.check('conflict blocks old confirmation',[await button(page,'Confirm decision').isDisabled(),log.conflicts],[true,['revision_conflict']]);
  await capture(session,'conflict');
  await button(page,'Refresh evidence').click();
  await page.locator('dialog .primary-button:enabled').waitFor();
  ctx.check('explicit refresh keeps choice without submitting',
    [await button(page,'Keep separate').getAttribute('aria-pressed'),log.writes.length,log.reads.at(-1).items[0].revision],['true',1,2]);
  await capture(session,'refreshed');
  await button(page,'Confirm decision').click();
  await page.locator('dialog').waitFor({state:'detached'});
  const saved=await api.read();
  log.after=await api.rows();
  ctx.check('new confirmation uses reviewed revision and keeps both originals',[
    log.writes.map(row=>row.expectedRevision),log.after.map(row=>[row.merchant,row.amount_minor]),saved.items[0].reasonCodes,saved.reviewCount,
  ],[[1,2],[['Metro Transit',-3000],['Metro Market',-3100]],['kept_separate'],0]);
  await capture(session,'kept');
  await competingChoice(session);
}

async function layouts(session){
  const {page,ctx,log}=session;
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:640});
  for(const language of ['en','zh-Hans','zh-Hant','fr','es','ja']){
    log.language=language;log.revision++;
    await page.reload();
    await page.locator('html[lang="'+language+'"]').waitFor();
    await payment(page,'Sephora').click();
    await page.locator('dialog').waitFor();
    const width=()=>page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('.ledger-review,dialog')].map(node=>node.scrollWidth-node.clientWidth)]);
    const normal=await width();
    const scale=await page.addStyleTag({content:'html {font-size:200% !important}'});
    await capture(session,'large-'+language);
    const large=await width();
    log.widths[language]={normal,large};
    ctx.check('narrow and large text fit '+language,[...normal,...large].every(value=>value<=1),true);
    await scale.evaluate(node=>node.remove());
    await page.keyboard.press('Escape');
  }
}

async function run(ctx,negative){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={reads:[],writes:[],conflicts:[],errors:[],widths:{},language:'en',revision:ctx.fixture.revision};
  let api;
  try{
    api=await database(vite,negative);
    await withWebApp(ctx,async page=>{
      const session={ctx,api,page,log,vite};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await start(session);
        await capture(session,'queue');
        await (negative?adverse:happyPath)(session);
        if(!negative)await layouts(session);
        ctx.check('no browser or service errors',log.errors,[]);
      }catch(error){await capture(session,'failed');throw error;}
    });
  }catch(error){write(ctx,'failed.log',String(error.stack));throw error;}
  finally{
    api?.close();await vite.close();
    write(ctx,'observations.json',JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
