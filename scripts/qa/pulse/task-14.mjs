import {spawnSync} from 'node:child_process';
import {writeFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection, responses} from './web-baseline-data.mjs';
import {comparisonSeed, homeReport} from '../../../mobile/qa/home-evidence.mjs';

const owner = {userId: 'owner-a', ledgerId: 'ledger-0'};

function query(url) {
  const get = name => url.searchParams.get(name);
  return {startDate: get('from'), endDate: get('to'), reportingCurrency: get('reportingCurrency'), currency: get('currency'),
    timeZone: get('timeZone'), includeProvisional: get('includeProvisional') === 'true', category: get('category')};
}

function contracts({check, output}, adverse) {
  const report = join(output, 'session-tests.json');
  const tests = ['tests/mobile-root-navigation.test.ts','tests/mobile-session-coordinator.test.ts','tests/mobile-authorization-page.test.ts',
    'tests/mobile-auth-model.test.ts','tests/private-session-focus.test.ts','tests/web-session-isolation.test.ts',
    'tests/mobile-shell-navigation.test.ts','tests/mobile-login-view.test.ts'];
  const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs','run', ...tests,
    '--maxWorkers=2','--reporter=json','--outputFile='+report], {encoding:'utf8',timeout:120000,env:{...process.env,NODE_ENV:'test'}});
  writeFileSync(join(output,'contracts.log'),result.stdout+result.stderr);
  check('session contract process', result.status, 0);
  const {testResults} = JSON.parse(readFileSync(report,'utf8'));
  check('session suites run', testResults.filter(file=>file.status==='passed').length, tests.length);
  const passed = testResults.flatMap(file=>file.assertionResults).filter(test=>test.status==='passed');
  const checks = adverse ? ['binding after resume failure followed by expired','binding after storage_failure followed by recovery',
    'uses the latest resume','retired session events','retired ledger','real root locked','device revocation','locks immediately','cancellation result','drops delayed A responses'] :
    ['returns to the exact callback','keeps primary routes mounted','notification deep links','focus verification'];
  for (const phrase of checks) check(phrase,passed.some(test=>test.title.includes(phrase)),true);
}

async function builtAssets(page) {
  const paths=await page.evaluate(()=>['/app',...Array.from(document.querySelectorAll('script[src],link[rel=stylesheet]'),
    node=>node.getAttribute('src')??node.getAttribute('href'))]);
  const read=paths=>page.evaluate(async paths=>Promise.all(paths.map(async path=>{
    const result=await fetch(path);
    return [path,{contentType:result.headers.get('content-type'),body:await result.text()}];
  })),paths);
  const files=new Map();
  // Follow the chunks that a page loads on demand, not only those named in the HTML.
  for(let next=paths;next.length;){
    const loaded=await read(next);
    for(const [path,file] of loaded)files.set(path,file);
    const named=loaded.flatMap(([,{body}])=>Array.from(body.matchAll(/(?:assets|\.)\/([\w-]+\.(?:js|css))\b/g),match=>'/assets/'+match[1]));
    next=[...new Set(named)].filter(path=>!files.has(path));
  }
  return files;
}

async function capture(page, output, name) {
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

// Replay this exact build on a secure loopback origin. All requests are fulfilled in memory.
async function approval(page,{origin,check,output},adverse) {
  const secure=origin.replace('http:', 'https:');
  const assets=await builtAssets(page);
  const request='00000000-0000-4000-8000-000000000000';
  const state='s'.repeat(32);
  let approvals=0;
  const callback=secure+'/android/auth/callback';
  await page.route(secure+'/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/android/auth/callback')return route.fulfill({body:'',contentType:'text/plain'});
    if(path==='/api/mobile-auth/requests/'+request+'/approval'&&route.request().method()==='POST'){
      approvals++;
      return route.fulfill({json:{approved:true,code:'c'.repeat(32),callbackUrl:callback,expiresAt:'2026-03-09T16:05:00.000Z'}});
    }
    const file=assets.get(path==='/mobile/authorize'?'/app':path);
    return file?route.fulfill(file):route.abort();
  });
  await page.goto(secure+'/mobile/authorize?request_id='+request+'&state='+state);
  const expected=adverse
    ? {name:'Cancel sign-in', approvals:0, error:'access_denied', code:null}
    : {name:'Continue to app', approvals:1, error:null, code:'c'.repeat(32)};
  const action=page.getByRole('button',{name:expected.name});
  await action.waitFor();
  await capture(page,output,'approval');
  await action.press('Enter');
  await page.waitForURL(callback+'?*');
  const params=new URL(page.url()).searchParams;
  check('callback state retained',params.get('state'),state);
  check('approval is explicit',approvals,expected.approvals);
  check('callback error',params.get('error'),expected.error);
  check('callback code withheld on cancellation',params.get('code'),expected.code);
}

