import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {budgetRow,saveBudget,withBudgetApp} from './task-23.mjs';

async function renameCategory(db,from,to){
  const tables=['transactions','budget_tracking_plans','budget_allocations'];
  await db.batch(tables.map(table=>db.prepare(
    "UPDATE "+table+" SET category=? WHERE ledger_id='personal' AND category=?"
  ).bind(to,from)));
}

async function askAbout({page,ctx},category,tag){
  const row=budgetRow(page,category);
  if(!await row.evaluate(node=>node.open))await row.locator('summary').first().press('Enter');
  await row.getByRole('button',{name:'Ask your ledger',exact:true}).press('Enter');
  await page.getByRole('button',{name:'How much is left for '+category+'?',exact:true}).press('Enter');
  const answer=await page.locator('.pulse-ask article').innerText();
  ctx.check(tag+' answers for both payments',answer.includes(category)&&answer.includes('350.00 CAD'),true);
  await page.screenshot({path:join(ctx.output,tag+'-answer.png'),animations:'disabled'});
}

async function returnToBudget({page,ctx,log},tag){
  await Promise.all([page.waitForResponse(r=>r.url().includes('/api/budget/view?')),page.goBack()]);
  await page.locator('.budget-mode button:enabled').first().waitFor();
  await page.screenshot({path:join(ctx.output,tag+'-back.png'),animations:'disabled'});
  writeFileSync(join(ctx.output,tag+'-back.txt'),await page.locator('#workspace').ariaSnapshot());
  const state=await page.evaluate(()=>{
    const target=document.activeElement,rect=target.getBoundingClientRect();
    return {
      id:target.id,label:target.tagName==='BUTTON'?target.textContent:null,
      outline:getComputedStyle(target).outlineStyle,
      visible:rect.top>=0&&rect.bottom<=innerHeight&&rect.left>=0&&rect.right<=innerWidth,
      history:Object.keys(history.state).sort(),
    };
  });
  log.focus.push({tag,...state});
  ctx.check(tag+' keeps private state out of history',state.history,['key','view']);
  return state;
}

async function checkFocus(session,category,tag,missing){
  const {page,ctx,store}=session;
  await askAbout(session,category,tag);
  const next=category==='Entertainment'?'Shows':'Entertainment';
  if(missing)await renameCategory(store.db,category,next);
  const focus=await returnToBudget(session,tag);
  const row=budgetRow(page,category);
  if(missing){
    ctx.check(tag+' category removed',await row.count(),0);
    ctx.check(tag+' replacement closed',await budgetRow(page,next).evaluate(node=>node.open),false);
    ctx.check(tag+' falls back to workspace',focus.id,'workspace');
    await page.keyboard.press('Tab');
    ctx.check(tag+' Tab reaches the month',await page.getByLabel('Budget month',{exact:true})
      .evaluate(node=>node===document.activeElement&&node.matches(':focus-visible')),true);
    await page.screenshot({path:join(ctx.output,tag+'-tab.png'),animations:'disabled'});
    return next;
  }
  ctx.check(tag+' same row open',await row.evaluate(node=>node.open),true);
  ctx.check(tag+' focused Ask',await row.getByRole('button',{name:'Ask your ledger',exact:true})
    .evaluate(node=>node===document.activeElement),true);
  ctx.check(tag+' visible focus',focus.visible&&focus.outline!=='none',true);
  return category;
}

function run(ctx,missing){
  return withBudgetApp(ctx,false,async session=>{
    const {page,log}=session;
    log.focus=[];
    log.chrome=page.context().browser().version();
    let category='Entertainment';
    for(const [width,height,colorScheme] of [[1440,1080,'light'],[320,720,'dark']]){
      await page.setViewportSize({width,height});
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      for(const mode of ['Tracking','Envelope']){
        await saveBudget(page,mode);
        category=await checkFocus(session,category,mode+'-'+width,missing);
      }
    }
  });
}
export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
