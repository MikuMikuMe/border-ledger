import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'vite';
import {measureHeadings,bounds,target,validateHost} from './native-controls.mjs';
import {withWebApp} from './web-host.mjs';

const proof=process.env.PULSE_CONTROLS_CAPTURE??'.omo/evidence/pulse-phase-6/run1/task-9-pulse-phase-6';
const save=(output,name,data)=>writeFileSync(join(output,name+'.json'),JSON.stringify(data,null,2));

async function probe(page,origin,stress) {
  const [{output}]=await build({configFile:false,define:{"process.env.NODE_ENV":JSON.stringify("production")},envDir:false,publicDir:false,logLevel:'error',
    build:{write:false,lib:{entry:'scripts/qa/pulse/ControlsProbe.tsx',formats:['es'],fileName:'controls'}}});
  const assets=new Map(output.map(file=>['/'+file.fileName,file.code??file.source]));
  const css=output.find(file=>file.fileName.endsWith('.css')).fileName;
  const js=output.find(file=>file.isEntry).fileName;
  await page.route(origin+'/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/controls')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Payment</title><link rel="stylesheet" href="/'+css+'"><div id="root"></div><script type="module" src="/'+js+'"></script></html>'});
    if(!assets.has(path))return route.abort();
    return route.fulfill({contentType:path.endsWith('.css')?'text/css':'text/javascript',body:assets.get(path)});
  });
  await page.setViewportSize({width:stress?320:390,height:760});
  await page.emulateMedia({reducedMotion:stress?'reduce':'no-preference',colorScheme:stress?'dark':'light'});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
  await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'America/Toronto'});
  await page.clock.setFixedTime(new Date('2026-11-07T15:00:00Z'));
  await page.goto(origin+'/controls');
  await page.locator('main').waitFor();
  if(stress)await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  await page.evaluate(()=>document.fonts.ready);
  return cdp;
}

async function calendar(page,check,snap,stress) {
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Choose Date').click();
  check('one dialog',await page.locator('dialog[open]').count(),1);
  check('today',await page.locator('[aria-current=date]').getAttribute('data-calendar-value'),'2026-11-07');
  check('selected',await page.locator('[aria-pressed=true]').getAttribute('data-calendar-value'),'2026-11-01');
  await page.keyboard.press('ArrowRight');
  check('roving keyboard focus',await page.locator(':focus').getAttribute('data-calendar-value'),'2026-11-02');
  const metrics=await page.locator('.date-picker').evaluate(el=>{
    const controls=[...el.querySelectorAll('button,input,select')];
    const min=Math.min(...controls.flatMap(c=>[c.offsetWidth,c.offsetHeight]));
    const style=getComputedStyle(el.querySelector('[aria-pressed=true]'));
    return {min,scroll:el.scrollWidth,width:el.clientWidth,transition:style.transitionDuration,
      animation:getComputedStyle(el).animationName,foreground:style.color,background:style.backgroundColor};
  });
  check('target size',metrics.min>=48,true);
  check('no calendar overflow',metrics.scroll<=metrics.width,true);
  check('motion policy',metrics.animation,stress?'none':'calendar-enter');
  if(!stress)check('selection timing',metrics.transition,'0.12s');
  check('selection contrast',contrast(metrics.foreground,metrics.background)>=4.5,true);
  await snap('calendar');
  await page.getByRole('button',{name:'Today',exact:true}).click();
  check('today moves cursor',await page.locator(':focus').getAttribute('data-calendar-value'),'2026-11-07');
  await page.keyboard.press('Escape');
  check('calendar trigger restored',await page.locator(':focus').getAttribute('aria-label'),'Choose Date');
  check('cancel retains draft',await page.locator('[type=date]').inputValue(),'2026-11-01');
  return metrics;
}

function contrast(a,b) {
  const luminance=value=>value.match(/\d+/g).slice(0,3).map(v=>Number(v)/255)
    .map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}

