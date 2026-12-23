import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'vite';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const owner={userId:'owner',ledgerId:'personal'};
const instrument={exchange:'TSX',ticker:'SHOP',type:'stock',currency:'CAD'};
const period={from:'2026-03-01',to:'2026-03-09',asOf:'2026-03-09',reportingCurrency:'CAD'};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const write=(ctx,name,contents)=>writeFileSync(join(ctx.output,name),contents);
const accountId='maple';
const money=(amountMinor,currency='CAD')=>({currency,amountMinor});
const date=day=>'2026-03-0'+day;

function files(csv,adverse){
  const accounts=[accountId,'reserve'].map(id=>({id,name:id==='maple'?'Maple brokerage':'Retirement account',kind:'brokerage',mode:'holdings',active:true,currency:'CAD'}));
  const events=[];
  function add(id,day,kind,data){
    events.push({id,sourceId:id,date:date(day),kind,...data});
  }
  add('opening',1,'opening_cash',{accountId,money:money(10000)});
  add('reserve',1,'opening_cash',{accountId:'reserve',money:money(20000)});
  add('shares',1,'opening_position',{accountId,instrument,quantity:'10',basis:adverse?null:money(10000)});
  add('split',2,'split',{accountId,instrument,numerator:2,denominator:1});
  add('partial-sale',3,'sell',{accountId,instrument,quantity:'5.5',proceeds:money(3850),fee:money(50)});
  add('dividend',4,'dividend',{accountId,instrument,money:money(500)});
  add('withholding',5,'withholding',{accountId,instrument,money:money(50)});
  add('move',6,'transfer',{transferId:'move',transferKind:'cash',fromAccountId:accountId,toAccountId:'reserve',money:money(1000)});
  add('fee',7,'fee',{accountId,money:money(100)});
  add('void-fee',8,'reversal',{targetSourceId:'fee'});
  if(adverse){
    accounts.push({id:'usd',name:'New York reserve',kind:'brokerage',mode:'holdings',currency:'USD',active:true});
    add('dollars',3,'opening_cash',{accountId:'usd',money:money(8800,'USD')});
  }
  const prices=[1000,550,540,590,620,625,610,675,700].map((priceMinor,index)=>({
    id:'price-'+index,asOf:date(index+1),priceMinor,instrument,accountId,source:'manual',
  }));
  const holdings=csv(accounts,[{id:'stock',...instrument}],[],events);
  const valuations=csv([],[],adverse?prices.slice(1,-1):prices,[]);
  const invalid=csv([],[],[{...prices[8],id:'new-price'},{...prices[8],id:'invalid',accountId:'orphan'}],[]);
  return {holdings,valuations,invalid};
}

async function database(vite,adverse,log){
  const load=name=>vite.ssrLoadModule('/worker/'+name+'.ts');
  const {createSqliteD1Fixture}=await vite.ssrLoadModule('/tests/helpers/sqlite-d1.ts');
  const store=await load('wealth-store');
  const {wealthCsvDocument}=await load('wealth-import-export');
  const {handleWealthApi}=await load('wealth-http');
  const {readAiLedgerSummary}=await load('ai-summary');
  const quotes=await load('wealth-quotes');
  const source=files(wealthCsvDocument,adverse);
  const {db,close}=createSqliteD1Fixture();
  const secret=randomBytes(32).toString('hex');
  const fetcher=async url=>{
    log.offline.push(new URL(url).hostname);
    return new Response('offline',{status:503});
  };
  const env={fetcher,WEALTH_CREDENTIAL_ENCRYPTION_KEY:secret};
  const report=()=>store.readWealthReport(db,owner,period);
  const handler=request=>handleWealthApi(request,db,owner,{env});
  const summary=()=>readAiLedgerSummary(db,owner,{from:period.from,to:period.to,detail:true,includeTransfers:true,includeMerchants:true});
  return {db,close,source,store,quotes,secret,handler,report,summary,createSqliteD1Fixture};
}

async function preview(api,db,csv){
  const checked=await api.store.createWealthImportPreview(db,owner,{csv});
  if(checked.errors.length)throw Error(JSON.stringify(checked.errors));
  return checked;
}
async function importFile(api,db,csv){
  const checked=await preview(api,db,csv);
  return api.store.commitWealthImport(db,owner,checked.previewId,{expectedRevision:checked.revision});
}

