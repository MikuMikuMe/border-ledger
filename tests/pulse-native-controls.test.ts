import {expect,it} from 'vitest';
import {checkReturn,checkSave,measureFooter,measureHeadings,readState,validateHost} from '../scripts/qa/pulse/native-controls.mjs';

const button=(label:string)=>'<node package="com.lofuyu.borderledger.probe" class="android.widget.Button" clickable="true" enabled="true" focused="true" content-desc="'+label+'" bounds="[10,30][130,150]"/>';
const label=(text:string)=>'<node package="com.lofuyu.borderledger.probe" text="'+text+'" bounds="[10,10][600,80]"/>';
const screen={width:900,height:2000,density:'Physical density: 320\nOverride density: 360'};
const returned=button('Choose Date')+button('Save').replace('focused="true"','focused="false"')+label('2026-11-01');

it('requires all 48dp above the measured navigation bar and visible keyboard',()=>{
  const nav='type=navigationBars frame=[0,1946][900,2000] visible=true';
  const keyboard=nav+'\ntype=ime frame=[0,1230][900,2000] visibleFrame=[0,1230][900,2000] visible=true';
  const save=(end:number)=>button('Save').replace('[10,30][130,150]',`[45,${end-108}][855,${end}]`);
  expect(measureFooter(save(1928),screen,nav,false)).toMatchObject({bottom:1928,clearance:18});
  expect(measureFooter(save(1210),screen,keyboard,true)).toMatchObject({bottom:1210,clearance:20});
  expect(()=>measureFooter(save(1982),screen,nav,false)).toThrow();
  expect(()=>measureFooter(save(1400),screen,keyboard,true)).toThrow();
  expect(()=>measureFooter(save(1210),screen,nav,true)).toThrow();
  expect(()=>measureFooter(save(1210),screen,'',false)).toThrow();
});

it('rejects wrapped or missing weekdays and invisible keyboard focus',()=>{
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const headings=days.map((day,i)=>label(day[0]).replace('text=',`content-desc="${day}" text=`).replace('[10,10][600,80]',`[${i*110},100][${i*110+110},185]`)).join('');
  const close=button('Close Choose Date');
  expect(measureHeadings(headings+close,screen,2,true)).toHaveLength(7);
  expect(measureHeadings(headings.replace('[110,100]','[109,100]')+close,screen,2,true)).toHaveLength(7);
  expect(()=>measureHeadings(headings.replace('[110,100]','[72,100]')+close,screen,2,true)).toThrow();
  expect(()=>measureHeadings(headings+button('Dismiss Choose Date'),screen,2,true)).toThrow();
  expect(()=>measureHeadings(headings.replace('185]','266]')+close,screen,2,true)).toThrow();
  expect(()=>measureHeadings(headings.replace('Wednesday','Tuesday')+close,screen,2,true)).toThrow();
});

it('requires the verified synthetic host and a dedicated controls bundle',()=>{
  const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655'};
  const bundle={Path:'D:/Temp/pulse6-native-w06-task9/index-1.android.bundle',Hash:'a'.repeat(64)};
  expect(()=>validateHost(apk,bundle)).not.toThrow();
  expect(()=>validateHost({...apk,Hash:bundle.Hash},bundle)).toThrow();
  expect(()=>validateHost(apk,{...bundle,Path:'D:/Temp/other.android.bundle'})).toThrow();
  expect(()=>validateHost(apk,{...bundle,Path:apk.Path})).toThrow();
});

it('accepts a retained civil date only with actionable keyboard focus and an unobscured 48dp Save',()=>{
  expect(checkReturn(returned,screen,false)).toBe(true);
  for(const bad of [
    returned.replace('focused="true"','focused="false"'),returned.replace('11-01','10-31'),
    returned.replace('[130,150]','[130,70]'),returned.replace('Save','Cancel'),returned+button('Choose year'),
    returned.replace('probe','other'),returned.replaceAll('enabled="true"','enabled="false"'),
  ]) expect(()=>checkReturn(bad,screen,false)).toThrow();
  expect(()=>checkReturn(returned,screen,true)).toThrow();
});

it('requires a unique observed final status, matching payment date and working Undo',()=>{
  const tree=button('Undo')+label('Payment saved')+label('2026-11-02');
  expect(checkSave(tree,screen,'2026-11-02')).toBe(true);
  for(const bad of [tree+label('Payment saved'),tree.replace('Undo','Skip'),tree.replace('11-02','11-01'),tree.replace('Payment saved','Saving')]){
    expect(()=>checkSave(bad,screen,'2026-11-02')).toThrow();
  }
});

it('rejects stale or incomplete QA metrics and never projects arbitrary log fields',()=>{
  const line='PULSE_CONTROLS '+JSON.stringify({reduced:true,fontScale:2,width:400,height:890,index:1,date:'2026-11-01',draft:'2026-11-02',open:true,saved:false,month:'2026-11',extra:'never'});
  expect(readState(line)).not.toHaveProperty('extra');
  expect(readState(line)).toMatchObject({reduced:true,fontScale:2,index:1});
  for(const bad of ['none',line+'\nPULSE_CONTROLS {}',line.replace('11-01','11-40'),line.replace('"index":1','"index":4')]){
    expect(()=>readState(bad)).toThrow();
  }
});
