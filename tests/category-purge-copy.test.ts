import {expect,it} from 'vitest';
import {localeTags} from '../shared/i18n/locales';
import {purgeBody,purgeCopy,purgeImpact,purgePreview} from '../shared/category-purge';

const target={name:'Rent',categoryId:'rent-id',treeVersion:'tree'};
const linked={...target,version:'a'.repeat(64),transactions:2,plans:1,aliases:3,children:['Bills','Heating'],retained:true};

it('binds confirmation only to the reviewed category and revision',()=>{
 expect(purgeBody(purgePreview(linked,target))).toEqual({...target,version:'a'.repeat(64),confirm:true});
});

it.each([{name:'Rent 2'},{categoryId:'other'},{treeVersion:'older'},{version:'x'.repeat(64)},
 {transactions:-1},{plans:NaN},{aliases:1.2},{children:[null]},{retained:false},{retained:'true'}])(
 'rejects unrelated or incomplete impact %o',wrong=>{
  expect(()=>purgePreview({...linked,...wrong},target)).toThrow();
 });

it.each(localeTags)('names children, preserves literal category names and explains linked records in %s',language=>{
 const copy=purgeCopy(language);
 expect(copy('title','Rent $&')).toContain('Rent $&');
 const impact=purgeImpact(language,linked);
 for(const detail of ['2','1','3','Bills','Heating'])expect(impact).toContain(detail);
 if(language!=='en')expect(impact).not.toContain('transaction history');
 const unused=purgeImpact(language,{...linked,transactions:0,plans:0,aliases:0,children:[],retained:false});
 expect(unused).not.toMatch(/Bills|Heating|[0-9]/);
 expect(unused).not.toEqual(impact);
});
