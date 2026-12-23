import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {runnerImport} from 'vite';
import {projection,responses} from './web-baseline-data.mjs';
import {withWebApp} from './web-host.mjs';

const root='/api/categories';
const purchaseClock='2026-10-26T16:00:00.000Z';
const tile=(page,name)=>page.locator('[data-category-name="'+name+'"]');
const grip=(page,name)=>tile(page,name).locator('.category-grip');
const shot=(page,ctx,name)=>page.locator('#category-settings').screenshot({path:join(ctx.output,name+'.png')});

async function source(path){
  const {module}=await runnerImport('.'+path,{configFile:false,envDir:false});
  return module;
}

async function spendingSource(db,owner){
  const {readRequestedReport}=await source('/worker/ledger-reports.ts');
  const {readWebCategoryActivity}=await source('/worker/web-transaction-source.ts');
  return async({pathname,searchParams:params})=>{
    if(pathname==='/api/category-activity')return readWebCategoryActivity(db,owner,params);
    if(pathname!=='/api/reports/summary')return;
    return readRequestedReport(db,owner,{...Object.fromEntries(params),
      evidence:params.getAll('evidence'),includeProvisional:params.get('includeProvisional')==='true'});
  };
}

async function ledger(ctx){
  const {createSqliteD1Fixture}=await source('/tests/helpers/sqlite-d1.ts');
  const {seedTenants,OWNER_LEDGER:owner}=await source('/tests/helpers/tenants.ts');
  const {handleCategoryApi}=await source('/worker/category-http.ts');
  const {categoryRows,categoryDestination}=await source('/src/domain/category-tree.ts');
  const {createSettingsProbe}=await source('/mobile/qa/settings-pulse.js');
  const settings=createSettingsProbe(owner.userId,owner.ledgerId);
  const fixture=createSqliteD1Fixture();
  const {db}=fixture;
  const send=(path,body)=>handleCategoryApi(new Request(ctx.origin+path,{
    method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  }),db,owner,root);
  const read=async()=>await (await send(root)).json();
  const rows=async()=>categoryRows((await read()).categories);
  const add=async(name,parent=null)=>{
    const response=await send(root+'/create',{name,parent,treeVersion:(await read()).treeVersion});
    if(response.status!==201)throw Error('Failed to seed '+name);
  };
  const history=async()=> (await db.prepare('SELECT id,category,amount_minor FROM effective_transactions WHERE ledger_id=? ORDER BY id').bind(owner.ledgerId).all()).results;
  await seedTenants(db);
  await add('Travel');await add('Skin Care');await add('Groceries','Food');
  const food=(await read()).categories.find(item=>item.name==='Food');
  const icon=await send(root+'/icon',{categoryId:food.categoryId,key:'heart',revision:0});
  ctx.check('synthetic category icon revision',icon.status,200);
  return {owner,spending:await spendingSource(db,owner),send,read,rows,add,history,settings,categoryDestination,close:fixture.close};
}

async function open(page,ctx,db,events){
  const data=projection(ctx.fixture);
  data.accounts=[{id:'owner-account',name:'Everyday',institution:'Bank',currency:'CAD',kind:'chequing'}];
  const api=responses(ctx.fixture,data);
  await page.clock.setFixedTime(new Date(purchaseClock));
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':db.owner.userId,'X-Ledger-Id':db.owner.ledgerId};
  let language={language:'en',revision:1};
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/api/account/language'){
      if(request.method()!=='GET')language={language:request.postDataJSON().language,revision:language.revision+1};
      return route.fulfill({headers,json:language});
    }
    if(url.pathname==='/api/analysis/pulse')return route.fulfill({headers,json:JSON.parse(await db.settings(request.postData()))});
    const reply=await db.spending(url)??api(url,{revision:ctx.fixture.revision});
    if(!reply)return route.fallback();
    return route.fulfill({headers,json:reply});
  });
  await page.route(ctx.origin+root+'**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    const body=request.method()==='POST'?request.postDataJSON():undefined;
    const result=await db.send(path,body);
    events.push({path,body,status:result.status});
    await route.fulfill({status:result.status,json:await result.json(),headers});
  });
  await page.reload();
  await page.locator('.nav-item').filter({hasText:/Accounts/}).first().click();
  await tile(page,'Food').waitFor();
  await page.locator('#category-settings').scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready);
}

