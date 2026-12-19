import assert from 'node:assert/strict';
import test from 'node:test';
import {symbolService} from './pulse-symbols.mjs';

test('the category port creates once and commits only current identity, key and revision',async()=>{
  const service=symbolService('');
  await service.createCategory('Skin Care');
  await assert.rejects(service.createCategory('Skin Care'));
  const write=(categoryId,revision,key)=>service.categoryAction('icon',JSON.stringify({categoryId,revision,key}));
  for(const args of [['other',0,'heart'],['skin',1,'heart'],['skin',0,'bad']])await assert.rejects(write(...args));
  await assert.rejects(write('skin',0,null));
  await write('skin',0,'heart');
  await assert.rejects(write('skin',1,'heart'));
  await assert.rejects(write('skin',0,null));
  const current=async()=>JSON.parse(await service.readCategories()).categories[0];
  assert.deepEqual((await current()).icon,{choice:'manual',assetId:null,fallbackKey:'heart',revision:1});
  await write('skin',1,null);
  assert.deepEqual((await current()).icon,{choice:'suggested',assetId:null,fallbackKey:'automatic',revision:2});
  await assert.rejects(write('skin',2,null));
});

test('offline custom metadata keeps a fallback, CJK labels carry no manual override',async()=>{
  const read=async name=>JSON.parse(await symbolService(name).readCategories()).categories[0];
  assert.equal((await read('Offline')).icon.fallbackKey,'phone');
  assert.equal((await read('护肤')).icon,undefined);
});
