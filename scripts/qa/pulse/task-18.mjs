import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {runnerImport} from 'vite';
import {projection,responses} from './web-baseline-data.mjs';
import {withWebApp} from './web-host.mjs';

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const radio=(page,name)=>page.getByRole('radio',{name,exact:true});
const checkbox=(page,name)=>page.getByRole('checkbox',{name,exact:true});
async function capture(page,ctx,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,name+'.txt'),await page.locator('body').ariaSnapshot());
}
async function preferenceResponse(state,pulse,body,reply){
  if(state.user!=='owner-a')return reply({version:1,operation:'read',settings:{userId:state.user,ledgerId:'ledger-0',
    defaultScreen:'chart',revision:1,forgetGeneration:0,learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}});
  if(body.operation==='edit'&&state.fail)return reply({error:'Unavailable'},503);
  if(state.malformed)return reply({version:1,operation:'read',settings:{userId:'foreign',memory:['<img onerror=alert(1)>']}});
  const result=JSON.parse(await pulse(JSON.stringify(body)));
  if(['edit','forget'].includes(body.operation))state.writes.push(body.change);
  return reply(result);
}
function accountPreferences(){
  let language={revision:1,language:'en'};
  let preferences={revision:1,weekStart:1,reportingTimezone:'America/Toronto',preferredCurrency:null};
  return {
    reporting(body,reply,failed){
      if(failed)return reply({error:'Unavailable'},503);
      if(body)preferences={...body,revision:preferences.revision+1};
      return reply(preferences);
    },
    language(body,reply){
      if(body)language={language:body.language,revision:language.revision+1};
      return reply(language);
    },
  };
}
async function services(page,{fixture,origin}){
  const {module:{createSettingsProbe}}=await runnerImport('./mobile/qa/settings-pulse.js',{configFile:false});
  const api=responses(fixture,projection(fixture));
  const state={revision:fixture.revision,user:'owner-a',provider:'synthetic-revision',writes:[],calls:[],fail:false};
  const pulse=createSettingsProbe(state.user,'ledger-0');
  const account=accountPreferences();
  await page.route(origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':state.user,'X-Ledger-Id':'ledger-0'};
    const reply=(json,status=200)=>route.fulfill({headers,status,json});
    const body=request.postDataJSON();
    state.calls.push([path,body?.operation??request.method()]);
    if(path==='/api/analysis/pulse')return preferenceResponse(state,pulse,body,reply);
    if(path==='/api/analysis')return reply({configurations:[{provider:'openai',model:'test',revision:state.provider,sharingConfirmed:true}],
      detailedTransactions:true,preferences:{merchantSummary:true,transactionDetails:true}});
    if(path==='/api/preferences')return account.reporting(body,reply,state.fail);
    if(path==='/api/account/language')return account.language(body,reply);
    return reply(api(url,state)??{});
  });
  return state;
}

// The one AI switch for a provider. Turning it on opens the consent sheet once;
// confirming it saves both fields together.
const aiSwitch=page=>page.getByRole('switch',{name:/OpenAI/});
async function reviewSharing(page){
  await aiSwitch(page).click();
  await button(page,'Allow').click();
  await page.locator('.pulse-preferences [role=status]').getByText('Saved',{exact:true}).waitFor();
}
async function changeLanguage(page,language){
  await page.locator('.language-setting .language-trigger').click();
  await page.locator('.language-setting [role=option][lang="'+language+'"]').click();
  await page.locator('html[lang="'+language+'"]').waitFor();
}

const openScreens=page=>page.locator('.preference-row').click();

