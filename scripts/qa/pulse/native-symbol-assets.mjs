import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const prefix='/assets/assets/icons/category';

function glyph(filename) {
  const file=fileURLToPath(new URL('../../../mobile/assets/icons/category/'+filename,import.meta.url));
  assert.equal(realpathSync(file),file,'Unexpected asset link');
  return readFileSync(file);
}

export function categoryImages(bundle,read=glyph) {
  const images=new Map();
  if(!bundle.includes(prefix))return images;
  const records=bundle.toString().matchAll(/\.registerAsset\((\{\s*"__packager_asset":\s*true,[^{}]*\})\)/g);
  for(const record of records){
    const asset=JSON.parse(record[1]);
    if(asset.httpServerLocation!==prefix)continue;
    assert(asset.type==='png'&&/^[a-z][a-z0-9-]{0,48}$/.test(asset.name));
    assert.deepEqual(asset.scales,[1]);
    const name=asset.name+'.png';
    const image=read(name);
    assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(createHash('md5').update(image).digest('hex'),asset.hash,'Stale Metro image');
    images.set(prefix+'/'+name,image);
  }
  return images;
}
