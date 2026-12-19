import {runnerImport} from 'vite';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const load=async path=>(await runnerImport(path,{configFile:false})).module;
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const bank={id:'primary',name:'Everyday CAD',type:'depository',subtype:'checking',mask:'1234'};
const savings={...bank,id:'extra',name:'Not selected',mask:'7890'};
const feed={id:'feed',bankConnectionId:'north-branch',name:'City savings',institutionName:'North Branch',currency:'CAD',status:'ACTIVE'};
const payment={id:'posting',accountId:'feed',amount:-10,currency:'CAD',date:'2026-10-24',merchant:'Cafe',description:'purchase',isPending:false};

async function capture(page,ctx,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

async function ledger(failure){
  const {setup,token,SECOND_LEDGER,OWNER_LEDGER,browser,tenantOwner}=await load('./tests/helpers/lunchflow-platform.ts');
  const events={payments:[],plaidRemoved:0,feedRemoved:0,exchanges:0,queued:0,failures:[],selected:[]};
  const f=await setup(async(url,init)=>{
    if(init?.method==='DELETE'){
      if(!String(url).endsWith('/users/external-second'))throw Error('Foreign credential');
      events.feedRemoved++;
      return new Response(null,{status:failure?400:204});
    }
    events.exchanges++;
    return Response.json(token);
  });
  const owner={...tenantOwner(SECOND_LEDGER),scopes:['connections:manage','ledger:read']};
  await f.db.prepare('UPDATE owner_session_families SET scope_json=?,created_at=? WHERE id=?')
    .bind(JSON.stringify(owner.scopes),new Date().toISOString(),owner.familyId).run();
  const queue=[];
  const env={...f.env,PLAID_CLIENT_ID:'synthetic',PLAID_SECRET:'synthetic',PLAID_ENV:'sandbox',
    PLAID_ENCRYPTION_KEY:'A'.repeat(43),SYNC_QUEUE:{send:async job=>queue.push(job)}};
  const {readAccountOverview}=await load('./worker/account-overview.ts');
  const {createLunchFlowService}=await load('./worker/lunchflow-service.ts');
  const {createConnectionService}=await load('./worker/connection-service.ts');
  const {default:worker}=await load('./worker/index.ts');
  const plaid=createConnectionService(env,plaidProvider(events,failure));
  const lunch=bound=>createLunchFlowService(env,SECOND_LEDGER,{
    listAccounts:async()=>[feed,{...feed,id:'ignored',name:'Unused account'}],
    listTransactions:async()=>[payment],getBalance:async()=>({currency:'CAD',amountMinor:72514}),
  },bound);
  return {...f,env,owner,events,queue,plaid,worker,lunch,browser,other:OWNER_LEDGER,web:SECOND_LEDGER,
    overview:()=>readAccountOverview(f.db,SECOND_LEDGER)};
}

function plaidProvider(events,failure){
  return {
    createLinkToken:async()=>({link_token:'probe-link'}),
    exchangePublicToken:async()=>({access_token:'isolated-credential',item_id:'item'}),
    getItem:async()=>({item:{item_id:'item',institution_name:'Fixture Bank'}}),
    getAccounts:async()=>({accounts:[bank,savings].map(a=>({...a,account_id:a.id,balances:{iso_currency_code:'CAD'}}))}),
    removeItem:async token=>{
      if(token!=='isolated-credential')throw Error('Wrong Plaid credential');
      events.plaidRemoved++;
      if(failure)throw Error('Synthetic revoke failure');
    },
  };
}

async function syncPlaid(f){
  const queued=await f.plaid.requestSync(f.owner,crypto.randomUUID());
  if(!queued.queued)throw Error('Missing sync job');
  const body=f.queue.findLast(job=>job.type==='plaid-sync');
  const original=globalThis.fetch;
  globalThis.fetch=async url=>{
    if(!String(url.url??url).endsWith('/transactions/sync'))throw Error('Unexpected provider path');
    const row={transaction_id:'payment',account_id:bank.id,amount:12,iso_currency_code:'CAD',date:'2026-10-24',name:'Bakery',pending:false};
    return Response.json({added:[row,{...row,transaction_id:'ignored',account_id:savings.id}],modified:[],removed:[],next_cursor:'first',has_more:false});
  };
  try{
    await f.worker.queue({messages:[{body,ack:()=>f.events.queued++,retry:()=>{throw Error('Queue failed');}}]},f.env);
  }finally{globalThis.fetch=original;}
  return {queued:[body.itemId]};
}

async function plaidRoute(f,path,body){
  if(path.endsWith('/link-token'))return {link_token:(await f.plaid.createLinkToken(f.owner)).linkToken};
  if(path.endsWith('/exchange')){
    const pending=await f.plaid.exchangePublicToken(f.owner,{publicToken:body.publicToken,idempotencyKey:'link'});
    f.connection=pending.pendingConnectionId;
    await f.plaid.selectPendingAccounts(f.owner,{pendingConnectionId:f.connection,accountIds:body.accountIds,idempotencyKey:'select'});
    f.events.selected.push(body.accountIds);
    return {institution:'Fixture Bank',queued:false};
  }
  return scopedPlaidAction(f,path,body);
}

async function scopedPlaidAction(f,path,body){
  const item=(await f.db.prepare('SELECT item_id FROM plaid_items WHERE ledger_id=?').bind(f.owner.ledgerId).first())?.item_id;
  if(!item||body.itemId!==item)throw Error('Wrong item');
  if(path.endsWith('/sync'))return syncPlaid(f);
  if(!path.endsWith('/disconnect'))throw Error('Unexpected Plaid operation');
  const result=await f.plaid.disconnect(f.owner,f.connection,'disconnect',true);
  return {disconnected:result.state==='canceled',itemId:item};
}

async function feedRoute(f,url,body){
  const path=url.pathname;
  if(path.endsWith('/connection'))return f.connections.status(f.web);
  if(path.endsWith('/accounts')){
    const service=f.lunch(url.searchParams.get('connectionId'));
    return url.searchParams.has('status')?service.readStatus():service.readAccounts();
  }
  if(path.endsWith('/disconnect'))return f.connections.disconnect(f.web,body.connectionId,body.expectedGeneration);
  const service=f.lunch(body);
  if(path.endsWith('/account-selection')){
    const result=await service.selectAccounts({accounts:body.accounts});
    await service.sync();
    f.events.selected.push(body.accounts.map(row=>row.providerAccountId));
    return result;
  }
  if(!path.endsWith('/sync'))throw Error('Unexpected Lunch Flow operation');
  const result=await service.requestSync();
  await service.sync();
  return result;
}

async function serve(page,ctx,f){
  const api=responses(ctx.fixture,projection(ctx.fixture));
  const {createSettingsProbe}=await load('./mobile/qa/settings-pulse.js');
  const pulse=createSettingsProbe(f.owner.userId,f.owner.ledgerId);
  await page.addInitScript(({bank,savings})=>{
    window.Plaid={create:options=>{
      window.replayLink=()=>options.onSuccess('synthetic-public',{institution:{name:'Fixture Bank'},accounts:[bank,savings]});
      return {open:()=>window.replayLink(),destroy:()=>{},exit:()=>options.onExit(null,{})};
    }};
  },{bank,savings});
  let language={revision:1,language:'en'};
  const routes={
    '/api/account/language':body=>{
      if(body)language={language:body.language,revision:language.revision+1};
      return language;
    },
    '/api/accounts':async()=>({accounts:await f.overview()}),
    '/api/transactions':async()=>({transactions:(await f.db.prepare('SELECT * FROM transactions WHERE ledger_id=?').bind(f.owner.ledgerId).all()).results}),
    '/api/analysis/pulse':async body=>JSON.parse(await pulse(JSON.stringify(body))),
  };
  await page.route(ctx.origin+'/api/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,body=req.postDataJSON();
    const headers={'X-Ledger-Session':f.fresh?'second':'first','X-Ledger-User':f.owner.userId,'X-Ledger-Id':f.owner.ledgerId};
    const reply=async(json,status=200)=>route.fulfill({json,headers,status});
    try{
      if(routes[path])return await reply(await routes[path](body));
      if(path.startsWith('/api/plaid/'))return await reply(await plaidRoute(f,path,body));
      if(path.startsWith('/api/lunchflow/'))return await reply(await feedRoute(f,url,body));
      return await reply(api(url,{revision:1})??{});
    }catch(error){
      f.events.failures.push([path,error.code??error.name]);
      await reply({error:'Synthetic provider failure'},502);
    }
  });
}

