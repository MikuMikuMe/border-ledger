import assert from 'node:assert/strict';

export const seed=mode=>mode==='failure'?/^Pulse incomplete$/i:/^Pulse comparison$/i;
const consent=/^Consent to this capture scope$/;
const authorize=/^Authorize capture$/;
const verify=/^Test selected source$/;
const cny=/^Capture Bank of China · WeChat, CNY · Everyday$/;

export function verifyFixture(bundle,mode) {
  const ports=mode==='capture-before'?['...ports.capture','pendingCount: 2']:
    ['"./capture-pulse").captureProbe)(data, ports.capture)','listenerConnected: !missing',
      "displayName: 'Bank of China · WeChat'","if (missing) throw Error('Listener unavailable')"];
  for(const marker of [...ports,'startAuthorizeCapture: unsupported','startRevokeDevice: unsupported']){
    assert(bundle.includes(marker),'Missing synthetic capture fixture');
  }
  assert(!bundle.includes('NativeCaptureDevicesModule'),'Native capture port present');
}

async function consentOnly(ui){
  await ui.seek('consent',consent);
  assert.equal(ui.seen(consent)?.checked,'true');
  if(!ui.seen(authorize))await ui.perform('authorize-visible','swipe',450,1420,450,1040,410);
  assert.equal(ui.seen(authorize)?.enabled,'true');
}

async function show(ui,id,pattern,reverse=false){
  for(let pass=1;pass<=6&&!ui.seen(pattern);pass++){
    const [from,to]=reverse?[590,1330]:[1360,620];
    await ui.perform(id+'-'+pass,'swipe',450,from,450,to,430);
  }
  assert(ui.seen(pattern),'Missing '+id);
}

async function changeCurrency(ui){
  await show(ui,'currency',cny,true);
  await ui.press('cny',cny);
  await show(ui,'reset',consent);
  assert.equal(ui.seen(consent).checked,'false');
  assert.equal(ui.seen(consent).enabled,'false');
  await show(ui,'retest',verify,true);
  await ui.press('test',verify);
  assert(ui.seen(/Waiting for a matching bank notification/));
  assert.equal(ui.seen(verify)?.enabled,'false');
}

async function current(ui,mode){
  if(mode==='failure'){
    assert(ui.seen(/^Listener disconnected$/));
    await show(ui,'unavailable',verify);
    assert.equal(ui.seen(verify).enabled,'false');
    return;
  }
  assert(ui.seen(/^Listener connected$/)&&ui.seen(/^Waiting to upload · 2$/));
  await consentOnly(ui);
  if(mode==='light')await changeCurrency(ui);
}

export async function run(ctx,ui) {
  await ui.press('more',/^More$/);
  await ui.seek('settings',/^Settings/);
  await ui.seek('capture',/^Notification capture/);
  const before=ctx.mode==='capture-before';
  if(before)await consentOnly(ui);
  else await current(ui,ctx.mode);
  if(ctx.mode==='failure')return;
  await ui.seek('diagnostics',/^Diagnostics$/);
  await show(ui,'health',before?/Pending 2\/100/:/Pending 2 · Stored intake 2\/100/);
  await ui.back('returned');
  assert(ui.seen(/^Settings$/));
}
