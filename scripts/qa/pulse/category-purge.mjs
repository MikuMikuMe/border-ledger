import {deepStrictEqual} from 'node:assert';
import {once} from 'node:events';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {createFixture} from './fixture.mjs';
import {run} from './task-22.mjs';

const [phase,output]=process.argv.slice(2);
if(!['before','after'].includes(phase)||!output)throw Error('Expected before or after and an evidence folder');
mkdirSync(output,{recursive:true});
const results=[];
function check(name,actual,expected){
  results.push({name,actual,expected});
  deepStrictEqual(actual,expected,name);
}

async function capture(page,name){
  const manager=page.locator('#category-settings');
  await manager.screenshot({path:join(output,name+'.png')});
  writeFileSync(join(output,name+'.txt'),await manager.ariaSnapshot());
}

async function seed(page,db){
  await db.add('Rent');
  await db.add('Bills','Rent');
  for(const name of ['Rent','Travel']){
    const treeVersion=(await db.read()).treeVersion;
    const response=await db.send('/api/categories/remove',{name,treeVersion});
    check('Archive '+name,response.status,200);
  }
  await page.reload();
  await manager(page).waitFor();
  await page.locator('.category-archived li').filter({hasText:'Rent'}).waitFor();
  await page.evaluate(()=>document.fonts.ready);
}

const removed=page=>page.locator('#category-settings .category-archived');
const action=(page,name)=>removed(page).getByRole('button',{name,exact:true});
const rent=page=>action(page,'Actions for Rent');
const confirm=page=>action(page,'Delete permanently');
const manager=page=>page.locator('#category-settings');

async function bounds(page,name){
  const result=await removed(page).evaluate(list=>{
    const elements=[list,...list.querySelectorAll('button,strong,p')];
    const buttons=[...list.querySelectorAll('button')];
    return {
      overflow:elements.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.textContent),
      small:buttons.filter(el=>el.offsetHeight<48||el.offsetWidth<48).map(el=>el.textContent),
    };
  });
  check(name+' fits and offers 48px targets',result,{overflow:[],small:[]});
}

async function preview(page){
  await rent(page).press('Enter');
  await action(page,'Delete permanently…').press('Enter');
  await confirm(page).waitFor();
}

async function decision(page,label){
  await rent(page).press('Enter');
  check(label+' only one Restore',await action(page,'Restore').count(),1);
  check(label+' no direct confirmation',await confirm(page).count(),0);
  await bounds(page,'actions '+label);
  await capture(page,'actions-'+label);
  await action(page,'Delete permanently…').press('Enter');
  await confirm(page).waitFor();
  check(label+' safe initial focus',await action(page,'Cancel').evaluate(button=>button===document.activeElement),true);
  check(label+' names the child',await removed(page).locator('[role=status]').innerText().then(t=>t.includes('Bills')),true);
  await bounds(page,'review '+label);
  await capture(page,'review-'+label);
  await page.keyboard.press('Escape');
  check(label+' Escape returns to Rent',await rent(page).evaluate(row=>row===document.activeElement),true);
}

async function localized(page){
  await page.setViewportSize({width:320,height:710});
  for(const locale of ['zh-Hans','zh-Hant','ja','fr','es','en']){
    await page.locator('.language-setting .language-trigger').click();
    await page.locator('.language-setting [role=option][lang="'+locale+'"]').click();
    await page.locator('html[lang="'+locale+'"]').waitFor();
    const style=await page.addStyleTag({content:'html{font-size:200% !important}'});
    await removed(page).locator('.removed-category-row').filter({hasText:'Rent'}).click();
    await bounds(page,'actions '+locale);
    await removed(page).locator('.category-danger-action').click();
    await removed(page).locator('.removed-category-review .category-danger-action').waitFor();
    await bounds(page,'review '+locale);
    check('Localized consequences '+locale,(await removed(page).locator('[role=status]').innerText()).includes('transaction history'),locale==='en');
    await capture(page,'large-'+locale);
    await removed(page).locator('.category-form-actions button').first().click();
    await style.evaluate(el=>el.remove());
  }
}

async function latePreview(page){
  let release;
  const held=new Promise(done=>{release=done;});
  await page.route('**/api/categories/purge-preview',async route=>{
    await held;
    await route.fallback();
  },{times:1});
  const response=page.waitForResponse(r=>r.url().endsWith('/purge-preview'));
  await rent(page).click();
  await action(page,'Delete permanently…').click();
  await removed(page).getByText('Checking linked records…').waitFor();
  check('No confirm while waiting',await confirm(page).count(),0);
  await capture(page,'pending');
  await action(page,'Cancel').click();
  release();
  await response;
  check('Cancelled review stays closed',await removed(page).getByRole('group').count(),0);
}