async function chart(page,check) {
  const slider=page.getByRole('slider');
  await slider.focus();
  await page.keyboard.press('End');
  check('keyboard selection',await slider.getAttribute('aria-valuetext'),'Nov 3');
  const box=await slider.boundingBox();
  await page.mouse.move(box.x+box.width-1,box.y+10);
  await page.mouse.down();
  await page.mouse.move(box.x+2,box.y+10);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  check('scrub cancelled',await slider.getAttribute('aria-valuetext'),'Nov 3');
  await slider.click({position:{x:2,y:10}});
  check('non drag selection',await slider.getAttribute('aria-valuetext'),'Nov 1');
}

async function tap(cdp,target) {
  await target.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await target.boundingBox();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+width/2,y:y+height/2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}

async function paymentForm(page,check,output,stress){
  if(stress){
    await page.setViewportSize({width:320,height:640});
    await page.click('.mobile-menu');
  }
  await page.click('nav .nav-item:has-text("Transactions")');
  await page.click('.transaction-entry .section-heading > button:has-text("Add transaction")');
  const field=page.locator('.manual-form input[type=date]').first();
  await page.locator('.draft-details summary').click();
  await field.fill('2026-11-01');
  await field.press('Alt+ArrowDown');
  await page.locator('[data-calendar-value="2026-11-01"]:focus').waitFor();
  await page.keyboard.press('ArrowRight');
  await page.screenshot({path:join(output,'add-payment.png'),animations:'disabled'});
  await page.keyboard.press('Enter');
  check('payment form receives choice',await field.inputValue(),'2026-11-02');
  check('payment date field focused',await field.evaluate(el=>el===document.activeElement),true);
}

