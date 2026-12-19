import { systemMessage } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import {useId} from 'react';
import type {LedgerApi} from '../domain/api';
import type {CategoryRow} from '../domain/category-tree';
import {CategoryIcon,CategoryTile} from './CategoryIcon';
import {CategoryManager} from './CategoryManager';
import {useCategoryPicker} from './useCategoryPicker';
type CategoryPickerProps={merchant?:string;amountLabel?:string;api:LedgerApi;value:string;onChange(value:string):void;disabled:boolean;onCleanup?():void};
function pathLabel(row:CategoryRow) { return row.path.join(' / '); }
function PickerOptions({value,label,matches}:{value:string;label:string;matches:CategoryRow[]}) {
  const { t } = useWebLanguage();
 const currentIsFiltered=Boolean(value)&&!matches.some(row=>row.category.name===value);
 return <>
  <option value="">{t("Select a category")}</option>
  {currentIsFiltered?<option value={value}>{label}</option>:null}
  {matches.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}
 </>;
}
function PickerSearch({searchId,search,setSearch,createName,exists,disabled,onCreate}:{searchId:string;search:string;setSearch(value:string):void;createName:string;exists:boolean;disabled:boolean;onCreate():void}) {
  const { t } = useWebLanguage();
 return <details className="category-picker-extra">
  <summary>{t("Search or create a category")}</summary>
  <label htmlFor={searchId}>{t("Search categories or add a new name")}<input id={searchId} aria-label={t("Search categories")} maxLength={80} value={search} disabled={disabled} onChange={event=>setSearch(event.target.value)} /></label>
  {createName&&!exists?<button type="button" className="outline-button" disabled={disabled} onClick={onCreate}><CategoryTile category={{name:createName}}/>{t("Create category")}</button>:null}
  {createName&&exists?<p>{t("Select the existing category above.")}</p>:null}
 </details>;
}
function PickerStatus({loaded,empty,error,onRetry}:{loaded:boolean;empty:boolean;error:string;onRetry():void}) {
  const { t } = useWebLanguage();
 if(!loaded&&!error)return <p role="status">{t("Loading categories…")}</p>;
 if(empty&&!error)return <p>{t("No categories yet. Create one to get started.")}</p>;
 if(!error)return null;
 return <div role="alert"><p>{systemMessage(t,error)}</p><button type="button" className="quiet-button" onClick={onRetry}>{t("Retry")}</button></div>;
}

export function CategoryPicker({api,value,onChange,disabled,onCleanup,merchant,amountLabel}:CategoryPickerProps) {
  const { t } = useWebLanguage();
 const selectId=useId(),searchId=useId();
 const {snapshot,error,load,search,setSearch,busy,matches,selectedRow,selectedArchived,createName,exists,create,managerChanged}=useCategoryPicker(api,value,onChange,onCleanup);
 const label=selectedRow?pathLabel(selectedRow):value;
 const selectedLabel=selectedArchived?t('{name} (removed)',{name:label}):label;
 const unavailable=disabled||busy||!snapshot;

 return <div className="category-picker">
  <label htmlFor={selectId}>{t("Category")}</label>
  <select id={selectId} aria-label={t("Category")} required value={value} disabled={unavailable} onChange={event=>onChange(event.target.value)}>
   <PickerOptions value={value} label={selectedLabel} matches={matches}/>
  </select>
  {selectedRow&&<CategoryIcon key={selectedRow.category.categoryId} category={selectedRow.category} merchant={merchant}
    amountLabel={amountLabel} disabled={unavailable} parent={snapshot?.categories.find(c=>c.name===selectedRow.category.parent)}
    save={async body=>{await api('/api/categories/icon',{method:'POST',body:JSON.stringify(body)});await load(false);}}/>}
  <PickerSearch searchId={searchId} search={search} setSearch={setSearch} createName={createName} exists={exists} disabled={unavailable} onCreate={()=>{void create();}}/>
  <PickerStatus loaded={Boolean(snapshot)} empty={snapshot?.categories.length===0} error={error} onRetry={()=>{void load();}}/>
  {snapshot?<details className="category-picker-manage"><summary>{t("Manage categories")}</summary><CategoryManager api={api} categories={snapshot.categories} treeVersion={snapshot.treeVersion} onChanged={managerChanged}/></details>:null}
 </div>;
}
