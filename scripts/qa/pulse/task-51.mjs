import {runHome,capture} from './task-19.mjs';

function measure(){
  const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
  const mode=bounds('.home-mode'),ask=bounds('[data-focus=home-ask]');
  const key=document.querySelector('.home-delta [aria-hidden]');
  const sample=key.getBoundingClientRect();
  const range=document.createRange();
  range.selectNodeContents(key.nextSibling);
  const lines=range.getClientRects(),caption=lines[0];
  return {
    fits:document.documentElement.scrollWidth<=innerWidth,
    targets:[mode,ask,bounds('.home-period button')].every(rect=>rect.width>=48&&rect.height>=48),
    related:Math.abs((mode.y+mode.bottom)-(ask.y+ask.bottom))<2 && ask.x-mode.right<=12 && ask.x>=mode.right,
    balanced:lines.length===1||lines[lines.length-1].width>=1.5*parseFloat(getComputedStyle(key).fontSize),
    attached:sample.width>=18 && sample.y>=caption.top && sample.y<=caption.bottom && caption.x>=sample.right,
    period:document.querySelector('.period-trigger').innerText,
    prior:range.toString(),
    canvas:getComputedStyle(document.body).backgroundColor,
    scale:getComputedStyle(document.documentElement).fontSize,
  };
}

async function inspect(page,ctx,{width,theme,percent}){
  await page.setViewportSize({width,height:width===1440?1080:640});
  await page.emulateMedia({colorScheme:theme,reducedMotion:percent===200?'reduce':'no-preference'});
  await page.evaluate(size=>{document.documentElement.style.fontSize=size+'%';},percent);
  const key=[width,theme,percent].join('-');
  await capture(page,ctx.output,key);
  ctx.check(key+' reading',await page.evaluate(measure),{
    fits:true,targets:true,related:true,balanced:true,attached:true,period:'Spending · Mar 1–9',prior:'vs Feb 1–9',
    canvas:theme==='dark'?'rgb(9, 20, 21)':'rgb(244, 251, 249)',scale:percent===200?'32px':'16px',
  });
  if(width===1440){
    const broken=await page.locator('.app-nav .nav-item > span:first-of-type').evaluateAll(brokenWords);
    ctx.check(key+' navigation wraps at words',broken,[]);
    const hero=await page.locator('.home-primary .pulse-hero > span').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().bottom));
    ctx.check(key+' currency shares the line',Math.abs(hero[0]-hero[1])<20,true);
  }
  await switchMode(page,ctx,key);
}

function brokenWords(labels){
  if(!labels.length)throw Error('Missing desktop navigation');
  const range=document.createRange();
  return labels.flatMap(label=>[...label.textContent.matchAll(/\S+/g)].filter(match=>{
    range.setStart(label.firstChild,match.index);
    range.setEnd(label.firstChild,match.index+match[0].length);
    return range.getClientRects().length!==1;
  }).map(match=>match[0]));
}

async function layouts(page,ctx){
  for(const width of [320,390,1440]){
    for(const theme of ['light','dark']){
      for(const percent of [100,200])await inspect(page,ctx,{width,theme,percent});
    }
  }
}

async function switchMode(page,{check},key){
  const mode=page.locator('.home-mode');
  const before=await mode.boundingBox();
  await mode.press('Enter');
  check(key+' switch to Quick look',await page.locator('.home-spark path').count(),1);
  // Quick look has no Ask button beside it, so by the agreed pictures the control slides to the right edge.
  const {x,...after}=await mode.boundingBox(),{x:from,...held}=before;
  check(key+' same target after switching',after,held);
  await mode.press('Enter');
  check(key+' restore Chart',await page.getByRole('slider').count(),1);
  check(key+' keep keyboard focus',await mode.evaluate(node=>document.activeElement===node),true);
  await mode.blur();
}

async function enlarged(page,ctx,state){
  for(const language of ['zh-Hans','zh-Hant','fr','ja','es']){
    state.language=language;
    await page.goto(ctx.origin+'/app');
    await page.locator('html[lang="'+language+'"]').waitFor();
    await page.locator('.home-delta strong').waitFor();
    await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
    await capture(page,ctx.output,language);
    const {fits,targets,attached,balanced}=await page.evaluate(measure);
    ctx.check(language+' large text',[fits,targets,attached,balanced],[true,true,true,true]);
    await switchMode(page,ctx,language);
  }
}
export const happy=ctx=>runHome(ctx,layouts);
export const failure=ctx=>runHome(ctx,async(page,ctx,state)=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  state.seed.missing=true;
  await page.goto(ctx.origin+'/app');
  await page.locator('.home-missing').waitFor();
  ctx.check('partial has no prior key',await page.locator('.home-delta [aria-hidden]').count(),0);
  ctx.check('partial discloses missing comparison',await page.locator('.home-delta').innerText(),'No comparable period');
  await capture(page,ctx.output,'no-comparison');
  state.seed.missing=false;
  await enlarged(page,ctx,state);
});
