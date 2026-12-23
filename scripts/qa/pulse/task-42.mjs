import {runHome,capture,setRange} from './task-19.mjs';

const slider=page=>page.getByRole('slider');
const readings=page=>page.locator('.home-point[aria-live] span').allTextContents();
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const dates=page=>page.locator('.home-primary input[type=date]');
const february=Array.from({length:9},(_,i)=>'2026-02-0'+(9-i));
const march=Array.from({length:9},(_,i)=>'2026-03-0'+(9-i));

async function group(page,name){
  const choices=page.locator('.chart-range-control > button');
  if(!await choices.isVisible())await page.locator('.home-options summary').click();
  await choices.click();
  await page.locator('.chart-range-menu').getByText(name,{exact:true}).click();
  await page.locator('.home-options summary').click();
}

async function activity(page,{check,output},kind,expected){
  const before=await readings(page);
  for(const [selector,name] of [['home-all','See all'],['day-activity','View payments']]){
    if(!before.length&&selector==='day-activity')continue;
    const trigger=page.locator('[data-focus='+selector+']');
    await trigger.press('Enter');
    await page.locator('.activity-record-count').waitFor();
    const dates=await page.locator('.activity-date time').evaluateAll(nodes=>nodes.map(node=>node.dateTime));
    check(kind+' '+name+' dates',dates,expected);
    check(kind+' '+name+' record count',await page.locator('.activity-record').count(),expected.length);
    check(kind+' '+name+' private route',new URL(page.url()).search,'?view=transactions');
    await capture(page,output,kind+'-'+selector);
    await page.goBack();
    await slider(page).waitFor();
    check(kind+' '+name+' restores selection',await readings(page),before);
    check(kind+' '+name+' restores focus',await trigger.evaluate(node=>node===document.activeElement),true);
  }
}

async function dayAndWeek(page,ctx,width){
  const {check,output}=ctx;
  await slider(page).press('Home');
  await slider(page).press('ArrowRight');
  check(width+' daily amount',await readings(page),['Through Mar 2 · 116.72 CAD','Mar 2 only · 16.72 CAD']);
  await activity(page,ctx,width+'-day',['2026-03-02']);
  await group(page,'Weekly');
  await slider(page).press('End');
  check(width+' partial week',await readings(page),['Through Mar 9 · 846.20 CAD','Mar 8 – Mar 9 · 140.00 CAD']);
  await capture(page,output,width+'-weekly');
  await activity(page,ctx,width+'-week',march.slice(0,2));
  await dates(page).fill('2026-03-09');
  check(width+' choose last day independently',(await readings(page))[1],'Mar 9 only · 30.00 CAD');
  await slider(page).press('End');
  check(width+' reselect last week',(await readings(page))[1],'Mar 8 – Mar 9 · 140.00 CAD');
}