function sessionResponse({path,url,operation,fixture,seed,state,lookup}){
  let json;
  if (path==='/api/preferences') json={reportingTimezone:fixture.reportingTimezone,weekStart:1,preferredCurrency:'CAD',revision:7};
  else if (path==='/api/analysis/pulse') json=operation==='read'
    ? {version:1,operation:'read',settings:{...owner,revision:1,forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}} : {};
  else if (path==='/api/reports/summary') json=homeReport(seed,query(url),owner);
  else if (path==='/api/review/alerts') json={items:[],reviewCount:0,page:{limit:50,nextCursor:null}};
  else json=lookup(url,state)??{};
  return json;
}

function serveAsset(route,assets,path){
  const file=assets.get(path)??(['/','/app','/mobile/authorize'].includes(path)?assets.get('/app'):undefined);
  return file?route.fulfill(file):route.fallback();
}

async function intercept(page, {origin, fixture}) {
  const seed=comparisonSeed(fixture.clock.slice(0,10));
  const data=projection(fixture);
  data.accounts=[{id:'everyday',name:'Everyday',currency:'CAD',kind:'chequing',institution:'Example',currencies_json:'["CAD","CNY"]'}];
  data.transactions=seed.transactions.map(row=>({
    id:row.id,account_id:row.accountId,merchant:row.merchant,category:row.category,amount_minor:Number(row.sourceAmountMinor),
    currency:row.currency,kind:row.kind,status:row.status,source:'manual',override_revision:row.editRevision,
    annotation_revision:row.revision,date:row.occurredAt.slice(0,10),fingerprint:row.id,
  }));
  const lookup=responses(fixture,data);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':owner.userId,'X-Ledger-Id':owner.ledgerId};
  const assets=await builtAssets(page);
  const state={seed,revision:fixture.revision,requests:[],denied:false,foreign:false,paused:false,release:undefined};
  await page.route(origin+'/**', async route=>{
    const request=route.request(), url=new URL(request.url());
    const path=url.pathname;
    if (!path.startsWith('/api/')) return serveAsset(route,assets,path);
    const operation=path==='/api/analysis/pulse'?request.postDataJSON()?.operation:undefined;
    state.requests.push({path,method:request.method(),operation});
    if (state.denied && path==='/api/session') return route.fulfill({status:403,json:{error:'Access denied'}});
    let identity=headers;
    if (path==='/api/transactions') {
      if (state.paused) await new Promise(resolve=>{state.release=resolve;});
      if (state.foreign) identity={...headers,'X-Ledger-Id':'other'};
    }
    const json=sessionResponse({path,url,operation,fixture,seed,state,lookup});
    return route.fulfill({headers:identity,json});
  });
  await page.clock.setFixedTime(new Date(fixture.clock));
  return state;
}