async function authorize(f,ctx,failure){
  const start=await f.oauth.startWeb(f.web,f.browser);
  const input={cookie:start.cookie,state:new URL(start.authorizationUrl).searchParams.get('state'),code:'fixture'};
  if(failure){
    await f.oauth.deny(f.web,f.browser,input);
    for(const owner of [f.other,f.web]){
      const accepted=await f.oauth.complete(owner,f.browser,input).then(()=>true,()=>false);
      ctx.check('Canceled callback rejected for '+owner.userId,accepted,false);
    }
    ctx.check('No provider exchange after cancellation',f.events.exchanges,0);
    return authorize(f,ctx,false);
  }
  const foreign=await f.oauth.complete(f.other,f.browser,input).then(()=>true,()=>false);
  ctx.check('Wrong owner cannot consume active return',foreign,false);
  await f.oauth.complete(f.web,f.browser,input);
  ctx.check('Single OAuth authorization',f.events.exchanges,1);
}

async function exercisePlaid(page,ctx,f,failure){
  const start=button(page,'Start bank connection');
  await start.click();
  const selected=page.getByRole('checkbox',{name:/Everyday CAD/});
  await selected.waitFor();
  ctx.check('No implicit account consent',await selected.isChecked(),false);
  if(failure){
    await button(page,'Cancel').click();
    await page.evaluate(()=>window.replayLink());
    ctx.check('Canceled Link callback cannot restore consent',await selected.count(),0);
    ctx.check('Canceled Link writes nothing',f.events.selected.length,0);
    await start.click();
  }
  await selected.press('Space');
  await capture(page,ctx,'selection');
  await button(page,'Connect 1 account').click();
  const options=button(page,'Open Everyday CAD options');
  await options.waitFor();
  ctx.check('Only chosen Plaid account persisted',f.events.selected,[[bank.id]]);
  await options.focus();
  await options.press('Enter');
  const panel=page.locator('.account-options');
  await button(panel,'Refresh Plaid bank data').click();
  await page.locator('.connection-notice').filter({hasText:/queued/}).waitFor();
  ctx.check('Production sync queue published once',f.events.queued,1);
  await panel.press('Escape');
  ctx.check('Escape restores focus',await options.evaluate(el=>el===document.activeElement),true);
}

