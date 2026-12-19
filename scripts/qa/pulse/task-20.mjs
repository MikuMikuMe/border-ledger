import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

async function database(vite,fixture){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {seedTenants,OWNER_LEDGER:owner}=await vite.ssrLoadModule('/tests/helpers/tenants.ts');
  const {writeTransaction,originalTransaction}=await vite.ssrLoadModule('/worker/transaction-activity.ts');
  const {listDeletedTransactions}=await vite.ssrLoadModule('/worker/transaction-overrides.ts');
  const {db,close}=createSqliteD1Fixture();
  await seedTenants(db);
  await db.prepare("INSERT INTO account_currencies (account_id,currency,ledger_id) VALUES ('owner-account','CNY','personal')").run();
  const data=projection(fixture);
  data.accounts=[{id:'owner-account',name:'Everyday',institution:'Example Bank',currency:'CAD',kind:'chequing',currencies_json:'["CAD","CNY"]'}];
  for(const row of data.transactions){
    await db.prepare(`INSERT INTO transactions(id,ledger_id,account_id,date,merchant,amount_minor,currency,category,kind,status,source,fingerprint)
      VALUES(?,'personal','owner-account',?,?,?,?,?,?,'confirmed','statement',?)`)
      .bind(row.id,row.date,row.merchant,-row.amount_minor,row.currency,row.category,row.kind,row.fingerprint).run();
  }
  const read=async()=> (await db.prepare(`SELECT t.*,coalesce((SELECT MAX(revision) FROM annotation_revisions a
    WHERE a.ledger_id=t.ledger_id AND a.transaction_id=t.id),0) AS annotation_revision FROM effective_transactions t
    WHERE t.ledger_id='personal' ORDER BY t.date DESC,t.id DESC`).all()).results;
  return {db,data,read,close,write:(action,input)=>writeTransaction(db,owner,action,input),
    original:input=>originalTransaction(db,owner,input),deleted:()=>listDeletedTransactions(db,owner)};
}

async function mutate({path,request,respond},{store,adverse,log}){
    const action=path.split('/').at(-1),body=request.postDataJSON();
    if(adverse&&!log.writes.length)await store.write('edit',{...body,requestId:'another-operation-1',merchant:'Competing edit',amount:'19.83'});
    log.writes.push({action,body});
    try{return respond(await store.write(action,body));}
    catch(error){
      if(error.constructor.name!=='ManualTransactionConflict')throw error;
      return respond({code:'revision_conflict',error:'Record changed'},409);
    }
}

async function routeActivity(page,{origin,fixture},{store,adverse,log}){
  const lookup=responses(fixture,store.data),state={revision:fixture.revision};
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const respond=(json,status=200)=>route.fulfill({headers,json,status});
    if(path==='/api/transactions')return respond({transactions:await store.read()});
    if(path==='/api/transactions/original')return respond(await store.original(request.postDataJSON()));
    if(path==='/api/transactions/deleted')return respond({items:await store.deleted()});
    if(!path.startsWith('/api/transactions/by-id/'))return respond(lookup(url,state)??{});
    return mutate({path,request,respond},{store,adverse,log});
  });
  await page.goto(origin+'/app?view=transactions');
  await page.locator('.activity-record').first().waitFor();
}

