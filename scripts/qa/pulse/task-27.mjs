import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const webHeader='Date,Merchant,Category,Source,State,Amount,Currency,Note';
const nativeHeader='Id,AccountId,Date,Merchant,Category,Kind,Status,Source,AmountMinor,Currency,Note,Fingerprint,BankReference';
const statement=['Posted Date,Details,Value,CCY,BankSourceId,BankRowId',
  '2026-03-08,Maple Cafe,-12.95,CAD,bank,one','2026-03-09,Page One,-88.00,CNY,bank,two',
  '2026-03-10,Refund,10.00,CNY,bank,three'].join('\n');
const file=(name,csv)=>({name,mimeType:'text/csv',buffer:Buffer.from(csv)});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const write=(ctx,name,data)=>writeFileSync(join(ctx.output,name),data);
const input=page=>page.locator('#statement-import input');
const choose=(page,csv=statement)=>input(page).setInputFiles(file('statement.csv',csv));

async function database(vite){
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const {seedTenants,tenantOwner,OWNER_LEDGER}=await vite.ssrLoadModule('/tests/helpers/tenants.ts');
  const {commitStatementRows}=await vite.ssrLoadModule('/worker/reconciliation-store.ts');
  const {validateImportPayload}=await vite.ssrLoadModule('/worker/validation.ts');
  const {createLedgerExportResponse}=await vite.ssrLoadModule('/worker/mobile-export.ts');
  const {parseStatementCsv}=await vite.ssrLoadModule('/src/domain/imports.ts');
  const {db,close}=createSqliteD1Fixture();
  const query=async sql=>(await db.prepare(sql).all()).results;
  try{
    await seedTenants(db);
    await db.prepare("INSERT INTO account_currencies(account_id,currency,ledger_id) VALUES ('owner-account','CNY','personal')").run();
    const now=new Date();
    await db.prepare("UPDATE owner_session_families SET created_at=? WHERE id='owner-family'").bind(now.toISOString()).run();
    async function publish(body){
      const parsed=validateImportPayload(body);
      if(parsed.error)throw Error(parsed.error);
      const {accountId,fileSha256,operationId,filename,transactions}=parsed;
      const rows=transactions.map(row=>({...row,accountId,sourceIdentity:{...row.sourceIdentity,accountId,fileSha256}}));
      return commitStatementRows(db,OWNER_LEDGER,{importId:operationId,operationId,filename,accountId,fileSha256,rows});
    }
    async function exportFile(currency){
      const request=currency?{selection:'current_filter',filters:{currency}}:{selection:'all',filters:{}};
      const reply=await createLedgerExportResponse(db,tenantOwner(OWNER_LEDGER),{now:()=>now},request);
      return {text:await reply.text(),count:Number(reply.headers.get('x-worker-exported-rows'))};
    }
    return {db,query,publish,exportFile,parseStatementCsv,close};
  }catch(error){close();throw error;}
}

async function handlePost({route,reply,sql,log,adverse},path){
  const body=route.request().postDataJSON();
  if(path==='/api/analysis/pulse'){
    if(isDeepStrictEqual(body,{operation:'read',version:1}))return reply({});
  }
  if(path!=='/api/imports/commit')throw Error('Unexpected request '+path);
  if(log.rejectChanged){
    log.changed={different:body.operationId!==log.posts[0].operation,account:body.accountId};
    return reply({accepted:0,duplicates:0,needsReview:0});
  }
  const {accepted,duplicates,needsReview}=await sql.publish(body);
  log.posts.push({accepted,duplicates,account:body.accountId,operation:body.operationId});
  if(adverse&&log.posts.length===1)return route.abort('failed');
  return reply({accepted,duplicates,needsReview});
}

async function routes({page,ctx,sql,log,adverse}){
  const fallback=responses(ctx.fixture,projection(ctx.fixture));
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(ctx.origin+'/api/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    const reply=(json,status=200)=>route.fulfill({json,status,headers});
    try{
      if(req.method()==='POST')return await handlePost({route,reply,sql,log,adverse},path);
      if(req.method()!=='GET')throw Error('Unexpected request '+path);
      if(path==='/api/account/language')return reply({language:log.language,revision:1});
      if(path==='/api/review/alerts')return reply({items:[],page:{nextCursor:null,limit:50},reviewCount:0});
      if(path==='/api/accounts')return reply({accounts:[{id:'owner-account',name:'Everyday',institution:'Example Bank',
        currency:'CAD',currencies_json:'["CAD","CNY"]',kind:'chequing',status:'import_only'}]});
      if(path==='/api/transactions')return reply({transactions:await sql.query("SELECT * FROM effective_transactions WHERE ledger_id='personal' ORDER BY date,id")});
      return reply(fallback(url,log)??{});
    }catch(error){log.errors.push(String(error.stack));return reply({},500);}
  });
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  await page.goto(ctx.origin+'/app?view=imports');
  await input(page).waitFor({state:'attached'});
}

