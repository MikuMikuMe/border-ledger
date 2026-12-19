import {describe,expect,it} from 'vitest';
import {createSqliteD1Fixture} from './helpers/sqlite-d1';
import {listMerchantAliases,merchantKey,resolveMerchantName,saveMerchantAlias,suggestMerchantAliases} from '../worker/merchant-aliases';

const owner={userId:'owner',ledgerId:'personal'};

describe('merchant aliases',()=>{
  it('normalizes spacing and case for the original merchant',()=>{
    const aliases=new Map([[merchantKey('Metro Inc'),'Metro']]);
    expect(resolveMerchantName('  METRO   inc ',aliases)).toBe('Metro');
  });

  it('suggests only high-confidence legal-suffix matches',()=>{
    expect(suggestMerchantAliases([
      {merchant:'Metro',count:4},
      {merchant:'Metro Inc',count:2},
      {merchant:'Metro Canada',count:1},
      {merchant:'Coffee Co',count:2},
      {merchant:'Coffee',count:1},
    ])).toEqual([
      {alias:'Coffee Co',canonical:'Coffee',confidence:'high',reason:'legal_suffix'},
      {alias:'Metro Inc',canonical:'Metro',confidence:'high',reason:'legal_suffix'},
    ]);
  });

  it('rejects cycles and retains the ledger-scoped source',async()=>{
    const f=createSqliteD1Fixture();try {
      await saveMerchantAlias(f.db,owner,{alias:'Metro Inc',canonical:'Metro',source:'ai'});
      await expect(saveMerchantAlias(f.db,owner,{alias:' METRO   INC ',canonical:'Other'})).rejects.toThrow('grouping changed');
      expect(await listMerchantAliases(f.db,owner)).toEqual([{alias:'Metro Inc',canonical:'Metro',source:'ai'}]);
      await expect(saveMerchantAlias(f.db,owner,{alias:'Metro',canonical:'Metro Inc'})).rejects.toThrow('grouping changed');
    }finally {f.close();}
  });
});

it('atomically rejects concurrent opposite groupings without breaking future analyses',async()=>{
  const f=createSqliteD1Fixture();
  try {
    const results=await Promise.allSettled([
      saveMerchantAlias(f.db,owner,{alias:'Metro',canonical:'Grocery'}),
      saveMerchantAlias(f.db,owner,{alias:'Grocery',canonical:'METRO'}),
    ]);
    expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
    expect(await listMerchantAliases(f.db,owner)).toHaveLength(1);
  } finally {f.close();}
});