async function exerciseFeed(page,ctx,f){
  const feedSection=page.locator('#lunch-flow');
  const choice=feedSection.getByRole('checkbox',{name:/City savings/});
  await choice.check();
  await button(feedSection,'Save selection').click();
  await feedSection.getByRole('alert').getByText(/Choose a returned currency/).waitFor();
  ctx.check('Incomplete account selection makes no write',f.events.selected.length,1);
  await feedSection.getByRole('combobox',{name:'City savings currency'}).selectOption('CAD');
  await feedSection.getByRole('combobox',{name:'City savings kind'}).selectOption('savings');
  await button(feedSection,'Save selection').click();
  await page.locator('.account-grid').getByText(/725.14/).waitFor();
  await button(feedSection,'Refresh').click();
  await button(feedSection,'Refresh').waitFor();
  ctx.check('Both providers saved selected IDs only',f.events.selected,[[bank.id],[feed.id]]);
  const rows=await f.overview();
  ctx.check('Only two active accounts',rows.filter(row=>row.status==='connected').length,2);
  ctx.check('Each selected account has successful sync',rows.filter(row=>row.last_synced_at).length,2);
  await page.locator('.account-grid').scrollIntoViewIfNeeded();
  await capture(page,ctx,'balances');
  await page.setViewportSize({width:320,height:740});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.locator('.account-grid').evaluate(el=>el.scrollIntoView());
  ctx.check('Narrow account rows fit',await page.locator('.account-grid').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await capture(page,ctx,'dark-narrow');
  await checkLanguages(page,ctx);
  await page.setViewportSize({width:1440,height:1080});
}

async function checkLanguages(page,ctx){
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  for(const language of ['zh-Hans','zh-Hant','ja','fr','es','en']){
    await page.locator('.language-setting .language-trigger').click();
    await page.locator('.language-setting [role=option][lang="'+language+'"]').click();
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('.account-grid').evaluate(el=>el.scrollIntoView());
    const widths=await page.locator('.account-grid,.account-providers').evaluateAll(items=>items.map(el=>el.scrollWidth<=el.clientWidth));
    ctx.check('Account rows and provider controls reflow in '+language,widths,[true,true]);
    if(language==='zh-Hans')await capture(page,ctx,'zh-dark-200');
  }
  await page.evaluate(()=>document.documentElement.style.fontSize='');
}

async function history(f){
  return (await f.db.prepare("SELECT source,amount_minor FROM transactions WHERE ledger_id=? AND source IN ('plaid','lunchflow') ORDER BY source").bind(f.owner.ledgerId).all()).results.map(row=>[row.source,row.amount_minor]);
}

async function remove(page,ctx,f,failure){
  f.events.previousSync=(await f.overview()).map(row=>[row.id,row.last_synced_at]);
  f.events.payments=await history(f);
  ctx.check('Unselected transactions excluded',f.events.payments,[['lunchflow',-1000],['plaid',-1200]]);
  const options=button(page,'Open Everyday CAD options');
  await options.click();
  page.once('dialog',dialog=>dialog.accept());
  await button(page,'Disconnect Plaid connection').click();
  await page.locator('.connection-notice').filter({hasText:failure?/unconfirmed/:/revoked/}).waitFor();
  const contrast=await page.locator('.connection-notice').evaluate(noticeContrast);
  f.events.noticeContrast=contrast;
  ctx.check('Dark connection notice contrast above AA',contrast>=4.5,true);
  await revokeFeed(page,ctx,f,failure);
  await verifySecondSession(page,ctx,f,failure);
}

function noticeContrast(el){
  function luminance(rgb){
    const [r,g,b]=rgb.match(/\d+/g).map(Number).map(value=>value/255).map(v=>v<0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return r*0.2126+g*0.7152+b*0.0722;
  }
  const fg=luminance(getComputedStyle(el).color),bg=luminance(getComputedStyle(el).backgroundColor);
  return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
}

async function revokeFeed(page,ctx,f,failure){
  await button(page,'Disconnect Lunch Flow').click();
  await button(page,'Keep connection').click();
  ctx.check('Keep connection did not remove tokens',f.events.feedRemoved,0);
  await button(page,'Disconnect Lunch Flow').click();
  await button(page,'Confirm disconnect').click();
  await page.locator('.lunchflow-connection-controls').getByText(failure?/removal failed|uncertain|pending/:/disconnected/).waitFor();
  await capture(page,ctx,'provider-status');
  ctx.check('Only the selected provider credentials were targeted',[f.events.plaidRemoved,f.events.feedRemoved],[1,1]);
  ctx.check('No unexpected request failures',f.events.failures,failure?[['/api/plaid/disconnect','provider_revoke_failed']]:[]);
}

async function verifySecondSession(page,ctx,f,failure){
  f.fresh=true;
  await page.reload();
  const options=button(page,'Open Everyday CAD options');
  await options.waitFor();
  ctx.check('Second session retains historical transactions',await history(f),f.events.payments);
  const rows=await f.overview();
  f.events.afterSync=rows.map(row=>[row.id,row.last_synced_at]);
  ctx.check('Last successful timestamps survive disconnect attempt',f.events.afterSync,f.events.previousSync);
  const status=await f.connections.status(f.web);
  ctx.check('Lunch Flow reflects provider acknowledgment',status.remoteRevocation,failure?'failed':'succeeded');
  ctx.check('Second session sees prior balance as stale',rows.find(row=>row.name===feed.name)?.balanceStale,true);
  ctx.check('Plaid connection health visible after reload',rows.find(row=>row.name===bank.name)?.status,failure?'needs_attention':'import_only');
  ctx.check('Plaid credential cleared only after acknowledgment',(await f.db.prepare('SELECT COUNT(*) n FROM plaid_items').first()).n,failure?1:0);
  ctx.check('Lunch Flow local token erased',(await f.db.prepare("SELECT token_ciphertext IS NULL AS cleared FROM lunchflow_connections WHERE ledger_id='second-ledger'").first()).cleared,1);
  await capture(page,ctx,'new-session');
  await options.click();
  ctx.check('Only unconfirmed disconnects allow retry',await button(page,'Disconnect Plaid connection').count(),failure?1:0);
  ctx.check('Statement-only rows offer imports',await button(page.locator('.account-options'),'Open import & review').count(),failure?0:1);
}

async function run(ctx,failure){
  const f=await ledger(failure);
  try{
    await authorize(f,ctx,failure);
    await withWebApp(ctx,async page=>{
      await serve(page,ctx,f);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.name));
      try{
        await page.goto(ctx.origin+'/app?lunchflow=connected');
        await button(page,'Start bank connection').waitFor();
        ctx.check('Return opens Accounts without callback values',page.url(),ctx.origin+'/app?view=accounts');
        await exercisePlaid(page,ctx,f,failure);
        await exerciseFeed(page,ctx,f);
        await remove(page,ctx,f,failure);
        ctx.check('No browser errors',errors,[]);
      }catch(error){
        await capture(page,ctx,'unexpected');
        throw error;
      }
    });
  }catch(error){
    writeFileSync(join(ctx.output,'error.log'),String(error.stack));
    throw error;
  }finally{
    writeFileSync(join(ctx.output,'events.json'),JSON.stringify(f.events,null,2));
    f.close();
  }
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