async function capture({page,ctx},name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),fullPage:true,animations:'disabled'});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

async function sameStatement({page,ctx,log}){
  await button(page,'Commit 3 rows').waitFor();
  ctx.check('full account and currency visible before committing',await page.locator('.statement-preview').getByText('Example Bank · Everyday · CAD',{exact:true}).count(),1);
  ctx.check('preview first with no publication',log.posts.length,0);
  await page.locator('nav [data-focus="transactions"]').click();
  await page.locator('nav [data-focus="imports"]').click();
  await button(page,'Commit 3 rows').waitFor();
  ctx.check('back from Activity keeps account and preview',await page.locator('#statement-import select').inputValue(),'owner-account');
}

async function restoreCsv({ctx,vite},text,expected){
  const copy=await database(vite);
  try{
    const fileSha256=createHash('sha256').update(text).digest('hex');
    const accountId='owner-account';
    const {transactions}=copy.parseStatementCsv(text,{accountId,source:'statement',fileSha256});
    const receipt=await copy.publish({accountId,filename:'ledger.csv',fileSha256,operationId:fileSha256,transactions});
    const rows=await copy.query("SELECT currency,amount_minor FROM transactions WHERE account_id='owner-account' AND source='statement'");
    write(ctx,'restored-rows.json',JSON.stringify(rows,null,2));
    ctx.check('fresh SQL re-import preserves all original signed values',
      [receipt.accepted,rows.map(row=>row.currency+' '+row.amount_minor).sort()],[expected.length,expected]);
  }finally{copy.close();}
}

async function csv(session,filtered){
  const {page,ctx,sql}=session;
  const kind=filtered?'filtered':'complete',count=filtered?2:5;
  const download=page.waitForEvent('download');
  await button(page,filtered?'Export filtered records':'Export ledger').click();
  const text=readFileSync(await (await download).path(),'utf8');
  const native=await sql.exportFile(filtered?'CNY':null);
  write(ctx,kind+'-web.csv',text);
  write(ctx,kind+'-android.csv',native.text);
  const [header,...rows]=native.text.trimEnd().split('\n');
  const restore=sql.parseStatementCsv(text,{accountId:'owner-account',source:'statement'});
  const expected=filtered?['CNY -8800','CNY 1000']:['CAD -100','CAD -100','CAD -1295','CNY -8800','CNY 1000'];
  ctx.check(kind+' original headers',[text.split('\n')[0],header],[webHeader,nativeHeader]);
  ctx.check(kind+' row and receipt totals',[restore.transactions.length,rows.length,native.count],[count,count,count]);
  ctx.check(kind+' signed original mobile values',rows.map(row=>row.split(',').slice(8,10).reverse().join(' ')).sort(),expected.sort());
  if(!filtered)await restoreCsv(session,text,expected);
  ctx.check(kind+' web backup round trip with no parse errors',
    [restore.errors,restore.transactions.map(row=>row.currency+' '+row.amountMinor).sort()],[[],expected]);
}

async function happyPath(session){
  const {page,ctx,log}=session;
  await input(page).focus();
  ctx.check('keyboard can reach statement selection',await input(page).evaluate(node=>document.activeElement===node),true);
  await choose(page);
  await sameStatement(session);
  await capture(session,'resumed');
  await button(page,'Commit 3 rows').click();
  await page.getByText(/3 rows saved/).waitFor();
  await page.getByRole('link',{name:'Open review desk'}).click();
  ctx.check('review reached once after explicit commit',[await page.evaluate(()=>document.activeElement.id),log.posts.length],['ledger-review-title',1]);
  await capture(session,'published');
  await page.locator('nav [data-focus="transactions"]').click();
  await page.locator('.transaction-tools summary').click();
  await page.locator('.transaction-tools select').first().selectOption('CNY');
  await csv(session,true);
  await csv(session,false);
}

