import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {seedLedger} from '../../../../mobile/qa/seed.mjs';
import {stressSeed} from '../native-baseline-stress.mjs';

const day='2026-12-15';
export const hash=data=>createHash('sha256').update(data).digest('hex');
export const fixture=rows=>rows===3001?stressSeed(day):seedLedger(rows,day);

function replaceOnce(source,pattern,body){
  const pieces=source.split(pattern);
  assert.equal(pieces.length,2,'Synthetic host changed');
  return pieces.join(body);
}

function chooser(source,data,profile){
  const host=source.match(/function SeedChooser\(\{[\s\S]+?\n  function JourneyHost\(\)/)?.[0];
  const initialize=host?.match(/require\(_dependencyMap\[\d+\], "\.\/services"\)\.initialize/)?.[0];
  assert(initialize,'Synthetic chooser not found');
  // Use the actual guarded JourneyHost. Only its signed-out QA seed buttons change.
  const body='function SeedChooser({onSeed}) {\n'+
    '  const data='+JSON.stringify({...data,profile,missing:true})+';\n'+
    '  return (0,_jsxRuntime.jsx)(_reactNative.View,{style:{flex:1,justifyContent:"center"},'+
    'children:["local","refresh"].map(mode=>(0,_jsxRuntime.jsx)(_reactNative.Button,{'+
    'title:[mode,"ledger",data.transactions.length,data.profile,data.id].join(" "),'+
    'onPress:()=>{(0,'+initialize+')({...data,mode},true);onSeed(data.id);}},mode))});\n'+
    '}\n  function JourneyHost()';
  return replaceOnce(source,host,body);
}

function refreshPort(source){
  const marker=/\n *function refreshSnapshot\(\) \{\n *(?:seed.addDiscoveryPayment\?\.\(\);\n *)?if *\(timingRevision *!== *null\) *\{/;
  const body=String.raw`
  function refreshSnapshot() {
    const initial=timingRevision===0||(seed.mode==='refresh'&&seed.starting);
    seed.starting=false;
    const profile=initial?'initial':seed.profile;
    console.info('PX_PORT '+profile+' '+timingRevision);
    if(profile==='offline')return Promise.reject(Object.assign(Error('Synthetic offline'),{code:'offline'}));
    if(profile==='slow')return new Promise(r=>setTimeout(r,1200)).then(()=>nextRevision(initial));
    return nextRevision(initial);
  }
  function nextRevision(initial) {
    if(initial||seed.mode==='local')timingRevision=0;
    if(timingRevision!==null){`;
  const tagged=replaceOnce(source,marker,body);
  return replaceOnce(tagged,/getSnapshot: *counted\('getSnapshot', *snapshot\)/,
    "getSnapshot: counted('getSnapshot', ()=>{seed.starting=true;return snapshot();})");
}

export function adaptSource(file,source){
  if(file==='services.js')return refreshPort(source);
  assert.equal(file,'JourneyHost.jsx');
  return replaceOnce(source,/function SeedChooser\(\{[\s\S]*?\n\}\n\nexport default function JourneyHost/,`function SeedChooser({onSeed}){
  const data=global.__pulseTiming;
  return <View style={{flex:1,justifyContent:'center'}}>
    {['local','refresh'].map(mode=><Button key={mode}
      title={[mode,'ledger',data.transactions.length,data.profile,data.id].join(' ')}
      onPress={()=>{initialize({...data,mode},true);onSeed(data.id);}}/>)}
  </View>;
}

export default function JourneyHost`);
}

function assetMetadata(bundle){
  // The existing signed-host image verifier parses JSON registration records.
  return bundle.replace(/\{__packager_asset:!0,httpServerLocation:"\/assets\/assets\/icons\/category",[^{}]*\}/g,record=>
    JSON.stringify(JSON.parse(record.replace(/([,{])(\w+):/g,'$1"$2":').replace(':!0',':true'))));
}

export function adapt(source,data,profile){
  assert(['normal','slow','offline'].includes(profile),'Unknown service profile');
  const prepared=source.includes('__pulseTiming')?source:refreshPort(chooser(source,data,profile));
  // Freeze the QA ledger calendar. Leave the animation and elapsed-time clocks live.
  const clock="if(!global.__timingDate){global.__timingDate=Date;global.Date=class extends Date{constructor(...a){super(...(a.length?a:['"+day+"T16:00:00.000Z']));}};}\n";
  if(prepared.includes('__pulseTiming')){
    return clock.replaceAll('global.','globalThis.')+'globalThis.__pulseTiming='+JSON.stringify({...data,profile,missing:true})+';\n'+assetMetadata(prepared);
  }
  return replaceOnce(prepared,'function SeedChooser({onSeed}) {','function SeedChooser({onSeed}) {\n'+clock);
}

export function materialize(source,rows,profile,path){
  const bytes=readFileSync(source.Path);
  assert.equal(hash(bytes),source.Hash.toLowerCase(),'Unexpected source bundle');
  const data=fixture(rows);
  const output=adapt(bytes.toString(),data,profile);
  writeFileSync(path,output,{flag:'wx'});
  return {Path:path,Hash:hash(output),fixture:hash(JSON.stringify(data)),seed:data.id,day,rows,profile};
}
