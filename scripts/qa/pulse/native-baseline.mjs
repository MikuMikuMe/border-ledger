import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {quantiles} from '../../../mobile/qa/performance.mjs';
import {seedLedger} from '../../../mobile/qa/seed.mjs';
import {priorRevision,refreshResult} from '../../../mobile/qa/pulse-native.mjs';

export const packageName='com.lofuyu.borderledger.probe';

export function filesRequestOnly({route,markers,menuVisible}) {
  if(route!=='files'||!menuVisible)return false;
  return markers.length===1 && /^PX_REQUEST \{"revision":[1-9]\d*\}$/.test(markers[0]);
}

export function observeRevision(initial,latest,route,previous) {
  assert(initial.length && initial.every((line,i)=>line===latest[i]),'Lost baseline markers');
  const markers=latest.slice(initial.length).join('\n');
  const result=refreshResult(markers,route,priorRevision(initial.join('\n')));
  assert(result.expected!==previous,'Unchanged response');
  return {...result,markers};
}

export function seedIdentity({rows,date,checksum}) {
  assert(/^\d{4}-\d\d-\d\d$/.test(date),'Invalid seed day');
  const data=seedLedger(rows,date);
  assert(data.id===checksum,'Wrong synthetic fixture');
  const fixtureSha256=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return {rows,date,checksum,fixtureSha256};
}

export function probeNodes(tree) {
  const nodes=[...tree.matchAll(/<node\b[^>]*>/g)].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,key,value]) => [key,value])));
  assert(nodes.length && nodes.every(node=>node.package===packageName),'Off-probe hierarchy');
  return nodes;
}

function enabled(node,{width,height}) {
  if(node['visible-to-user']==='false')return false;
  if(node.enabled!=='true'||node.clickable!=='true')return false;
  const [x,y,r,b]=(node.bounds.match(/-?\d+/g)??[]).map(Number);
  return Math.min(width,r)-Math.max(0,x)>=20 && Math.min(height,b)-Math.max(0,y)>=20;
}

export function selectNode(tree,pattern,screen) {
  const node=probeNodes(tree).find(item=>enabled(item,screen) && pattern.test(item['content-desc']||item.text));
  assert(node,'Missing visible enabled control');
  return node;
}

export function verifyPlacement(tree,expanded,screen) {
  selectNode(tree,expanded?/^Collapse Food$/:/^Expand Food$/,screen);
  const visible=probeNodes(tree).some(node=>node['content-desc']==='Manage Rent' && enabled(node,screen));
  assert.equal(visible,expanded,'Moved category is outside Food');
}

export function verifyAccount(tree,screen) {
  const choices=probeNodes(tree).filter(node=>node.class==='android.widget.RadioButton');
  assert.equal(choices.length,1,'Unexpected account count');
  const [row]=choices;
  assert(enabled(row,screen) && row.checked==='true','No selected account');
  const selected='Example Bank · Everyday · CAD · CNY';
  assert(row['content-desc']===selected,'Wrong synthetic account');
  return {choices:1,selected};
}

export function resultSample(trial,start,end,error) {
  assert(Number.isSafeInteger(trial)&&trial>=1,'Invalid trial number');
  if(!error)assert(Number.isFinite(start)&&Number.isFinite(end)&&end>=start,'Invalid observation');
  return {trial,feedbackMs:null,usableMs:error?null:end-start,presentedMs:null,error};
}

export function describeRun(samples) {
  assert(samples.every((item,index)=>item.trial===index+1),'Interrupted trial sequence');
  const usableBounds=quantiles(samples.map(item=>item.usableMs));
  return {samples,attempted:samples.length,failed:samples.length-usableBounds.count,usableBounds};
}

export function verifyObservation(sample,raw) {
  assert(sample.id===raw.id,'Wrong sample');
  assert(sample.feedbackMs===null && sample.presentedMs===null,'No presentation proof');
  assert.equal(sample.error,raw.error??null);
  if(sample.error)return assert.equal(sample.usableMs,null);
  assert(raw.at<=raw.sentAt && raw.sentAt<=raw.observedAt,'Invalid event order');
  assert.equal(sample.usableMs,raw.observedAt-raw.at);
}
