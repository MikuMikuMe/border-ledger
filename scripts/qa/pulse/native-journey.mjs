import assert from 'node:assert/strict';
import {probeNodes} from './native-baseline.mjs';
import {bounds,target} from './native-controls.mjs';

export const text=node=>node['content-desc']||node.text||'';
export const search=/^Search merchant, account, status/;
export const tabNames=['Pulse','Activity','Review','More'];

export function checkBundle(apk,bundle,id) {
  assert.equal(apk.Path.replaceAll('\\','/'),'D:/Temp/pulse6-native-w05-task7/emulator.apk');
  assert.equal(apk.Hash.toLowerCase(),'bf7cb8bbaadb866f6530400a21606651863419448a96c2b9ca1371e03e0fa655');
  assert(Number.isInteger(id)&&id>=1&&id<=99);
  assert.equal(bundle.Path.replaceAll('\\','/'),'D:/Temp/pulse6-native-w07/index-'+id+'.android.bundle');
  assert(/^[0-9a-f]{64}$/i.test(bundle.Hash));
}

export function assertShell(tree,screen,active) {
  const nodes=probeNodes(tree);
  const tabs=tabNames.map(label=>target(tree,screen,new RegExp('^'+label+'$')));
  assert.deepEqual(tabs.filter(n=>n.selected==='true').map(text),[active],'Wrong active tab');
  const add=['Pulse','Activity'].includes(active);
  assert.equal(nodes.filter(n=>text(n)==='Add transaction').length,Number(add));
  if(add){
    const [,top,,bottom]=bounds(target(tree,screen,/^Add transaction$/));
    assert(top<screen.height/4&&bottom<bounds(tabs[0])[1],'Add must be in the header');
  }
  if(active==='Pulse')assert(nodes.some(n=>text(n)==='Border Ledger'),'Missing entry title');
  return {active,add,tabs:tabs.map(bounds)};
}

export function retained(tree) {
  const nodes=probeNodes(tree).filter(n=>n['visible-to-user']!=='false');
  assert(nodes.some(n=>search.test(text(n))&&n.text==='Juniper'),'Lost Activity query');
  assert(nodes.some(n=>text(n).includes('Juniper Bakery')),'Missing matching result');
  return true;
}
