import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const amount=page=>page.getByLabel('Amount',{exact:true});
const picker=page=>page.locator('.receipt-picker input');
const endpoint='https://api.openai.com/v1/chat/completions';
const identity={userId:'owner',ledgerId:'personal'};
const names=['image','text','confirmed','configurationRevision','contentType'].sort();

async function syntheticImage(page) {
  const base64=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=850;canvas.height=460;
    const g=canvas.getContext('2d');
    g.fillStyle='white';g.fillRect(0,0,canvas.width,canvas.height);
    g.font='bold 46px Arial';g.fillStyle='black';
    ['COFFEE SHOP','2026-11-20','TOTAL CAD 12.50','PRIVATE OCR CANARY'].forEach((row,i)=>g.fillText(row,56,90+i*95));
    return canvas.toDataURL().split(',')[1];
  });
  return {name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')};
}

async function database(vite,ctx,log) {
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {readOcrConfiguration,saveOcrConfiguration}=await vite.ssrLoadModule('/worker/receipt-ocr-settings.ts');
  const {runReceiptOcr}=await vite.ssrLoadModule('/worker/receipt-ocr-run.ts');
  const fixture=createSqliteD1Fixture();
  const {db}=fixture,secret='ab'.repeat(32);
  try {
    await saveOcrConfiguration(db,identity,{provider:'openai',model:'qa-vision',endpoint,credential:'synthetic-only'},secret);
    const config=await readOcrConfiguration(db,identity);
    const fetcher=async(url,init)=>{
      const body=JSON.parse(init.body);
      const [prompt,image]=body.messages[0].content;
      log.provider.push({approvedDestination:url===endpoint,model:body.model,image:image.image_url.url===log.expectedImage,
        single:body.messages.length===1,noText:!prompt.text.includes('CANARY'),tokens:body.max_completion_tokens});
      const reply={merchant:'Coffee Shop',date:'2026-11-20',amount:'13.50',currency:'CAD'};
      return Response.json({choices:[{message:{content:JSON.stringify(reply)}}]});
    };
    const scan=body=>runReceiptOcr(db,identity,body,{secret,origin:ctx.origin,fetcher});
    return {...fixture,config,scan};
  }catch(error){fixture.close();throw error;}
}

async function mount(page,ctx,store,log){
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':ctx.fixture.owners[0],'X-Ledger-Id':ctx.fixture.ledgers[0].ledgerId};
  await page.route(ctx.origin+'/api/analysis/**',async route=>{
    const request=route.request();
    const reply=json=>route.fulfill({headers,json});
    if(request.url().endsWith('/configuration'))return reply(store.config);
    if(!request.url().endsWith('/ocr/scan'))return route.abort();
    const body=request.postDataJSON();
    log.uploads.push({keys:Object.keys(body).sort(),revision:body.configurationRevision===store.config.revision,
      confirmed:body.confirmed,localTotal:body.text.includes('12.50'),contentType:body.contentType});
    await reply(await store.scan(body));
  });
  await page.route(ctx.origin+'/api/analysis',route=>route.fulfill({headers,json:{configurations:[]}}));
  const response=await page.goto(ctx.origin+'/app?view=transactions');
  ctx.check('web host uses deployed CSP',response.headers()['content-security-policy'],
    readFileSync('public/_headers','utf8').match(/Content-Security-Policy:\s*(.+)/i)[1]);
  await button(page,'Add transaction').click();
  await amount(page).waitFor();
  await page.locator('.receipt-scan details button').last().waitFor({state:'attached'});
}

async function capture(page,ctx,name){
  const surface=page.locator('.receipt-scan');
  await page.evaluate(()=>document.fonts.ready);
  await surface.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,name+'.txt'),await page.locator('.manual-form').ariaSnapshot());
  const fit=await surface.evaluate(node=>({
    width:node.clientWidth,scroll:node.scrollWidth,viewport:innerWidth,document:document.documentElement.scrollWidth,
    overflow:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
      .slice(0,20).map(el=>[el.tagName,el.className?.toString(),el.getBoundingClientRect().right]),
  }));
  writeFileSync(join(ctx.output,name+'-layout.json'),JSON.stringify(fit,null,2));
  if(name!=='failed')ctx.check(name+' fits viewport',fit.scroll<=fit.width&&fit.document<=fit.viewport,true);
}

