import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createSettingsProbe} from '../../../mobile/qa/settings-pulse.js';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';
import {march,february,prior,report,purchase} from '../../../tests/fixtures/pulse-chart.ts';

const groceries={category:'Groceries'};
const base=[purchase('Rail',7000),purchase('Stay',3000),purchase('Corner',8000,groceries),
  purchase('Refund',-1000,groceries),purchase('Market',5000,{...groceries,date:march.to})];
const owner={userId:march.ownerId,ledgerId:march.ledgerId};
const otherOwner='owner-b';

function scopedReport(url,state,accountIds){
  const current=url.searchParams.get('from')===march.from;
  const scope=current?march:february;
  return report({...scope,ownerId:state.userId,accountIds,revision:scope.revision+state.revision},current?state.rows:prior);
}

function install(page,ctx,state){
  const data=projection(ctx.fixture);
  const lookup=responses(ctx.fixture,data);
  const accountIds=data.accounts.map(account=>account.id).sort();
  const profiles=new Map([owner.userId,otherOwner].map(id=>[id,
    createSettingsProbe(id,owner.ledgerId,undefined,()=>Date.parse(ctx.fixture.clock))]));
  return page.route(ctx.origin+'/api/**',async route=>{
    const ownerId=state.userId;
    const headers={'X-Ledger-Session':'synthetic','X-Ledger-Id':owner.ledgerId,'X-Ledger-User':ownerId};
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    state.requests.push({path,method:req.method(),body:req.postDataJSON()});
    let json=lookup(url,state)??{};
    if(path==='/api/transactions')json={transactions:[...state.rows,...prior].map(row=>({
      id:row.id,account_id:row.accountId,merchant:row.merchant,category:row.category,amount_minor:row.sourceMinorUnits,
      currency:row.currency,kind:row.kind,status:row.status,source:row.source,annotation_revision:row.annotationRevision,
      override_revision:row.revision,date:row.date,fingerprint:row.id,
    }))};
    if(path==='/api/preferences')json={...json,preferredCurrency:'CAD'};
    if(path==='/api/analysis')json={...json,configurations:state.configurations};
    if(path==='/api/account/language')json={...json,language:state.language,revision:state.revision};
    if(path==='/api/analysis/pulse'){
      if(state.fail&&req.postDataJSON().operation==='edit')return route.fulfill({headers,status:409,json:{}});
      json=JSON.parse(await profiles.get(ownerId)(req.postData()));
    }
    if(path==='/api/reports/summary')json=scopedReport(url,state,accountIds);
    return route.fulfill({headers,json});
  });
}

async function capture(page,output,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),fullPage:true,animations:'disabled'});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

async function open(page,ctx){
  await page.goto(ctx.origin+'/app');
  await page.locator('[data-focus="home-comparison"]').press('Enter');
  await page.locator('[data-focus="comparison-ask"]').press('Enter');
  await showChoices(page);
}
// The discovery choices live in the Preview fields panel.
async function showChoices(page){
  await page.locator('.ask-scope button[aria-controls]').press('Enter');
  await page.locator('.discovery-choices').waitFor();
}
async function web(ctx,scenario){
  await withWebApp(ctx,async page=>{
    const state={rows:base,userId:owner.userId,language:'en',revision:20,configurations:[],requests:[],errors:[]};
    page.on('pageerror',error=>state.errors.push(error.message));
    await install(page,ctx,state);
    await page.clock.setFixedTime(new Date(ctx.fixture.clock));
    try{
      await scenario(page,ctx,state);
      const writes=state.requests.filter(req=>req.method!=='GET');
      ctx.check('No provider or reminder action',writes.every(req=>req.path==='/api/analysis/pulse'&&
        ['read','preview','edit','forget'].includes(req.body.operation)&&!['tool','text'].includes(req.body.change?.kind)),true);
      ctx.check('No uncaught browser errors',state.errors,[]);
    }catch(error){
      writeFileSync(join(ctx.output,'failure.log'),String(error.stack));
      await capture(page,ctx.output,'failed');
      throw error;
    }finally{writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(state,null,2));}
  },{singleProcess:false});
}

const button=(page,name)=>page.getByRole('button',{name,exact:true});
const invite='Did one payment change your top category?';
const totals=page=>page.locator('.discovery-totals strong').allTextContents();
async function choose(page,name){
  await page.locator('.discovery-choices summary').press('Enter');
  await button(page,name).press('Enter');
  await page.locator('.discovery-choices summary').getByText(new RegExp(name+'$')).waitFor();
}

