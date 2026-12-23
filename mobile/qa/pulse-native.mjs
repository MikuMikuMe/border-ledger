import assert from 'node:assert/strict';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {seedLedger} from './seed.mjs';
import { parseFrames } from './pulse-frames.mjs';

const clean = text => text.replaceAll('&#160;', ' ').replace(/\s+/g, ' ').trim();
const title = {spending: /^(Spending|Overview)$/, activity: /^Activity$/, recurring: /^Recurring$/};
const buttons = {spending: /^CAD [\d,]+\.\d\d$/, activity: /^Open activity: /, recurring: /^Open recurring: /};

export const steps = [
  {id:'spending',route:'spending',action:'spending'},
  {id:'activity',route:'activity',action:'activity'},
  {id:'recurring',route:'recurring',action:'refresh'},
  {id:'open',route:'picker',action:'picker',revision:1,previous:'',expected:'Food',query:''},
  {id:'first',route:'picker',action:'query',revision:2,previous:'Food',expected:'Food / Groceries',query:'R'},
  {id:'rest',route:'picker',action:'query',revision:3,previous:'Food / Groceries',expected:'Rent',query:'Rent'},
];

function visibleNodes({tree, packageName, width, height}) {
  const nodes = [...tree.matchAll(/<node\b[^>]*>/g)].map(([tag]) =>
    Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,k,v]) => [k, clean(v)]))
  );
  assert(nodes.every(node=>node.package===packageName),'Mixed-package hierarchy');
  return nodes.filter(node => {
    const [x,y,r,b] = (node.bounds?.match(/-?\d+/g) ?? []).map(Number);
    return Math.min(width,r)-Math.max(0,x) >= 20
      && Math.min(height,b)-Math.max(0,y) >= 20 && node['visible-to-user'] !== 'false';
  });
}

function pickerRow(nodes, query, ime) {
  const label = 'Search or add a category';
  const field = nodes.find(node => node.class === 'android.widget.EditText' && node['content-desc'] === label);
  assert(field?.enabled === 'true' && field.focused === 'true' && ime === true, 'Missing picker IME focus');
  assert((field.text === label ? '' : field.text) === query, 'Wrong search text');
  return nodes.find(node => node.class === 'android.widget.RadioButton');
}

export const financialTotal = /^(?:CAD \d{1,3}(?:,\d{3})*\.\d{2}|\d{1,3}(?:,\d{3})*\.\d{2} CAD)$/;

function spendingResult(nodes) {
  const period = nodes.find(node => node.class === 'android.widget.Button' && node['content-desc'].startsWith('Choose spending period, '));
  selectableLabel(period);
  const total = nodes.find(node => node.class === 'android.widget.TextView' && financialTotal.test(node['content-desc']));
  const label = total?.['content-desc'];
  assert(total?.enabled === 'true' && total.text.replaceAll('\u200b', '') === label, 'Missing displayed total');
  const chart = nodes.find(node => node.class === 'android.widget.SeekBar' && node['content-desc'].startsWith('Spending, Through '));
  assert(chart?.enabled === 'true' && chart['content-desc'].includes(' · '+label+', '), 'Chart total mismatch');
  return label.replace(/^([\d,.]+) CAD$/, 'CAD $1');
}

function serviceLabel(label, route) {
  if(route === 'activity')return label.replace(/^(Open activity: Bakery r\d+ · )[-−](\d+\.\d{2}) CAD(?= · |$)/, '$1CAD $2');
  if(route === 'recurring')return label.replace(/^(Open recurring: Monthly r\d+ · )(\d+\.\d{2}) CAD(?= · |$)/, '$1CAD $2');
  return label;
}

function routeLabel(nodes, route) {
  assert(Object.hasOwn(title,route), 'Unknown result route');
  if(route === 'spending' && nodes.some(node => /^Spending · .+/.test(node.text)))return spendingResult(nodes);
  assert(nodes.some(node => title[route].test(node.text) && node.class !== 'android.widget.Button'), 'Wrong route');
  const row = nodes.find(node => node.class === 'android.widget.Button' && buttons[route].test(node['content-desc']));
  return serviceLabel(selectableLabel(row), route);
}

function selectableLabel(row) {
  assert(row?.clickable === 'true' && row.enabled === 'true', 'Missing selectable row');
  return row['content-desc'];
}

export function currentResult(options) {
  return routeLabel(visibleNodes(options),options.route).split(' · ').slice(0,2).join(' · ');
}

export function assertNativeResult(options) {
  const {route, expected, query = '', ime} = options;
  const nodes = visibleNodes(options);
  const label = route === 'picker' ? selectableLabel(pickerRow(nodes,query,ime)) : routeLabel(nodes,route);
  const detail = ['activity','recurring'].includes(route) && label.startsWith(expected + ' · ');
  assert(label === expected || detail, 'Wrong first result');
  return expected;
}

export function priorRevision(log) {
  const last = [...log.matchAll(/\bPX_REQUEST\s+([^\r\n]+)/g)].at(-1);
  if(!last)return 0;
  const {revision}=JSON.parse(last[1]);
  assert(Number.isSafeInteger(revision) && revision>=0,'Invalid baseline revision');
  return revision;
}

export function refreshResult(log, route, previous) {
  const events = [...log.matchAll(/\bPX_(REQUEST|RESULT|CANCEL)\s+([^\r\n]+)/g)]
    .map(([,kind,data]) => ({kind, value:JSON.parse(data)}))
    .filter(event=>event.kind!=='RESULT' || event.value.route===route);
  assert.deepEqual(events.map(event => event.kind), ['REQUEST','RESULT'], 'Need one request and one completion');
  const [request, result] = events.map(event => event.value);
  assert(request.revision === previous+1, 'Unexpected request revision');
  assert(result.revision === request.revision, 'Late revision');
  assert(result.route === route, 'Wrong response route');
  assert(typeof result.expected === 'string' && result.expected.trim(), 'Missing response content');
  return {route,revision:result.revision,expected:result.expected};
}

