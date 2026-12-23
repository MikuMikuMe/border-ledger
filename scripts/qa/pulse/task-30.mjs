import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';
import {march,february,today,prior,report} from '../../../tests/fixtures/pulse-chart.ts';

function contracts({output,check},scenario){
  const suite='Pulse Ask '+scenario;
  const path=join(output,'ask-tests.json');
  const run=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/pulse-ask.test.ts',
    'tests/pulse-ask-service.test.ts','tests/pulse-ask-web.test.ts','--no-file-parallelism','--maxWorkers=1',
    '-t',suite,'--reporter=json','--outputFile='+path],{encoding:'utf8',timeout:120000,env:{...process.env,NODE_ENV:'test'}});
  writeFileSync(join(output,'ask-tests.log'),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr}));
  check('Ask contracts exited successfully',run.status,0);
  const report=JSON.parse(readFileSync(path,'utf8'));
  const results=report.testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('All Ask cases ran',results.length,scenario==='happy'?17:12);
  for(const [i,result] of results.entries())check('Ask '+(i+1)+' '+result.title.replace(/[^\w -]/g,'').slice(0,65),result.status,'passed');
}

const routeOverrides={
  '/api/transactions':()=>({transactions:[...today,...prior].map(row=>({
    id:row.id,account_id:row.accountId,merchant:row.merchant,category:row.category,amount_minor:row.sourceMinorUnits,
    currency:row.currency,kind:row.kind,status:row.status,source:row.source,annotation_revision:row.annotationRevision,
    override_revision:row.revision,date:row.date,fingerprint:row.id,
  }))}),
  '/api/preferences':(_url,json)=>({...json,preferredCurrency:'CAD'}),
  '/api/account/language':(_url,json,state)=>({...json,language:state.language,revision:state.revision}),
  '/api/analysis/pulse':()=>({version:1,operation:'read',settings:{userId:march.ownerId,ledgerId:march.ledgerId,revision:1,
    forgetGeneration:0,defaultScreen:'chart',learningPaused:true,remindersDisabled:true,memory:[],sharing:[]}}),
  '/api/reports/summary':(url,_json,state,accountIds)=>{
    const current=url.searchParams.get('from')===march.from;
    const scope=current?march:february;
    return report({...scope,accountIds,revision:state.stale?'changed':scope.revision},current?today:prior);
  },
};

function routes(page,ctx,state){
  const data=projection(ctx.fixture);
  const lookup=responses(ctx.fixture,data);
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-Id':march.ledgerId,'X-Ledger-User':march.ownerId};
  const accountIds=data.accounts.map(account=>account.id).sort();
  return page.route(ctx.origin+'/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    state.requests.push({path,method:req.method(),operation:req.postDataJSON()?.operation});
    const base=lookup(url,state)??{};
    const json=Object.hasOwn(routeOverrides,path)?routeOverrides[path](url,base,state,accountIds):base;
    return route.fulfill({headers,json});
  });
}

async function capture(page,output,name){
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,name+'.png'),fullPage:true,animations:'disabled'});
  writeFileSync(join(output,name+'.txt'),await page.locator('body').ariaSnapshot());
}
async function localeChecks(page,ctx,state){
  const labels={'zh-Hans':'告诉我最近支出中有趣的事','zh-Hant':'告訴我最近支出中有趣的事',ja:'最近の支出について面白い事実を教えて',fr:'Raconte-moi un fait intéressant sur mes dépenses récentes',es:'Cuéntame un dato interesante sobre mis gastos recientes'};
  for(const [language,question] of Object.entries(labels)){
    state.language=language;
    state.revision++;
    await page.goto(ctx.origin+'/app');
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('[data-focus="home-comparison"]').press('Enter');
    await page.locator('[data-focus="comparison-ask"]').press('Enter');
    const ask=page.locator('.pulse-ask');
    ctx.check(language+' question',await ask.locator('.ask-suggestion').innerText(),question);
    await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
    ctx.check(language+' composer fits',await ask.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
    await capture(page,ctx.output,'composer-'+language);
  }
}

async function browser(ctx,adverse){
  await withWebApp(ctx,async page=>{
    const state={language:'en',revision:20,stale:false,requests:[],errors:[]};
    page.on('pageerror',error=>state.errors.push(error.message));
    await routes(page,ctx,state);
    await page.clock.setFixedTime(new Date(ctx.fixture.clock));
    try{
      await page.goto(ctx.origin+'/app');
      await page.locator('[data-focus="home-comparison"]').press('Enter');
      await page.locator('[data-focus="comparison-ask"]').press('Enter');
      const ask=page.locator('.pulse-ask');
      await ask.waitFor();
      ctx.check('Exactly one local composer',await ask.locator('textarea').count(),1);
      await ask.getByRole('textbox').fill('What changed?');
      const question=ask.getByRole('button',{name:'Ask locally'});
      await question.focus();
      ctx.check('Keyboard focus visible',await question.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'),true);
      state.stale=adverse;
      await question.press('Enter');
      if(adverse){
        await ask.getByText(/records changed/).waitFor();
        ctx.check('No stale payments or answer',await ask.locator('article').count(),0);
        await capture(page,ctx.output,'stale');
      }else{
        await ask.getByText(/\+120.00 CAD/).first().waitFor();
        await ask.getByRole('button',{name:'Exclude rail'}).press('Enter');
        await ask.getByText(/Scenario · Ledger unchanged/).waitFor();
        ctx.check('Actual and scenario',await ask.locator('.ask-total').allTextContents(),['195.00 CAD','25.00 CAD']);
        await ask.locator('.ask-scope summary').click();
        ctx.check('Expanded scope shows timezone lens and transfer treatment',await ask.locator('.ask-scope').innerText().then(text=>text.includes('America/Toronto · CAD · Confirmed · Transfers excluded')),true);
        await ask.locator('.ask-scope summary').click();
        await ask.locator('article summary').first().click();
        ctx.check('Linked rows',await ask.locator('article').first().locator('[data-payment]').count(),6);
        ctx.check('Payment background respects canvas',await ask.locator('[data-payment]').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
        await capture(page,ctx.output,'desktop');
        await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
        await page.setViewportSize({width:320,height:720});
        await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
        ctx.check('Narrow composer fits',await ask.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
        await capture(page,ctx.output,'narrow');
        await ask.locator('textarea').fill('Keep this question');
        await ask.locator('[data-payment="rail"]').press('Enter');
        await page.locator('.activity-payment').waitFor();
        ctx.check('Payment opened in Activity',await page.locator('dialog').innerText().then(text=>text.includes('rail')),true);
        await page.goBack();
        await ask.waitFor();
        await ask.getByText(/Scenario · Ledger unchanged/).waitFor();
        ctx.check('Question retained on Back',await ask.locator('textarea').inputValue(),'Keep this question');
        ctx.check('Payment focus restored',await page.evaluate(()=>document.activeElement?.getAttribute('data-payment')),'rail');
        await localeChecks(page,ctx,state);
      }
      ctx.check('No external AI action',state.requests.some(r=>r.method!=='GET'&&(r.path!=='/api/analysis/pulse'||r.operation!=='read')),false);
      ctx.check('No uncaught browser errors',state.errors,[]);
    }catch(error){
      await capture(page,ctx.output,'failed');
      writeFileSync(join(ctx.output,'failure.log'),String(error.stack));
      throw error;
    }finally{writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(state,null,2));}
  },{singleProcess:false});
}
export async function happy(ctx){contracts(ctx,'happy');await browser(ctx,false);}
export async function failure(ctx){contracts(ctx,'failure');await browser(ctx,true);}
