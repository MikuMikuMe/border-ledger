import test from 'node:test';
import assert from 'node:assert/strict';
import {controls,display,waveSpec,verifyBundle} from './native-wave.mjs';
import {textLines,amountLabel,imeLayout,imeEvents,imeSignals,windowRole} from './native-wave-ime.mjs';

const pkg='com.lofuyu.borderledger.probe';

test('only the pinned reference and registered new bundles can run the investigations',()=>{
  const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655'};
  const bundle={Path:'D:/Temp/pulse6-native-w10/index-100.android.bundle',Hash:'a'.repeat(64)};
  verifyBundle([apk,bundle],100);
  assert.throws(()=>verifyBundle([apk,bundle],99));
  assert.throws(()=>verifyBundle([apk,{...bundle,Path:bundle.Path.replace('w10','w08')}],100));
  for(const mode of ['ime-phone','ime-activity']){
    assert.equal(waveSpec('31',mode,'99','1').source,99);
    assert.deepEqual(display(31,mode),{night:'yes',scale:'2.0',size:[810,1440]});
    assert.throws(()=>waveSpec('31',mode,'98','1'));
  }
  assert.deepEqual(display(31,'ime-compact').size,[720,1600]);
  assert.equal(display(31,'ime-standard').size,null);
  assert.equal(waveSpec('36','phone','100','3').source,100);
  assert.throws(()=>waveSpec('36','phone','99','1'));
  assert.throws(()=>waveSpec('36','light','200','1'));
  assert.throws(()=>waveSpec('33','light','100','1'));
});

test('missing fields stay unknown and editor ownership is separate from visibility',()=>{
  const input='mCurAttribute packageName='+pkg+' fieldId=77\nmInputShown=false\nmShowRequested=true';
  assert.deepEqual(imeSignals(input,pkg),{shown:false,requested:true,explicit:null,served:true});
  assert.deepEqual(imeSignals('',pkg),{shown:null,requested:null,explicit:null,served:null});
  assert.equal(imeSignals(input.replace(pkg,'other'),pkg).served,false);
  const window='mCurrentFocus=Window{a2 u0 '+pkg+'/Main}';
  assert.equal(windowRole(window,window,pkg),'original');
  assert.equal(windowRole(window.replace('a2','c5'),window,pkg),'dialog');
  assert.throws(()=>windowRole(window.replace(pkg,'other'),window,pkg));
});

test('only fixed event names and offsets leave the trace parser',()=>{
  const row=(time,id,tag,msg)=>time+'   '+id+'  901 I '+tag+': '+msg;
  const raw=[row('3000.250',991,'ImeTracker',pkg+':aa: onRequestShow at ORIGIN_CLIENT reason SHOW_SOFT_INPUT secret'),
    row('3000.300',110,'ImeTracker',pkg+':aa: onCancelled at PHASE_CLIENT_VIEW_SERVED'),
    row('3000.350',110,'ImeTracker','other:bb: onShown secret'),
    row('3000.400',110,'ImeTracker',pkg+':aa: onRequestShow at ORIGIN_SERVER reason ATTACH_NEW_INPUT'),
    row('2999.750',991,'InsetsController','show(ime(), fromIme=false)'),
    row('3000.500',991,'Unrelated','onShown secret')].join('\r\n');
  assert.deepEqual(imeEvents(raw,pkg,'991',3000000),[
    {ms:250,event:'onRequestShow',phase:null,origin:'client',caller:'ORIGIN_CLIENT',reason:'SHOW_SOFT_INPUT'},
    {ms:300,event:'onCancelled',phase:'PHASE_CLIENT_VIEW_SERVED',origin:'other',caller:null,reason:null},
    {ms:400,event:'onRequestShow',phase:null,origin:'other',caller:'ORIGIN_SERVER',reason:'ATTACH_NEW_INPUT'},
  ]);
});

test('rotation requires the registered narrow viewport and a new candidate',()=>{
  assert.equal(waveSpec('31','rotate','102','6').mode,'rotate');
  assert.throws(()=>waveSpec('31','rotate','99','6'));
  assert.deepEqual(display(31,'rotate'),display(31,'phone'));
});

test('footer and focused field are distinct from the visible keyboard',()=>{
  const display='type=ime frame=[0,866][810,1440] visible=true';
  const geometry=imeLayout(display,810,[45,458,765,645],[45,664,765,794]);
  assert.deepEqual(geometry,{amountBottom:645,saveTop:664,saveBottom:794,imeTop:866,clearance:72});
  assert.throws(()=>imeLayout(display,810,[45,458,765,645],[45,664,765,880]));
  assert.throws(()=>imeLayout(display,810,[45,458,765,700],[45,664,765,794]));
  assert.throws(()=>imeLayout(display,720,[45,458,765,645],[45,664,765,794]));
});

test('requires the complete Amount label height from the matched reference display',()=>{
  const box=height=>({bounds:'[45,389][765,'+(389+height)+']',text:'Amount'});
  assert.equal(amountLabel(box(81),'2.0').complete,true);
  assert.equal(amountLabel(box(54),'1.0').complete,true);
  assert.equal(amountLabel(box(15),'2.0').complete,false);
  assert.equal(amountLabel(undefined,'2.0').complete,false);
});

test('counts separate title lines using actual contrasting pixels, not XML height',()=>{
  const on=255,off=0;
  const pixels=Buffer.from([off,off,on,off,on,off,off,off,off,off,off,off,off,off,off,on,on,on,off,off]);
  assert.deepEqual(textLines(pixels,2,'2.0'),[[1,2],[7,8]]);
  assert.deepEqual(textLines(Buffer.from(pixels.map(value=>255-value)),2,'1.0'),[[1,2],[7,8]]);
  assert.deepEqual(textLines(Buffer.alloc(6),2,'2.0'),[]);
});

test('a missing compressed hierarchy rechecks only the read, never the gesture',async()=>{
  let taps=0,reads=0;
  const ctx={gesture(){taps++;return performance.now();},pause:async()=>{},
    dump(){reads++;throw Error(reads===1?'No compact hierarchy':'Foreground changed');}};
  await assert.rejects(controls(ctx).perform('saved','tap',42,43),/Foreground changed/);
  assert.equal(taps,1);
  assert.equal(reads,2);
});