async function study(page,ctx,state){
  await open(page,ctx);
  ctx.check('Ordinary Ask contains one composer',await page.locator('.pulse-ask textarea').count(),1);
  ctx.check('Default invites without revealing',[await page.locator('.discovery-result .ask-invite').count(),
    await page.locator('.discovery-totals').count()],[1,0]);
  await capture(page,ctx.output,'ordinary');
  await choose(page,'Facts');
  const lead=page.getByText('Groceries leads Travel.');
  await lead.waitFor();
  ctx.check('Fact uses refund adjusted totals',await totals(page),['Groceries · 120.00 CAD','Travel · 100.00 CAD']);
  await capture(page,ctx.output,'fact');
  await choose(page,'Questions');
  const question=page.locator('.ask-discovery').getByRole('button',{name:invite});
  await question.focus();
  ctx.check('Question has keyboard focus',await question.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),true);
  ctx.check('Question initially conceals result',await lead.count(),0);
  await capture(page,ctx.output,'question');
  const before=state.requests.length;
  await question.press('Enter');
  await lead.waitFor();
  ctx.check('Instant reveal has no network request',state.requests.length,before);
  ctx.check('Question matches fact',await totals(page),['Groceries · 120.00 CAD','Travel · 100.00 CAD']);
  await page.getByText(/Without 50.00 CAD, Groceries would total 70.00 CAD/).waitFor();
  await page.locator('.discovery-rows summary').press('Enter');
  ctx.check('All five signed payments can be checked',await page.locator('.discovery-rows [data-amount]').allTextContents(),
    ['\u2212CAD\u00a070.00','\u2212CAD\u00a030.00','\u2212CAD\u00a080.00','+CAD\u00a010.00','\u2212CAD\u00a050.00']);
  await capture(page,ctx.output,'reveal');
}

async function revisit(page,ctx,state){
  await button(page,'See if it holds').press('Enter');
  await button(page,'Forget').waitFor();
  ctx.check('Focus lands on saved comparison',await page.locator('.discovery-saved').evaluate(el=>document.activeElement===el),true);
  await capture(page,ctx.output,'saved');
  await open(page,ctx);
  ctx.check('Replay does not reveal unchanged result',await page.locator('.discovery-result').count(),0);
  await button(page,'Forget').waitFor();
  state.rows=[...base,purchase('Train',4000,{date:march.to})];
  state.configurations=[{provider:'openai',model:'synthetic',revision:'qa',sharingConfirmed:true,
    endpoint:'https://api.openai.com/v1/chat/completions'}];
  state.revision++;
  await open(page,ctx);
  await page.getByText('Your saved comparison changed').waitFor();
  ctx.check('Updated comparison survives provider setup',
    await page.getByText('You review every AI request before it is sent.').count(),1);
  ctx.check('Qualifying payment reverses lead',await totals(page),['Travel · 140.00 CAD','Groceries · 120.00 CAD']);
  await page.locator('.discovery-rows summary').press('Enter');
  ctx.check('Six dated entries support the update',await page.locator('.discovery-rows [data-amount]').count(),6);
  await capture(page,ctx.output,'updated');
  await open(page,ctx);
  ctx.check('Subsequent visit is quiet',await page.locator('.discovery-result').count(),0);
  ctx.check('Only one use recorded',state.requests.filter(req=>req.body?.operation==='edit'&&req.body.change.useItem).length,1);
  await button(page,'Forget').press('Enter');
  await page.getByText('Comparison forgotten').waitFor();
  await capture(page,ctx.output,'forgotten');
  await open(page,ctx);
  ctx.check('No repeat prompt after Forget and reload',await page.locator('.discovery-result').count(),0);
}

async function locales(page,ctx,state){
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:720});
  for(const language of ['en','zh-Hans','zh-Hant','ja','fr','es']){
    state.language=language;
    state.revision++;
    await open(page,ctx);
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
    await page.locator('.discovery-result .ask-invite').press('Enter');
    await page.locator('.discovery-rows summary').press('Enter');
    const sizes=await page.locator('.ask-discovery').evaluate(el=>({
      fits:el.scrollWidth<=el.clientWidth+1,
      targets:[...el.querySelectorAll('button,summary')].filter(node=>node.getBoundingClientRect().height>0)
        .every(node=>node.getBoundingClientRect().height>=48),
    }));
    ctx.check(language+' 320px at 200 percent fits',sizes,{fits:true,targets:true});
    await capture(page,ctx.output,'narrow-'+language);
  }
  state.language='en';
  state.revision++;
  await page.emulateMedia({colorScheme:'light'});
  await page.setViewportSize({width:1440,height:1080});
  await open(page,ctx);
  await page.locator('.ask-discovery').getByRole('button',{name:invite}).press('Enter');
}