async function hold(page,name){
  const box=await grip(page,name).boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.locator('.category-lift').waitFor();
}

async function point(page,name,ratio){
  const box=await tile(page,name).boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height*ratio;
  await page.mouse.move(x,y);
  return {x,y};
}

async function drop(page,source,target,ratio){
  await hold(page,source);await point(page,target,ratio);await page.mouse.up();
}

async function waitForMove(page,trigger){
  const response=page.waitForResponse(r=>r.url().endsWith(root+'/move'));
  await trigger();
  const result=await response;
  await page.locator('.category-status').waitFor();
  await page.locator('.category-grip:focus').waitFor();
  return result.status();
}

async function named(page,keyboard){
  const source=grip(page,'Food');
  if(keyboard)await source.press('Enter');else await source.click();
  await page.locator('select.category-destination:focus').waitFor();
  const destination=page.locator('select.category-destination');
  if(keyboard)await destination.press('Home');else await destination.selectOption('Travel');
  const save=page.getByRole('button',{name:'Move category',exact:true});
  if(keyboard)await save.press('Enter');else await save.click();
}

async function mergeAndRestore(page,ctx,db,original){
  const section=page.locator('#category-settings');
  await tile(page,'Food').locator('.category-row-label').click();
  await section.getByRole('menuitem',{name:'Rename or merge…'}).click();
  await section.locator('.category-merge-panel input').fill('Skin Care');
  await section.getByRole('button',{name:'Preview changes'}).click();
  await section.locator('.category-preview [data-icon=pump]').waitFor();
  ctx.check('review names affected child',await section.locator('.category-preview').innerText().then(text=>text.includes('Groceries')),true);
  await shot(page,ctx,'merge-review');
  const confirm=section.getByRole('button',{name:'Confirm changes'});
  await confirm.click();
  const undo=section.getByRole('button',{name:'Undo merge'});
  await undo.waitFor();
  ctx.check('reviewed merge affects original purchases',(await db.history()).map(row=>row.category),['Skin Care','Skin Care']);
  await undo.click();
  await section.locator('.category-preview [data-icon=heart]').waitFor();
  ctx.check('fresh reversal leaves records unchanged until confirmed',(await db.history()).map(row=>row.category),['Skin Care','Skin Care']);
  await shot(page,ctx,'undo-review');
  await confirm.click();
  await tile(page,'Food').locator('[data-icon=heart]').waitFor();
  ctx.check('undo restores icon identity and history',await db.history(),original);
}

async function enlargedPrompt(page,ctx,panel){
  await page.setViewportSize({width:320,height:640});
  const zoom=await page.addStyleTag({content:'html { font-size:200% !important }'});
  await panel.getByRole('combobox',{name:'Category'}).focus();
  await page.evaluate(()=>document.fonts.ready);
  const layout=await panel.locator('.category-choice > span').evaluate(text=>{
    const range=document.createRange();
    range.selectNodeContents(text);
    return {prompt:text.textContent,bounds:text.getBoundingClientRect().toJSON(),lines:Array.from(range.getClientRects(),r=>r.toJSON())};
  });
  writeFileSync(join(ctx.output,'spending-layout.json'),JSON.stringify(layout,null,2));
  ctx.check('whole category prompt wraps at 200 percent and 320px',layout.prompt==='Choose a category'&&layout.lines.length>1&&
    layout.lines.every(r=>r.left>=layout.bounds.left&&r.right<=layout.bounds.right),true);
  await panel.screenshot({path:join(ctx.output,'spending-large.png')});
  await zoom.evaluate(style=>style.remove());
  await page.setViewportSize({width:1440,height:1080});
}
async function spending(page,ctx){
  await page.goto(ctx.origin+'/app');
  const panel=page.locator('.category-spending');
  await enlargedPrompt(page,ctx,panel);
  await panel.locator('select').selectOption('Food');
  await panel.locator('.category-days summary').click();
  await panel.getByRole('button',{name:'View activity'}).click();
  await panel.locator('li.category-evidence').first().waitFor();
  const daily=panel.locator('.category-days');
  ctx.check('restored symbol on category report',await panel.locator('.category-field [data-icon=heart]').count(),1);
  ctx.check('spending date after undo',await daily.locator('time').getAttribute('datetime'),'2026-10-24');
  ctx.check('only the selected owner contributes to daily CAD',await daily.locator('strong').innerText().then(t=>t.includes('2.00')&&t.includes('CAD')),true);
  ctx.check('drill down reaches both purchases',await panel.locator('li.category-evidence button').allInnerTexts(),['owner','owner']);
  await panel.screenshot({path:join(ctx.output,'spending.png')});
  writeFileSync(join(ctx.output,'spending.json'),JSON.stringify({purchaseClock,semantics:await panel.ariaSnapshot()},null,2));
}

