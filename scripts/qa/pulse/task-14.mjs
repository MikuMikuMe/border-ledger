import {spawnSync} from 'node:child_process';
import {writeFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection, responses} from './web-baseline-data.mjs';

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
  const files=await page.evaluate(async paths=>Promise.all(paths.map(async path=>{
    const result=await fetch(path);
    return [path,{contentType:result.headers.get('content-type'),body:await result.text()}];
  })),paths);
  return new Map(files);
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

async function intercept(page, {origin, fixture}) {
  const data = projection(fixture);
  const lookup = responses(fixture,data);
  const headers = {'X-Ledger-Session':'synthetic','X-Ledger-Id':'ledger-0','X-Ledger-User':'owner-a'};
  const state = {revision:fixture.revision, requests:[], denied:false, foreign:false, paused:false};
  await page.route(origin+'/**', async route=>{
    const request=route.request(), url = new URL(request.url());
    const path=url.pathname;
    if (path==='/') return route.fallback({url:origin+'/app'});
    if (!path.startsWith('/api/')) return route.fallback();
    state.requests.push({path,method:request.method()});
    if (state.denied && path==='/api/session') return route.fulfill({status:403,json:{error:'Access denied'}});
    if (state.paused && path==='/api/transactions') await new Promise(resolve=>{state.release=resolve;});
    const identity=state.foreign && path==='/api/transactions' ? {...headers,'X-Ledger-Id':'other'} : headers;
    return route.fulfill({headers:identity,json:lookup(url,state)??{}});
  });
  await page.clock.setFixedTime(new Date(fixture.clock));
  return state;
}

async function capture(page, output, name) {
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled'});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

async function entry(page, ctx, state) {
  const {origin, check, output}=ctx;
  await page.goto(origin+'/');
  await page.getByText('Sample spending',{exact:true}).waitFor();
  check('public mark',await page.locator('.landing-brand .brand-mark').count(),1);
  await page.getByRole('button',{name:'This week'}).click();
  check('isolated sample sends no requests',state.requests,[]);
  await capture(page,output,'intro');
  await page.locator('.landing-primary-action').press('Enter');
  await page.waitForSelector('.overview-ledger .merchant-name');
  check('private mark',await page.locator('.app-nav .brand-mark').isVisible(),true);
  check('sample absent in private workspace',await page.locator('.landing-snapshot').count(),0);
  check('no sample write',state.requests.every(r=>r.method==='GET'),true);
  check('private header Add only',await page.locator('header [aria-label="Add transaction"]').count(),1);
}

async function returnToDay(page,{check,output}) {
  const slider=page.getByRole('slider');
  await slider.press('End');
  const selected=await slider.getAttribute('aria-valuetext');
  check('selected point uses full day',/^\d{4}-\d\d-\d\d$/.test(selected),true);
  const jump=page.locator('[data-focus="chart"] button');
  await jump.focus();
  await jump.evaluate(el=>el.scrollIntoView({block:'center'}));
  const scroll=await page.evaluate(()=>scrollY);
  check('scroll is nonzero',scroll>0,true);
  await jump.press('Enter');
  await page.waitForSelector('.activity-date time');
  check('day evidence',await page.locator('.activity-date time').evaluateAll(nodes=>nodes.map(node=>node.dateTime)),[selected]);
  check('day evidence respects CAD lane',await page.locator('.record-amount bdi').evaluateAll(rows=>rows.map(row=>row.textContent.slice(-3))),['CAD']);
  const search=page.getByRole('textbox',{name:'Search transactions'});
  const row=page.locator('.activity-record .transaction-open').first();
  const merchant=await row.textContent();
  await search.fill(merchant);
  await page.locator('.transaction-tools summary').click();
  await row.press('Enter');
  await page.waitForSelector('dialog.transaction-detail[open]');
  check('matching payment by id',await page.locator('#transaction-detail-title').textContent(),merchant);
  check('opaque history state',await page.evaluate(()=>Object.keys(history.state).sort()),['key','view']);
  check('private filters absent from URL',new URL(page.url()).search,'?view=transactions');
  await capture(page,output,'detail');
  await page.goBack();
  await page.locator('.transaction-detail').waitFor({state:'detached'});
  check('query restored',await search.inputValue(),merchant);
  check('filter disclosure retained',await page.locator('.transaction-tools').evaluate(el=>el.open),true);
  check('row focus restored',await row.evaluate(el=>el===document.activeElement),true);
  await page.goBack();
  await slider.waitFor();
  check('day restored',await slider.getAttribute('aria-valuetext'),selected);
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
  await button('Notifications').click();
  await page.locator('#notifications-panel .text-button').click();
  await page.waitForSelector('.ledger-review');
  check('no Add in review',await button('Add transaction').count(),0);
  await page.goBack();
  await amount.waitFor();
  check('draft restored',await amount.inputValue(),'30.42');
  await page.locator('.manual-form .quiet-button').last().click();
  check('Add trigger focus',await button('Add transaction').evaluate(el=>el===document.activeElement),true);
  await button('Open profile menu').press('Enter');
  await page.locator('#profile-panel button.text-button').press('Enter');
  await page.waitForSelector('#reporting-settings');
  check('settings has no Add',await button('Add transaction').count(),0);
  await page.goto(origin+'/app?view=transactions');
  await page.waitForSelector('.activity-record');
  check('direct link',await page.locator('nav [aria-current]').textContent(),'Transactions');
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
  await page.waitForSelector('.overview-ledger');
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
  await page.waitForSelector('.overview-ledger');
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
  check('late financial response discarded',await page.locator('.app-shell,.activity-record,.overview-ledger').count(),0);
  await capture(page,output,'signed-out');
}

async function run(ctx,adverse) {
  await withWebApp(ctx,async page=>{
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.getByText('No confirmed activity yet',{exact:true}).waitFor();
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