async function checkLocalDismissals(page,ctx){
  const local=await page.evaluate(()=>sessionStorage.getItem('pulse.dismissed'));
  ctx.check('Tab stores no owner ledger currency or payment labels',
    [owner.userId,otherOwner,owner.ledgerId,'CAD','Market','Groceries','Travel'].some(value=>local.includes(value)),false);
  const deadlines=Object.values(JSON.parse(local));
  const now=Date.parse(ctx.fixture.clock)/1000;
  ctx.check('Both tab dismissals last at most a day',
    deadlines.length===2&&deadlines.every(until=>Number.isSafeInteger(until)&&until>now&&until<=now+86400),true);
  await page.evaluate(now=>{
    const key='pulse.dismissed';
    const stored=JSON.parse(sessionStorage.getItem(key));
    sessionStorage.setItem(key,JSON.stringify({...stored,invalid:'untrusted',aaaaaaaaaaaaaaaa:now-1,bbbbbbbbbbbbbbbb:now+86401}));
  },now);
  await open(page,ctx);
  ctx.check('A fresh visit discards invalid expired and overlong entries',
    await page.evaluate(()=>sessionStorage.getItem('pulse.dismissed')),local);
}

async function dismissals(page,ctx,state){
  await open(page,ctx);
  await choose(page,'Questions');
  await button(page,'Dismiss').press('Enter');
  ctx.check('Dismissed prompt hidden',await page.locator('.discovery-result').count(),0);
  await page.goBack();
  await page.locator('[data-focus="comparison-ask"]').press('Enter');
  await showChoices(page);
  ctx.check('Dismissed prompt stays hidden after return',await page.locator('.discovery-result').count(),0);
  await open(page,ctx);
  ctx.check('Dismissed prompt stays hidden after refresh',await page.locator('.discovery-result').count(),0);
  state.userId=otherOwner;
  await open(page,ctx);
  await choose(page,'Questions');
  ctx.check('Second owner sees their own invitation',await page.locator('.ask-discovery').getByRole('button',{name:invite}).count(),1);
  await button(page,'Dismiss').press('Enter');
  state.userId=owner.userId;
  await open(page,ctx);
  await page.getByText('Discoveries · Questions').waitFor();
  ctx.check('First owner stays quiet after second dismisses in the same tab',await page.locator('.discovery-result').count(),0);
  await capture(page,ctx.output,'first-owner-return');
  await checkLocalDismissals(page,ctx);
  await choose(page,'Facts');
  await page.getByText('Groceries leads Travel.').waitFor();
  state.userId=otherOwner;
  await open(page,ctx);
  await page.getByText('Discoveries · Questions').waitFor();
  ctx.check('First owner resuming leaves the second dismissal intact',await page.locator('.discovery-result').count(),0);
  await capture(page,ctx.output,'second-owner-return');
  state.userId=owner.userId;
}

async function adverse(page,ctx,state){
  await dismissals(page,ctx,state);
  for(const [name,rows] of [['thin',base.slice(-2)],['sensitive',[...base,purchase('Clinic',9000,{category:'Health'})]]]){
    state.rows=rows;
    state.revision++;
    await open(page,ctx);
    ctx.check(name+' history suppressed',await page.locator('.discovery-result').count(),0);
    await capture(page,ctx.output,name);
  }
  state.rows=base;
  state.revision++;
  await open(page,ctx);
  await button(page,'Fewer like this').press('Enter');
  await page.getByText(/Discoveries · Saved questions only/).waitFor();
  await open(page,ctx);
  ctx.check('Fewer hides unsolicited comparisons',await page.locator('.discovery-result').count(),0);
  await choose(page,'Off');
  await open(page,ctx);
  ctx.check('Off survives a fresh visit',await page.locator('.discovery-result').count(),0);
  await choose(page,'Facts');
  state.fail=true;
  await button(page,'See if it holds').press('Enter');
  await page.getByText(/Couldn’t confirm/).waitFor();
  ctx.check('Unconfirmed save has no success or saved item',await button(page,'Forget').count(),0);
  await capture(page,ctx.output,'conflict');
}

function contracts(ctx,name,count){
  const suite='Pulse discovery '+name;
  const report=join(ctx.output,'contracts.json');
  const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-discovery-local.test.ts',
    'tests/pulse-discovery.test.ts','--no-file-parallelism','--maxWorkers=1','-t',suite,'--reporter=json','--outputFile='+report],
    {encoding:'utf8',timeout:90000});
  writeFileSync(join(ctx.output,'contracts.log'),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr}));
  ctx.check('Local contract process exits successfully',run.status,0);
  const cases=JSON.parse(readFileSync(report,'utf8')).testResults.flatMap(file=>file.assertionResults)
    .filter(test=>test.ancestorTitles.includes(suite));
  ctx.check('All discovery cases ran',cases.length,count);
  for(const test of cases)ctx.check(test.title.replace(/[^\w -]/g,'').slice(0,75),test.status,'passed');
}
export async function happy(ctx){
  contracts(ctx,'happy',3);
  await web(ctx,async(page,ctx,state)=>{
    await study(page,ctx,state);
    await locales(page,ctx,state);
    await revisit(page,ctx,state);
  });
}
export async function failure(ctx){
  contracts(ctx,'failure',7);
  await web(ctx,adverse);
}
