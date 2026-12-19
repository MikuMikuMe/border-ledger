import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';
import {projection,responses} from './web-baseline-data.mjs';

const endpoint='/api/plaid/disconnect';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const options=page=>button(page,'Open Checking options');
const disconnect=page=>button(page,'Disconnect Plaid connection');

async function acknowledge(request,state,{ownerId,ledgerId}){
  state.calls.push([request.method(),request.headers()['x-ledger-expected-session'],request.postDataJSON()]);
  const reply={disconnected:true,itemId:state.calls.length===1?state.firstItem:'real-item'};
  state.responses.push({ownerId,ledgerId,reply});
  await state.hold;
  return reply;
}

async function serve(page,ctx,state){
  const data=projection(ctx.fixture);
  const read=responses(ctx.fixture,data);
  await page.goto('about:blank');
  await page.route(ctx.origin+'/api/**',async route=>{
    const request=route.request(),url=new URL(request.url());
    const ledger=ctx.fixture.ledgers[state.owner];
    const {ownerId,ledgerId}=ledger;
    const headers={'X-Ledger-User':ownerId,'X-Ledger-Id':ledgerId,'X-Ledger-Session':'session-'+ownerId};
    const send=json=>route.fulfill({headers,json});
    if(url.pathname===endpoint)return send(await acknowledge(request,state,ledger));
    if(url.pathname==='/api/accounts')return send({accounts:[{...data.accounts[0],name:state.owner?'Savings':'Checking',
      provider:'plaid',status:state.status,plaid_item_id:'real-item'}]});
    if(url.pathname==='/api/transactions')return send({transactions:state.owner?[]:[{...data.transactions[0],
      merchant:'Harbour Bakery',amount_minor:-1234,source:'plaid'}]});
    if(url.pathname==='/api/analysis/pulse'&&request.postDataJSON().operation==='read'){
      return send({version:1,operation:'read',settings:{userId:ownerId,ledgerId,revision:1,forgetGeneration:0,
        defaultScreen:'chart',learningPaused:true,remindersDisabled:true,sharing:[],memory:[]}});
    }
    if(request.method()!=='GET')state.errors.push(url.pathname);
    return send(read(url,state)??{});
  });
  await page.goto(ctx.origin+'/app?view=accounts');
  await options(page).waitFor();
}

async function capture(page,ctx,name){
  await page.screenshot({path:join(ctx.output,name+'.png'),animations:'disabled',fullPage:true});
  writeFileSync(join(ctx.output,name+'.txt'),await page.locator('body').ariaSnapshot());
}

async function switchOwner(page,ctx,state){
  state.hold=new Promise(resolve=>{state.release=resolve;});
  const sent=page.waitForRequest(ctx.origin+endpoint);
  page.once('dialog',dialog=>dialog.accept());
  await disconnect(page).click();
  await sent;
  state.owner=1;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const next=button(page,'Open Savings options');
  await next.waitFor();
  const returned=page.waitForResponse(ctx.origin+endpoint);
  state.release();
  await returned;
  await page.waitForLoadState('networkidle');
  ctx.check('Delayed response was scoped to the previous owner',state.responses[1]?.ownerId,'owner-a');
  ctx.check('New owner sees only their account',[await next.isVisible(),await options(page).count()],[true,0]);
  ctx.check('Late exact acknowledgment cannot notify a new owner',await page.locator('.connection-notice').count(),0);
  await capture(page,ctx,'owner-change');
}

async function exercise(page,ctx,state,failure){
  await options(page).click();
  page.once('dialog',dialog=>dialog.dismiss());
  await disconnect(page).click();
  ctx.check('Cancel sends no disconnect',state.calls.length,0);
  await options(page).click();
  page.once('dialog',dialog=>dialog.accept());
  state.status=failure?'needs_attention':'import_only';
  await disconnect(page).click();
  const notice=page.locator('.connection-notice[role=status]');
  await notice.waitFor();
  state.notice=await notice.innerText();
  ctx.check('Only an exact acknowledgment confirms revocation',state.notice,failure?
    'Access removal is unconfirmed. Check the connection before retrying.':
    'The Plaid connection was revoked. Existing ledger history was preserved.');
  await capture(page,ctx,'notice');
  await page.locator('nav [data-focus=transactions]').click();
  const payment=page.locator('.activity-record').filter({hasText:'Harbour Bakery'});
  state.amount=await payment.locator('.record-amount').innerText();
  ctx.check('Prior bank payment remains in history',state.amount,'-12.34 CAD');
  await capture(page,ctx,'history');
  await page.locator('nav [data-focus=accounts]').click();
  await options(page).click();
  ctx.check('Unconfirmed connections remain retryable',await disconnect(page).count(),failure?1:0);
  if(failure)await switchOwner(page,ctx,state);
  const call=['POST','session-owner-a',{itemId:'real-item'}];
  ctx.check('Only the confirmed commands used the selected item and owner',state.calls,failure?[call,call]:[call]);
  ctx.check('No browser errors or unrelated writes',state.errors,[]);
}

function run(ctx,failure){
  return withWebApp(ctx,async page=>{
    const state={owner:0,status:'needs_attention',calls:[],errors:[],responses:[],firstItem:failure?'different-item':'real-item'};
    page.on('pageerror',error=>state.errors.push(error.message));
    try{
      await serve(page,ctx,state);
      await exercise(page,ctx,state,failure);
    }catch(error){
      state.errors.push(String(error.stack));
      await capture(page,ctx,'unexpected');
      throw error;
    }finally{
      state.release?.();
      writeFileSync(join(ctx.output,'observations.json'),JSON.stringify(state,null,2));
    }
  });
}

export const happy=ctx=>run(ctx,false);
export const failure=ctx=>run(ctx,true);