async function touchParent(page,ctx){
  const input=await page.context().newCDPSession(page);
  const send=(type,touchPoints)=>input.send('Input.dispatchTouchEvent',{type,touchPoints});
  const finger=async locator=>{
    const box=await locator.boundingBox();
    return [{x:box.x+box.width/2,y:box.y+box.height/2}];
  };
  try{
    await input.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await send('touchStart',await finger(grip(page,'Food')));
    await page.locator('.category-lift').waitFor();
    await send('touchMove',await finger(tile(page,'Travel')));
    await page.locator('.is-drop-inside:not(.is-drop-invalid)').waitFor();
    ctx.check('parent path in lift',await page.locator('.category-lift').innerText().then(t=>t.includes('Inside · Travel')),true);
    ctx.check('lift clears the prior move confirmation',await page.locator('.category-status').count(),0);
    await shot(page,ctx,'parent');
    ctx.check('single touchscreen parent release',await waitForMove(page,()=>send('touchEnd',[])),200);
  }finally{
    await input.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await input.detach();
  }
}

async function success(page,ctx,db,events){
  const original=await db.history();
  ctx.check('historical purchases seeded',original.length,2);
  ctx.check('starting root order',(await db.rows()).filter(r=>!r.depth).map(r=>r.category.name),['Food','Skin Care','Travel']);
  await shot(page,ctx,'before');
  await hold(page,'Food');
  const pointer=await point(page,'Travel',.88);
  await page.locator('.is-drop-after:not(.is-drop-invalid)').waitFor();
  const lift=await page.locator('.category-lift').boundingBox();
  ctx.check('floating label follows pointer',Math.abs(lift.x-pointer.x+36)<1&&Math.abs(lift.y-pointer.y+84)<1,true);
  await shot(page,ctx,'gap');
  ctx.check('single sibling release',await waitForMove(page,()=>page.mouse.up()),200);
  ctx.check('persisted sibling order',(await db.rows()).filter(r=>!r.depth).map(r=>r.category.name),['Skin Care','Travel','Food']);
  await touchParent(page,ctx);
  ctx.check('keyboard move to root',await waitForMove(page,()=>named(page,true)),200);
  ctx.check('single pointer route back to Travel',await waitForMove(page,()=>named(page,false)),200);
  const writes=events.filter(e=>e.body);
  ctx.check('one POST per valid change',writes.map(e=>[e.body.name,e.body.parent,e.body.before]),
    [['Food',null,null],['Food','Travel',null],['Food',null,null],['Food','Travel',null]]);
  await page.reload();await page.locator('.nav-item').filter({hasText:/Accounts/}).first().click();
  await page.getByRole('button',{name:'Expand Travel'}).click();
  await tile(page,'Food').locator('[data-icon=heart]').waitFor();
  ctx.check('relaunch keeps hierarchy and order',(await db.rows()).map(r=>r.path.join('/')),['Skin Care','Travel','Travel/Food','Travel/Food/Groceries']);
  ctx.check('effective history preserved',await db.history(),original);
  await shot(page,ctx,'relaunch');
  await mergeAndRestore(page,ctx,db,original);
  await spending(page,ctx);
}

