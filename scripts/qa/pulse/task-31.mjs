import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const field=(page,name)=>page.locator('.manual-form').getByLabel(name,{exact:true}).and(page.locator('input,select'));
const purchase=page=>page.locator('.activity-record').filter({hasText:'Sephora'});
const tag='Skin Care';
const categoryPath='/api/categories';
const payments='/api/transactions';
const remove=payments+'/by-id/delete';
const account={id:'owner-account',name:'Everyday',institution:'Example Bank',currency:'CAD',kind:'chequing',currencies_json:'["CAD","CNY"]'};
const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};

function recoveryContracts(ctx){
  const report=join(ctx.output,'recovery-tests.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/manual-transactions-web.test.ts','tests/mobile-manual-account-state.test.ts',
    '--maxWorkers=2','--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:90000});
  writeFileSync(join(ctx.output,'recovery-tests.log'),[JSON.stringify(args),run.stdout,run.stderr].join('\n'));
  ctx.check('web and native form recovery tests ran',run.status,0);
  const tests=JSON.parse(readFileSync(report)).testResults.flatMap(file=>file.assertionResults);
  for(const name of ['blocks a removed account','keeps malformed and foreign','saves once when','returns from a search','does not confirm or undo']){
    ctx.check(name,tests.filter(test=>test.title.startsWith(name)).map(test=>test.status),['passed']);
  }
}

async function ledger(vite,ctx){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {seedTenants,OWNER_LEDGER:owner}=await vite.ssrLoadModule('/tests/helpers/tenants.ts');
  const {createManualTransaction}=await vite.ssrLoadModule('/worker/manual-transactions.ts');
  const {writeTransaction}=await vite.ssrLoadModule('/worker/transaction-activity.ts');
  const {readRequestedReport}=await vite.ssrLoadModule('/worker/ledger-reports.ts');
  const {handleCategoryApi}=await vite.ssrLoadModule('/worker/category-http.ts');
  const {db,close}=createSqliteD1Fixture();
  try{
    await seedTenants(db);
    const categories=body=>handleCategoryApi(new Request(ctx.origin+categoryPath,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    }),db,owner,categoryPath);
    const read=async()=> (await db.prepare("SELECT * FROM effective_transactions WHERE ledger_id='personal' ORDER BY date DESC,id DESC").all()).results;
    const selected=async()=> (await read()).filter(row=>row.merchant==='Sephora');
    const report=params=>readRequestedReport(db,owner,{...Object.fromEntries(params),evidence:params.getAll('evidence'),includeProvisional:params.get('includeProvisional')==='true'});
    return {read,selected,close,categories,report,save:input=>createManualTransaction(db,owner,input),undo:input=>writeTransaction(db,owner,'delete',input)};
  }catch(error){close();throw error;}
}

async function categoryRequest(store,log,body,reply){
  if(body){
    log.categories.push(body.name);
    if(log.race)await store.categories({name:tag});
  }
  const response=await store.categories(body);
  if(body)log.categoryStatus=response.status;
  return reply(await response.json(),response.status);
}

async function saveRequest({store,log},body,reply,route){
  log.requests.push(body);
  const result=await store.save(body);
  if(log.race&&log.requests.length===1)return route.abort('connectionclosed');
  return reply(result,201);
}

function pulseSettings(path,body){
  if(path!=='/api/analysis/pulse'||body?.operation!=='read')return;
  if(Object.keys(body).length!==2)return;
  return {version:1,operation:'read',settings:{userId:'owner',ledgerId:'personal',revision:1,forgetGeneration:0,
    defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}};
}

function auxiliaryReply({log,ctx},lookup,{url,body},reply){
  if(url.pathname==='/api/account/language')return reply({language:log.language,revision:ctx.fixture.revision});
  const settings=pulseSettings(url.pathname,body);
  if(settings)return reply(settings);
  if(body)log.unexpected.push([url.pathname,Object.keys(body),body.operation]);
  return reply(lookup(url,{revision:ctx.fixture.revision})??{});
}

async function mount({page,ctx,store,log,view}){
  const data=projection(ctx.fixture);
  data.accounts=[account];data.transactions=await store.read();
  const lookup=responses(ctx.fixture,data);
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const reply=(json,status=200)=>route.fulfill({headers,json,status});
    const body=request.method()==='POST'?request.postDataJSON():undefined;
    if(path==='/api/reports/summary')return reply(await store.report(url.searchParams));
    if(path===categoryPath)return categoryRequest(store,log,body,reply);
    if(path===payments&&body)return saveRequest({store,log},body,reply,route);
    if(path===payments)return reply({transactions:await store.read()});
    if(path===remove){log.deletes.push(body);return reply(await store.undo(body));}
    return auxiliaryReply({log,ctx},lookup,{url,body},reply);
  });
  await page.goto(ctx.origin+'/app?view='+view);
  await button(page,'Add transaction').click();
  const amount=field(page,'Amount');
  await amount.waitFor();
  ctx.check(view+' opens on focused amount',await amount.evaluate(el=>el===document.activeElement),true);
  ctx.check(view+' no manager in draft',await page.locator('.manual-form .category-manager').count(),0);
}