async function entry(page, ctx, state) {
  const {origin, check, output}=ctx;
  await page.goto(origin+'/');
  await page.getByText('Sample spending',{exact:true}).waitFor();
  check('public mark',await page.locator('.landing-brand .brand-mark').count(),1);
  state.requests.length=0;
  await page.getByRole('button',{name:'This week'}).click();
  check('public sample window',await page.locator('.landing-window-picker button[aria-pressed="true"]').innerText(),'This week');
  check('isolated sample sends no requests',state.requests,[]);
  await capture(page,output,'intro');
  await page.locator('.landing-primary-action').press('Enter');
  await page.getByRole('slider').waitFor();
  check('converted hero',await page.locator('.home-primary .pulse-hero').innerText(),'846.20 CAD');
  check('equal elapsed change',await page.locator('.home-delta strong').innerText(),'+CAD\u00a0120.00');
  check('private mark',await page.locator('.app-nav .brand-mark').isVisible(),true);
  check('sample absent in private workspace',await page.locator('.landing-snapshot').count(),0);
  check('no sample write',state.requests.filter(r=>r.method!=='GET').every(r=>r.path==='/api/analysis/pulse'&&r.operation==='read'),true);
  check('private header Add only',await page.locator('header [aria-label="Add transaction"]').count(),1);
}

async function returnToDay(page,{check,output}) {
  const slider=page.getByRole('slider');
  await slider.press('Home');
  await slider.press('ArrowRight');
  check('selected second day',await slider.getAttribute('aria-valuenow'),'1');
  check('cumulative includes CNY',await page.locator('.home-point span').first().innerText(),'Through Mar 2 · 116.72 CAD');
  check('day only converted CAD',await page.locator('.home-point span').last().innerText(),'Mar 2 only · 16.72 CAD');
  const jump=page.locator('[data-focus="day-activity"]');
  await jump.focus();
  await jump.evaluate(el=>el.scrollIntoView({block:'center'}));
  const scroll=await page.evaluate(()=>scrollY);
  check('scroll is nonzero',scroll>0,true);
  await jump.press('Enter');
  await page.waitForSelector('.activity-date time');
  check('day evidence',await page.locator('.activity-date time').evaluateAll(nodes=>nodes.map(node=>node.dateTime)),['2026-03-02']);
  check('day evidence original CNY',await page.locator('.record-amount bdi').evaluateAll(rows=>rows.map(row=>row.textContent.includes('CNY'))),[true]);
  const search=page.getByRole('textbox',{name:'Search transactions'});
  const row=page.locator('.activity-record .transaction-open').first();
  const merchant=(await row.locator('.activity-identity bdi').innerText()).trim();
  check('day merchant',merchant,'Page One');
  await search.fill(merchant);
  await page.locator('.transaction-tools summary').click();
  await row.focus();
  await row.press('Enter');
  await page.waitForSelector('dialog.pulse-sheet[open]');
  check('matching payment dialog',await page.locator('dialog.pulse-sheet h2').innerText(),merchant);
  check('opaque history state',await page.evaluate(()=>Object.keys(history.state??{}).sort()),['key','view']);
  check('private filters absent from URL',new URL(page.url()).search,'?view=transactions');
  await capture(page,output,'detail');
  await page.goBack();
  await page.locator('dialog.pulse-sheet').waitFor({state:'detached'});
  check('query restored',await search.inputValue(),merchant);
  check('filter disclosure retained',await page.locator('.transaction-tools').evaluate(el=>el.open),true);
  check('row focus restored',await row.evaluate(el=>el===document.activeElement),true);
  await page.goBack();
  await slider.waitFor();
  check('day restored',await slider.getAttribute('aria-valuenow'),'1');
  check('scroll restored',await page.evaluate(()=>scrollY),scroll);
  check('day action focused',await jump.evaluate(el=>el===document.activeElement),true);
  await capture(page,output,'day-returned');
  await page.goForward();
  await search.waitFor();
  check('Forward restores filtered Activity',await search.inputValue(),merchant);
}