async function seedFailures(api){
  await importFile(api,api.db,api.source.holdings);
  await importFile(api,api.db,api.source.valuations);
  await api.quotes.saveWealthQuoteCredential(api.db,owner,{credential:randomBytes(12).toString('hex')},{secret:api.secret});
  await api.db.prepare('INSERT INTO wealth_quote_observations (ledger_id,instrument_key,exchange,ticker,instrument_type,currency,provider,provider_symbol,quote_date,price_minor,observed_at,revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind('personal',api.quotes.wealthQuoteInstrumentKey(instrument),'TSX','SHOP','stock','CAD','alpha_vantage','SHOP.TRT','2026-03-08',675,'2026-03-08T12:00:00.000Z','prior').run();
}

async function routes({page,ctx,api,log}){
  const fallback=responses(ctx.fixture,projection(ctx.fixture));
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'};
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.pathname==='/api/account/language')return route.fulfill({json:{language:log.language,revision:1},headers});
    if(!url.pathname.startsWith('/api/wealth/'))return route.fulfill({json:fallback(url,log)??{},headers});
    try {
      const response=await api.handler(new Request(url,{method:request.method(),headers:{'content-type':'application/json'},body:request.postData()}));
      const json=await response.json();
      log.calls.push([url.pathname,response.status,json.status]);
      if(response.status>399)log.errors.push(json);
      if(url.pathname.endsWith('/preview'))log.previews.push(json);
      return route.fulfill({json,status:response.status,headers});
    } catch(error){
      log.errors.push(String(error.stack));
      return route.fulfill({status:500,json:{},headers});
    }
  });
  await page.clock.setFixedTime(new Date(ctx.fixture.clock));
  await page.goto(ctx.origin+'/app?view=wealth');
}

async function capture({page,ctx},name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),fullPage:true,animations:'disabled'});
  write(ctx,name+'.txt',await page.locator('body').ariaSnapshot());
}

async function upload({page},name,csv){
  const response=page.waitForResponse(r=>r.url().endsWith('/imports/preview'));
  await page.locator('.wealth-file-button input').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(csv)});
  await response;
  await page.locator('.wealth-import-file').filter({hasText:name}).waitFor();
  await page.locator('.wealth-file-button input:enabled').waitFor({state:'attached'});
}

async function mappedImport(session,name,csv,{from,to,label}){
  const {page,ctx}=session;
  await upload(session,name+'.csv',csv.replace(from,to));
  if(name==='holdings')ctx.check('unmapped quantity is a single portfolio error',await page.locator('.wealth-import-errors span').allTextContents(),['Portfolio · Invalid decimal quantity.']);
  await page.locator('.wealth-import-mapping summary').click();
  await page.getByLabel('Source column for '+label,{exact:false}).first().selectOption(to);
  ctx.check(name+' cannot commit changed columns',await page.locator('.wealth-import-panel .primary-button:enabled').count(),0);
  const checked=page.waitForResponse(r=>r.url().endsWith('/imports/preview'));
  await button(page,'Rebuild server preview').click();
  await checked;
  await page.locator('.wealth-import-panel .primary-button:enabled').waitFor();
  await page.locator('.wealth-import-mapping summary').click();
  ctx.check(name+' corrected mapping clears import errors',await page.locator('.wealth-import-errors').count(),0);
  if(name==='holdings')ctx.check('transfer identifies both previewed accounts',await page.locator('.wealth-import-panel tbody tr').filter({hasText:'transfer'}).locator('td').nth(2).innerText(),'Maple brokerage → Retirement account');
  await capture(session,name+'-preview');
  const committed=page.waitForResponse(r=>r.url().endsWith('/commit'));
  await page.locator('.wealth-import-panel .primary-button').click();
  ctx.check(name+' atomic commit',(await committed).status(),200);
  await page.locator('.wealth-import-file').waitFor({state:'detached'});
  await page.locator('.wealth-notice .is-spinning').waitFor({state:'detached'});
}

async function checkReport({ctx,api,log}){
  const report=await api.report();
  log.report=report;
  const position=report.positions[0];
  ctx.check('split and partial sale quantities and gains',[position.quantity,position.costBasisMinor,position.realizedGainMinor,position.unrealizedGainMinor],['14.5',7250,1050,2900]);
  ctx.check('cash after transfer withholding and reversal',report.cash.map(row=>row.amountMinor).sort((a,b)=>a-b),[13250,21000]);
  ctx.check('original amount reconciles without double counting',report.totalByCurrency.CAD,44400);
  ctx.check('Modified Dietz on dated balances',report.modifiedDietzByCurrency.CAD.value,0.11);
  ctx.check('internal transfer not counted as capital',report.investmentCashFlows.filter(row=>row.includedInPerformance).length,0);
  ctx.check('one embedded sale fee plus dividend and withholding',report.investmentCashFlows.map(row=>[row.eventKind,row.money.amountMinor]),[['fee',50],['dividend',500],['withholding',50]]);
}