async function reflow(page,ctx){
  const section=page.locator('#category-settings');
  const manager=section.locator('.category-manager');
  const checkWidth=()=>manager.evaluate(el=>el.scrollWidth<=el.clientWidth);
  await page.setViewportSize({width:320,height:640});
  for(const locale of ['zh-Hans','zh-Hant','ja','fr','es','en']){
    await page.locator('.language-setting .language-trigger').click();
    await page.locator('.language-setting [role=option][lang="'+locale+'"]').click();
    await page.locator('html[lang="'+locale+'"]').waitFor();
    await manager.scrollIntoViewIfNeeded();
    ctx.check('narrow width '+locale,await checkWidth(),true);
    ctx.check('button and search target sizes '+locale,await manager.locator('button:visible,input:visible,summary:visible').evaluateAll(
      els=>els.length>5&&els.every(el=>el.offsetWidth>=48&&el.offsetHeight>=48)),true);
    if(locale==='fr')ctx.check('narrow French search prompt fits',await manager.locator('.organizer-search span')
      .evaluate(label=>label.offsetHeight>0&&label.scrollWidth<=label.clientWidth),true);
    await shot(page,ctx,'narrow-'+locale);
    writeFileSync(join(ctx.output,'semantics-'+locale+'.txt'),await manager.ariaSnapshot());
    if(!['en','zh-Hans'].includes(locale))continue;
    await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
    const style=await page.addStyleTag({content:'html { font-size:200% !important }'});
    await shot(page,ctx,'large-'+locale);
    const widths=await manager.evaluate(el=>[el,...el.querySelectorAll('*')].filter(n=>n.scrollWidth>n.clientWidth+1)
      .map(n=>[n.tagName,n.className,n.clientWidth,n.scrollWidth]));
    writeFileSync(join(ctx.output,'widths-'+locale+'.json'),JSON.stringify(widths));
    ctx.check('large text fits '+locale,await checkWidth(),true);
    const word=tile(page,'Food').locator('.category-row-label > span');
    ctx.check('short category label stays whole '+locale,await word.evaluate(el=>el.offsetHeight<=Math.ceil(parseFloat(getComputedStyle(el).lineHeight))),true);
    await style.evaluate(el=>el.remove());
    await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
  }
  await page.setViewportSize({width:740,height:320});
  ctx.check('rotation fits',await checkWidth(),true);
}

