import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {ScrollView,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {categoryRows,type CategoryRow} from '../../../../src/domain/category-tree';
import {CategoryManager,type CategoryCleanup} from './CategoryTreeManager';
import {CategoryServicesContext,parseCategorySnapshot,type Category,type CategoryServices} from './categoryServices';
import {Action,Copy} from './FinanceViews';
export type {CategoryCleanup} from './CategoryTreeManager';

function CategoryChoices({dark,search,setSearch,disabled,busy,matches,value,onChange,setOpen,name,exists,create,categories,error}:{dark:boolean;search:string;setSearch(value:string):void;disabled:boolean;busy:boolean;matches:CategoryRow[];value:string;onChange(value:string):void;setOpen(value:boolean):void;name:string;exists:boolean;create():Promise<void>;categories:Category[];error:string}){
  const {t:translateUi}=useMobileLanguage();

 return <View style={{gap:8}}><TextInput accessibilityLabel={translateUi("Search or add a category")} placeholderTextColor={palette(dark).muted} placeholder={translateUi("Search or add a category")} value={search} maxLength={80} editable={!disabled&&!busy} onChangeText={setSearch} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,color:palette(dark).text,borderColor:palette(dark).inputBorder,fontFamily:'DMSans',fontSize:16}}/><ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" accessibilityLabel={translateUi("Category options")} style={{maxHeight:240}}>{matches.map(row=><Action key={row.category.name} dark={dark} label={row.path.join(' / ')} text={row.path.join(' / ')} radio selected={value===row.category.name} disabled={disabled||busy} onPress={()=>{onChange(row.category.name);setOpen(false);setSearch('');}}/>)}</ScrollView>{name&&!exists?<Action dark={dark} label={translateUi("Create category")} disabled={disabled||busy} onPress={()=>{void create();}}/>:null}{name&&exists?<Copy dark={dark}>{translateUi("Select the existing category above.")}</Copy>:null}{!categories.length&&!error?<Copy dark={dark}>{translateUi("No categories yet. Enter a name to create one.")}</Copy>:null}</View>;
}
function updateSelectedCategory({value,from,to,onChange}:{value:string;from?:string;to?:string;onChange(value:string):void}){if(from===value&&to)onChange(to);}
function matchingRows(rows:CategoryRow[],key:string){return rows.filter(row=>!key||row.path.join(' / ').toLocaleLowerCase().includes(key));}
function hasActiveCategory(categories:Category[],key:string){return categories.some(category=>!category.archived&&category.name.toLocaleLowerCase()===key);}
function hasArchivedValue(categories:Category[],value:string){return Boolean(value&&categories.some(category=>category.name===value&&category.archived));}
function useCategorySnapshot(service:CategoryServices){
  const {t:translateUi}=useMobileLanguage();

 const [categories,setCategories]=useState<Category[]>([]),[treeVersion,setTreeVersion]=useState<string|undefined>(),[error,setError]=useState('');
 const load=useCallback(async()=>{try{const snapshot=parseCategorySnapshot(await service.readCategories());setCategories(snapshot.categories);setTreeVersion(snapshot.treeVersion);setError('');}catch{setError(translateUi("Could not load categories."));}},[service]);
 useEffect(()=>{void load();},[load]);
 return {categories,treeVersion,error,setError,load};
}
export function CategoryPicker({dark,value,disabled,onChange,onCleanup}:{dark:boolean;value:string;disabled:boolean;onChange(value:string):void;onCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void}){
  const {t:translateUi}=useMobileLanguage();

 const service=React.useContext(CategoryServicesContext),[open,setOpen]=useState(false),[search,setSearch]=useState(''),[busy,setBusy]=useState(false),[manage,setManage]=useState(false),{categories,treeVersion,error,setError,load}=useCategorySnapshot(service);
 const rows=useMemo(()=>categoryRows(categories),[categories]),name=search.trim(),key=name.toLocaleLowerCase(),matches=useMemo(()=>matchingRows(rows,key),[rows,key]),exists=hasActiveCategory(categories,key),archivedValue=hasArchivedValue(categories,value);
 const create=useCallback(async()=>{
  setBusy(true);
  setError('');
  try {
   await service.createCategory(name);
   onChange(name);
   setSearch('');
   setOpen(false);
   await load();
  } catch {
   setError(translateUi("Could not create category. Refresh and try again."));
  } finally {
   setBusy(false);
  }
 },[load,name,onChange,service,setError]);
 return <><Copy dark={dark}>{translateUi("Category")}</Copy><Action dark={dark} variant="selector" label={translateUi("Choose category")} value={value?(archivedValue?`${value} (removed)`:value):'No category selected'} expanded={open} text={value?(archivedValue?translateUi("{value1} (removed)", {value1: String(value)}):value):translateUi("Choose category")} disabled={disabled||busy} onPress={()=>setOpen(!open)}/>{open?<CategoryChoices dark={dark} search={search} setSearch={setSearch} disabled={disabled} busy={busy} matches={matches} value={value} onChange={onChange} setOpen={setOpen} name={name} exists={exists} create={create} categories={categories} error={error}/>:null}{archivedValue?<Copy dark={dark}>{translateUi("This removed category is retained on the transaction. Choose an active category to change it.")}</Copy>:null}<Action dark={dark} label={manage?translateUi("Close category management"):translateUi("Manage categories")} expanded={manage} disabled={disabled||busy} onPress={()=>setManage(!manage)}/>{manage?<CategoryManager dark={dark} categories={categories} treeVersion={treeVersion} onChanged={(from,to)=>{updateSelectedCategory({value,from,to,onChange});void load();}} onCleanup={onCleanup}/>:null}{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy><Action dark={dark} label={translateUi("Refresh categories")} onPress={()=>{void load();}}/></View>:null}</>;
}
