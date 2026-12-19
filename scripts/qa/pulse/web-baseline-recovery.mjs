import assert from 'node:assert/strict';
import {capture,navigate,recover} from './web-baseline-journeys.mjs';

async function connect(ctx, {action, selector, confirmation}, retry) {
  const {page,route,state} = ctx;
  const alert = page.locator(selector).first();
  await alert.waitFor();
  const error = await alert.innerText();
  assert(error.trim().length);
  await alert.scrollIntoViewIfNeeded();
  const before = await capture(ctx,action+'-offline');
  state.network='normal';
  await retry();
  await page.getByText(confirmation,{exact:true}).first().waitFor();
  assert.equal(await alert.count(),0);
  const after = await capture(ctx,action+'-retry');
  state.network='offline';
  return {route,action,error,recovered:true,confirmation,artifacts:[...new Set([...before,...after])]};
}

async function recurring(ctx) {
  const {page,state}=ctx;
  const failed = '.recurring-state-panel.is-error';
  const retry = action=>connect(ctx,{action,selector:failed,confirmation:'Synthetic revision '+(state.revision+1)},
    ()=>page.click(failed+' button'));
  const tab = await retry('tab');
  await page.click('.recurring-state-panel button');
  const refresh = await retry('refresh');
  return [tab,refresh];
}

async function categories(ctx) {
  const {page,route}=ctx;
  await page.getByRole('button',{name:'Add transaction',exact:true}).click();
  await page.click('.category-picker-extra summary');
  const error = await page.locator('.category-picker [role=alert]').innerText();
  assert(await page.locator('.category-picker-extra input').isDisabled());
  const before = await capture(ctx,'disabled');
  const after = await recover(ctx);
  const artifacts = [...new Set([...before,...after])];
  return ['picker','query'].map(action=>({route,action,error,recovered:true,confirmation:'Rent',artifacts}));
}

export async function replay(ctx,{revision,buildSha256}) {
  const {page,meta,dir,save}=ctx;
  const checks=[];
  ctx.route='budget';
  await navigate(page,ctx.route);
  checks.push(await connect(ctx,{action:'tab',selector:'.budget-error',confirmation:'Choose your budget currency'},async()=>{
    await navigate(page,'overview');
    await navigate(page,'budget');
  }));
  ctx.route='recurring';
  await navigate(page,ctx.route);
  checks.push(...await recurring(ctx));
  ctx.route='wealth';
  await navigate(page,ctx.route);
  checks.push(await connect(ctx,{action:'tab',selector:'.wealth-state.is-error',confirmation:'Start your wealth ledger'},
    ()=>page.click('.wealth-state.is-error button')));
  ctx.route='transactions';
  await navigate(page,ctx.route);
  checks.push(...await categories(ctx));
  save(dir+'/recovery.json',{...meta,revision,buildSha256,checks});
}