async function chooseImage(page,image){
  await picker(page).setInputFiles(image);
  await button(page,'Analyze receipt image').waitFor({timeout:30000});
}
async function consent(page,accept){
  const dialog=page.waitForEvent('dialog');
  const click=button(page,'Analyze receipt image').click();
  const prompt=await dialog;
  if(accept)await prompt.accept();else await prompt.dismiss();
  await click;
  return prompt.message();
}
async function success(page,ctx,image,log) {
  await chooseImage(page,image);
  ctx.check('local OCR typed amount',await amount(page).inputValue(),'12.50');
  ctx.check('no implicit upload',log.uploads.length,0);
  const currency=page.locator('.receipt-currency');
  ctx.check('currency confirmation has a full size target',await currency.evaluate(label=>label.offsetHeight>=48&&label.querySelector('input').offsetWidth===20),true);
  await capture(page,ctx,'local-review');
  const message=await consent(page,true);
  ctx.check('image consent discloses provider categories and charges',
    [endpoint,'active category names','charges may apply'].every(v=>message.includes(v)),true);
  await button(page,'Check amount').waitFor();
  ctx.check('conflict clears unedited amount',await amount(page).inputValue(),'');
  ctx.check('only explicit fields sent to ledger',log.uploads,[{keys:names,revision:true,confirmed:true,localTotal:true,contentType:'image/png'}]);
  ctx.check('one authorized image and no OCR text sent to provider',log.provider,
    [{approvedDestination:true,model:'qa-vision',image:true,single:true,noText:true,tokens:1024}]);
  await capture(page,ctx,'conflict');
  await button(page,'Check amount').click();
  ctx.check('review focuses amount',await amount(page).evaluate(el=>el===document.activeElement),true);
  await amount(page).fill('17.35');
  const merchant=page.getByLabel('Description',{exact:true});
  await merchant.fill('Edited shop');
  await chooseImage(page,image);
  ctx.check('rescan preserves both edits',[await amount(page).inputValue(),await merchant.inputValue()],['17.35','Edited shop']);
  ctx.check('fresh approval required',await consent(page,false),message);
  ctx.check('declined rescan was not sent',log.uploads.length,1);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await capture(page,ctx,'edited-rescan');
  await button(page,'Enter manually').click();
}

async function adverse(page,ctx,image,log){
  await amount(page).fill('17.35');
  await page.setViewportSize({width:320,height:720});
  await picker(page).focus();
  await picker(page).dispatchEvent('cancel');
  ctx.check('cancel returns focus to amount',await amount(page).evaluate(el=>el===document.activeElement),true);
  await picker(page).setInputFiles({name:'wrong.txt',mimeType:'text/plain',buffer:Buffer.from('malformed')});
  await page.getByText('Choose an image smaller than 10 MB.').waitFor();
  await capture(page,ctx,'manual-recovery');
  await button(page,'Enter manually').click();
  await picker(page).setInputFiles(image);
  await button(page,'Enter manually').click();
  await page.locator('.receipt-preview').waitFor({state:'detached'});
  ctx.check('interrupted scan keeps draft',await amount(page).inputValue(),'17.35');
  await chooseImage(page,image);
  await consent(page,false);
  await button(page,'Enter manually').click();
  ctx.check('manual fallback keeps amount and focus',await amount(page).evaluate(el=>[el.value,el===document.activeElement]),['17.35',true]);
  ctx.check('no uploads on fallback',[log.uploads.length,log.provider.length],[0,0]);
  await capture(page,ctx,'manual-return');
}