async function edgeScroll(page,ctx){
  await hold(page,'Food');
  const y=await page.evaluate(()=>window.scrollY);
  await page.mouse.move(200,10);
  await page.waitForFunction(initial=>window.scrollY<initial,y);
  const after=await page.evaluate(()=>window.scrollY);
  ctx.check('lifted pointer scrolls at the top edge',after<y,true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.locator('#category-settings').scrollIntoViewIfNeeded();
  writeFileSync(join(ctx.output,'edge-scroll.json'),JSON.stringify({before:y,after}));
}

async function concurrentMove(page,ctx,db,events){
  await page.setViewportSize({width:1440,height:1080});
  await page.locator('#category-settings').scrollIntoViewIfNeeded();
  await hold(page,'Food');await point(page,'Skin Care',.5);
  const treeVersion=(await db.read()).treeVersion;
  const result=await db.send(root+'/move',{name:'Food',parent:'Travel',before:null,treeVersion});
  ctx.check('other client moves Food under Travel',result.status,200);
  const remote=await db.read();
  ctx.check('stale drag after reparent rejected',await waitForMove(page,()=>page.mouse.up()),409);
  ctx.check('refreshed Food grip keeps focus',await page.locator('.category-grip:focus').getAttribute('aria-label'),'Move Food');
  ctx.check('current Travel branch revealed',await tile(page,'Travel').getAttribute('aria-expanded'),'true');
  ctx.check('current Food depth',await tile(page,'Food').getAttribute('aria-level'),'2');
  ctx.check('remote hierarchy preserved',await db.read(),remote);
  ctx.check('no replay after either conflict',events.filter(e=>e.body).map(e=>e.status),[409,409]);
  await shot(page,ctx,'stale-reparent');
}

async function invalid(page,ctx,db,events){
  const start=await db.read();
  await hold(page,'Food');await point(page,'Travel',.5);await page.keyboard.press('Escape');await page.mouse.up();
  await page.locator('.category-lift').waitFor({state:'detached'});
  await grip(page,'Food').hover();await page.mouse.down();await page.mouse.move(120,120);await page.mouse.up();
  await grip(page,'Food').hover();await page.mouse.down();
  const before=await page.evaluate(()=>window.scrollY);
  await page.mouse.wheel(0,-75);
  await page.waitForFunction(y=>window.scrollY!==y,before);
  await page.waitForTimeout(400);
  ctx.check('scroll before lift cancels the gesture',await page.locator('.category-lift').count(),0);
  await page.mouse.up();await page.locator('#category-settings').scrollIntoViewIfNeeded();
  await edgeScroll(page,ctx);
  await drop(page,'Food','Food',.5);
  await drop(page,'Food','Skin Care',.1);
  await hold(page,'Travel');await point(page,'Food',.5);
  await tile(page,'Groceries').waitFor();
  ctx.check('hover reveals child before release',events.filter(e=>e.body).length,0);
  await page.keyboard.press('Escape');await page.mouse.up();
  await drop(page,'Food','Groceries',.5);
  ctx.check('cancel scroll unchanged placement and cycle send no writes',events.filter(e=>e.body).length,0);
  ctx.check('invalid gestures preserve tree revision',await db.read(),start);
  const rows=await db.rows();
  const malformed=rows.map(row=>row.category.name==='Travel'?{...row,depth:rows.length+1}:row);
  ctx.check('impossible depth rejected',db.categoryDestination(malformed,'Food','Travel','inside'),null);
  await hold(page,'Food');await point(page,'Travel',.5);await db.add('Remote');
  const current=await db.read();
  ctx.check('concurrent edit rejected',await waitForMove(page,()=>page.mouse.up()),409);
  await tile(page,'Remote').waitFor();
  ctx.check('no stale writes committed',await db.read(),current);
  ctx.check('source focus after reloading choices',await grip(page,'Food').evaluate(el=>el===document.activeElement),true);
  ctx.check('no silent replay',events.filter(e=>e.body).map(e=>e.status),[409]);
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:740});
  await grip(page,'Food').press('Enter');
  await page.locator('select.category-destination:focus').waitFor();
  ctx.check('named move excludes own branch',await page.locator('select.category-destination option').allTextContents(),['Top level','Remote','Skin Care','Travel']);
  ctx.check('narrow layout fits',await page.locator('.category-manager').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await shot(page,ctx,'stale-choices');
  await page.keyboard.press('Escape');
  ctx.check('escape restores grip focus',await grip(page,'Food').evaluate(el=>el===document.activeElement),true);
  await reflow(page,ctx);
  ctx.check('language and appearance changes never move categories',events.filter(e=>e.body).map(e=>e.status),[409]);
  await concurrentMove(page,ctx,db,events);
}

export async function run(ctx,scenario){
  const events=[];
  let db;
  try{
    db=await ledger(ctx);
    await withWebApp(ctx,async page=>{
      try{await open(page,ctx,db,events);await scenario(page,ctx,db,events);}
      catch(error){
        writeFileSync(join(ctx.output,'page.txt'),await page.locator('body').innerText());
        await page.screenshot({path:join(ctx.output,'failed.png')});
        throw error;
      }
    });
  }catch(error){
    writeFileSync(join(ctx.output,'failure.log'),error.stack??String(error));
    throw error;
  }finally{
    writeFileSync(join(ctx.output,'traffic.json'),JSON.stringify(events,null,2));
    db?.close();
  }
}
export const happy=ctx=>run(ctx,success);
export const failure=ctx=>run(ctx,invalid);
