import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {categoryImages} from '../../scripts/qa/pulse/native-symbol-assets.mjs';

const bytes=Buffer.from('89504e470d0a1a0a','hex');
const hash=createHash('md5').update(bytes).digest('hex');
const prefix='/assets/assets/icons/category';
const row={__packager_asset:true,httpServerLocation:prefix,scales:[1],hash,name:'pump',type:'png'};
const source=asset=>Buffer.from('r.registerAsset('+JSON.stringify(asset)+');');

test('serves only exact bundled category glyph paths and never reads by requested URL',()=>{
  const seen=[];
  const map=categoryImages(source(row),name=>{seen.push(name);return bytes;});
  assert.equal(map.get(prefix+'/pump.png'),bytes);
  for(const path of ['missing.png','../pump.png','..%2fpump.png','pump.png/extra','nested/pump.png']){
    assert.equal(map.get(prefix+'/'+path),undefined);
  }
  assert.deepEqual(seen,['pump.png']);
  assert.equal(categoryImages(source({...row,httpServerLocation:'/assets/elsewhere'})).size,0);
});

test('rejects untrusted names and digest mismatches before serving',()=>{
  for(const name of ['../pump','C:\\pump','..%2Fpump','pump/sub'])assert.throws(()=>categoryImages(source({...row,name}),()=>bytes));
  assert.throws(()=>categoryImages(source({...row,hash:'0'.repeat(32)}),()=>bytes));
});
