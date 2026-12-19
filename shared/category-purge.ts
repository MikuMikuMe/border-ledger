import type {CatalogRow} from './i18n';
import {localeTags,type Locale} from './i18n/locales';

type PurgeTarget={name:string;categoryId:string;treeVersion:string};
export type PurgePreview=PurgeTarget & {
  version:string;transactions:number;plans:number;aliases:number;children:string[];retained:boolean;
};

function validLinks({transactions,plans,aliases,children,retained}:PurgePreview){
  const counts=[transactions,plans,aliases];
  if(!counts.every(n=>Number.isSafeInteger(n)&&n>=0))return false;
  if(retained!==counts.some(n=>n>0))return false;
  return Array.isArray(children)&&children.every(name=>typeof name==='string'&&name.trim());
}

function matchesTarget(review:PurgePreview,expected:PurgeTarget){
  return (['name','categoryId','treeVersion'] as const).every(key=>
    typeof review?.[key]==='string'&&review[key].trim()&&review[key]===expected[key]);
}

export function purgePreview(value:unknown,expected:PurgeTarget):PurgePreview{
  const review=value as PurgePreview;
  if(!matchesTarget(review,expected))throw Error('Wrong category deletion target');
  if(!validLinks(review))throw Error('Invalid category deletion impact');
  if(typeof review.version!=='string'||!/^[a-f0-9]{64}$/.test(review.version))throw Error('Invalid category deletion version');
  return review;
}

export function purgeBody({name,categoryId,treeVersion,version}:PurgePreview){
  return {name,categoryId,treeVersion,version,confirm:true};
}

const labels={
  actions:['Actions for {name}','{name}的操作','{name}的操作','{name} の操作','Actions pour {name}','Acciones para {name}'],
  action:['Delete permanently…','永久删除…','永久刪除…','完全に削除…','Supprimer définitivement…','Eliminar definitivamente…'],
  confirm:['Delete permanently','永久删除','永久刪除','完全に削除','Supprimer définitivement','Eliminar definitivamente'],
  title:['Delete “{name}” permanently?','永久删除“{name}”？','永久刪除「{name}」？','「{name}」を完全に削除しますか？','Supprimer définitivement « {name} » ?','¿Eliminar «{name}» definitivamente?'],
  history:['You can’t restore this category. Your transaction history won’t change.','此类别将无法恢复。交易记录不会改变。','此類別將無法還原。交易記錄不會變更。','このカテゴリは復元できません。取引履歴は変わりません。','Cette catégorie ne pourra plus être restaurée. Votre historique de transactions restera intact.','No podrás restaurar esta categoría. Tu historial de transacciones no cambiará.'],
  retained:['The name stays reserved. Linked records won’t change.','该名称将保留，关联记录不会改变。','此名稱將保留，關聯記錄不會變更。','名前は予約され、関連データは変わりません。','Le nom restera réservé et les données liées resteront intactes.','El nombre quedará reservado y los registros vinculados no cambiarán.'],
  transactions:['Transactions','交易','交易','取引','Transactions','Transacciones'],
  plans:['Budget records','预算记录','預算記錄','予算データ','Éléments de budget','Registros del presupuesto'],
  aliases:['Aliases','别名','別名','別名','Alias','Alias'],
  children:['You can still restore {name} separately at the top level.','仍可将“{name}”单独恢复到顶层。','仍可將「{name}」單獨還原至最上層。','「{name}」は最上位に個別に復元できます。','Vous pourrez toujours restaurer « {name} » séparément au premier niveau.','Podrás restaurar «{name}» por separado en el nivel superior.'],
  loading:['Checking linked records…','正在检查关联记录…','正在檢查關聯記錄…','関連データを確認中…','Vérification des données liées…','Comprobando registros vinculados…'],
  deleting:['Deleting category…','正在删除类别…','正在刪除類別…','カテゴリを削除中…','Suppression de la catégorie…','Eliminando categoría…'],
  deleted:['Category permanently deleted.','类别已永久删除。','類別已永久刪除。','カテゴリを完全に削除しました。','Catégorie supprimée définitivement.','Categoría eliminada definitivamente.'],
  failed:['Couldn’t confirm deletion. Refresh and review the category again.','无法确认是否已删除。请刷新并重新查看类别。','無法確認是否已刪除。請重新整理並再次檢視類別。','削除を確認できませんでした。更新してカテゴリを再確認してください。','Suppression non confirmée. Actualisez la liste et revérifiez la catégorie.','No se pudo confirmar la eliminación. Actualiza la lista y revisa la categoría.'],
  previewFailed:['Couldn’t check linked records. Try again.','无法检查关联记录。请重试。','無法檢查關聯記錄。請再試一次。','関連データを確認できませんでした。もう一度お試しください。','Impossible de vérifier les données liées. Réessayez.','No se pudieron comprobar los registros vinculados. Inténtalo de nuevo.'],
  stale:['Categories changed. Review the updated list before trying again.','类别已更改。请查看更新后的列表再试。','類別已變更。請檢視更新後的清單再試。','カテゴリが変更されました。最新の一覧を確認してからやり直してください。','Les catégories ont changé. Vérifiez la liste mise à jour avant de réessayer.','Las categorías cambiaron. Revisa la lista actualizada antes de volver a intentarlo.'],
} satisfies Record<string,CatalogRow>;

export function purgeCopy(language:Locale){
  const index=localeTags.indexOf(language);
  return (key:keyof typeof labels,name='')=>labels[key][index].replace('{name}',()=>name);
}

export function purgeImpact(language:Locale,review:PurgePreview){
  const copy=purgeCopy(language);
  const lines=[copy('history')];
  if(review.retained){
    lines.push(copy('retained'));
    const links=(['transactions','plans','aliases'] as const).filter(key=>review[key]>0);
    if(links.length)lines.push(links.map(key=>copy(key)+' '+review[key]).join(' · '));
  }
  if(review.children.length)lines.push(copy('children',review.children.join(' · ')));
  return lines.join('\n');
}