async function exercise(page,{check,output,origin},stress){
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await paymentForm(page,check,output,stress);
  const cdp=await probe(page,origin,stress);
  const snap=name=>page.screenshot({path:join(output,name+'.png'),animations:'disabled'});
  const button=name=>page.getByRole('button',{name,exact:true});
  check('complete refund',await page.locator('bdi').textContent(),'−9,007,199,254,740.99 CAD');
  check('no horizontal scroll',await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
  await snap('refund');
  await chart(page,check);
  await page.locator('input[type=month]').press('Alt+ArrowDown');
  check('month selected',await page.locator('[aria-pressed=true]').getAttribute('data-calendar-value'),'2026-11');
  await page.getByRole('spinbutton').fill('2024');
  await page.keyboard.press('Enter');
  check('direct leap year access',await page.locator('[data-calendar-value="2024-02"]').count(),1);
  await page.keyboard.press('Escape');
  check('month focus restored',await page.locator(':focus').getAttribute('type'),'month');
  await page.locator('.pulse-row').first().click();
  const metrics=await calendar(page,check,snap,stress);
  await cdp.send('Emulation.setTimezoneOverride',{timezoneId:'Asia/Shanghai'});
  await page.setViewportSize({width:760,height:320});
  await button('Choose Date').click();
  check('civil day retained after zone change',await page.locator('[aria-pressed=true]').getAttribute('data-calendar-value'),'2026-11-01');
  await tap(cdp,page.locator('[data-calendar-value="2026-11-02"]'));
  await page.locator('.calendar-step').waitFor({state:'detached'});
  check('touch selects day',await page.locator('[type=date]').inputValue(),'2026-11-02');
  await button('Save').scrollIntoViewIfNeeded();
  await snap('return');
  await page.evaluate(()=>{
    window.events=[];
    const status=document.querySelector('.pulse-status [role=status]');
    new MutationObserver(()=>window.events.push(status.textContent)).observe(status,{childList:true,subtree:true,characterData:true});
  });
  await button('Save').click();
  check('one announcement',await page.evaluate(()=>window.events),['Payment saved']);
  check('saved and focus restored',await page.locator(':focus').textContent(),'Edit payment2026-11-02');
  await button('Undo').click();
  check('undo',await page.locator('.pulse-row').first().textContent(),'Edit payment2026-11-01');
  await page.emulateMedia({forcedColors:'active'});
  await page.locator('.pulse-row').first().click();
  await button('Choose Date').click();
  check('forced colors selected outline',await page.locator('[aria-pressed=true]').evaluate(node=>getComputedStyle(node).borderStyle),'double');
  await snap('contrast');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  check('second Escape exits sheet',await page.locator('dialog[open]').count(),0);
  check('browser errors',errors,[]);
  save(output,'measurements',metrics);
}

const readProof=file=>JSON.parse(readFileSync(join(proof,file),'utf8'));
function validateBundle(check,capture){
  const [apk,bundle]=readProof('native-bundle-hashes.json');
  validateHost(apk,bundle);
  check('host hash',apk.Hash.toLowerCase(),capture.buildSha256);
  check('bundle hash',bundle.Hash.toLowerCase(),capture.bundleSha256);
  const id=/index-(\d+)\.android\.bundle$/.exec(bundle.Path)[1];
  const files=readProof('native-source-'+id+'.json');
  const measured=path=>files.find(file=>file.Path.replaceAll('\\','/').endsWith('/'+path))?.Hash.toLowerCase();
  const controls=['mobile/qa/PulseControls.jsx','mobile/src/components/ui/PulseControls.tsx',
    'mobile/src/components/ui/DatePicker.tsx','mobile/src/components/ui/DetailModal.tsx',
    'mobile/src/features/finance/accessibilityFocus.ts','shared/ui/pulse.ts','mobile/src/components/ui/typography.ts',
    'mobile/src/components/ui/palette.ts','mobile/src/features/auth/presentationPolicy.ts'];
  check('native source identity',controls.every(file=>
    createHash('sha256').update(readFileSync(file)).digest('hex')===measured(file)),true);
}

function validateArtifacts(check,entry){
  const complete=entry.artifacts.length>0&&entry.artifacts.every(file=>
    /^native-\d+\/[\w.-]+$/.test(file)&&readFileSync(join(proof,file)).length>0);
  check('native receipts',complete,true);
  return entry.artifacts[0].split('/')[0];
}

function checkSheet(check,dir,mode,read){
  const {screen}=read('launch');
  const tree=id=>readFileSync(join(proof,dir,mode+'-'+id+'.xml'),'utf8');
  for(const id of ['editor',mode==='happy'?'keyboard':'large-keyboard']){
    const {footer,ime}=read(id);
    const [,top,,bottom]=bounds(target(tree(id),screen,/^Save$/));
    const edge=ime?Math.min(footer.nav,footer.keyboard):footer.nav;
    check('keyboard state during Save measurement',ime,id!=='editor');
    check('Save inside usable window',bottom<=edge&&edge<screen.height,true);
    check('Save bounds match measured clearance',[top,bottom,edge-bottom],[footer.top,footer.bottom,footer.clearance]);
  }
  for(const id of ['calendar','keyboard-opened-calendar']){
    const {state,headings}=read(id);
    const actual=measureHeadings(tree(id),screen,state.fontScale,id==='keyboard-opened-calendar');
    check('single line weekday labels and visible focus',actual,headings);
  }
}

function native(check,stress){
  const capture=readProof('native.json');
  validateBundle(check,capture);
  check('synthetic package',capture.packageName,'com.lofuyu.borderledger.probe');
  check('isolated emulator',/^emulator-\d+$/.test(capture.serial),true);
  const mode=stress?'failure':'happy';
  const entry=capture[mode];
  for(const key of stress?['reduced','large','save']:['back','focus','rotate','save'])check('Android '+key,entry[key],true);
  const dir=validateArtifacts(check,entry);
  check('on-device bundle hash',readProof(dir+'/'+mode+'-bundle.json').loaded,capture.bundleSha256);
  check('settings restored',readProof(dir+'/restored.json'),capture.before);
  const read=id=>readProof(dir+'/'+mode+'-'+id+'.json');
  checkSheet(check,dir,mode,read);
  check('font scale',read('start').state.fontScale,stress?2:1);
  check('motion preference',read('start').state.reduced,stress);
  check('retained draft',read('calendar-closed').state.draft,'2026-11-01');
  check('saved date',read('saved').state.date,stress?'2026-11-01':'2026-11-02');
  check('undo restored day',read('undone').state.date,'2026-11-01');
  if(stress)check('changed local zone',read('zone-change').zone!==read('start').zone,true);
  else check('rotated with keyboard',read('landscape').ime&&read('portrait').ime,true);
}

async function run(context,stress){
  try{
    await withWebApp(context,page=>exercise(page,context,stress));
    native(context.check,stress);
  }catch(error){console.error(error.stack);throw error;}
}
export const happy=context=>run(context,false);
export const failure=context=>run(context,true);
