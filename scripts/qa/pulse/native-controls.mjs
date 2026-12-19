import assert from 'node:assert/strict';
import {probeNodes,selectNode} from './native-baseline.mjs';

export const paymentDay='2026-11-01';
export const amount='−9,007,199,254,740.99 CAD';
export const bounds=node=>node.bounds.match(/-?\d+/g).map(Number);

export function validateHost(apk,bundle) {
  assert.equal(apk.Path.replaceAll('\\','/'),'D:/Temp/pulse6-native-w05-task7/emulator.apk');
  assert.equal(apk.Hash.toLowerCase(),'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655');
  assert(/^D:\/Temp\/pulse6-native-w06-task9\/index-[1-9]\d?\.android\.bundle$/.test(bundle.Path.replaceAll('\\','/')));
  assert(/^[0-9a-f]{64}$/i.test(bundle.Hash));
}

export function target(tree,screen,pattern) {
  const node=selectNode(tree,pattern,screen);
  const [x,y,r,b]=bounds(node);
  const pixels=48*Number(screen.density.match(/\d+/g).at(-1))/160;
  assert(Math.min(r,screen.width)-Math.max(0,x)>=pixels-1,'Target too narrow');
  assert(Math.min(b,screen.height)-Math.max(0,y)>=pixels-1,'Target too short');
  return node;
}

export function measureFooter(tree,screen,display,ime) {
  const frames=[...display.matchAll(/type=(navigationBars|ime) frame=\[0,(\d+)\]\[(\d+),(\d+)\](?: visibleFrame=\S+)? visible=true/g)];
  const edge=type=>Number(frames.find(m=>m[1]===type&&Number(m[3])===screen.width)?.[2]);
  const nav=edge('navigationBars');
  const keyboard=ime?edge('ime'):null;
  const safeBottom=ime?Math.min(nav,keyboard):nav;
  const [,top,,bottom]=bounds(target(tree,screen,/^Save$/));
  assert(bottom<=safeBottom&&nav<screen.height,'Save obscured or system inset unavailable');
  return {top,bottom,nav,keyboard,clearance:safeBottom-bottom};
}

const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export function measureHeadings(tree,screen,scale,keyboard) {
  const nodes=probeNodes(tree);
  if(keyboard)assert.equal(target(tree,screen,/^Close Choose Date$/).focused,'true','Missing focus on Close');
  const days=nodes.filter(n=>weekdays.includes(n['content-desc']));
  assert.deepEqual(days.map(n=>n['content-desc']),weekdays,'Missing full weekday labels');
  const boxes=days.map(bounds);
  const maxHeight=30*scale*Number(screen.density.match(/\d+/g).at(-1))/160;
  boxes.forEach(([x,y,r,b],i)=>{
    assert(y===boxes[0][1]&&r>x&&b>y&&b-y<=maxHeight,'Wrapped weekday');
    if(i)assert(x>=boxes[i-1][2]-1,'Overlapping weekdays');
  });
  return boxes;
}

export function checkReturn(tree,screen,ime) {
  assert(!ime,'Keyboard still open');
  const nodes=probeNodes(tree);
  assert(nodes.some(row=>row.text===paymentDay),'Civil date changed');
  assert(!nodes.some(row=>/^Choose year/.test(row['content-desc'])),'Calendar still active');
  target(tree,screen,/^Save$/);
  assert(target(tree,screen,/^Choose Date\b/).focused==='true','Date trigger did not regain focus');
  return true;
}

export function checkSave(tree,screen,date) {
  const nodes=probeNodes(tree);
  assert.equal(nodes.filter(n=>n.text==='Payment saved').length,1,'Expected one final status');
  assert(nodes.some(n=>n.text===date),'Wrong saved date');
  target(tree,screen,/^Undo$/);
  return true;
}

function validateState({index,width,height,fontScale,reduced,open,saved}) {
  assert([0,1,2].includes(index),'Unsupported point');
  assert([width,height,fontScale].every(value=>Number.isFinite(value)&&value>0),'Bad size');
  assert([reduced,open,saved].every(value=>typeof value==='boolean'),'Bad control state');
}

export function readState(log) {
  const marker='PULSE_CONTROLS ';
  const line=log.split(/\r?\n/).findLast(row=>row.includes(marker));
  assert(line,'Missing control state');
  const {reduced,fontScale,width,height,index,date,draft,open,saved,month}=JSON.parse(line.slice(line.indexOf(marker)+marker.length));
  validateState({index,width,height,fontScale,reduced,open,saved});
  assert([date,draft].every(value=>[paymentDay,'2026-11-02'].includes(value)),'Unexpected date');
  assert(['2026-11','2026-12'].includes(month),'Unexpected month');
  return {reduced,fontScale,width,height,index,date,draft,open,saved,month};
}