async function roundTrip(session){
  const {ctx,page,api}=session;
  const downloaded=page.waitForEvent('download');
  await button(page,'Export').click();
  const download=await downloaded;
  await download.saveAs(join(ctx.output,'export.csv'));
  const csv=readFileSync(join(ctx.output,'export.csv'),'utf8');
  ctx.check('download matches canonical export',csv,await api.store.wealthExportCsv(api.db,owner));
  const fresh=api.createSqliteD1Fixture();
  try{
    await importFile(api,fresh.db,csv);
    const original=await api.report();
    const restored=await api.store.readWealthReport(fresh.db,owner,period);
    for(const key of ['cash','totalByCurrency','modifiedDietzByCurrency','positions']){
      ctx.check('round trip '+key,restored[key],original[key]);
    }
    await importFile(api,fresh.db,csv);
    ctx.check('repeated export import leaves amounts unchanged',(await api.store.readWealthReport(fresh.db,owner,period)).totalByCurrency,original.totalByCurrency);
  }finally{fresh.close();}
}

async function positive(session){
  const {page,ctx,api}=session;
  await button(page,'Import a portfolio CSV').click();
  await mappedImport(session,'holdings',api.source.holdings,{from:'quantity',to:'units',label:'Quantity'});
  await page.locator('.wealth-files > summary').click();
  await mappedImport(session,'valuations',api.source.valuations,{from:'price_minor',to:'close',label:'Price'});
  await button(page,'← Back to Overview').click();
  await page.locator('.wealth-net-worth').waitFor();
  await checkReport(session);
  await button(page,'Dismiss wealth notice').click();
  await capture(session,'overview');
  const cursor=page.getByRole('slider');
  await cursor.focus();
  await cursor.press('ArrowLeft');
  ctx.check('keyboard inspects prior date',(await cursor.getAttribute('aria-valuetext')).includes('2026-03-08'),true);
  await capture(session,'prior-date');
  await button(page,'Investments').click();
  ctx.check('return visible next to calculation basis',(await page.locator('.wealth-performance-result').innerText()).includes('11.00%'),true);
  await capture(session,'investments');
  await button(page,'Cash flow').click();
  await capture(session,'cash-flow');
  await roundTrip(session);
}

async function rejectedQuotes({api,page,ctx,log}){
  const options={secret:api.secret,now:()=>new Date('2026-03-09T18:00:00Z'),
    fetcher:async()=>Response.json({'Global Quote':{'01. symbol':'SHOP.TRT','05. price':'1.00','07. latest trading day':'2026-03-05'}})};
  const result=await api.quotes.refreshWealthQuote(api.db,owner,{instrument,providerSymbol:'SHOP.TRT'},options);
  ctx.check('stale returned quote keeps newer cached observation',[result.status,result.quote?.priceMinor],['stale',675]);
  for(let i=0;i<25;i++)await api.quotes.reserveWealthQuoteQuota(api.db,owner,{instrumentKey:api.quotes.wealthQuoteInstrumentKey(instrument),now:new Date()});
  await page.locator('.wealth-prices summary').click();
  await button(page,'Refresh dated quote').click();
  await page.locator('.wealth-quote-status').filter({hasText:'Quote limit reached'}).waitFor();
  ctx.check('quota exhausted before provider dispatch',log.offline.some(host=>host.includes('alphavantage')),false);
  await capture({page,ctx},'quota');
}

