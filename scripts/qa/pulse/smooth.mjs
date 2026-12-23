// Is the Android app smooth on this phone? Exits 1 when an action breaks a limit in DESIGN.md.
//   node scripts/qa/pulse/smooth.mjs <adb serial> [report.json]
// Needs the QA build (com.lofuyu.borderledger.probe) with its made-up ledgers. It never opens the real app.
// Use a real phone. An emulator misses deadlines of its own, so its failures prove nothing.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const app='com.lofuyu.borderledger.probe';
export const limits={missedPercent:5,p95:33,p99:700,frames:30};

export function judge(gfxinfo){
  const value=pattern=>Number(gfxinfo.match(pattern)?.[1]??NaN);
  const frames=value(/Total frames rendered: (\d+)/),missed=100*value(/Number Frame deadline missed: (\d+)/)/frames;
  const p95=value(/95th percentile: (\d+)ms/),p99=value(/99th percentile: (\d+)ms/);
  const problems=[
    !(frames>=limits.frames)&&'too few frames, so the action did not run',
    !(missed<limits.missedPercent)&&`missed ${missed.toFixed(1)}% of deadlines, limit ${limits.missedPercent}%`,
    !(p95<=limits.p95)&&`p95 ${p95} ms, limit ${limits.p95} ms`,
    !(p99<limits.p99)&&`a frozen frame, p99 ${p99} ms`,
  ].filter(Boolean);
  return {frames,missed:Number(missed.toFixed(1)),p95,p99,problems};
}

async function measure(serial){
  const adb=(...args)=>execFileSync('adb',['-s',serial,...args],{encoding:'utf8',maxBuffer:64e6,timeout:180000});
  // Every tap goes to whatever is in front, so stop at once when that is not the test app.
  const guard=`dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity' | grep -q ${app}/ || { echo NOT_IN_FRONT; exit 0; }`;
  const shell=(...lines)=>{
    const out=adb('shell',[...(lines.some(line=>/^input (?!keyevent KEYCODE_WAKEUP)/.test(line))?[guard]:[]),...lines].join(';'));
    if(out.includes('NOT_IN_FRONT'))throw Error('Stopped: the test app is not in front. Nothing more was tapped.');
    return out;
  };
  const [width,height]=shell('wm size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
  const nodes=()=>{
    shell('uiautomator dump /sdcard/smooth.xml >/dev/null');
    return [...adb('exec-out','cat','/sdcard/smooth.xml').matchAll(/<node [^>]*>/g)].map(([node])=>{
      const read=name=>node.match(new RegExp(` ${name}="([^"]*)"`))?.[1]??'';
      const [left,top,right,bottom]=read('bounds').match(/\d+/g).map(Number);
      return {label:read('content-desc')||read('text'),ours:read('package')===app,taps:read('clickable')==='true',x:(left+right)>>1,y:(top+bottom)>>1};
    }).filter(node=>node.ours);
  };
  const find=(pattern,last=false)=>nodes().filter(node=>node.taps&&pattern.test(node.label)).at(last?-1:0);
  const tap=({x,y})=>`input tap ${x} ${y}`;
  const press=async(pattern,wait=1200)=>{
    const node=find(pattern);
    if(!node)throw Error('Not on screen: '+pattern);
    shell(tap(node));await sleep(wait);
  };
  const swipe=([x1,y1],[x2,y2],ms)=>`input swipe ${[x1*width,y1*height,x2*width,y2*height].map(Math.round).join(' ')} ${ms}`;
  const repeat=(count,...lines)=>Array.from({length:count},()=>[guard,...lines]).flat();
  const rows=[];
  const record=async(action,work)=>{
    shell(`dumpsys gfxinfo ${app} reset >/dev/null`);
    await work();
    const row={action,...judge(shell('dumpsys gfxinfo '+app))};
    rows.push(row);
    console.log(`${row.problems.length?'FAIL':'ok  '} ${action.padEnd(16)} ${row.frames} frames, ${row.missed}% missed, p95 ${row.p95} ms ${row.problems.join('; ')}`);
  };

  shell('input keyevent KEYCODE_WAKEUP');
  if(/deviceLocked=1/.test(shell('dumpsys trust')))throw Error('Unlock the phone first.');
  shell('am force-stop '+app,`monkey -p ${app} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
  await sleep(4000);
  await press(/^synthetic ledger 500/i,4000);
  const tabs=Object.fromEntries(['Pulse','Activity','Review','More'].map(name=>[name,find(RegExp('^'+name),true)]));
  const visit=['Activity','Review','More','Pulse'].flatMap(name=>[tap(tabs[name]),'sleep 0.9']);
  shell(...visit);
  await record('switch tabs',()=>shell(...repeat(6,...visit)));
  shell(tap(tabs.Activity),'sleep 1.5');
  await record('fling a list',()=>shell(...repeat(10,swipe([.5,.8],[.5,.3],120),'sleep 0.7'),...repeat(10,swipe([.5,.35],[.5,.8],120),'sleep 0.7')));
  await record('drag a list',()=>shell(...repeat(6,swipe([.5,.75],[.5,.35],900),swipe([.5,.35],[.5,.75],900))));
  shell(tap(tabs.Pulse),'sleep 1.5');
  const chart=nodes().find(node=>/chart|swipe/i.test(node.label))?.y/height||.45;
  await record('scrub the chart',()=>shell(...repeat(4,swipe([.12,chart],[.92,chart],1200),'sleep 0.3',swipe([.92,chart],[.12,chart],1200),'sleep 0.3')));
  await record('pull to refresh',()=>shell(...repeat(4,swipe([.5,.35],[.5,.75],350),'sleep 1.8')));
  await record('category picker',async()=>{
    for(let round=0;round<4;round++){
      await press(/^Add transaction/);
      const category=/^(Choose category|Category)/;
      // A tall keyboard covers the field. The first Back only closes the keyboard.
      if(!find(category)){shell('input keyevent 4');await sleep(600);}
      await press(category);
      shell('input text ren','sleep 0.8',...repeat(3,'input keyevent 67','sleep 0.15'),swipe([.5,.6],[.5,.35],150),'sleep 0.6',...repeat(3,'input keyevent 4','sleep 0.7'));
      const discard=find(/^discard$/i);
      if(discard)shell(tap(discard),'sleep 0.8');
      if(!find(/^Add transaction/))shell(tap(tabs.Pulse),'sleep 1');
    }
  });
  shell('rm -f /sdcard/smooth.xml');
  return rows;
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
  const [serial,report]=process.argv.slice(2);
  if(!serial)throw Error('Give the adb serial of a real phone. See `adb devices`.');
  const rows=await measure(serial);
  if(report)writeFileSync(report,JSON.stringify({limits,rows},null,1));
  process.exitCode=rows.some(row=>row.problems.length)?1:0;
}