async function textStress(page,db){
  const name='주거비房租Wohnungsmietzahlungen'.repeat(2);
  await db.add(name);
  const treeVersion=(await db.read()).treeVersion;
  check('Archive mixed-language label',(await db.send('/api/categories/remove',{name,treeVersion})).status,200);
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
  await page.reload();
  await action(page,'Actions for '+name).click();
  await action(page,'Delete permanently…').click();
  await confirm(page).waitFor();
  await page.addStyleTag({content:'.category-archived *{line-height:1.5!important;letter-spacing:.12em;word-spacing:.16em}.category-archived p{margin-block-end:2em}'});
  await bounds(page,'long mixed-language name in high contrast with text spacing');
  await capture(page,'long-name');
}

async function interruptions(page,db,events){
  await page.route('**/api/categories/purge-preview',route=>route.abort(),{times:1});
  await rent(page).click();
  await action(page,'Delete permanently…').click();
  await manager(page).getByRole('alert').waitFor();
  check('Failed preview cannot authorize a write',await confirm(page).count(),0);
  await capture(page,'offline');
  await preview(page);
  await db.add('Remote');
  const remote=await db.read();
  await confirm(page).click();
  await manager(page).locator('[data-category-name=Remote]').waitFor();
  await removed(page).locator('.removed-category-row:focus').waitFor();
  check('Stale write rejected once',events.filter(e=>e.path.endsWith('/purge')).map(e=>e.status),[409]);
  check('Stale preview dismissed',await confirm(page).count(),0);
  check('Stale focus returns to Rent',await rent(page).evaluate(row=>row===document.activeElement),true);
  check('Remote tree intact',await db.read(),remote);
  await capture(page,'stale');
}

async function complete(page,db,events){
  const history=await db.history();
  await preview(page);
  await page.keyboard.press('Tab');
  check('Keyboard reaches the destructive action deliberately',await confirm(page).evaluate(button=>button===document.activeElement),true);
  await page.keyboard.press('Enter');
  await action(page,'Actions for Bills').waitFor();
  check('Only the fresh confirmation succeeds',events.filter(e=>e.path.endsWith('/purge')).map(e=>e.status),[409,200]);
  check('Rent leaves the list',await rent(page).count(),0);
  check('Only Bills and Travel stay restorable',(await removed(page).locator('.removed-category-row').allTextContents()).sort(),['Bills','Travel']);
  await capture(page,'deleted');
  await action(page,'Actions for Bills').click();
  await action(page,'Restore').click();
  await manager(page).locator('[data-category-name=Bills]').waitFor();
  check('Bills restores to the top level',await manager(page).locator('[data-category-name=Bills]').getAttribute('aria-level'),'1');
  await page.reload();
  await manager(page).waitFor();
  await action(page,'Actions for Travel').waitFor();
  check('Relaunch does not resurrect Rent',await rent(page).count(),0);
  check('Restored child survives relaunch',await manager(page).locator('[data-category-name=Bills]').count(),1);
  check('Effective transaction history unchanged',await db.history(),history);
  await capture(page,'relaunch');
}

async function linked(page,db){
  const history=await db.history();
  check('Two payments seeded',history.length,2);
  const treeVersion=(await db.read()).treeVersion;
  check('Archive category with linked history',(await db.send('/api/categories/remove',{name:'Food',treeVersion})).status,200);
  await page.reload();
  await manager(page).waitFor();
  await action(page,'Actions for Food').click();
  await action(page,'Delete permanently…').click();
  await confirm(page).waitFor();
  const message=await removed(page).locator('[role=status]').innerText();
  check('Explicitly reserves the name and shows exact linked records',message.includes('reserved')&&message.includes('Transactions 2'),true);
  await capture(page,'retained');
  await confirm(page).click();
  await action(page,'Actions for Food').waitFor({state:'detached'});
  check('Linked payments remain untouched',await db.history(),history);
  check('No way to restore the deleted category',(await removed(page).locator('.removed-category-row').allTextContents()).sort(),['Groceries','Travel']);
  await capture(page,'retained-deleted');
}

async function compare(page,ctx,db,events){
  await seed(page,db);
  const list=page.locator('.category-archived');
  check('Removed items before any action',await list.locator('li').count(),2);
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:width===1440?1080:820});
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      const label=width+'-'+colorScheme;
      await page.evaluate(()=>document.activeElement.blur());
      await capture(page,'list-'+label);
      if(phase==='after')await decision(page,label);
    }
  }
  check('No write on navigation and Escape',events.filter(e=>e.body&&!e.path.endsWith('purge-preview')).length,0);
  if(phase==='before'){
    check('Baseline only exposes Restore',await list.getByRole('button',{name:'Restore Rent'}).count(),1);
    return;
  }
  await localized(page);
  check('No write on Cancel',events.filter(e=>e.body&&!e.path.endsWith('purge-preview')).length,0);
  await page.setViewportSize({width:390,height:820});
  await latePreview(page);
  await interruptions(page,db,events);
  await complete(page,db,events);
  await linked(page,db);
  await textStress(page,db);
}

const server=createServer(socket=>socket.destroy());
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const fixture=createFixture({rows:50,seed:'baseline'});
try{
  await run({output,profile:output,server,origin,fixture,check},compare);
  console.log(phase,results.length,'checks passed');
}finally{
  server.close();
  writeFileSync(join(output,'checks.json'),JSON.stringify(results,null,2));
}
