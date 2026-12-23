import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root='/assets/assets/icons';
const prefix=root+'/category';

function glyph(filename,folder) {
  const file=fileURLToPath(new URL('../../../mobile'+folder.slice('/assets'.length)+'/'+filename,import.meta.url));
  assert.equal(realpathSync(file),file,'Unexpected asset link');
  return readFileSync(file);
}

function isCategoryImage(folder,name) {
  if(folder===prefix)return true;
  return folder===root&&name.startsWith('pulse-');
}

export function categoryImages(bundle,read=glyph) {
  const images=new Map();
  if(!bundle.includes(prefix))return images;
  const records=bundle.toString().matchAll(/\.registerAsset\((\{[^{}]*\})\)/g);
  for(const [,record] of records){
    if(!record.includes(root))continue;
    // Metro minifies JSON keys and true to !0. Never evaluate bundle code.
    const asset=JSON.parse(record.replace(/([{,]\s*)(\w+):/g,'$1"$2":').replace('"__packager_asset":!0','"__packager_asset":true'));
    assert.equal(asset.__packager_asset,true);
    const folder=asset.httpServerLocation;
    if(!isCategoryImage(folder,asset.name))continue;
    assert(asset.type==='png'&&/^[a-z][a-z0-9-]{0,48}$/.test(asset.name));
    assert.deepEqual(asset.scales,[1]);
    const name=asset.name+'.png';
    const image=read(name,folder);
    assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(createHash('md5').update(image).digest('hex'),asset.hash,'Stale Metro image');
    images.set(folder+'/'+name,image);
  }
  assert(images.size,'No registered category images found');
  return images;
}
