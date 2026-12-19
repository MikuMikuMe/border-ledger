import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {adaptSource,hash} from './bundle.mjs';

const [wave,id]=process.argv.slice(2);
assert(['w04','w10','w11'].includes(wave));
assert(/^prod-[a-z0-9-]+$/.test(id));
const input=resolve('..',wave);
const output='D:/Temp/pulse6-w11-timing/'+id;
const lock=root=>hash(readFileSync(join(root,'mobile/package-lock.json')));
assert.equal(lock(input),lock('.'),'Mobile dependencies differ');
mkdirSync(output);
const hashes={};
const exclude=new Set(['.gradle','build','node_modules','dist','coverage','.git']);
function copy(subpath){
  cpSync(join(input,subpath),join(output,subpath),{recursive:true,errorOnExist:true,force:false,
    filter:source=>{
      if(exclude.has(basename(source)))return false;
      assert.equal(realpathSync(source),source);
      if(!/\.[a-z0-9]+$/i.test(source))return true;
      if(!/\.(?:tsx?|jsx?|cjs|mjs|json|png|css|ttf|otf|svg|woff2)$/i.test(source))return false;
      hashes[source.slice(input.length+1)]=hash(readFileSync(source));
      return true;
    }});
}
for(const dir of ['src/domain','contracts','shared','mobile/src','mobile/qa','mobile/assets'])copy(dir);
for(const file of ['package.json','package-lock.json','index.js','global.css','babel.config.js','metro.config.js','react-native.config.js','tsconfig.json'])copy('mobile/'+file);
for(const file of ['services.js','JourneyHost.jsx']){
  const target=join(output,'mobile/qa',file);
  const code=adaptSource(file,readFileSync(target,'utf8').replaceAll('\r\n','\n'));
  writeFileSync(target,code);
  hashes['adapted/'+file]=hash(code);
}
symlinkSync(resolve('mobile/node_modules'),join(output,'mobile/node_modules'),'junction');
console.log(JSON.stringify({input,output,hashes},null,2));
