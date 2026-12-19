import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openPublicShop,withPublicShop} from './task-36.mjs';

const shop=page=>page.locator('.public-shop');
const review=page=>shop(page).locator('.public-primary');
const title=page=>shop(page).locator('.public-finding strong');
const toggle=page=>shop(page).locator('.public-toggle');
const button=(page,name)=>shop(page).getByRole('button',{name,exact:true});

async function focus({ctx,log},label,target){
  await target.waitFor();
  const state=await target.evaluate(node=>{
    const {left,right,top,bottom}=node.getBoundingClientRect();
    const style=getComputedStyle(node);
    const ring=parseFloat(style.outlineWidth)+parseFloat(style.outlineOffset);
    const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
    return {focused:node===document.activeElement,active:document.activeElement.tagName,
      left,right,top,bottom,ring,hit:hit?.tagName,
      visible:node.matches(':focus-visible')&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=2,
      withinView:Math.min(left,top,innerWidth-right,innerHeight-bottom)>=ring&&node.contains(hit)};
  });
  log.focus.push({label,...state});
  if(!state.withinView)await capture({page:target.page(),ctx},'obscured');
  ctx.check(label,[state.focused,state.visible,state.withinView],[true,true,true]);
}

async function capture({page,ctx},name){
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,name+'.txt'),await shop(page).ariaSnapshot());
}

async function escape(run,label){
  const {ctx,page}=run;
  await page.keyboard.press('Escape');
  await focus(run,label+' toggle',toggle(page));
  ctx.check(label+' collapsed',await toggle(page).getAttribute('aria-expanded'),'false');
}

async function reviewByKeyboard(run,label,name){
  const {page,ctx}=run;
  if(name!=='Metro'){
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Tab');
  const input=shop(page).locator('input[type=text]');
  await focus(run,label+' name',input);
  if(name)await page.keyboard.type(name);
  await page.keyboard.press('Tab');
  const region=shop(page).locator('select');
  await focus(run,label+' region',region);
  if(name)await page.keyboard.press('Home');
  ctx.check(label+' region selected',await region.inputValue(),'Canada');
  await page.keyboard.press('Tab');
  await focus(run,label+' review',review(page));
  await page.keyboard.press('Enter');
  await focus(run,label+' disclosure',title(page));
}

async function cancel(run,label){
  const {ctx,page}=run;
  await page.keyboard.press('Tab');
  await focus(run,label+' exact request',shop(page).locator('summary'));
  await page.keyboard.press('Tab');
  await focus(run,label+' explicit approval',review(page));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await focus(run,label+' cancelled',review(page));
  ctx.check(label+' draft preserved',[await shop(page).locator('input[type=text]').inputValue(),await title(page).count()],['Page One',0]);
}

async function matrix(run){
  const {ctx,page,log}=run;
  for(const width of [1440,320]){
    await page.setViewportSize({width,height:width===320?740:1000});
    await page.emulateMedia({colorScheme:width===320?'dark':'light',reducedMotion:'reduce'});
    for(const language of ['en','zh-Hans','zh-Hant','ja','fr','es']){
      const label=language+'-'+width;
      log.language=language;
      log.revision++;
      await page.goto(ctx.origin+'/app?view=analysis');
      await page.locator('html[lang="'+language+'"]').waitFor();
      await page.waitForLoadState('networkidle');
      if(width===320)await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
      await page.evaluate(()=>document.fonts.ready);
      await toggle(page).scrollIntoViewIfNeeded();
      await toggle(page).press('Enter');
      await focus(run,label+' launch',toggle(page));
      await reviewByKeyboard(run,label,'Page One');
      await capture(run,label);
      await page.keyboard.press('Enter');
      await escape(run,label);
      await page.keyboard.press('Enter');
      await reviewByKeyboard(run,label+' repeat');
      await cancel(run,label);
    }
  }
}

async function identity(run){
  const {page,ctx,log}=run;
  log.language='en';
  log.revision++;
  await page.goto(ctx.origin+'/app?view=imports');
  for(const name of ['Find suggestions','Group names · Metro Inc → Metro','Check a public name']){
    await page.getByRole('button',{name,exact:true}).press('Enter');
  }
  await reviewByKeyboard(run,'identity','Metro');
  await capture(run,'identity');
  await escape(run,'identity');
  ctx.check('Outer review remains open',await page.getByRole('dialog').isVisible(),true);
}

async function delayed(run,label,act){
  const {ctx,page}=run;
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const pulse=ctx.origin+'/api/analysis/pulse';
  await page.route(pulse,async route=>{await pending;await route.fallback();},{times:1});
  const started=page.waitForRequest(request=>request.url()===pulse&&request.postDataJSON()?.operation==='preview');
  try{
    await review(page).press('Enter');
    await started;
    await focus(run,label+' stop',button(page,'Stop'));
    await act();
  }finally{release();}
}

async function interruptions(run){
  const {ctx,page}=run;
  await openPublicShop(run);
  await page.locator('.pulse-ask textarea').fill('Private visit 2026-03-09 at 21 Main St CAD 212.43');
  await delayed(run,'pending escape',()=>escape(run,'pending'));
  await page.keyboard.press('Enter');
  await delayed(run,'pending cancel',()=>page.keyboard.press('Enter'));
  await focus(run,'stopped local review',review(page));
  const composer=page.locator('.pulse-ask textarea');
  await delayed(run,'moving away',()=>composer.focus());
  await title(page).waitFor();
  await focus(run,'composer stays focused',composer);
  await capture(run,'composer');
  await button(page,'Cancel').press('Enter');
  await page.route(ctx.origin+'/api/analysis/pulse',route=>route.fulfill({
    headers:{'X-Ledger-Session':'synthetic','X-Ledger-User':'owner','X-Ledger-Id':'personal'},
    json:{version:1,operation:'preview',userId:'owner',ledgerId:'personal',disclosure:{kind:'tool',model:'unreviewed'}},
  }),{times:1});
  await review(page).press('Enter');
  await shop(page).getByText(/Search unavailable/).waitFor();
  await focus(run,'rejected preview',review(page));
  await capture(run,'rejected');
  ctx.check('No approval after malformed reply',await button(page,'Search once').count(),0);
  await escape(run,'rejected');
}

function preview(identity){
  const query=identity?{topic:'identity',name:'Metro',purpose:'review'}:{topic:'history',name:'Page One',purpose:'learn'};
  return {version:1,operation:'preview',change:{kind:'tool',provider:'openai',tool:'web_search',region:'Canada',...query}};
}

function exercise(ctx,scenario,expected){
  return withPublicShop(ctx,async run=>{
    const {page,log}=run;
    log.focus=[];
    log.chrome=page.context().browser().version();
    const operations=log.searchRequests=[];
    page.on('request',request=>{
      if(request.url()!==ctx.origin+'/api/analysis/pulse')return;
      const body=request.postDataJSON();
      if(body?.operation==='confirm'||body?.operation==='preview')operations.push(body);
    });
    await scenario(run);
    ctx.check('Only exact public previews without consent or private data',operations,expected);
    ctx.check('No provider calls',log.outbound.length,0);
  });
}

export const happy=ctx=>exercise(ctx,async run=>{await matrix(run);await identity(run);},[...Array(24).fill(preview(false)),preview(true)]);
export const failure=ctx=>exercise(ctx,interruptions,Array(4).fill(preview(false)));
