import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';
import {comparisonSeed,homeReport} from '../../../mobile/qa/home-evidence.mjs';

const owner={userId:'owner-a',ledgerId:'ledger-0'};
function query(url){
  const get=name=>url.searchParams.get(name);
  return {startDate:get('from'),endDate:get('to'),reportingCurrency:get('reportingCurrency'),currency:get('currency'),
    timeZone:get('timeZone'),includeProvisional:get('includeProvisional')==='true',category:get('category')};
}

async function serveReport(state,url,send){
  const selection=query(url);
  const report=homeReport(state.seed,selection,owner);
  if(state.slow&&!selection.includeProvisional){
    state.slow=false;
    await new Promise(resolve=>{state.release=resolve;});
  }
  return send(report);
}

async function fixtureRoutes(page,ctx){
  const {origin,fixture}=ctx;
  await page.goto('about:blank');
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
  const state={seed,revision:fixture.revision,requests:[],language:'en',errors:[],screen:'chart'};
  await page.route(origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const send=json=>route.fulfill({headers,json});
    state.requests.push({path,method:request.method(),query:url.search});
    if(path==='/api/preferences')return send({reportingTimezone:fixture.reportingTimezone,weekStart:1,preferredCurrency:'CAD',revision:7});
    if(path==='/api/account/language')return send({language:state.language,revision:7});
    if(path==='/api/analysis/pulse'){
      const body=request.postDataJSON();
      if(body.operation!=='read'){state.errors.push('unexpected preference mutation');return route.abort();}
      return send({version:1,operation:'read',settings:{...owner,revision:1,forgetGeneration:0,
        defaultScreen:state.screen,learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}});
    }
    if(path==='/api/reports/summary')return serveReport(state,url,send);
    return send(lookup(url,state)??{});
  });
  await page.clock.setFixedTime(new Date(fixture.clock));
  page.on('pageerror',error=>state.errors.push(error.message));
  return state;
}

