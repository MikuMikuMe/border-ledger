import {spawnSync} from 'node:child_process';
import {createServer} from 'vite';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {withWebApp} from './web-host.mjs';

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const save=(ctx,name,value)=>writeFileSync(join(ctx.output,name),value);
const capture=({ctx,page},name)=>page.screenshot({path:join(ctx.output,name+'.png')});

function contracts(ctx,scenario){
  const report=join(ctx.output,'contracts.json');
  const args=['node_modules/vitest/vitest.mjs','run','tests/generated-icons.test.ts','tests/icon-generation.test.ts',
    '-t','Generated icons '+scenario+'|Icon generation state','--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:90000});
  save(ctx,'contracts.log',[JSON.stringify(args),run.stdout,run.stderr].join('\n'));
  ctx.check('Worker SQL and editor tests ran',run.status,0);
  const tests=JSON.parse(readFileSync(report)).testResults.flatMap(file=>file.assertionResults).filter(t=>t.status==='passed');
  ctx.check('exact contract count',tests.length>=(scenario==='happy'?16:26),true);
  for(const test of tests)ctx.check(test.title.replace(/[^\w -]/g,'').slice(0,80),test.status,'passed');
}

const PRIVATE=/Sephora|Rent|30\.00|CAD|categoryId|ledgerId|merchant|receipt|screenshot/;
function egressError(log){log.errors.push('Unexpected egress');return Error('Unexpected egress');}
function providerResult(drawing,body,tools){
  if(tools)return {type:'image_generation_call',result:drawing(),status:'completed'};
  return {type:'message',role:'assistant',status:'completed',
    content:[{type:'output_text',text:JSON.stringify({key:'key',reason:'Keys open the front door.'})}]};
}
function checkedBody(url,init,log,catalog){
  if(url!=='https://api.openai.com/v1/responses')throw egressError(log);
  const body=JSON.parse(init.body);
  const inspected=body.tools?init.body:init.body.replace('Choose one icon key from '+catalog+'.','');
  if(PRIVATE.test(inspected))throw egressError(log);
  return body;
}
async function providerDelay(concept,log){ if(concept==='delay')await new Promise(resolve=>{log.resume=resolve;}); }
function provider(drawing,log,catalog){
  return async(url,init)=>{
    const body=checkedBody(url,init,log,catalog);
    const concept=body.input.split('Concept: ').at(-1);
    log.sent.push([concept,body.tools?.[0].type??'text']);
    await providerDelay(concept,log);
    if(init.signal.aborted)return Response.json({error:{code:'aborted'}},{status:499});
    if(concept==='refuse')return Response.json({error:{code:'content_policy_violation'}},{status:400});
    return Response.json({object:'response',status:'completed',model:body.model,output:[providerResult(drawing,body,body.tools)]});
  };
}

function allowAi(page,log){ page.removeAllListeners('dialog'); page.on('dialog',dialog=>{log.consent=(log.consent??0)+1;void dialog.accept();}); }

async function localRoutes(vite,{page,ctx,log},sql){
  const {handleAiApi}=await vite.ssrLoadModule('/worker/ai-http.ts');
  const {handleCategoryApi}=await vite.ssrLoadModule('/worker/category-http.ts');
  const {seedTenants,OWNER_LEDGER:context}=await vite.ssrLoadModule('/tests/helpers/tenants.ts');
  const {drawing}=await vite.ssrLoadModule('/tests/helpers/icon-drawing.ts');
  const {symbols}=await vite.ssrLoadModule('/shared/category-symbols.ts');
  const {db}=sql;
  await seedTenants(db);
  const route={db,context,root:'/api/analysis',sessionKey:'isolated-local',web:{issuer:'https://access.example.com',subject:'owner-subject'},
    env:{origin:ctx.origin,secret:'ab'.repeat(32),fetcher:provider(drawing,log,symbols.map(symbol=>symbol.key).join(', '))}};
  const forward=(url,method,body)=>{
    const request=new Request(url,{method,body,headers:{'content-type':'application/json','Cf-Access-Jwt-Assertion':'isolated-owner'}});
    if(new URL(url).pathname.startsWith('/api/categories'))return handleCategoryApi(request,db,context,{root:'/api/categories',sessionKey:route.sessionKey});
    return handleAiApi(request,route);
  };
  const setup=await forward(ctx.origin+'/api/analysis/configuration','PUT',JSON.stringify({provider:'openai',
    endpoint:'https://api.openai.com/v1/chat/completions',model:'gpt-6-luna',credential:'synthetic-only'}));
  ctx.check('isolated provider setup',setup.status,200);
  const seeded=await db.prepare('SELECT revision FROM ai_credentials WHERE ledger_id=? AND user_id=? AND provider=?').bind(context.ledgerId,context.userId,'openai').first('revision');
  ctx.check('isolated provider revision seeded',typeof seeded,'string');
  await db.prepare('INSERT OR IGNORE INTO pulse_settings(ledger_id,user_id) VALUES(?,?)').bind(context.ledgerId,context.userId).run();
  await db.prepare('INSERT OR REPLACE INTO pulse_sharing(ledger_id,user_id,provider,configuration_revision,merchant_summary,transaction_details) VALUES(?,?,?,?,1,1)')
    .bind(context.ledgerId,context.userId,'openai',seeded).run();
  ctx.check('isolated Rent category created',(await forward(ctx.origin+'/api/categories','POST','{"name":"Rent"}')).status,201);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':ctx.fixture.owners[0],'X-Ledger-Id':ctx.fixture.ledgers[0].ledgerId};
  const api=async intercepted=>{
    const request=intercepted.request();
    const result=await forward(request.url(),request.method(),request.postData()??undefined);
    if(!result)throw Error('Unexpected local route '+request.url());
    log.requests.push([new URL(request.url()).pathname,result.status]);
    await intercepted.fulfill({status:result.status,json:await result.json(),headers});
  };
  await page.route(ctx.origin+'/api/categories**',api);
  await page.route(ctx.origin+'/api/analysis/pulse',api);
  await page.route(ctx.origin+'/api/analysis',api);
}

async function openChooser({page,ctx,log}){
  await page.locator('.nav-item').filter({hasText:/Transactions|Activity/}).first().click();
  await button(page,'Add transaction').first().click();
  await page.locator('.manual-form input[inputmode=decimal]').fill('30.00');
  await page.locator('.manual-form').getByLabel('Merchant',{exact:true}).fill('Sephora');
  await page.locator('.draft-category input').fill('Rent');
  await page.getByRole('option',{name:'Rent',exact:true}).click();
  await button(page,'Change category icon').click();
  await page.locator('.category-icon-preview [data-icon=house]').waitFor();
  ctx.check('no automatic provider call',log.sent,[]);
  await capture({page,ctx},'chooser');
}

async function review({page,ctx},concept){
  await page.getByRole('button',{name:/^Generate an icon/}).click();
  const input=page.getByLabel('Icon concept');
  ctx.check('generic default concept',await input.inputValue(),'House');
  await input.fill(concept);
  await button(page,'Send to OpenAI').click();
  await button(page,'Technical details').waitFor();
  const panel=await page.locator('.category-icon-panel').innerText();
  const prompt='Draw one centered monochrome outline icon with thick even lines about 80 pixels wide, round joins and wide gaps on transparent background. No words, brands, gradients or shadows. Concept: '+concept;
  for(const name of ['OpenAI may charge','Access is unverified','gpt-6-luna','gpt-image-2.5-flare','https://api.openai.com/v1/responses',concept,'No reference image']){
    ctx.check('review discloses '+name.replace(/[^a-zA-Z0-9]/g,' '),panel.includes(name),true);
  }
  ctx.check('private fields absent',/Rent|Sephora|30\.00|CAD/.test(panel),false);
  ctx.check('exact prompt visible',panel.includes(prompt),true);
  ctx.check('collapsed settings',/max_output_tokens|1024x1024|Output limit/.test(panel),false);
  await capture({page,ctx},'approval-'+concept);
  await expandReview({page,ctx},concept);
}
async function expandReview({page,ctx},concept){
  const details=button(page,'Technical details');
  ctx.check('details start collapsed',await details.getAttribute('aria-expanded'),'false');
  await details.press('Enter');
  ctx.check('details keyboard expansion',await details.getAttribute('aria-expanded'),'true');
  const lines=await page.locator('.category-icon-settings').innerText();
  ctx.check('all request settings',lines.split('\n'),['Generate image · 1024x1024 PNG','Background · Transparent','Quality · Low','Time limit · 90 s','Output limit · 4096 tokens']);
  await capture({page,ctx},'details-'+concept);
  await details.press('Space');
  ctx.check('details close',await details.getAttribute('aria-expanded'),'false');
}
async function inspect({page,ctx}){
  const boxes=await page.locator('.category-mask-samples .category-icon-mask').evaluateAll(nodes=>nodes.map(node=>{
    const css=getComputedStyle(node);
    return [node.clientWidth,node.clientHeight,css.maskImage.startsWith('url("data:image/png;base64,')];
  }));
  ctx.check('only local alpha masks in both palettes',boxes.map(([, ,ok])=>ok),[true,true,true,true]);
  const sheet=page.getByRole('dialog',{name:'Category icon',exact:true});
  ctx.check('sheet fits viewport',await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
}
async function happyPath(session){
  const {page,ctx,log,assets}=session;
  await review(session,'cottage');
  ctx.check('preview is free',log.sent.length,0);
  await button(page,'Send to OpenAI').press('Enter');
  await button(page,'Use icon').waitFor();
  ctx.check('one hosted request',log.sent,[['cottage','image_generation']]);
  ctx.check('no persisted draft',await assets(),0);
  ctx.check('comparison labels saved icon',await page.getByText('Current icon',{exact:true}).isVisible(),true);
  ctx.check('saved house retained during comparison',await page.locator('.category-icon-preview [data-icon=house]').count(),1);
  ctx.check('visual check required',await button(page,'Use icon').isDisabled(),true);
  await inspect(session);await capture(session,'light');
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:760});
  await inspect(session);await capture(session,'dark');
  await page.getByRole('checkbox',{name:'No logos or text'}).check();
  await button(page,'Use icon').click();
  await page.locator('.category-picker > .category-icon-trigger [data-icon=house] .category-icon-mask,.category-picker > .category-icon-trigger .category-icon-mask').waitFor();
  ctx.check('accepted revision',await assets(),1);
  await capture(session,'saved');
  await button(page,'Change category icon').click();
  await page.locator('.category-icon-panel').waitFor();
  await button(page,'Delete custom icon').click();
  ctx.check('delete confirmation warns',await page.locator('.category-icon-panel').innerText().then(text=>text.includes('Done will delete this icon')),true);
  await button(page,'Delete custom icon').click();
  await button(page,'Done').waitFor();
  await button(page,'Done').click();
  await page.locator('.category-picker > .category-icon-trigger [data-icon=house] svg').waitFor();
  ctx.check('delete discards stored mask',await assets(),0);
  await button(page,'Change category icon').click();
  await button(page,'Suggest a preset').click();
  ctx.check('preset default concept',await page.getByLabel('Icon concept').inputValue(),'House');
  await button(page,'Send to OpenAI').click();
  await button(page,'Technical details').waitFor();
  await button(page,'Send to OpenAI').click();
  await page.getByText('Keys open the front door.').waitFor();
  await button(page,'Use icon').click();
  await page.locator('.category-icon-preview [data-icon=key]').waitFor();
  await button(page,'Done').click();
  await page.locator('.category-picker > .category-icon-trigger [data-icon=key]').waitFor();
  ctx.check('one approved suggestion',log.sent.at(-1),['House','text']);
}
async function failurePath(session){
  const {page,ctx,log,assets}=session;
  await review(session,'cottage');
  await page.keyboard.press('Escape');
  ctx.check('back from approval keeps chooser',await page.getByLabel('Search icons').count(),1);
  ctx.check('cancel before approval sends nothing',log.sent,[]);
  await review(session,'delay');
  await button(page,'Send to OpenAI').click();
  await button(page,'Stop').waitFor();
  const deadline=Date.now()+5000;
  while(!log.resume && Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));
  if(!log.resume)throw Error('Delayed call never started');
  await button(page,'Stop').click();
  log.resume();
  await page.getByText(/Stopped waiting/).waitFor();
  await capture(session,'stopped');
  await button(page,'Try again').click();
  ctx.check('no automatic retry',log.sent.length,1);
  await page.getByLabel('Icon concept').fill('refuse');
  await button(page,'Send to OpenAI').click();
  await button(page,'Technical details').waitFor();
  await button(page,'Send to OpenAI').click();
  await page.getByText('The provider declined this request.').waitFor();
  await capture(session,'refused');
  await button(page,'Keep current').click();
  await page.keyboard.press('Escape');
  ctx.check('no abandoned assets',await assets(),0);
  ctx.check('only explicitly confirmed operations',log.sent.length,2);
  ctx.check('previous icon retained',await page.locator('.category-picker > .category-icon-trigger [data-icon=house] svg').count(),1);
  ctx.check('keyboard returns to opener',await page.locator('.category-icon-trigger:focus').count(),1);
}

