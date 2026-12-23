import {execFileSync} from 'node:child_process';
import {describe,expect,it} from 'vitest';
import {handleCategoryApi} from '../worker/category-http';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {OWNER_LEDGER} from './helpers/tenants';

function fixture(){
  const {db,close}=createSqliteD1Fixture();
  const root='/api/categories';
  async function call(path='',body?:unknown,status=200){
    const response=await handleCategoryApi(new Request('https://example.test'+root+path,{
      method:body?'POST':'GET',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}
    }),db,OWNER_LEDGER,root);
    expect(response?.status).toBe(status);
    return response!.json() as Promise<any>;
  }
  return {call,close};
}

describe('Category symbols happy',()=>{
  it('keeps the pilot order and each preset reachable once',async()=>{
    const {iconSections,iconGroups}=await import('../shared/icon-chooser');
    const {symbols}=await import('../shared/category-symbols');
    const {suggested,everyday}=iconSections('Skin Care','');
    expect(suggested.map(s=>s.key)).toEqual(['pump','drop','sun','leaf','heart']);
    expect(everyday?.[1].map(s=>s.key)).toEqual(['basket','cup','bag','house','book','tram','cross','gift','camera','music']);
    for(const name of ['Rent','Skin Care','Meals','Books','Unknown']){
      const keys=iconGroups(name,'').flatMap(([,items])=>items.map(s=>s.key));
      expect(keys.sort()).toEqual(symbols.map(s=>s.key).sort());
    }
  });
  it('suggests a house for housing rent and distinguishes other rentals',async()=>{
    const {resolveIcon,suggestions,searchIcons}=await import('../shared/category-symbols');
    for(const name of ['Rent','Apartment-rent','房租','租金','家賃','Loyer','Alquiler','Vivienda']){
      expect(resolveIcon({name}).key,name).toBe('house');
      expect(suggestions(name)[0].key,name).toBe('house');
      expect(searchIcons(name)[0].key,name).toBe('house');
    }
    expect(resolveIcon({name:'Car rental'}).key).toBe('car');
    expect(resolveIcon({name:'Equipment rental'}).key).toBe('initial');
    expect(resolveIcon({name:'Key'}).key).toBe('key');
  });
  it('refreshes a cached automatic key for Rent while keeping explicit choices',async()=>{
    const {resolveIcon}=await import('../shared/category-symbols');
    const icon={choice:'suggested' as const,fallbackKey:'key',revision:1,assetId:null};
    const rent={name:'Rent',categoryId:'rent',icon};
    expect(resolveIcon(rent).key).toBe('house');
    expect(resolveIcon({name:'Juno'},rent).key).toBe('house');
    expect(resolveIcon({...rent,icon:{...icon,choice:'custom'}}).key).toBe('key');
    expect(resolveIcon({...rent,icon:{...icon,fallbackKey:'heart'}}).key).toBe('heart');
    expect(resolveIcon({...rent,name:'Locker'}).key).toBe('key');
  });
  it('saves an explicit key for Rent and restores the house on reset',async()=>{
    const {resolveIcon}=await import('../shared/category-symbols');
    const {call,close}=fixture();
    try{
      await call('',{name:'Rent'},201);
      const {categoryId}=(await call()).categories[0];
      await call('/icon',{categoryId,key:'key',revision:0});
      const saved=await call('/resolve?categoryId='+categoryId);
      expect(saved.icon).toMatchObject({choice:'manual',fallbackKey:'key',revision:1});
      expect(resolveIcon(saved).key).toBe('key');
      await call('/icon',{categoryId,key:null,revision:1});
      expect(resolveIcon((await call()).categories[0]).key).toBe('house');
    }finally{close();}
  });
  it('distinguishes prepared meals and train and tram labels',async()=>{
    const {resolveIcon,searchIcons}=await import('../shared/category-symbols');
    for(const name of ['Meals','Breakfast','Lunch','Dinner']){
      expect(resolveIcon({name,parent:'Food'}).key,name).toBe('fork');
    }
    for(const name of ['電車','路面電車','有轨电车','有軌電車']){
      const key=name==='電車'?'train':'tram';
      expect(resolveIcon({name}).key,name).toBe(key);
      expect(searchIcons(name)[0].key,name).toBe(key);
    }
  });
  it('retains a manual icon through rename and sync',async()=>{
    const {call,close}=fixture();
    try{
      await call('',{name:'Skin Care'},201);
      const {categoryId}=(await call()).categories[0];
      await call('/icon',{categoryId,key:null,revision:0});
      await call('/icon',{categoryId,key:'pump',revision:0});
      expect((await call()).categories[0].icon).toBeUndefined();
      await call('/icon',{categoryId,key:'compact',revision:0});
      await call('/icon',{categoryId,key:'compact',revision:1});
      const {version}=await call('/preview',{from:'Skin Care',to:'Beauty'});
      await call('/cleanup',{from:'Skin Care',to:'Beauty',version});
      expect(await call('/resolve?categoryId='+categoryId)).toMatchObject({name:'Beauty',icon:{choice:'manual',fallbackKey:'compact',revision:1}});
      await call('/icon',{categoryId,key:null,revision:1});
      const automatic=(await call()).categories[0];
      expect(automatic.icon).toMatchObject({choice:'suggested',revision:2,fallbackKey:'automatic'});
      await call('/icon',{categoryId,key:null,revision:2});
      const next=await call('/preview',{from:'Beauty',to:'Coffee'});
      await call('/cleanup',{from:'Beauty',to:'Coffee',version:next.version});
      const renamed=(await call()).categories[0];
      const {resolveIcon}=await import('../shared/category-symbols');
      expect(renamed.icon.revision).toBe(2);
      expect(resolveIcon(renamed).key).toBe('cup');
    }finally{close();}
  });
  it('matches all families and translated punctuation',async()=>{
    const {symbols,resolveIcon,searchIcons}=await import('../shared/category-symbols');
    expect(new Set(symbols.map(s=>s.family)).size).toBe(8);
    expect(new Set(symbols.map(s=>s.key)).size).toEqual(symbols.length);
    for(const name of ['Skin Care','SKIN-care','护肤','護膚','スキンケア','soins de la peau','cuidado de la piel']){
      expect(resolveIcon({name}).key).toBe('pump');
    }
    const {iconGroups}=await import('../shared/icon-chooser');
    const {iconCopy}=await import('../shared/icon-copy');
    expect(iconCopy('zh-Hans')('Pump bottle')).toBe('按压瓶');
    expect(iconCopy('fr')('Use suggested icon')).toBe('Utiliser l’icône suggérée');
    const {localeTags}=await import('../shared/i18n/locales');
    for(const locale of localeTags){
      for(const item of symbols){
        for(const label of [item.label,item.family]){
          const query=iconCopy(locale)(label);
          expect(searchIcons(query),query).toContain(item);
        }
      }
    }
    const options=iconGroups('Skin Care','').flatMap(([,items])=>items.map(item=>item.key));
    expect(options.length).toBe(symbols.length);
    expect(new Set(options).size).toBe(symbols.length);
    expect(searchIcons('護膚')[0].key).toBe('pump');
    expect(resolveIcon({name:'Juno',parent:'Coffee'}).key).toBe('cup');
  });
});

