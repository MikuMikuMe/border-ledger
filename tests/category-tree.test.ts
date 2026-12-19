import {categoryReview} from '../shared/category-organizer';
import {describe, expect, it} from 'vitest';
import {categoryBranchSize, categoryDestination, categoryRows, categorySiblingMove, visibleCategoryRows} from '../src/domain/category-tree';

const rows = () => categoryRows([
  {name: 'Travel', archived: false},
  {name: 'Produce', archived: false, parent: 'Groceries', position: 0},
  {name: 'Food', archived: false, position: 0},
  {name: 'Restaurants', archived: false, parent: 'Food', position: 0},
  {name: 'Groceries', archived: false, parent: 'Food', position: 1},
  {name: 'Old category', archived: true},
  {name: 'Bills', archived: false},
]);

describe('category tree presentation', () => {
  it('keeps sibling order and breadcrumbs and reveals only expanded branches', () => {
    const tree = rows();
    expect(tree.map(row => row.category.name)).toEqual(['Food', 'Restaurants', 'Groceries', 'Produce', 'Bills', 'Travel']);
    expect(tree[3].path).toEqual(['Food', 'Groceries', 'Produce']);
    expect(visibleCategoryRows(tree, new Set(['Food'])).map(row => row.category.name))
      .toEqual(['Food', 'Restaurants', 'Groceries', 'Bills', 'Travel']);
    expect(categoryBranchSize(tree, 'Food')).toBe(3);
  });

  it('resolves before, inside, after, top-level and sibling moves', () => {
    const tree = rows();
    expect(categoryDestination(tree, 'Travel', 'Food', 'inside')).toEqual({parent: 'Food', before: null});
    expect(categoryDestination(tree, 'Travel', 'Restaurants', 'after')).toEqual({parent: 'Food', before: 'Groceries'});
    expect(categoryDestination(tree, 'Travel', 'Restaurants', 'before')).toEqual({parent: 'Food', before: 'Restaurants'});
    expect(categoryDestination(tree, 'Groceries', null, 'inside')).toEqual({parent: null, before: null});
    expect(categorySiblingMove(tree, 'Groceries', 'up')).toEqual({parent: 'Food', before: 'Restaurants'});
    expect(categorySiblingMove(tree, 'Restaurants', 'down')).toEqual({parent: 'Food', before: null});
  });

  it('rejects drops into a branch being moved and no-op placements', () => {
    const tree = rows();
    expect(categoryDestination(tree, 'Food', 'Produce', 'inside')).toBeNull();
    expect(categoryDestination(tree, 'Food', 'Groceries', 'before')).toBeNull();
    expect(categoryDestination(tree, 'Food', 'Food', 'inside')).toBeNull();
    expect(categoryDestination(tree, 'Food', 'Bills', 'before')).toBeNull();
    expect(categoryDestination(tree, 'Travel', null, 'inside')).toBeNull();
    expect(categorySiblingMove(tree, 'Food', 'up')).toBeNull();
  });
});

it('rejects impossible target depth without imposing a product cap on valid nesting',()=>{
 const valid=categoryRows(Array.from({length:52},(_,i)=>({name:String(i),parent:i>0&&i<51?String(i-1):null,archived:false})));
 expect(categoryDestination(valid,'51','50','inside')).toEqual({parent:'50',before:null});
 const impossible=valid.map(row=>row.category.name==='50'?{...row,depth:55,path:[...row.path,'bad','bad','bad']}:row);
 expect(categoryDestination(impossible,'51','50','inside')).toBeNull();
});

it('rejects incomplete or mismatched impact before offering a confirmation',()=>{
 const valid={from:'Books',to:'Travel',version:'review',transactions:0,budget:{},conflicts:[]};
 expect(()=>categoryReview({...valid,budget:{targets:-1}})).toThrow();
 expect(()=>categoryReview({...valid,aliases:'bad'})).toThrow();
 expect(()=>categoryReview({...valid,children:[{}]})).toThrow();
 expect(()=>categoryReview({...valid,operationId:'previous'},'current')).toThrow();
});