async function run(ctx,scenario){
  contracts(ctx,scenario);
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={sent:[],requests:[],errors:[]};
  let sql;
  try{
    const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
    sql=createSqliteD1Fixture();
    const assets=()=>sql.db.prepare('SELECT count(*) AS n FROM category_icon_assets').first('n');
    await withWebApp(ctx,async page=>{
      const session={page,ctx,log,assets};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await localRoutes(vite,session,sql);
        allowAi(page,log);
        await openChooser(session);
        await (scenario==='happy'?happyPath:failurePath)(session);
        ctx.check('draft amount retained',await page.locator('.manual-form input[inputmode=decimal]').inputValue(),'30.00');
        ctx.check('draft merchant retained',await page.locator('.manual-form').getByLabel('Merchant',{exact:true}).inputValue(),'Sephora');
        ctx.check('no browser errors',log.errors,[]);
      }catch(error){
        log.resume?.();
        if(!page.isClosed())await capture(session,'failed');
        throw error;
      }
    });
  }catch(error){save(ctx,'failed.log',String(error.stack));throw error;}
  finally{sql?.close();await vite.close();save(ctx,'observations.json',JSON.stringify(log,null,2));}
}
export const happy=ctx=>run(ctx,'happy');
export const failure=ctx=>run(ctx,'failure');
