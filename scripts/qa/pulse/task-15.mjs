import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {withWebApp} from './web-host.mjs';

function contracts({check,output},scenario){
  const report=join(output,'contracts.json');
  const suite='Category symbols '+scenario;
  const args=['node_modules/vitest/vitest.mjs','run','tests/category-symbols.test.ts','-t',suite,'--reporter=json','--outputFile='+report];
  const run=spawnSync(process.execPath,args,{encoding:'utf8',timeout:60000});
  writeFileSync(join(output,'contracts.log'),[JSON.stringify(args),run.stdout,run.stderr].join('\n'));
  check('SQLite and resolver execution',run.status,0);
  const tests=JSON.parse(readFileSync(report)).testResults.flatMap(file=>file.assertionResults).filter(test=>test.ancestorTitles.includes(suite));
  check('scenario count',tests.length>=(scenario==='happy'?6:2),true);
  for(const test of tests)check(test.title,test.status,'passed');
}

function missingAsset(body){
  return body.readAsset==='missing'&&body.categoryId==='custom'&&Object.keys(body).length===3;
}

async function draft(page,ctx){
  const categories=[
    {name:'Apple',categoryId:'apple',archived:false},
    {name:'Juno',categoryId:'juno',archived:false},
    {name:'Rent',categoryId:'rent',archived:false},
    {name:'Unavailable',categoryId:'custom',archived:false,icon:{choice:'custom',fallbackKey:'drop',assetId:'missing',revision:2}},
  ];
  const writes=[];
  const headers={'X-Ledger-Session':'synthetic','X-Ledger-User':ctx.fixture.owners[0],'X-Ledger-Id':ctx.fixture.ledgers[0].ledgerId};
  await page.route(ctx.origin+'/api/lunchflow/**',route=>{
    const request=route.request();
    if(request.method()!=='GET')throw Error('Unexpected Lunch Flow change');
    return route.fulfill({headers,json:{connected:false,accounts:[]}});
  });
  await page.route(ctx.origin+'/api/categories**',route=>{
    const request=route.request();
    if(request.method()==='POST'){
      const body=request.postDataJSON();
      if(missingAsset(body)){
        writeFileSync(join(ctx.output,'missing-asset.json'),JSON.stringify(body));
        return route.abort('internetdisconnected');
      }
      writes.push(body);
      if(body.name)categories.push({name:body.name,categoryId:'created',archived:false});
      else categories.find(item=>item.categoryId===body.categoryId).icon={
        choice:body.key?'manual':'suggested',fallbackKey:body.key??'automatic',revision:body.revision+1,assetId:null,
      };
    }
    return route.fulfill({json:{categories,treeVersion:'1'},headers});
  });
  await page.locator('.nav-item').filter({hasText:/Transactions|Activity/}).first().click();
  await page.getByRole('button',{name:'Add transaction',exact:true}).first().click();
  const form=page.locator('.manual-form');
  await form.locator('input[inputmode=decimal]').fill('30.00');
  await form.getByLabel('Description',{exact:true}).fill('Sephora');
  await page.waitForSelector('.draft-category input:enabled');
  return writes;
}