async function capture(page,ctx,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,name+'.txt'),await page.locator('body').ariaSnapshot());
  const width=await page.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);
  if(name!=='failure-state')ctx.check(name+' no horizontal scroll',width[1]<=width[0],true);
}

async function longCategory(page,ctx){
  const search=field(page,'Category');
  await search.fill('Z'.repeat(80));
  const create=page.locator('.category-create');
  await create.scrollIntoViewIfNeeded();
  await capture(page,ctx,'long-category');
  const bounds=await create.evaluate(button=>{
    const tile=button.querySelector('.category-tile').getBoundingClientRect();
    return [tile.width,tile.height,button.scrollWidth<=button.clientWidth+1];
  });
  ctx.check('long category keeps a square icon and wraps within the button',bounds,[44,44,true]);
  await search.press('Escape');
}

async function createCategory(page,ctx,view,race){
  if(view==='transactions')await longCategory(page,ctx);
  const search=field(page,'Category');
  await search.fill(race?'skin care':tag);
  const preview=page.locator('.category-results [data-icon="pump"]');
  await preview.waitFor();
  ctx.check(view+' live pump before create',await preview.isVisible(),true);
  await capture(page,ctx,view+'-preview');
  await search.press('Enter');
  ctx.check(view+' unmatched Enter keeps Create unselected',await search.getAttribute('aria-activedescendant'),null);
  ctx.check(view+' unmatched Enter retains focus',await search.evaluate(input=>input===document.activeElement),true);
  await search.press('ArrowDown');
  ctx.check(view+' keyboard selects Create',await page.locator('.category-create').getAttribute('aria-selected'),'true');
  await search.press('Enter');
  if(race)await page.getByRole('option',{name:tag,exact:true}).click();
  ctx.check(view+' no stale create errors',await page.locator('.draft-category [role=alert]').count(),0);
  await page.locator('.category-picker .category-icon-trigger [data-icon="pump"]').waitFor();
  const category=field(page,'Category');
  ctx.check(view+' selected canonical name',await category.inputValue(),tag);
  ctx.check(view+' retained amount and merchant',[await field(page,'Amount').inputValue(),await field(page,'Description').inputValue()],['30','Sephora']);
  await capture(page,ctx,view+'-selected');
}

async function fill(page,ctx,view,race){
  await field(page,'Amount').fill('30');
  await field(page,'Description').fill('Sephora');
  ctx.check(view+' CAD by default',await page.locator('.draft-money').getByRole('combobox',{name:'Currency'}).inputValue(),'CAD');
  await createCategory(page,ctx,view,race);
}

async function scan(page,ctx,view,log){
  await button(page,'Add transaction').click();
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=850;canvas.height=460;
    const g=canvas.getContext('2d');
    g.fillStyle='white';g.fillRect(0,0,850,460);
    g.fillStyle='black';g.font='bold 46px Arial';
    ['SEPHORA','2026-11-20','TOTAL CAD 30.00'].forEach((row,i)=>g.fillText(row,56,90+i*95));
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('.receipt-picker input').setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
  await page.locator('.receipt-currency').waitFor({timeout:30000});
  ctx.check(view+' local OCR amount',await field(page,'Amount').inputValue(),'30.00');
  ctx.check(view+' scan did not submit',log.requests.length,1);
  await field(page,'Category').fill(tag);
  await page.getByRole('option',{name:tag,exact:true}).click();
  await page.locator('.receipt-currency input').click();
  await page.locator('.receipt-currency').waitFor({state:'detached'});
  await capture(page,ctx,view+'-scan');
  await button(page,'Save transaction').click();
  await button(page,'Undo').waitFor();
  ctx.check(view+' scanned retry required explicit save',log.requests.length,2);
}

