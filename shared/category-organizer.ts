import {localeTags, type Locale} from './i18n/locales';
import type {CatalogRow} from './i18n';
import type {IconCategory} from './category-symbols';

const labels={
  daily:['Daily totals by currency','按币种查看每日合计','按幣別查看每日合計','通貨別の日次合計','Totaux quotidiens par devise','Totales diarios por moneda'],
  grip:['Hold a handle to drag. Tap to move.','长按手柄拖动，轻触选择位置。','長按把手拖曳，輕觸選擇位置。','ハンドルを長押しでドラッグ、タップで移動。','Maintenez la poignée pour glisser. Touchez pour déplacer.','Mantén pulsada el asa para arrastrar. Toca para mover.'],
  add:['+ New','+ 新建','+ 新增','+ 新規','+ Créer','+ Nueva'],
  move:['Move','移动','移動','移動','Déplacer','Mover'],
  undo:['Undo merge','撤销合并','復原合併','統合を元に戻す','Annuler la fusion','Deshacer fusión'],
  aliases:['Aliases','别名','別名','別名','Alias','Alias'],
  children:['Subcategories','子类别','子類別','サブカテゴリ','Sous-catégories','Subcategorías'],
  archived:['Removed','已移除','已移除','削除済み','Supprimée','Eliminada'],
  before:['Before','之前','之前','前','Avant','Antes'],
  after:['After','之后','之後','後','Après','Después'],
  inside:['Inside','之内','之內','内','Dans','Dentro'],
} satisfies Record<string,CatalogRow>;

export function organizerCopy(language:Locale){
  const index=localeTags.indexOf(language);
  return (key:keyof typeof labels)=>labels[key][index];
}

export type CategoryReview={
  from:string;to:string;transactions:number;budget:Record<string,number>;conflicts:string[];version:string;
  survivor?:IconCategory;source?:IconCategory;aliases?:string[];children?:{name:string}[];operationId?:string;
};

function validText(value:unknown){
  return typeof value==='string'&&value.length>0;
}

function validCount(value:unknown){
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
}

function validBudget(value:unknown){
  if(!value||typeof value!=='object')return false;
  if(Array.isArray(value))return false;
  return Object.values(value).every(validCount);
}

function validImpact(row:Partial<CategoryReview>){
  return validCount(row.transactions)&&validBudget(row.budget);
}

function validLists({aliases=[],children=[]}:Partial<CategoryReview>){
  if(!Array.isArray(aliases)||!aliases.every(validText))return false;
  return Array.isArray(children)&&children.every(item=>validText(item?.name));
}

function validReview(row:Partial<CategoryReview>){
  return row&&[row.from,row.to,row.version].every(validText)&&validImpact(row)&&validLists(row);
}

// A reversal is only valid for the reviewed operation and its new impact fingerprint.
export function categoryReview(value:unknown,operationId?:string):CategoryReview{
  const row=value as Partial<CategoryReview>;
  if(!validReview(row))throw Error('Invalid preview');
  if(operationId!==row.operationId)throw Error('Invalid reversal');
  const conflicts=operationId?[]:row.conflicts;
  if(!Array.isArray(conflicts))throw Error('Invalid conflicts');
  return {...row,conflicts,operationId} as CategoryReview;
}

export function reviewedChange({from,to,version,operationId}:CategoryReview){
  return operationId?{action:'reverse',body:{operationId,version}}:{action:'cleanup',body:{from,to,version}};
}