async function capture(page,output,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function processEdit(page,ctx,adverse,log){
  const {check,output}=ctx;
  const search=page.getByRole('textbox',{name:'Search transactions'});
  await search.fill('Juniper');
  const row=page.locator('.activity-record .transaction-open').first();
  await row.waitFor();
  check('ordinary rows skip confirmed labels',await page.locator('.activity-record .state-badge').count(),0);
  check('category symbol visible',await row.locator('.category-tile').isVisible(),true);
  await capture(page,output,'filtered');
  await row.press('Enter');
  await button(page,'Edit transaction').click();
  const draft=page.getByLabel('Description',{exact:true});
  await draft.fill('Juniper revised');
  await page.getByLabel('Amount',{exact:true}).fill('12.34');
  await button(page,'Save transaction').click();
  if(adverse){
    await page.getByText('Competing edit',{exact:false}).waitFor();
    check('conflict keeps draft',await draft.inputValue(),'Juniper revised');
    check('save requires fresh approval',await button(page,'Save transaction').isDisabled(),true);
    check('no implicit conflict replay',log.writes.length,1);
    await capture(page,output,'conflict');
    await button(page,'Keep my draft').click();
    await button(page,'Save transaction').click();
  }
  await page.locator('dialog[open]').waitFor({state:'detached'});
  check('search restored after edit',await search.inputValue(),'Juniper');
  check('latest revision used',log.writes.at(-1).body.expectedRevision,adverse?1:0);
  const edited=page.locator('.activity-record').filter({hasText:'Juniper revised'});
  await edited.waitFor();
  check('edited signed value',await edited.locator('.record-amount').innerText(),'-12.34 CAD');
  await edited.locator('button').click();
  await page.getByText('Original transaction',{exact:true}).click();
  const original=page.locator('dialog details').getByText(/Juniper Bakery/);
  await original.waitFor();
  const category=log.writes.at(-1).body.category;
  check('classification visible on current payment',await page.locator('dialog').getByText(category,{exact:true}).isVisible(),true);
  check('original omits mutable classification',(await original.innerText()).includes(category),false);
  await capture(page,output,'comparison');
}

async function recover(page,ctx,store,log){
  const {check,output}=ctx;
  await button(page,'Delete transaction').click();
  await button(page,'Cancel').click();
  check('cancel does not delete',log.writes.length,1);
  await button(page,'Delete transaction').click();
  await button(page,'Delete').click();
  await page.locator('dialog[open]').waitFor({state:'detached'});
  const edited=page.locator('.activity-record').filter({hasText:'Juniper revised'});
  check('deleted row removed',await edited.count(),0);
  await store.db.prepare("UPDATE transaction_overrides SET deleted_at=datetime('now','-365 days','+12 seconds') WHERE transaction_id=?").bind(log.writes[0].body.transactionId).run();
  await button(page,'Recently deleted').click();
  await button(page,'Restore').waitFor();
  await capture(page,output,'recovery');
  await button(page,'Restore').click();
  await page.getByText('No recently deleted transactions.').waitFor();
  await button(page,'Close').click();
  await edited.waitFor();
  check('restore returned edited amount',await edited.locator('.record-amount').innerText(),'-12.34 CAD');
  check('one write per approval',log.writes.map(row=>row.action),['edit','delete','restore']);
}

async function verifyReturn(page,{check,output}){
  await page.getByRole('textbox',{name:'Search transactions'}).fill('');
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const row=page.locator('.activity-record .transaction-open').nth(14);
  await row.evaluate(node=>node.scrollIntoView({block:'center'}));
  await row.focus();
  const scroll=await page.evaluate(()=>scrollY);
  check('scrolled beyond top',scroll>0,true);
  await row.press('Enter');
  await button(page,'Edit transaction').waitFor();
  await page.goBack();
  await page.locator('dialog[open]').waitFor({state:'detached'});
  check('exact scroll restored',await page.evaluate(()=>scrollY),scroll);
  check('keyboard focus restored',await row.evaluate(node=>node===document.activeElement),true);
  check('narrow viewport contains activity',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await capture(page,output,'narrow-return');
}

function contracts({output,check}){
  const report=join(output,'contracts.json');
  const result=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-activity.test.ts',
    'tests/transaction-editor.test.ts','tests/transaction-flow.test.ts','tests/recently-deleted.test.ts',
    '--reporter=json','--outputFile='+report],{encoding:'utf8',timeout:90000});
  writeFileSync(join(output,'contracts.log'),result.stdout+result.stderr);
  check('contract runner completed',result.status,0);
  const {testResults}=JSON.parse(readFileSync(report,'utf8'));
  check('all four suites passed',testResults.filter(file=>file.status==='passed').length,4);
  const passed=testResults.flatMap(file=>file.assertionResults).filter(row=>row.status==='passed');
  for(const needle of ['annotation reclassifies','inside 365 days','+0 seconds','-1 seconds','competing edits','concurrent change']){
    check('verified '+needle.replace('+','plus '),passed.some(row=>row.title.includes(needle)),true);
  }
}

async function run(ctx,adverse){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={writes:[],errors:[]};
  let store;
  try{
    store=await database(vite,ctx.fixture);
    await withWebApp(ctx,async page=>{
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await routeActivity(page,ctx,{store,adverse,log});
        await processEdit(page,ctx,adverse,log);
        if(!adverse){await recover(page,ctx,store,log);await verifyReturn(page,ctx);}
        ctx.check('no uncaught browser errors',log.errors,[]);
      }catch(error){await capture(page,ctx.output,'failed');throw error;}
    });
    contracts(ctx);
  }catch(error){
    writeFileSync(join(ctx.output,'failed.log'),String(error.stack));throw error;
  }finally{
    store?.close();await vite.close();
    writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
