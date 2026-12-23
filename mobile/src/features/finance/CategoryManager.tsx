import React from 'react';
import {CategoryManager as CategoryTreeManager} from './CategoryTreeManager';
type Category={name:string;archived:boolean};
export type CategoryCleanup={from:string;to:string};
export function CategoryManager({dark,categories,treeVersion,undoMergeId,onChanged,onCleanup}:{dark:boolean;categories:Category[];treeVersion?:string;undoMergeId?:string;onChanged(from?:string,to?:string):void;onCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void}) {
 return <CategoryTreeManager dark={dark} categories={categories} treeVersion={treeVersion} undoMergeId={undoMergeId} onChanged={onChanged} onCleanup={onCleanup}/>;
}