async function checkContrast(page,ctx){
  const colors=await page.getByLabel('Search icons').evaluate(input=>{
    const label=getComputedStyle(input,'::placeholder');
    let under=input;
    while(under.parentElement&&getComputedStyle(under).backgroundColor==='rgba(0, 0, 0, 0)')under=under.parentElement;
    return {foreground:label.color,opacity:label.opacity,background:getComputedStyle(under).backgroundColor};
  });
  const luminance=value=>value.match(/\d+/g).slice(0,3).map(v=>Number(v)/255)
    .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
  const x=luminance(colors.foreground),y=luminance(colors.background);
  const ratio=(Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
  writeFileSync(join(ctx.output,'contrast.json'),JSON.stringify({...colors,ratio}));
  ctx.check('icon search label contrast',colors.opacity==='1'&&ratio>=4.5,true);
}

async function checkSuggestions(page,ctx){
  await checkContrast(page,ctx);
  const suggested=page.locator('.category-icon-suggested');
  const label=await suggested.locator('h3').boundingBox();
  const checked=await suggested.getByRole('status').boundingBox();
  ctx.check('suggested and checked share row',Math.abs(label.y-checked.y)<12,true);
  const choices=page.locator('.category-icon-options').first();
  const search=page.getByLabel('Search icons');
  ctx.check('suggested choices above search',(await choices.boundingBox()).y<(await search.boundingBox()).y,true);
  ctx.check('five suggestions',await choices.locator('button').count(),5);
  const controls=page.locator('.category-chooser button, .category-chooser input, .category-picker > .category-icon-trigger');
  ctx.check('all chooser controls reach 48 pixels',await controls.evaluateAll(nodes=>nodes.every(button=>
    button.offsetWidth>=48&&button.offsetHeight>=48)),true);
  const reset=page.getByRole('button',{name:'Use suggested icon'});
  const done=page.getByRole('button',{name:'Done',exact:true});
  ctx.check('automatic has no reset',await reset.count(),0);
  await choices.getByRole('button',{name:'Pump bottle'}).click();
  ctx.check('unchanged choice cannot save',await done.isDisabled(),true);
  await page.keyboard.press('Tab');
  const focused=choices.locator('button:focus-visible[aria-pressed=false]');
  ctx.check('keyboard ring on unselected choice',await focused.evaluate(el=>getComputedStyle(el).outlineWidth),'2px');
  await page.screenshot({path:join(ctx.output,'focus.png')});
  await focused.press('Enter');
  await reset.click();
  ctx.check('undo pending edit restores clean state',await done.isDisabled(),true);
  ctx.check('undo hides reset',await reset.count(),0);
  for(const name of ['按压瓶','Flacon-pompe','Dosificador']){
    await search.fill(name);
    await page.getByRole('button',{name:'Pump bottle'}).waitFor();
  }
}

async function choose(page,ctx,writes){
  const query=page.locator('.draft-category input');
  const requests=[];
  const track=request=>requests.push(request.url());
  page.on('request',track);
  await query.fill('Apartment rent');
  await page.waitForSelector('.category-results [data-icon=house] svg');
  await page.screenshot({path:join(ctx.output,'rent.png')});
  for(const name of ['护肤','Skin Care']){
    await query.fill(name);
    await page.waitForSelector('.category-results [data-icon=pump] svg');
    await page.screenshot({path:join(ctx.output,name==='护肤'?'chinese.png':'english.png')});
  }
  page.off('request',track);
  ctx.check('no requests on keystrokes',requests,[]);
  await page.getByRole('option',{name:'Create “Skin Care”',exact:true}).click();
  await page.getByRole('button',{name:'Change category icon'}).click();
  const preview=page.locator('.category-icon-preview');
  ctx.check('merchant category and amount intact',await preview.textContent(),'SephoraSkin Care−30.00 CAD');
  await page.screenshot({path:join(ctx.output,'preview.png')});
  await checkSuggestions(page,ctx);
  await page.getByLabel('Search icons').fill('Heart');
  await page.getByRole('button',{name:'Heart',exact:true}).click();
  await preview.locator('[data-icon=heart]').waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.waitForSelector('.category-picker > .category-icon-trigger [data-icon=heart]');
  ctx.check('only chosen ID updated',writes,[{name:'Skin Care'},{categoryId:'created',revision:0,key:'heart'}]);
  await page.screenshot({path:join(ctx.output,'override.png')});
  await page.getByRole('button',{name:'Change category icon'}).click();
  await page.getByRole('button',{name:'Use suggested icon'}).click();
  await preview.locator('[data-icon=pump]').waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.waitForSelector('.category-picker > .category-icon-trigger [data-icon=pump]');
  ctx.check('reset retains category ID and revision',writes.at(-1),{categoryId:'created',revision:1,key:null});
  await page.getByRole('button',{name:'Change category icon'}).click();
  ctx.check('completed reset stays automatic',await page.getByRole('button',{name:'Use suggested icon'}).count(),0);
  await page.keyboard.press('Escape');
  ctx.check('create manual and reset only',writes.length,3);
  ctx.check('draft survives reset',await page.locator('.manual-form input[inputmode=decimal]').inputValue(),'30.00');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('.draft-heading').getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('.nav-item').filter({hasText:'Accounts'}).first().click();
  const organizer=page.locator('#category-settings');
  await organizer.locator('[data-category-name="Rent"] [data-icon=house] svg').waitFor();
  await organizer.screenshot({path:join(ctx.output,'rent-organizer.png')});
  await page.locator('.nav-item').filter({hasText:/Transactions|Activity/}).first().click();
}

async function offline(page,ctx,writes){
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:760});
  await page.context().setOffline(true);
  const choose=async name=>{
    await page.locator('.draft-category input').fill(name);
    await page.getByRole('option',{name,exact:true}).click();
  };
  await choose('Apple');
  await page.getByRole('button',{name:'Change category icon'}).click();
  await checkContrast(page,ctx);
  const options=page.locator('.category-icon-options').first();
  ctx.check('ambiguous alternatives',await options.locator('button').evaluateAll(nodes=>nodes.map(n=>n.ariaLabel)),['Basket','Laptop','Phone']);
  ctx.check('narrow chooser fits width',await page.getByRole('dialog',{name:'Category icon',exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  await page.screenshot({path:join(ctx.output,'apple.png')});
  await options.getByRole('button',{name:'Laptop'}).click();
  await page.keyboard.press('Escape');
  ctx.check('cancel restores focus',await page.locator('.category-picker > .category-icon-trigger:focus').count(),1);
  await choose('Juno');
  ctx.check('unknown initial',await page.locator('.category-picker > .category-icon-trigger').textContent(),'J');
  await choose('Unavailable');
  await page.waitForSelector('.category-picker > .category-icon-trigger [data-icon=drop]');
  ctx.check('offline asset uses decorative drop',await page.locator('.category-picker > .category-icon-trigger [data-icon=drop]').getAttribute('aria-hidden'),'true');
  ctx.check('no write on cancel',writes,[]);
  await page.getByRole('button',{name:'Change category icon'}).click();
  ctx.check('custom fallback can reset',await page.getByRole('button',{name:'Use suggested icon'}).count(),1);
  await page.screenshot({path:join(ctx.output,'offline.png')});
  await page.keyboard.press('Escape');
  ctx.check('offline cancel leaves custom unchanged',writes,[]);
}

async function run(ctx,scenario){
  contracts(ctx,scenario);
  await withWebApp(ctx,async page=>{
    try{
      const writes=await draft(page,ctx);
      await (scenario==='happy'?choose:offline)(page,ctx,writes);
    }catch(error){
      writeFileSync(join(ctx.output,'browser.log'),String(error)+'\n'+await page.locator('body').innerText());
      await page.screenshot({path:join(ctx.output,'failed.png')});
      throw error;
    }
  });
}
export const happy=ctx=>run(ctx,'happy');
export const failure=ctx=>run(ctx,'failure');