async function capture(page,output,name,fullPage=true){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),animations:'disabled',fullPage});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}
async function load(page,origin){
  await page.goto(origin+'/app');
  await page.locator('.home-primary .pulse-hero').waitFor();
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function scrub(page){
  const box=await page.getByRole('slider').boundingBox();
  const x=f=>box.x+f*box.width,y=box.y+64;
  await page.mouse.move(x(.88),y);await page.mouse.down();
  await page.mouse.move(x(.125),y,{steps:8});await page.mouse.up();
}
async function inspect(page,{check,output}){
  await scrub(page);
  const slider=page.getByRole('slider');
  check('selected second day',await slider.getAttribute('aria-valuenow'),'1');
  check('F02 cumulative includes CNY',await page.locator('.home-point span').first().innerText(),'Through Mar 2 · 116.72 CAD');
  check('F03 day only',await page.locator('.home-point span').last().innerText(),'Mar 2 only · 16.72 CAD');
  const row=page.locator('.home-evidence .home-payment');
  check('original CNY visible',/CNY\s88\.00/.test(await row.innerText()),true);
  await capture(page,output,'selected');
  await row.focus();
  await row.press('Enter');
  await page.getByRole('dialog',{name:'Page One'}).waitFor();
  await capture(page,output,'payment');
  check('private evidence omitted from URL',new URL(page.url()).search,'?view=transactions');
  await page.goBack();
  await slider.waitFor();
  check('return to selected day',await slider.getAttribute('aria-valuenow'),'1');
  check('return to payment trigger',await row.evaluate(node=>node===document.activeElement),true);
  await button(page,'Quick look').click();
  check('compact replaces chart',await slider.count(),0);
  check('compact trend exists',await page.locator('.home-spark path').count(),1);
  await capture(page,output,'quick');
  await button(page,'Chart').click();
  check('same point after two swaps',await slider.getAttribute('aria-valuenow'),'1');
  await slider.press('ArrowRight');
  check('refund decreases cumulative',(await slider.getAttribute('aria-valuetext')).includes('114.82 CAD'),true);
}

async function compare(page,{check,output}){
  await page.locator('.home-reason > button').click();
  const groups=page.locator('.home-changed summary');
  check('sum from the earlier total to this one',await page.locator('.change-sum').evaluateAll(rows=>rows.map(row=>[...row.children].map(part=>part.textContent.replace(/\s+/g,' ').trim()).join(' '))),
    ['Feb 1–9 CAD 726.20','Union Rail difference +CAD 160.00','Taxi difference −CAD 50.00','Skin Care difference +CAD 30.00','Other changes −CAD 20.00','Mar 1–9 CAD 846.20']);
  check('contributing payments',await page.locator('.change-proof .home-payment strong').allTextContents(),['Union Rail','Union Rail']);
  await groups.first().click();
  check('empty comparison shows the correct period',await page.locator('.home-changed details').first().locator('p').innerText(),'Mar 1 – Mar 9 · No payments');
  await capture(page,output,'explanation');
  await groups.first().click();
  const payment=page.locator('.change-proof .home-payment').last();
  await payment.press('Enter');
  await page.getByRole('dialog',{name:'Union Rail'}).waitFor();
  await capture(page,output,'previous-payment');
  await page.goBack();
  await page.locator('.home-changed').waitFor();
  check('restore prior contributor focus',await payment.evaluate(node=>document.activeElement===node),true);
}

async function setRange(page,start,end){
  await page.locator('.home-period .period-trigger').click();
  await button(page,'Custom').click();
  await page.getByLabel('Start date',{exact:true}).fill(start);
  await page.getByLabel('End date',{exact:true}).fill(end);
  await button(page,'Apply range').click();
}

async function plottedTargets(page,{check,output}){
  const slider=page.getByRole('slider');
  await setRange(page,'2026-02-07','2026-03-09');
  await slider.waitFor();
  check('one plotted day per day in a 31-day range',await slider.getAttribute('aria-valuemax'),'30');
  const marker=page.locator('.home-marker');
  await marker.click();
  check('painted right endpoint selects day 31',await slider.getAttribute('aria-valuenow'),'30');
  await slider.press('Home');
  await marker.click();
  check('painted left endpoint selects day 1',await slider.getAttribute('aria-valuenow'),'0');
  await capture(page,output,'first-day');
  await setRange(page,'2026-03-09','2026-03-09');
  await marker.click();
  check('singleton chart selects one day',await page.locator('.home-point span').last().innerText(),'Mar 9 only · 30.00 CAD');
}

async function periods(page,{check,output}){
  const hero=page.locator('.home-primary .pulse-hero');
  for(const [name,amount] of [['Today','30.00 CAD'],['This week','30.00 CAD'],['This month','846.20 CAD']]){
    await page.locator('.home-period .period-trigger').click();
    await button(page,name).click();
    await hero.filter({hasText:amount}).waitFor();
    check('F02 confirmed '+name,await hero.innerText(),amount);
  }
  await plottedTargets(page,{check,output});
  await setRange(page,'2026-03-02','2026-03-03');
  check('custom inclusive refund range',await hero.innerText(),'14.82 CAD');
  await page.locator('.home-period .period-trigger').click();
  await button(page,'This month').click();
  await hero.filter({hasText:'846.20 CAD'}).waitFor();
  await page.locator('.home-options summary').click();
  const provisional=page.getByLabel('Include provisional alerts');
  await provisional.check();
  check('F02 all alerts',await hero.innerText(),'853.20 CAD');
  await provisional.uncheck();
  check('F02 back to confirmed',await hero.innerText(),'846.20 CAD');
  for(const [name,count] of [['Weekly',2],['Monthly',1],['Daily',9]]){
    await page.locator('.chart-range-control > button').click();
    await page.locator('.chart-range-menu').getByText(name,{exact:true}).click();
    check('F03 '+name,await page.locator('.home-table tbody tr').count(),count);
    if(name==='Weekly'){
      await page.locator('.home-primary input[type=date]').fill('2026-03-02');
      check('F03 select any day in a group',await page.locator('.home-point span').last().innerText(),'Mar 2 only · 16.72 CAD');
      await capture(page,output,'weekly');
    }
  }
  await button(page,'See original amounts').click();
  await page.locator('.home-lanes').getByRole('button',{name:/^CNY · /}).click();
  check('original CNY after refund',await hero.innerText(),'78.00 CNY');
  await capture(page,output,'original');
  await button(page,'Convert to CAD').click();
  check('CAD value for CNY only',await hero.innerText(),'14.82 CAD');
  await page.locator('.home-options select').selectOption('');
  check('F02 all sources restored',await hero.innerText(),'846.20 CAD');
  await page.locator('.home-options summary').click();
}

async function happyPath(page,ctx,state){
  const {check,output}=ctx;
  check('single header Add',await button(page,'Add transaction').count(),1);
  check('new owner starts on Chart',await page.getByRole('slider').count(),1);
  check('authoritative converted hero',await page.locator('.home-primary .pulse-hero').innerText(),'846.20 CAD');
  check('equal elapsed change',await page.locator('.home-delta strong').innerText(),'+CAD\u00a0120.00');
  check('wide evidence pane',await page.evaluate(()=>document.querySelector('.home-evidence').offsetLeft>document.querySelector('.home-primary').offsetLeft),true);
  await capture(page,output,'desktop');
  await periods(page,ctx);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  await capture(page,output,'phone');
  await inspect(page,ctx);
  await compare(page,ctx);
  check('only document owns narrow scroll',await page.evaluate(()=>document.body.scrollHeight>innerHeight&&document.documentElement.scrollWidth<=innerWidth),true);
  check('temporary mode does not write preferences',state.requests.filter(r=>r.path==='/api/analysis/pulse').length,1);
  await page.locator('.home-changed header button').click();
  await page.locator('[data-focus=home-ask]').click();
  await page.waitForURL('**/app?view=analysis');
  check('Ask route avoids leaking selection',new URL(page.url()).search,'?view=analysis');
}

async function rateGaps(page,{check,output},state){
  const hero=page.locator('.home-primary .pulse-hero');
  state.seed.missing=true;
  await setRange(page,'2026-03-01','2026-03-02');
  await page.locator('.home-missing').waitFor();
  check('partial dated fixture',await hero.innerText(),'100.00 CAD');
  check('pending original visible',(await page.locator('.home-missing').innerText()).includes('88.00 CNY'),true);
  check('isolated covered day stays plotted',await page.locator('.home-covered-point').count(),1);
  await capture(page,output,'fx-partial');
  state.seed.missing=false;
  await page.locator('.home-missing').getByText('Retry',{exact:true}).click();
  await hero.filter({hasText:'116.72 CAD'}).waitFor();
  check('dated retry fixture',await hero.innerText(),'116.72 CAD');
  state.seed.missing=true;
  await setRange(page,'2026-03-02','2026-03-02');
  await page.locator('.home-missing').getByText('Conversion unavailable',{exact:true}).waitFor();
  check('no invented zero when all rates missing',await hero.count(),0);
  check('no point for an unavailable rate',await page.locator('.home-covered-point,.home-marker').count(),0);
  await capture(page,output,'unavailable');
  await page.locator('.home-missing').getByText('See original amounts').click();
  check('original recovers missing purchase',await hero.innerText(),'88.00 CNY');
  state.seed.missing=false;
}

async function adverse(page,ctx,state){
  const {check,output}=ctx;
  await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
  await scrub(page);
  await page.setViewportSize({width:320,height:640});
  const slider=page.getByRole('slider');
  check('selection survives resize',await slider.getAttribute('aria-valuenow'),'1');
  await capture(page,output,'resized');
  state.slow=true;
  await button(page,'Refresh').click();
  for(let n=0;n<30&&!state.release;n++)await page.waitForTimeout(50);
  check('slow report in flight',typeof state.release,'function');
  state.seed.missing=true;
  await page.locator('.home-options summary').click();
  await page.getByLabel('Include provisional alerts').check();
  await page.getByText('Partial conversion',{exact:true}).first().waitFor();
  state.release();
  await page.waitForLoadState('networkidle');
  check('partial has no prior',await page.locator('[data-trace=prior]').count(),0);
  check('partial has no delta',await page.locator('.home-delta strong').count(),0);
  check('incomplete interval has no complete sounding total',await page.locator('.home-primary .pulse-hero').innerText(),'838.38 CAD');
  await page.locator('.home-table summary').press('Enter');
  const row=page.locator('.home-table tbody tr').nth(1);
  check('gap in both daily and cumulative columns',await row.locator('td').allTextContents(),['—','—']);
  await row.getByRole('button').press('Enter');
  check('table selects the missing day',await slider.getAttribute('aria-valuenow'),'1');
  await capture(page,output,'partial');
  state.seed.missing=false;
  await page.locator('.home-missing').getByText('Retry',{exact:true}).click();
  await page.locator('[data-trace=prior]').waitFor();
  check('retry restores provisional converted total',await page.locator('.home-primary .pulse-hero').innerText(),'853.20 CAD');
  await page.locator('.home-table summary').click();
  await page.locator('.home-options summary').click();
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  await capture(page,output,'large-text');
  check('no narrow overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.evaluate(()=>{document.documentElement.style.fontSize='';});
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await capture(page,output,'forced-colors');
  await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
  await rateGaps(page,ctx,state);
  for(const language of ['zh-Hans','zh-Hant','fr','ja','es']){
    state.language=language;
    await load(page,ctx.origin);
    await page.locator('html[lang="'+language+'"]').waitFor();
    await capture(page,output,language);
    check('narrow locale '+language,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    check('whole payment dates '+language,await page.locator('.home-payment time').evaluateAll(nodes=>
      nodes.length>0&&nodes.every(node=>{
        const range=document.createRange();
        range.selectNodeContents(node);
        return range.getClientRects().length===1;
      })),true);
  }
}

async function run(ctx,scenario){
  return withWebApp(ctx,async page=>{
    const state=await fixtureRoutes(page,ctx);
    const steps=[];
    function check(name,observed,expected){
      steps.push({name,observed,expected});
      ctx.check(name,observed,expected);
    }
    try{
      await load(page,ctx.origin);
      await scenario(page,{...ctx,check},state);
      check('no browser or service errors',state.errors,[]);
    }catch(error){
      writeFileSync(join(ctx.output,'error.log'),String(error.stack));
      if(!page.isClosed())await capture(page,ctx.output,'error');
      throw error;
    }finally{
      writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(steps,null,2));
      writeFileSync(join(ctx.output,'requests.json'),JSON.stringify({requests:state.requests,errors:state.errors},null,2));
    }
  },{singleProcess:false});
}
export {run as runHome,capture,setRange};
export const happy=ctx=>run(ctx,happyPath);
export const failure=ctx=>run(ctx,adverse);