describe('Category symbols failure',()=>{
  it('blocks malicious keys and stale writes',async()=>{
    const {call,close}=fixture();
    try{
      await call('',{name:'Skin Care'},201);
      const {categoryId}=(await call()).categories[0];
      await call('/icon',{categoryId,key:'__proto__',revision:0},400);
      await call('/icon',{categoryId,key:'heart',revision:-1},400);
      await call('/icon',{categoryId,key:'heart',revision:0.5},400);
      await call('/icon',{categoryId,key:'heart',revision:Number.MAX_SAFE_INTEGER},400);
      await call('/icon',{categoryId:null,key:'heart',revision:0},400);
      await call('/icon',{categoryId,key:'heart',revision:0});
      await call('/icon',{categoryId,key:'pump',revision:0},409);
      await call('/icon',{categoryId:'alien',key:'pump',revision:0},409);
      expect((await call()).categories[0].icon.fallbackKey).toBe('heart');
    }finally{close();}
  });
  it('keeps unknown and ambiguous labels distinct offline',async()=>{
    const {resolveIcon,suggestions}=await import('../shared/category-symbols');
    expect(suggestions('Apple').map(s=>s.key)).toEqual(['basket','laptop','phone']);
    expect(resolveIcon({name:'Apple'}).initial).toBe('A');
    expect(resolveIcon({name:'Juno'}).initial).toBe('J');
    expect(resolveIcon({name:'Skin Care',categoryId:'skin',icon:{choice:'custom',fallbackKey:'heart',assetId:'absent',revision:2}}).key).toBe('heart');
    expect(resolveIcon({name:'Apple',parent:'Software'}).key).toBe('laptop');
  });
});

it('distinguishes a manual override from the same automatic glyph',async()=>{
  const {iconSelection}=await import('../shared/icon-chooser');
  const automatic={name:'Skin Care',categoryId:'skin'};
  const manual={...automatic,icon:{choice:'manual' as const,assetId:null,revision:2,fallbackKey:'pump'}};
  expect(iconSelection(automatic,undefined,'pump')).toMatchObject({changed:false,canReset:false});
  expect(iconSelection(automatic,undefined,'heart')).toMatchObject({changed:true,canReset:true});
  expect(iconSelection(automatic,undefined,null)).toMatchObject({changed:false,canReset:false});
  expect(iconSelection(manual,undefined,'pump')).toMatchObject({changed:false,canReset:true});
  expect(iconSelection(manual,undefined,null)).toMatchObject({changed:true,canReset:false});
});

it('regenerates exactly the shipped native alpha masks and Metro index',()=>{
  const report=execFileSync(process.execPath,['scripts/qa/pulse/category-icon-assets.mjs','--check'],{encoding:'utf8'});
  expect(JSON.parse(report)).toEqual({icons:49,side:88,write:false});
});