async function draftAndMenus(page,{check,output,origin}) {
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Add transaction').click();
  const amount=page.locator('.manual-form input[inputmode=decimal]');
  await amount.fill('30.42');
  await page.goBack();
  await amount.waitFor();
  check('draft preserved on return',await amount.inputValue(),'30.42');
  await page.goForward();
  check('draft preserved on forward',await amount.inputValue(),'30.42');
  const asked=[];
  page.once('dialog',dialog=>{asked.push(dialog.type());return dialog.accept();});
  await page.locator('.draft-heading').getByRole('button',{name:'Close',exact:true}).click();
  check('typed draft asks before it is dropped',asked,['confirm']);
  check('Add trigger focus',await button('Add transaction').evaluate(el=>el===document.activeElement),true);
  await button('Notifications').click();
  await page.locator('#notifications-panel .text-button').click();
  await page.waitForSelector('.ledger-review');
  check('no Add in review',await button('Add transaction').count(),0);
  await button('Open profile menu').press('Enter');
  await page.locator('#profile-panel').getByRole('button',{name:'Accounts & settings'}).press('Enter');
  await page.waitForSelector('#reporting-settings');
  check('settings has no Add',await button('Add transaction').count(),0);
  await page.goto(origin+'/app?view=transactions');
  await page.waitForSelector('.activity-record');
  check('direct link',(await page.locator('.app-nav nav [aria-current]').textContent()).trim(),'Transactions');
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const tap=async locator=>{
    await locator.scrollIntoViewIfNeeded();
    const box=await locator.boundingBox();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  await button('Open navigation').press('Enter');
  await page.waitForSelector('.app-nav.is-open');
  await page.keyboard.press('Escape');
  check('Escape restores menu focus',await button('Open navigation').evaluate(el=>el===document.activeElement),true);
  await tap(button('Open navigation'));
  await page.waitForSelector('.app-nav.is-open');
  await capture(page,output,'drawer');
  await tap(button('Overview'));
  await page.waitForSelector('.home-primary .pulse-hero');
  check('drawer is closed after touch',await page.locator('.app-nav.is-open').count(),0);
  check('narrow header fits',await page.locator('.topbar').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  await capture(page,output,'narrow');
  await page.setViewportSize({width:1440,height:1000});
  await page.emulateMedia({colorScheme:'light'});
  await capture(page,output,'wide');
}

async function adverseJourney(page,ctx,state) {
  const {origin,check,output}=ctx;
  state.denied=true;
  await page.goto(origin+'/app?view=transactions');
  await page.getByText('Could not load your private ledger',{exact:true}).waitFor();
  check('disabled user sees no ledger',await page.locator('.app-shell').count(),0);
  check('entry recovery preserves mark',await page.locator('main .brand-mark').isVisible(),true);
  await capture(page,output,'locked');
  state.denied=false;
  await page.goto(origin+'/app?view=transactions&ledgerId=other&filter=private#hidden');
  await page.getByRole('slider').waitFor();
  check('foreign link discarded',page.url(),origin+'/app');
  state.foreign=true;
  await page.reload();
  await page.getByText('Could not load your private ledger',{exact:true}).waitFor();
  check('revoked response closes private session',await page.locator('.app-shell').count(),0);
  state.foreign=false;
  await approval(page,ctx,true);
  state.paused=true;
  await page.goto(origin+'/app');
  await page.getByRole('button',{name:'Open profile menu'}).click();
  check('slow private read is pending',typeof state.release,'function');
  await page.locator('.shell-sign-out').evaluate(link=>{
    link.addEventListener('click',event=>event.preventDefault(),{once:true});
    link.click();
  });
  const gone=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(!document.querySelector('.app-shell')))));
  check('sign out clears before paint',gone,true);
  state.release();
  await page.waitForLoadState('networkidle');
  check('late financial response discarded',await page.locator('.app-shell,.activity-record,.home-primary').count(),0);
  await capture(page,output,'signed-out');
}

async function run(ctx,adverse) {
  await withWebApp(ctx,async page=>{
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const state=await intercept(page,ctx);
    try {
      await entry(page,ctx,state);
      if(adverse) await adverseJourney(page,ctx,state);
      else {
        await returnToDay(page,ctx);
        await draftAndMenus(page,ctx);
        await approval(page,ctx,false);
      }
      ctx.check('no uncaught browser errors',errors,[]);
    } catch(error) {
      await capture(page,ctx.output,'failed');
      writeFileSync(join(ctx.output,'failure.log'),String(error.stack));
      throw error;
    } finally {
      state.release?.();
      writeFileSync(join(ctx.output,'observations.json'),JSON.stringify({requests:state.requests,errors},null,2));
    }
  });
  contracts(ctx,adverse);
}

export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