async function deniedFile({page,ctx,log}){
  await input(page).setInputFiles([]);
  ctx.check('cancel picker leaves ledger untouched',[log.posts.length,await page.locator('.statement-preview').count()],[0,0]);
  await page.evaluate(()=>{
    const native=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      File.prototype.arrayBuffer=native;
      return Promise.reject(new DOMException('Private file path','NotReadableError'));
    };
  });
  await choose(page);
  await page.getByText('Could not read this file. Choose it again.').waitFor();
  ctx.check('lost file access is redacted',await page.getByText('Private file path').count(),0);
  await choose(page,'Date,Description,Amount\n2026-02-29,<script>wrong()</script>,-1');
  await page.getByText(/Row 2/).waitFor();
  ctx.check('invalid calendar row cannot publish',await page.locator('.statement-preview .primary-button').count(),0);
}

async function cancelRead({page,ctx,log}){
  await page.evaluate(()=>{
    const native=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      File.prototype.arrayBuffer=native;
      return new Promise(resolve=>{window.releaseRead=()=>resolve(native.call(this));});
    };
  });
  await choose(page);
  await button(page,'Cancel').click();
  await page.evaluate(()=>window.releaseRead());
  await choose(page,statement.replace('Maple Cafe','Later Cafe'));
  await page.getByText('Later Cafe').first().waitFor();
  ctx.check('cancelled read cannot publish or replace a newer draft',[await page.getByText('Maple Cafe').count(),log.posts.length],[0,0]);
  await button(page,'Clear preview').click();
}

async function failurePath(session){
  const {page,ctx,log}=session;
  await cancelRead(session);
  await deniedFile(session);
  await choose(page);
  await button(page,'Commit 3 rows').waitFor();
  await page.clock.setFixedTime(new Date(Date.parse(ctx.fixture.clock)+86400001));
  await button(page,'Commit 3 rows').click();
  await page.getByText('Preview expired. Choose the statement again.').waitFor();
  ctx.check('expired preview cannot dispatch',log.posts.length,0);
  await capture(session,'expired');
  await choose(page);
  await button(page,'Commit 3 rows').click();
  await page.locator('.statement-notice').waitFor();
  await capture(session,'lost-response');
  await page.reload();
  await input(page).waitFor({state:'attached'});
  ctx.check('reload stores no private rows or pending operation in web storage',
    await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('Maple Cafe')),false);
  await choose(page);
  await button(page,'Commit 3 rows').click();
  await page.getByText(/3 replays skipped/).waitFor();
  const [first,retry]=log.posts;
  ctx.check('lost acknowledgement replay reuses exactly one approved operation',
    [log.posts.length,first.accepted,first.operation===retry.operation,retry.accepted,retry.duplicates],[2,3,true,0,3]);
  await capture(session,'replayed');
  log.rejectChanged=true;
  await choose(page,statement.replace('-12.95','-13.95'));
  await button(page,'Commit 3 rows').click();
  await page.locator('.statement-notice').waitFor();
  ctx.check('unknown receipt shows safe recovery',await page.locator('.statement-notice span').innerText(),'Could not confirm the import. Try again.');
  ctx.check('changed bytes receive a distinct approval and invalid receipt keeps preview',
    [log.changed,await button(page,'Commit 3 rows').isEnabled()],[{different:true,account:'owner-account'},true]);
  await capture(session,'changed');
}

async function matrix(session){
  const {page,ctx,log}=session;
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:700});
  for(const language of ['en','zh-Hans','zh-Hant','ja','fr','es']){
    log.language=language;
    await page.goto(ctx.origin+'/app?view=imports');
    await input(page).waitFor({state:'attached'});
    await choose(page);
    await page.locator('.statement-preview .primary-button').waitFor();
    await page.addStyleTag({content:'html {font-size:200% !important}'});
    await capture(session,language);
    ctx.check(language+' narrow layout fits',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
}

async function run(ctx,adverse){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={language:'en',errors:[],posts:[],revision:1};
  let sql;
  try{
    sql=await database(vite);
    await withWebApp(ctx,async page=>{
      const session={page,ctx,sql,log,adverse,vite};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await routes(session);
        await (adverse?failurePath:happyPath)(session);
        const counts=await sql.query("SELECT account_id,count(*) AS count FROM transactions WHERE source='statement' GROUP BY account_id");
        log.counts=counts;
        ctx.check('atomic publication to selected owner account once',counts.map(row=>[row.account_id,row.count]),[['owner-account',3]]);
        if(!adverse)await matrix(session);
        ctx.check('no browser or API errors',log.errors,[]);
       }catch(error){if(!page.isClosed())await capture(session,'failed');throw error;}
    },{singleProcess:false});
  }catch(error){write(ctx,'failed.log',String(error.stack));throw error;}
  finally{
    sql?.close();
    await vite.close();
    write(ctx,'files-observations.json',JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