async function positive(page,ctx,state){
  const {check}=ctx;
  await radio(page,'Quick look').press('Space');
  await page.locator('.pulse-preferences').getByText('Saved',{exact:true}).waitFor();
  await page.reload();
  await openScreens(page);
  await radio(page,'Quick look').waitFor();
  check('fresh web launch restores Quick look',await radio(page,'Quick look').isChecked(),true);
  await radio(page,'Chart').click();
  await page.locator('.pulse-preferences').getByText('Saved',{exact:true}).waitFor();
  await button(page,'AI and privacy').click();
  await button(page,'Why this?').click();
  check('linked preference shows its origin',await page.getByText(/You chose this/).isVisible(),true);
  await capture(page,ctx,'privacy');
  check('legacy sharing is not Pulse approval',await checkbox(page,'Merchant summaries').isChecked(),false);
  for(const field of ['Merchant summaries','Transaction details','Merchant summaries','Transaction details'])await reviewSharing(page,field);
  check('both choices switched on and back off',state.writes.filter(change=>change.sharing)
    .map(({sharing})=>[sharing.merchantSummary,sharing.transactionDetails]),[[true,false],[true,true],[false,true],[false,false]]);
  const zone=page.getByRole('combobox',{name:'Time zone'});
  await zone.focus();
  await zone.press('End');
  await page.waitForFunction(()=>document.querySelector('#reporting-settings select[aria-label="Time zone"]')?.value==='Asia/Shanghai');
  check('saved time zone retains keyboard focus',await zone.evaluate(el=>el===document.activeElement),true);
  const {module:{getReportWindows}}=await runnerImport('./src/domain/reporting.ts',{configFile:false});
  const time=new Date('2026-03-08T04:30:00Z');
  check('report day follows the chosen timezone',['America/Toronto',await zone.inputValue()].map(tz=>getReportWindows(time,tz)[0].start),
    ['2026-03-07','2026-03-08']);
  await button(page,'Edit').click();
  await radio(page,'Monthly summaries').click();
  await button(page,'Save preference').click();
  await page.getByText('Monthly summaries',{exact:true}).waitFor();
  check('edited memory acknowledged',state.writes.at(-1).remember.value.frequency,'monthly');
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  for(const locale of ['zh-Hans','zh-Hant','ja','fr','es','en']){
    await changeLanguage(page,locale);
    await page.locator('.pulse-preferences').evaluate(el=>el.scrollIntoView());
    check('fits narrow screen '+locale,await page.locator('.pulse-preferences').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await capture(page,ctx,'narrow-'+locale);
    if(locale==='en'||locale==='zh-Hans')await largeText(page,ctx,locale);
  }
}

async function largeText(page,ctx,locale){
  await page.emulateMedia({colorScheme:'light',forcedColors:'active',reducedMotion:'reduce'});
  const large=await page.addStyleTag({content:'html { font-size: 200% !important }'});
  const section=page.locator('.pulse-preferences');
  await section.evaluate(el=>el.scrollIntoView());
  ctx.check('large text wraps at 320 '+locale,await section.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  ctx.check('all new controls meet target '+locale,await section.locator('button,label').evaluateAll(nodes=>
    nodes.every(el=>el.offsetWidth>=48&&el.offsetHeight>=48)),true);
  await capture(page,ctx,'large-'+locale);
  await large.evaluate(el=>el.remove());
  await page.emulateMedia({colorScheme:'dark',forcedColors:'none',reducedMotion:'reduce'});
}
async function negative(page,ctx,state){
  const {check}=ctx;
  state.fail=true;
  await radio(page,'Quick look').click();
  await page.getByText(/Couldn’t confirm this change/).waitFor();
  check('failed save is never acknowledged',await page.getByText('Saved',{exact:true}).count(),0);
  await capture(page,ctx,'save-failure');
  const zone=page.getByRole('combobox',{name:'Time zone'});
  await zone.focus();
  await zone.press('End');
  await page.waitForFunction(()=>!document.querySelector('#reporting-settings select')?.disabled);
  check('rejected time zone retains keyboard focus',await zone.evaluate(el=>el===document.activeElement),true);
  check('failed reporting change keeps original day boundary',await zone.inputValue(),'America/Toronto');
  state.fail=false;
  await button(page,'Retry').click();
  await button(page,'AI and privacy').click();
  await checkbox(page,'Merchant summaries').click();
  await button(page,'Confirm sharing').waitFor();
  await capture(page,ctx,'sharing-preview');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({state:'detached'});
  check('escape restores checkbox focus',await checkbox(page,'Merchant summaries').evaluate(el=>el===document.activeElement),true);
  check('cancelled preview has no write',state.writes.length,0);
  await reviewSharing(page,'Merchant summaries');
  state.provider='replacement';
  await page.reload();
  await button(page,'AI and privacy').click();
  check('replacement key resets sharing',await checkbox(page,'Merchant summaries').isChecked(),false);
  await button(page,'Forget').click();
  await button(page,'Confirm removal').click();
  await page.getByText('No saved preferences yet.').waitFor();
  await page.reload();
  await button(page,'AI and privacy').click();
  await page.getByText('No saved preferences yet.').waitFor();
  check('reconnect does not resurrect memory',await page.getByText('Weekly summaries').count(),0);
  state.malformed=true;
  await page.reload();
  await page.getByText('Couldn’t load preferences.').waitFor();
  check('malformed data exposes no defaults',await page.locator('.pulse-preferences input').count(),0);
  state.malformed=false;
  state.user='second';
  await page.reload();
  await button(page,'AI and privacy').click();
  check('other owner has no sharing',await checkbox(page,'Merchant summaries').isChecked(),false);
  check('no automatic notification choice',state.writes.some(change=>'remindersDisabled' in change),false);
  await capture(page,ctx,'second-owner');
}

function contracts(ctx,scenario){
  const report=join(ctx.output,'settings-contracts.json');
  const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-settings.test.ts',
    '-t','Pulse settings '+scenario,'--reporter=json','--outputFile='+report],{encoding:'utf8',timeout:120000});
  writeFileSync(join(ctx.output,'contracts.log'),run.stdout+run.stderr+'\nexit '+run.status);
  ctx.check('scoped settings integration exit',run.status,0);
  const results=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults);
  const tests=results.filter(test=>test.ancestorTitles.includes('Pulse settings '+scenario));
  ctx.check('required native settings cases',tests.length>=(scenario==='happy'?3:5),true);
  for(const test of tests)ctx.check(test.title.replace(/[^\w -]/g,''),test.status,'passed');
}
async function run(ctx,scenario){
  contracts(ctx,scenario);
  await withWebApp(ctx,async page=>{
    const state=await services(page,ctx);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    try{
      await page.goto(ctx.origin+'/app?view=accounts');
      await openScreens(page);
      await radio(page,'Chart').waitFor();
      await (scenario==='happy'?positive:negative)(page,ctx,state);
      ctx.check('no unapproved provider requests',state.calls.some(([path,operation])=>
        path.startsWith('/api/analysis/run')||operation==='confirm'),false);
      ctx.check('no browser errors',errors,[]);
    }catch(error){
      writeFileSync(join(ctx.output,'error.log'),String(error.stack));
      await capture(page,ctx,'failed');
      throw error;
    }finally{
      writeFileSync(join(ctx.output,'observations.json'),JSON.stringify({state,errors},null,2));
    }
  });
}
export const happy=ctx=>run(ctx,'happy');
export const failure=ctx=>run(ctx,'failure');