async function locales(page,ctx) {
  let language='en',revision=ctx.fixture.revision;
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':ctx.fixture.owners[0],'X-Ledger-Id':ctx.fixture.ledgers[0].ledgerId};
  await page.route(ctx.origin+'/api/account/language',route=>route.fulfill({headers,json:{language,revision}}));
  const labels=new Set();
  for(language of ['en','zh-Hans','zh-Hant','ja','fr','es']){
    revision++;
    await page.reload();
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('button.shell-add').click();
    const scan=page.locator('.receipt-picker');
    await scan.waitFor();
    labels.add(await scan.innerText());
    ctx.check('picker target '+language,await scan.evaluate(el=>el.offsetWidth>=48&&el.offsetHeight>=48),true);
    await capture(page,ctx,'narrow-'+language);
    if(language==='en'||language==='zh-Hans'){
      await page.emulateMedia({colorScheme:'dark',forcedColors:'active',reducedMotion:'reduce'});
      const style=await page.addStyleTag({content:'html {font-size:200% !important}'});
      await capture(page,ctx,'large-'+language);
      const heading=page.locator('.transactions-page .compact-page-title');
      await heading.evaluate(el=>el.scrollIntoView({block:'center'}));
      const title=await heading.boundingBox(),add=await page.locator('button.shell-add').boundingBox();
      ctx.check('large heading clears Add '+language,title.y>=add.y+add.height&&title.x+title.width<=320,true);
      await page.screenshot({path:join(ctx.output,'heading-'+language+'.png')});
      await style.evaluate(el=>el.remove());
      await page.emulateMedia({colorScheme:'light',forcedColors:'none',reducedMotion:'reduce'});
    }
  }
  ctx.check('all picker labels translated',labels.size,6);
}

function contracts(ctx){
  const report=join(ctx.output,'contracts.json');
  const suites=['mobile-receipt-safety','mobile-manual-account-state','receipt-consent-web','receipt-ocr-web','receipt-ocr-run'];
  const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run',...suites.map(name=>'tests/'+name+'.test.ts'),
    '--maxWorkers=2','--reporter=json','--outputFile='+report],{encoding:'utf8',timeout:120000});
  writeFileSync(join(ctx.output,'contracts.log'),run.stdout+run.stderr);
  ctx.check('contract exit',run.status,0);
  const results=JSON.parse(readFileSync(report,'utf8')).testResults;
  ctx.check('all contract suites passed',results.filter(suite=>suite.status==='passed').length,suites.length);
  const tests=results.flatMap(suite=>suite.assertionResults).filter(test=>test.status==='passed');
  for(const outcome of ['permission_denied','unavailable','scanner_offline','malformed','cancel']){
    ctx.check('Android recovery after '+outcome,tests.some(test=>test.title.includes('after a '+outcome+' rescan')),true);
  }
}

async function checkPrivacy(page,ctx,store,log){
  const retained=await page.evaluate(async()=>({
    files:document.querySelector('.receipt-picker input').files.length,
    cache:await caches.keys(),db:(await indexedDB.databases()).map(({name})=>name),
    storage:JSON.stringify([localStorage,sessionStorage]),
  }));
  ctx.check('file input cleared',retained.files,0);
  ctx.check('no app cache entries or OCR databases',[retained.cache,retained.db],[[],[]]);
  ctx.check('no receipt in storage or logs',log.leaks===0&&!/CANARY|data:image|iVBORw0KGgo/.test(retained.storage),true);
  ctx.check('manual return removes upload action',await button(page,'Analyze receipt image').count(),0);
  const memory=await store.db.prepare('SELECT COUNT(*) AS count FROM pulse_memory').first();
  ctx.check('no personalization writes',memory.count,0);
  ctx.check('no uncaught browser errors',log.pageErrors,0);
}

async function run(ctx,journey){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={uploads:[],provider:[],leaks:0,pageErrors:0};
  let store;
  try{
    store=await database(vite,ctx,log);
    await withWebApp(ctx,async page=>{
      page.on('console',event=>{if(/CANARY|data:image|iVBORw0KGgo/.test(event.text()))log.leaks++;});
      page.on('pageerror',()=>log.pageErrors++);
      try {
        await mount(page,ctx,store,log);
        const image=await syntheticImage(page);
        log.expectedImage='data:image/png;base64,'+image.buffer.toString('base64');
        await journey(page,ctx,image,log);
        await checkPrivacy(page,ctx,store,log);
        if(journey===adverse)await locales(page,ctx);
      }catch(error){await capture(page,ctx,'failed').catch(()=>{});throw error;}
    },{singleProcess:false});
    contracts(ctx);
  }catch(error){
    writeFileSync(join(ctx.output,'failed.log'),String(error.stack).replace(/data:image[^\s]+/g,'[removed]'));throw error;
  }finally{
    delete log.expectedImage;
    store?.close();await vite.close();
    writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,success);
export const failure=ctx=>run(ctx,adverse);