async function inspectMonth(page,ctx,width){
  const {check,output}=ctx;
  await group(page,'Daily');
  await setRange(page,'2026-01-06','2026-03-09');
  await slider(page).waitFor();
  check(width+' daily count',await slider(page).getAttribute('aria-valuemax'),'62');
  check(width+' inclusive 63 day total',await page.locator('.home-primary .pulse-hero').innerText(),'1,572.40 CAD');
  await group(page,'Monthly');
  await page.locator('.home-table summary').press('Enter');
  const feb=page.locator('.home-table tbody tr').nth(1);
  await feb.getByRole('button').press('Enter');
  check(width+' active month row',await feb.getByRole('button').getAttribute('aria-pressed'),'true');
  check(width+' full month with empty end date',await readings(page),['Through Feb 28 · 726.20 CAD','Feb 1 – Feb 28 · 726.20 CAD']);
  check(width+' Ask indicates selected interval',await page.locator('[data-focus=home-ask]').innerText(),'Ask · Feb 1 – Feb 28');
  await capture(page,output,width+'-monthly');
  check(width+' unambiguous See all',await button(page,'See all').count(),1);
  await button(page,'Show more payments').click();
  check(width+' all nine monthly payments',await page.locator('.home-evidence .home-payment').count(),9);
  await activity(page,ctx,width+'-month',february);
  const payment=page.locator('.home-evidence .home-payment').filter({hasText:'Union Rail'});
  await payment.press('Enter');
  await page.getByRole('dialog',{name:'Union Rail'}).waitFor();
  await capture(page,output,width+'-detail');
  await page.goBack();
  await slider(page).waitFor();
  check(width+' return to group from detail',(await readings(page))[1],'Feb 1 – Feb 28 · 726.20 CAD');
  check(width+' return to payment from detail',await payment.evaluate(node=>node===document.activeElement),true);
  await button(page,'Latest payments').click();
  await activity(page,ctx,width+'-latest',[...march,...february]);
  check(width+' no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}

async function happyPath(page,ctx){
  for(const width of [1440,320]){
    if(width===320){
      await page.setViewportSize({width,height:640});
      await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
      await page.goto(ctx.origin+'/app');
      await slider(page).waitFor();
    }
    await dayAndWeek(page,ctx,width);
    await inspectMonth(page,ctx,width);
  }
}

async function missing(page,ctx,state){
  const {check,output}=ctx;
  state.seed.missing=true;
  await group(page,'Monthly');
  await setRange(page,'2026-01-06','2026-03-09');
  await page.locator('.home-missing').waitFor();
  await slider(page).press('ArrowLeft');
  check('unknown monthly total and cumulative',await readings(page),['Through Feb 28 · —','Feb 1 – Feb 28 · —']);
  check('no false prior',await page.locator('[data-trace=prior]').count(),0);
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({reducedMotion:'reduce',colorScheme:'dark'});
  await capture(page,output,'missing-month');
  await activity(page,ctx,'missing-month',february);
  await dates(page).fill('2026-02-03');
  check('missing day never becomes zero',await readings(page),['Through Feb 3 · —','Feb 3 only · —']);
  state.seed.missing=false;
  await page.locator('.home-missing').getByText('Retry',{exact:true}).click();
  await page.locator('.home-missing').waitFor({state:'hidden'});
  check('retry preserves selected refund',await readings(page),['Through Feb 3 · 134.82 CAD','Feb 3 only · -1.90 CAD']);
  await capture(page,output,'covered-refund');
}

async function differentYears(page,{check,output}){
  await setRange(page,'2025-01-01','2026-03-09');
  await slider(page).waitFor();
  await page.locator('.home-table summary').press('Enter');
  const months=page.locator('.home-table tbody tr button');
  const labels=await months.allTextContents();
  check('every monthly table label unique',new Set(labels).size,15);
  for(const [index,year] of [[0,2025],[12,2026]]){
    await months.nth(index).press('Enter');
    const title='Jan 1, '+year+' – Jan 31, '+year;
    check(year+' active month on axis',await page.locator('.home-axis .is-active:visible').innerText(),'Jan '+year);
    check(year+' selected heading',await page.locator('.home-evidence h2').innerText(),title);
    check(year+' selector',await slider(page).getAttribute('aria-valuetext'),'Through Jan 31, '+year+' · 0.00 CAD, '+title+' · 0.00 CAD');
  }
  await capture(page,output,'two-years');
  check('no horizontal scroll across two years',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('.home-table summary').click();
}

async function longRange(page,ctx){
  const {check,output}=ctx;
  await group(page,'Daily');
  await setRange(page,'1960-02-15','2060-03-01');
  await button(page,'Earlier').waitFor();
  await dates(page).fill('2024-02-29');
  check('jump to leap day',(await readings(page))[1],'Feb 29, 2024 only · 0.00 CAD');
  await button(page,'Earlier').click();
  const index=await slider(page).getAttribute('aria-valuenow');
  check('previous page selects last point',index,await slider(page).getAttribute('aria-valuemax'));
  await button(page,'Later').click();
  check('next page selects first point',await slider(page).getAttribute('aria-valuenow'),'0');
  await dates(page).fill('2026-03-02');
  check('long range restores covered payment',(await readings(page))[1],'Mar 2, 2026 only · 16.72 CAD');
  await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
  await capture(page,output,'long-large');
  const axis=page.locator('.home-axis span:visible');
  check('separate visible axis labels',await axis.evaluateAll(nodes=>nodes.every((node,i)=>
    !i||nodes[i-1].getBoundingClientRect().right<=node.getBoundingClientRect().left)),true);
  check('active daily axis identifies month',await page.locator('.home-axis .is-active').innerText(),'Mar 2');
  check('hero keeps four digits together',await page.locator('.home-primary .pulse-hero > span:not(.pulse-unit)')
    .evaluateAll(nodes=>new Set(nodes.map(node=>node.getBoundingClientRect().top)).size),1);
  check('no large text overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}

export const happy=ctx=>runHome(ctx,happyPath);
export const failure=ctx=>runHome(ctx,async(page,ctx,state)=>{
  await missing(page,ctx,state);
  await differentYears(page,ctx);
  await longRange(page,ctx);
});
