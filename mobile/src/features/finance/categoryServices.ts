import {createContext} from 'react';
import type NativeLedger from '../../native/specs/NativeLedger';
import type {Category,CategorySnapshot} from '../../../../src/domain/category-tree';
export type {Category,CategorySnapshot} from '../../../../src/domain/category-tree';
export type CategoryServices=Pick<typeof NativeLedger,'readCategories'|'createCategory'|'categoryAction'|'readReport'|'readTransactions'>;
const unavailable=async():Promise<never>=>{throw new Error('Category service unavailable');};
export const CategoryServicesContext=createContext<CategoryServices>({readCategories:unavailable,createCategory:unavailable,categoryAction:unavailable,readReport:unavailable,readTransactions:unavailable});

function asRecord(value:unknown):Record<string,unknown> {
 if(typeof value!=='object'||value===null)throw new Error('Invalid category');
 return value as Record<string,unknown>;
}
function hasCategoryIdentity(input:Record<string,unknown>) {
 return typeof input.name==='string'&&Boolean(input.name.trim())&&typeof input.archived==='boolean';
}
function categoryParent(input:Record<string,unknown>):Category['parent']|undefined {
 if(input.parent===null)return null;
 if(typeof input.parent==='string')return input.parent;
 return undefined;
}
function categoryPosition(input:Record<string,unknown>):Category['position']|undefined {
 if(input.position===null)return null;
 if(typeof input.position==='number')return input.position;
 return undefined;
}
function readIcon(value:unknown):Category['icon'] {
 if(!value||typeof value!=='object')return;
 const {choice,assetId,revision,fallbackKey}=value as Partial<NonNullable<Category['icon']>>;
 if(!choice||!['suggested','manual','custom'].includes(choice))return;
 if(typeof revision!=='number'||typeof fallbackKey!=='string')return;
 return {choice,assetId:typeof assetId==='string'?assetId:null,revision,fallbackKey};
}
function optionalCategory(value:unknown):Category {
 const input=asRecord(value);
 if(!hasCategoryIdentity(input))throw new Error('Invalid category');
 const category:Category={name:input.name as string,archived:input.archived as boolean};
 if(typeof input.categoryId==='string')category.categoryId=input.categoryId;
 const icon=readIcon(input.icon);
 if(icon)category.icon=icon;
 const parent=categoryParent(input),position=categoryPosition(input);
 if(parent!==undefined)category.parent=parent;
 if(position!==undefined)category.position=position;
 if(typeof input.restorable==='boolean')category.restorable=input.restorable;
 return category;
}

export function parseCategorySnapshot(value:string):CategorySnapshot {
 const data=JSON.parse(value) as Record<string,unknown>;
 if(!Array.isArray(data.categories))throw new Error('Invalid category response');
 return {categories:data.categories.map(optionalCategory),...(typeof data.treeVersion==='string'?{treeVersion:data.treeVersion}:{}),
  ...(typeof data.undoMergeId==='string'?{undoMergeId:data.undoMergeId}:{})};
}