async function negative(session){
  const {page,ctx,api,log}=session;
  const report=await api.report();
  log.report=report;
  ctx.check('valuation without cost basis cannot report gains',[report.positions[0].basisKnown,report.positions[0].unrealizedGainMinor],[false,null]);
  ctx.check('incomplete FX coverage and insufficient CAD start history',[report.fx.complete,report.modifiedDietzByCurrency.CAD.available],[false,false]);
  await page.locator('.wealth-net-worth').waitFor();
  await page.locator('.wealth-switch').click();
  await page.getByText(/CAD conversion unavailable for/).first().waitFor();
  ctx.check('unavailable converted point is not labeled complete',(await page.locator('.wealth-observation').innerText()).includes('Complete'),false);
  await capture(session,'missing-fx');
  await button(page,'Investments').click();
  await page.getByText(/Correct the opening position/).waitFor();
  await capture(session,'missing-basis');
  await button(page,'Manage accounts').click();
  await rejectedQuotes(session);
  await page.locator('.wealth-files > summary').click();
  await upload(session,'invalid.csv',api.source.invalid);
  await page.locator('.wealth-import-errors').waitFor();
  ctx.check('only the second valuation needs correction',await page.locator('.wealth-import-errors span').allTextContents(),['Row 2 · Valuation invalid references an unknown account.']);
  ctx.check('valid first row is not blamed',await page.locator('.wealth-import-panel tbody tr td:last-child').allTextContents(),['Ready','Needs review']);
  ctx.check('recovery explains the blocked commit',await page.locator('.wealth-import-panel .primary-button:disabled').innerText(),'Resolve import row errors before committing.');
  ctx.check('one bad file row blocks bulk commit',await page.locator('.wealth-import-panel .primary-button:enabled').count(),0);
  const checked=log.previews.at(-1);
  const attempted=await api.handler(new Request(ctx.origin+'/api/wealth/imports/'+checked.previewId+'/commit',{method:'POST',body:JSON.stringify({expectedRevision:checked.revision})}));
  ctx.check('server refuses invalid file as a unit',attempted.ok,false);
  const after=await api.report();
  ctx.check('unchanged financial revision and amounts',[after.revision,after.totalByCurrency],[report.revision,report.totalByCurrency]);
  await capture(session,'invalid-file');
}

async function dimensions(session){
  const {page,ctx,log}=session;
  await button(page.locator('.wealth-subnav'),'Overview').click();
  const notice=button(page,'Dismiss wealth notice');
  if(await notice.isVisible())await notice.click();
  await page.locator('.wealth-period summary').focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Report start date',{exact:true}).waitFor();
  await page.keyboard.press('Enter');
  await page.getByLabel('Report start date',{exact:true}).waitFor({state:'hidden'});
  ctx.check('keyboard opens and closes reporting dates',await page.locator('.wealth-period').evaluate(node=>node.open),false);
  await page.setViewportSize({width:390,height:844});
  await capture(session,'phone-light');
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:640});
  const fits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  await capture(session,'narrow-dark');
  ctx.check('320 CSS pixels without page overflow',await fits(),true);
  const style=await page.addStyleTag({content:'html {font-size:200% !important}'});
  await capture(session,'large');
  ctx.check('200 percent text without page overflow',await fits(),true);
  const amounts=await page.locator('.wealth-net-worth-amounts dd, .wealth-overview-subtotals strong, .wealth-account-row-value strong, .wealth-holding-row > span:nth-child(2) strong').evaluateAll(elements=>{
    const lines=[];
    for(const element of elements){
      const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()){
        const node=walker.currentNode;
        for(const match of node.data.matchAll(/(?:US)?\$[\d,]+\.\d{2}/g)){
          const range=document.createRange();
          range.setStart(node,match.index);
          range.setEnd(node,match.index+match[0].length);
          lines.push(new Set([...range.getClientRects()].map(rect=>rect.top)).size);
        }
      }
    }
    return lines;
  });
  ctx.check('totals and account and holding amounts stay on one line',amounts.length>0&&amounts.every(count=>count===1),true);
  await style.evaluate(node=>node.remove());
  for(const language of ['zh-Hans','zh-Hant','ja','fr','es']){
    log.language=language;
    await page.reload();
    await page.locator('.wealth-net-worth').waitFor();
    await capture(session,language);
    ctx.check(language+' without overflow',await fits(),true);
  }
}

async function run(ctx,adverse){
  const vite=await createServer({configFile:false,envDir:false,server:{middlewareMode:true,ws:false,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
  const log={calls:[],offline:[],errors:[],previews:[],language:'en',revision:1};
  let api;
  try{
    api=await database(vite,adverse,log);
    if(adverse)await seedFailures(api);
    await withWebApp(ctx,async page=>{
      const session={api,page,ctx,log};
      page.on('pageerror',error=>log.errors.push(error.message));
      try{
        await routes(session);
        await (adverse?negative:positive)(session);
        const summary=await api.summary();
        ctx.check('spending AI excludes portfolio data',[summary.groups,summary.transactions],[[],[]]);
        await dimensions(session);
        ctx.check('no browser errors',log.errors,[]);
      }catch(error){await capture(session,'failed');throw error;}
    });
  }catch(error){write(ctx,'failed.log',String(error.stack));throw error;}
  finally{
    api?.close();
    await vite.close();
    write(ctx,'wealth-observations.json',JSON.stringify(log,null,2));
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