async function success({page,ctx,store,log,view}){
  await fill(page,ctx,view,false);
  await button(page,'Save transaction').click();
  await button(page,'Undo').waitFor();
  if(view==='overview')await page.locator('nav .nav-item:has-text("Transactions")').click();
  await purchase(page).locator('[data-icon="pump"]').waitFor();
  const rows=await store.selected();
  ctx.check(view+' exactly one CAD expense',rows.map(row=>[row.amount_minor,row.currency,row.category]),[[-3000,'CAD',tag]]);
  ctx.check(view+' saved Activity amount',/30[.,]00/.test(await purchase(page).innerText()),true);
  await capture(page,ctx,view+'-saved');
  await button(page,'Undo').click();
  await purchase(page).waitFor({state:'detached'});
  ctx.check(view+' correct undo identity',log.deletes.map(row=>[row.transactionId,row.expectedRevision]),[[rows[0].id,0]]);
  ctx.check(view+' reversed in effective ledger',(await store.selected()).length,0);
  await capture(page,ctx,view+'-undo');
  await scan(page,ctx,view,log);
}

async function adverse({page,ctx,store,log,view}){
  await fill(page,ctx,view,true);
  ctx.check('creation raced a competing name',log.categoryStatus>=400,true);
  const category=field(page,'Category');
  await category.fill('Temporary');
  await category.press('Escape');
  ctx.check('closing search restores focus and selection',await category.evaluate(input=>[document.activeElement===input,input.value]),[true,tag]);
  await category.press('ArrowDown');
  await category.press('Enter');
  ctx.check('reopening starts on the selected category',await category.inputValue(),tag);
  await category.press('Tab');
  ctx.check('keyboard reaches the selected icon',await button(page,'Change category icon').evaluate(input=>document.activeElement===input),true);
  await page.keyboard.press('Tab');
  ctx.check('keyboard continues to account',await page.getByRole('combobox',{name:'Account',exact:true}).evaluate(input=>document.activeElement===input),true);
  await page.locator('.draft-details summary').click();
  await field(page,'Date').fill('2026-11-01');
  await field(page,'Note (optional)').fill('中文 <b>literal</b>');
  await field(page,'Amount').fill('30.001');
  await button(page,'Save transaction').click();
  await page.locator('.manual-field-error').waitFor();
  ctx.check('invalid precision blocked and focused',[log.requests.length,await page.locator('[aria-invalid="true"]').evaluate(el=>el===document.activeElement)],[0,true]);
  await page.locator('input[inputmode="decimal"]').fill('30');
  await page.locator('.receipt-picker input').dispatchEvent('cancel');
  ctx.check('scan cancel returns focus',await page.locator('input[inputmode="decimal"]').evaluate(el=>el===document.activeElement),true);
  await button(page,'Save transaction').dblclick();
  await button(page,'Retry same entry').waitFor();
  const status=page.getByRole('dialog').getByRole('status');
  ctx.check('retry explanation inside dialog',await status.filter({hasText:'Save status is unknown. Retry this same entry to check safely.'}).isVisible(),true);
  ctx.check('lost response with one persisted payment',[log.requests.length,(await store.selected()).length],[1,1]);
  await capture(page,ctx,'uncertain');
  await page.reload();
  await status.filter({hasText:'A previous save is unresolved. Retry this same entry to check safely.'}).waitFor();
  await button(page,'Retry same entry').click();
  await button(page,'Undo').waitFor();
  ctx.check('same request after reload',log.requests,[log.requests[0],log.requests[0]]);
  ctx.check('retained calendar day and literal note',(await store.selected()).map(row=>[row.date,row.note,row.category]),[['2026-11-01','中文 <b>literal</b>',tag]]);
  await capture(page,ctx,'recovered');
  await button(page,'Undo').click();
  await button(page,'Undo').waitFor({state:'detached'});
}

async function run(ctx,journey,views){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const logs=[];
  try{
    for(const view of views){
      const store=await ledger(vite,ctx);
      const log={view,race:journey===adverse,language:'en',categories:[],requests:[],deletes:[],unexpected:[],errors:[]};
      logs.push(log);
      try{
        await withWebApp(ctx,async page=>{
          page.on('pageerror',error=>log.errors.push(error.message));
          if(view==='transactions'){
            await page.setViewportSize({width:390,height:844});
            await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
          }
          try{
            const session={page,ctx,store,log,view};
            await mount(session);
            await capture(page,ctx,view+'-opening');
            await journey(session);
            ctx.check(view+' no unintended requests or browser errors',[log.unexpected,log.errors],[[],[]]);
          }catch(error){await capture(page,ctx,'failure-state');throw error;}
        });
      }finally{store.close();}
    }
  }catch(error){writeFileSync(join(ctx.output,'failed.log'),String(error.stack));throw error;}
  finally{
    await vite.close();
    writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(logs,null,2));
  }
}
export const happy=ctx=>run(ctx,success,['overview','transactions']);
export const failure=ctx=>{recoveryContracts(ctx);return run(ctx,adverse,['transactions']);};
