import {expect,it} from 'vitest';
import {assertShell,checkBundle,retained} from '../scripts/qa/pulse/native-journey.mjs';

const screen={width:900,height:2000,density:'Override density: 360'};
const node=(label:string,top:number,selected=false)=>`<node package="com.lofuyu.borderledger.probe" content-desc="${label}" bounds="[10,${top}][190,${top+120}]" enabled="true" clickable="true" selected="${selected}"/>`;
const tabs=['Pulse','Activity','Review','More'];
const shell=(page:string)=>tabs.map(label=>node(label,1800,label===page)).join('');
const home=node('Border Ledger',90)+node('Add transaction',90)+shell('Pulse');

it('requires four usable primary tabs, selected destination and header-only Add',()=>{
  expect(assertShell(home,screen,'Pulse')).toMatchObject({active:'Pulse',add:true});
  expect(assertShell(shell('More'),screen,'More')).toMatchObject({active:'More',add:false});
  for(const tree of [home.replace('Pulse','Overview'),home.replace('Review','Other'),home.replace('probe','other'),home.replace('true"','false"').replace('Add transaction','Missing'),home.replace('Border Ledger','Spending'),home.replace('selected="true"','selected="false"')]){
    expect(()=>assertShell(tree,screen,'Pulse')).toThrow();
  }
  expect(()=>assertShell(shell('More')+node('Add transaction',1700),screen,'More')).toThrow();
  expect(()=>assertShell(home.replaceAll('[10,90]','[10,1790]'),screen,'Pulse')).toThrow();
});

it('rejects a cleared filter, a stale result, and hidden fields on Activity return',()=>{
  const tree=node('Search merchant, account, status',200).replace('enabled=', 'text="Juniper" enabled=')+node('Juniper Bakery',400);
  expect(retained(tree)).toBe(true);
  for(const bad of [tree.replace('Juniper Bakery','Harbour Cafe'),tree.replace('text="Juniper"','text=""'),tree.replace('enabled="true"','visible-to-user="false" enabled="true"')])expect(()=>retained(bad)).toThrow();
});

it('pins the isolated host, task directory, and bundle number',()=>{
  const apk={Path:'D:/Temp/pulse6-native-w05-task7/emulator.apk',Hash:'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655'};
  const bundle={Path:'D:/Temp/pulse6-native-w07/index-1.android.bundle',Hash:'a'.repeat(64)};
  expect(()=>checkBundle(apk,bundle,1)).not.toThrow();
  expect(()=>checkBundle(apk,bundle,2)).toThrow();
  expect(()=>checkBundle({...apk,Hash:bundle.Hash},bundle,1)).toThrow();
  expect(()=>checkBundle(apk,{...bundle,Path:'D:/unrelated/index-1.android.bundle'},1)).toThrow();
});
