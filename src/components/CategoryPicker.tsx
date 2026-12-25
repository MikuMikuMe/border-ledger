import { systemMessage } from '../../shared/i18n';
import { draftCopy } from '../../shared/manual-draft';
import { useWebLanguage } from '../i18n/web-language';
import {useId,useState,type KeyboardEvent} from 'react';
import type {LedgerApi} from '../domain/api';
import type {CategoryRow} from '../domain/category-tree';
import {CategoryIcon,CategoryTile} from './CategoryIcon';
import {CategoryManager} from './CategoryManager';
import {boundedRows} from '../domain/category-bounds';
import {useCategoryPicker} from './useCategoryPicker';
type CategoryPickerProps={merchant?:string;amountLabel?:string;api:LedgerApi;value:string;onChange(value:string):void;disabled:boolean;onCleanup?():void};
function pathLabel(row:CategoryRow) { return row.path.join(' / '); }
function PickerStatus({loaded,empty,error,onRetry}:{loaded:boolean;empty:boolean;error:string;onRetry():void}) {
  const { t } = useWebLanguage();
  if(!loaded&&!error)return <p role="status">{t("Loading categories…")}</p>;
  if(empty&&!error)return <p>{t("No categories yet. Create one to get started.")}</p>;
  if(!error)return null;
  return <div role="alert"><p>{systemMessage(t,error)}</p><button type="button" className="quiet-button" onClick={onRetry}>{t("Retry")}</button></div>;
}

type Picker=ReturnType<typeof useCategoryPicker>;

function PickerOptions({picker,value}:{picker:Picker;value:string}){
  const {t}=useWebLanguage();
  const {matches,selectedRow,selectedArchived}=picker;
  const label=selectedRow?pathLabel(selectedRow):value;
  const selectedLabel=selectedArchived?t('{name} (removed)',{name:label}):label;
  // Bound the native <select> too: 500 options are the measured open cost.
  // The selected row is always kept so its value never disappears.
  const visible=boundedRows(matches,row=>row.category.name===value);
  const currentIsFiltered=Boolean(value)&&!visible.some(row=>row.category.name===value);
  return <>
    <option value="">{t("Select a category")}</option>
    {currentIsFiltered?<option value={value}>{selectedLabel}</option>:null}
    {visible.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}
    {matches.length>visible.length?<option value="" disabled>{t('Showing {shown} of {total}',{shown:visible.length,total:matches.length})}</option>:null}
  </>;
}

function CategoryCountNote({shown,total}:{shown:number;total:number}){
  const {t}=useWebLanguage();
  if(total<=shown)return null;
  return <p role="status">{t('Showing {shown} of {total}',{shown,total})}</p>;
}

function PickerSearch({picker,value,onChange,unavailable}:Pick<CategoryPickerProps,'value'|'onChange'>&{picker:Picker;unavailable:boolean}){
  const {t,language}=useWebLanguage();
  const searchId=useId(),listId=useId();
  const {search,setSearch,matches,createName,exists,create}=picker;
  const visible=boundedRows(matches,row=>row.category.name===value);
  function selectMatch(event:KeyboardEvent<HTMLInputElement>){
    if(event.key!=='Enter'||event.nativeEvent.isComposing)return;
    if(!createName)return;
    event.preventDefault();
    if(matches.length)onChange(matches[0].category.name);
  }

  return <div className="category-picker-search">
    <label htmlFor={searchId}>{t("Search categories or add a new name")}<input id={searchId} role="combobox" aria-label={t("Search categories")} aria-autocomplete="list" aria-controls={listId} aria-expanded={Boolean(createName)} maxLength={80} value={search} disabled={unavailable} onChange={event=>setSearch(event.target.value)}
      onKeyDown={selectMatch} /></label>
    {createName?<>
     <div id={listId} role="listbox" aria-label={t("Category")} className="category-picker-results-list">
      {visible.map(row=><button key={row.category.name} type="button" role="option" aria-selected={row.category.name===value} disabled={unavailable} onMouseDown={event=>event.preventDefault()} onClick={()=>onChange(row.category.name)}><CategoryTile category={row.category}/>{pathLabel(row)}</button>)}
      {!exists?<button type="button" role="option" aria-selected="false" className="outline-button" disabled={unavailable} onClick={()=>{void create();}}><CategoryTile category={{name:createName}}/>{draftCopy(language,'create')} “{createName}”</button>:null}
     </div>
     <CategoryCountNote shown={visible.length} total={matches.length}/>
    </>:null}
    {createName&&exists?<p>{t("Select the existing category above.")}</p>:null}
  </div>;
}

export function CategoryPicker({api,value,onChange,disabled,onCleanup,merchant,amountLabel}:CategoryPickerProps) {
  const {t}=useWebLanguage();
  const selectId=useId();
  const [managerOpened,setManagerOpened]=useState(false);
  const picker=useCategoryPicker(api,value,onChange,onCleanup);
  const {snapshot,error,load,busy,selectedRow,managerChanged}=picker;
  const unavailable=disabled||busy||!snapshot;

  return <div className="category-picker">
   <label htmlFor={selectId}>{t("Category")}</label>
   <select id={selectId} aria-label={t("Category")} required value={value} disabled={unavailable} onChange={event=>onChange(event.target.value)}>
    <PickerOptions picker={picker} value={value}/>
   </select>
   {selectedRow&&<CategoryIcon key={selectedRow.category.categoryId} category={selectedRow.category} merchant={merchant}
     amountLabel={amountLabel} disabled={unavailable} parent={snapshot?.categories.find(c=>c.name===selectedRow.category.parent)}
     save={async body=>{await api('/api/categories/icon',{method:'POST',body:JSON.stringify(body)});await load(false);}}/>}
   <PickerSearch {...{picker,value,onChange,unavailable}}/>
   <PickerStatus loaded={Boolean(snapshot)} empty={snapshot?.categories.length===0} error={error} onRetry={()=>{void load();}}/>
   {snapshot?<details className="category-picker-manage">
    <summary onClick={()=>setManagerOpened(true)}>{t("Manage categories")}</summary>
    {managerOpened&&<CategoryManager api={api} categories={snapshot.categories} treeVersion={snapshot.treeVersion} undoMergeId={snapshot.undoMergeId} onChanged={managerChanged}/>}
   </details>:null}
  </div>;
}