export function linkFrames(raw, pkg, timeline) {
  const ids = new Set(parseFrames(raw,pkg).map(frame => frame.frameId));
  const rows = /^(\d+),(\d+),(\d+),(\d+),"(?:Late|Early|On-time) Present"$/gm;
  return [...timeline.matchAll(rows)].filter(match => ids.has(match[1])).map(([,frameId,displayFrameId,start,dur]) =>
    ({frameId,displayFrameId,endNs:Number(start)+Number(dur)}));
}

function verifiedManifest(read) {
  const manifest = JSON.parse(read('manifest.json'));
  const {serial,package:packageName,revision,buildSha256,seed,rows,width,height} = manifest;
  assert(manifest.scenario === 'timing' && manifest.result === 'pass','Incomplete timing run');
  assert([serial,revision,packageName,buildSha256].every(value=>typeof value==='string'),'Invalid metadata');
  assert([width,height].every(value=>Number.isSafeInteger(value)&&value>0),'Invalid screen size');
  assert(/^[a-f0-9]{40}$/.test(revision) && /^emulator-\d+$/.test(serial),'Unknown checkout or device');
  assert(/^com\.lofuyu\.borderledger\.(probe|probeprofile|languageqa)$/.test(packageName),'Invalid probe package');
  assert(/^[a-f0-9]{64}$/.test(buildSha256) && read('installed-sha256.txt') === buildSha256,'Wrong APK');
  const {date,checksum} = seed;
  assert(typeof date==='string' && /^\d{4}-\d\d-\d\d$/.test(date) && seedLedger(rows,date).id === checksum,'Wrong synthetic ledger');
  const label = ['Timing ledger',rows,date,checksum].join(' ').toLowerCase();
  assert(read('seed.xml').toLowerCase().includes(label),'Missing seed confirmation');
  return {serial,packageName,revision,buildSha256,width,height,seed:{date,checksum,transactions:rows,categories:100}};
}

function verifyPickerBefore({options,read},step,prior) {
  const before=read(step.id+'-before.xml');
  if(step.action==='picker')assert(!before.includes('Search or add a category'),'Picker already open');
  else assertNativeResult({...options,tree:before,route:'picker',query:step.revision===2?'':'R',ime:prior.ime,expected:step.previous});
  return step;
}

function seededResult(route,label,revision) {
  if(route==='spending')return /^CAD \d{1,3}(?:,\d{3})*\.\d\d$/.test(label);
  if(route==='activity')return label==='Open activity: Bakery r'+revision+' · CAD '+((325+revision)/100).toFixed(2);
  return label==='Open recurring: Monthly r'+revision+' · CAD 10.00';
}

function verifyRoute(capture,step,prior) {
  const {options,read}=capture;
  const {id,route} = step;
  if(route === 'picker')return verifyPickerBefore(capture,step,prior);
  const previous = currentResult({...options,route,tree:read(id+'-before.xml')});
  const baseline=priorRevision(read(id+'-baseline.log'));
  const {expected,revision} = refreshResult(read(id+'-markers.log'),route,baseline);
  assert(seededResult(route,previous,baseline),'Invalid initial row');
  assert(seededResult(route,expected,revision) && expected !== previous,'Unexpected ledger row');
  return {expected,previous,revision};
}

function observation(capture,step,sample,prior) {
  const {options,read}=capture;
  const {id,route,query,action} = step;
  const {at,sentAt,observedAt,ime} = sample;
  assert(sample.id===id && [at,sentAt,observedAt].every(Number.isFinite) && at<=sentAt && sentAt<=observedAt,'Invalid observation');
  const {expected,previous,revision} = verifyRoute(capture,step,prior);
  const content = assertNativeResult({...options,tree:read(id+'.xml'),route,query,ime,expected});
  const linked = linkFrames(read(id+'-frames.txt'),options.packageName,read(id+'-timeline.csv'));
  assert(linked.length,'Missing app-window frame timeline for '+id);
  const {frameId,displayFrameId,endNs} = linked.at(-1);
  // The trace identifies app frames in the interval, not which frame first contained the verified result.
  const key = {id,route,revision};
  const events = [
    {...key,kind:'input',at,action,expected,previous,previousRevision:revision-1},
    {...key,kind:'feedback',at:observedAt},
    {...key,kind:'usable',at:observedAt,content,selectable:true,focused:ime===true,frameId},
  ];
  return {events,frame:{id,frameId,displayFrameId,endNs,source:'probe',at:observedAt}};
}

export function replayNative(directory) {
  const root = realpathSync(directory);
  const checkedFile = name => {
    const file=realpathSync(join(root,name));
    const stat=statSync(file);
    assert(dirname(file) === root && stat.isFile() && stat.size>0,'Invalid capture file');
    return file;
  };
  const read = name=>readFileSync(checkedFile(name),'utf8');
  const options = verifiedManifest(read);
  const samples = JSON.parse(read('native-samples.json'));
  assert(Array.isArray(samples) && samples.length===steps.length,'Missing or extra samples');
  const trace = {host:'android-probe',...options,events:[],frames:[],method:'UIAutomator observation upper bounds. Frame IDs identify interval activity only.'};
  for(const [index,step] of steps.entries()){
    assert(statSync(checkedFile(step.id+'.perfetto-trace')).size>64,'Missing raw Perfetto trace');
    const {events,frame}=observation({options,read},step,samples[index],samples[index-1]);
    trace.events.push(...events);
    trace.frames.push(frame);
  }
  return trace;
}
