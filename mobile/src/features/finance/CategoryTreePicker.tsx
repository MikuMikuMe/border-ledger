import React,{memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {CategoryTile,CategoryIcon} from './CategoryIcon';
import {FlatList,TextInput,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {palette} from '../../components/ui/palette';
import {categoryRows,type CategoryRow} from '../../../../src/domain/category-tree';
import {boundedRows} from '../../../../src/components/useCategoryPicker';
import {categorySearchKey,useCategoryList,useCreateCategory,type CategoryList} from './useCategoryChoices';
export {useCategoryList} from './useCategoryChoices';
import {Action,Copy} from './FinanceViews';
import {EntryLine} from './EntryLine';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {pulseText} from '../../components/ui/typography';
import {Text} from 'react-native';
import type {Transaction} from './contracts';
import {useAccessibilityReturnFocus,type FocusTarget} from './accessibilityFocus';
import type {CategoryCleanup} from './CategoryTreeManager';
export type {CategoryCleanup} from './CategoryTreeManager';

type History=Pick<Transaction,'category'|'merchant'|'occurredAt'>;
function suggestedCategories(history:History[],merchant:string,active:Set<string>) {
 const payee=categorySearchKey(merchant);
 const records=history.filter(item=>item.category&&active.has(item.category));
 const priority=(item:History)=>Number(Boolean(payee)&&categorySearchKey(item.merchant??'')===payee);
 records.sort((a,b)=>priority(b)-priority(a)||b.occurredAt.localeCompare(a.occurredAt));
 return [...new Set(records.map(item=>item.category!))].slice(0,3);
}

type Props={dark:boolean;value:string;disabled:boolean;onChange(value:string):void;onCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void;
 triggerRef?:FocusTarget;open?:boolean;onOpenChange?(open:boolean):void;history?:History[];merchant?:string;amountLabel?:string};
type Choice=(category:string,path:string)=>React.ReactElement;
const SearchResult=memo(function SearchResult({row,choice}:{row:CategoryRow;choice:Choice}){
 return choice(row.category.name,row.path.join(' / '));
});
type SearchProps={dark:boolean;search:string;setSearch(value:string):void;busy:boolean;canCreate:boolean;create():void;choose(name:string):void;rows:CategoryRow[];choice:Choice;empty:boolean;noMatch:boolean;cancel?:()=>void};
function SearchStatus({dark,empty,noMatch}:Pick<SearchProps,'dark'|'empty'|'noMatch'>){
 const {t}=useMobileLanguage();
 if(empty)return <Copy dark={dark}>{t('No categories yet. Enter a name to create one.')}</Copy>;
 if(noMatch)return <View accessibilityLiveRegion="polite"><Copy dark={dark}>{t('No matching categories.')}</Copy></View>;
 return null;
}
function CreateChoice({dark,search,busy,create,rows}:Pick<SearchProps,'dark'|'search'|'busy'|'create'|'rows'>){
 const {t}=useMobileLanguage();
 return <View style={{flexDirection:'row',alignItems:'center',gap:8}}><CategoryTile dark={dark} category={{name:search.trim()}}/><View style={{flex:1}}><Action dark={dark} label={t('Create “{value1}”',{value1:search.trim()})} variant={rows.length?undefined:'primary'} disabled={busy} onPress={create}/></View></View>;
}
const firstRows=6;
function CategorySearch({dark,search,setSearch,busy,canCreate,create,choose,rows,choice,empty,noMatch,cancel,value}:SearchProps&{value:string}){
 const {t}=useMobileLanguage(),colors=palette(dark);
 // FlatList windows mounts, but its data still carries every row and the
 // whole tree is re-rendered on each keystroke. Bound the visible rows;
 // the selected row is always kept, and Enter submits rows[0] as before.
 const visible=boundedRows(rows,row=>row.category.name===value);
 function submit(text:string){
  if(busy||text!==search)return;
  if(text.trim()&&rows.length)choose(rows[0].category.name);
 }
 return <><TextInput autoFocus multiline submitBehavior="submit" onSubmitEditing={({nativeEvent})=>submit(nativeEvent.text)} accessibilityLabel={t('Search or add a category')} placeholder={t('Search or add a category')} placeholderTextColor={colors.muted} value={search} maxLength={80} editable={!busy} onChangeText={setSearch} style={{minHeight:48,paddingVertical:0,paddingHorizontal:12,color:colors.text,borderBottomWidth:1,borderColor:colors.accent,fontFamily:'Manrope-500',fontSize:18}}/>
  <FlatList data={visible} keyExtractor={row=>row.category.name} accessibilityLabel={t('Category options')} keyboardShouldPersistTaps="handled" removeClippedSubviews initialNumToRender={firstRows} maxToRenderPerBatch={4} windowSize={3} style={visible.length>firstRows?{flex:1}:{flexGrow:0,flexShrink:1}} renderItem={({item})=><SearchResult key={item.category.name} row={item} choice={choice}/>}/>
  {rows.length>visible.length?<View accessibilityLiveRegion="polite"><Copy dark={dark}>{t('Showing {shown} of {total}',{shown:visible.length,total:rows.length})}</Copy></View>:null}
  <SearchStatus dark={dark} empty={empty} noMatch={noMatch}/>
  {canCreate?<CreateChoice dark={dark} search={search} busy={busy} create={create} rows={rows}/>:null}
  {cancel?<Action dark={dark} label={t('Cancel')} onPress={cancel}/>:null}</>;
}
type SelectedProps={icon:React.ReactNode;dark:boolean;value:string;label:string;archived:boolean;disabled:boolean;history?:History[];merchant:string;rows:CategoryRow[];pick(name:string):void;open():void;triggerRef:FocusTarget};
function SelectedCategory({icon,dark,value,label,archived,disabled,history,merchant,rows,pick,open,triggerRef}:SelectedProps){
 const suggestions=useMemo(()=>value?[]:suggestedCategories(history??[],merchant,new Set(rows.map(row=>row.category.name))),[history,merchant,rows,value]);
 const {t}=useMobileLanguage();
 const colors=palette(dark);
 const valueText=label||t('Uncategorized');
 return <><EntryLine dark={dark} label={t('Category')} onPress={open} actionLabel={t('Choose category')} actionValue={label||t('No category selected')} disabled={disabled} actionRef={triggerRef}>{icon}
   <Text importantForAccessibility="no" accessible={false} style={[pulseText.amount,{color:colors.text,flexShrink:1,textAlign:'right'}]}>{valueText}</Text>
   <PulseIcon name="next" size={18} color={colors.muted}/></EntryLine>
  {archived?<Copy dark={dark}>{t('This removed category is retained on the transaction. Choose an active category to change it.')}</Copy>:null}
  {!value&&suggestions.length>0?<View style={{flexDirection:'row',flexWrap:'wrap',gap:8,paddingVertical:12}}>{suggestions.map(category=><Action key={category} dark={dark} disabled={disabled} label={rows.find(row=>row.category.name===category)!.path.join(' / ')} onPress={()=>pick(category)}/>)}</View>:null}
 </>;
}
function StandalonePicker(props:Props){const list=useCategoryList();return <PickerContent {...props} list={list}/>;}
export function CategoryPicker({list,...props}:Props&{list?:CategoryList}){
 return list?<PickerContent {...props} list={list}/>:<StandalonePicker {...props}/>;
}
function indexCategories(categories:CategoryList['categories']){
 const names=new Set<string>();
 const rows=categoryRows(categories).map(row=>{
  const name=categorySearchKey(row.category.name);
  names.add(name);
  return {...row,searchKey:row.depth?categorySearchKey(row.path.join(' / ')):name};
 });
 return {rows,names,byName:new Map(categories.map(item=>[item.name,item]))};
}
// The draft and its picker mount separately but share the same immutable read.
const snapshots=new WeakMap<CategoryList['categories'],ReturnType<typeof indexCategories>>();
function useSearchRows(categories:CategoryList['categories'],search:string){
 let index=snapshots.get(categories);
 if(!index){index=indexCategories(categories);snapshots.set(categories,index);}
 const {rows,names,byName}=index;
 const name=search.trim(),key=categorySearchKey(name);
 const exists=names.has(key);
 const matches=useMemo(()=>key?rows.filter(row=>row.searchKey.includes(key)):rows,[rows,key]);
 return {name,key,rows,byName,exists,matches,canCreate:Boolean(name)&&!exists};
}
function PickerError({dark,error,retry}:{dark:boolean;error:string;retry():void}){
 const {t}=useMobileLanguage();
 if(!error)return null;
 return <View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy><Action dark={dark} label={t('Refresh categories')} onPress={retry}/></View>;
}
function pickerLayout(open:boolean,canCreate:boolean){
 // Leave room for a 48dp result above quick create at 200% text with the keyboard open.
 return {gap:open&&canCreate?2:6,flex:open?1:undefined};
}
function PickerContent({triggerRef,dark,value,disabled,onChange,open:controlled,onOpenChange,history,merchant='',amountLabel,list}:Props&{list:CategoryList}){
 const {t}=useMobileLanguage(),{categories,error,load}=list;
 const [localOpen,setLocalOpen]=useState(false),[search,setSearch]=useState('');
 const session=useRef(0);
 const open=controlled??localOpen;
 const {trigger}=useAccessibilityReturnFocus(open);
 useEffect(()=>{if(!open)setSearch('');return ()=>{session.current++;};},[open]);
 const {name,key,rows,byName,exists,matches,canCreate}=useSearchRows(categories,search);
 const toggle=useCallback((next:boolean)=>{if(controlled===undefined)setLocalOpen(next);onOpenChange?.(next);},[controlled,onOpenChange]);
 const currentChange=useRef(onChange);
 currentChange.current=onChange;
 const choose=useCallback((category:string)=>{currentChange.current(category);toggle(false);},[toggle]);
 const {busy,create}=useCreateCategory({list,session,name,key,exists,disabled,choose});
 const locked=disabled||busy;
 const archived=byName.get(value)?.archived??false;
 const label=archived?t('{value1} (removed)',{value1:value}):value;
 const rowChoice=useCallback((category:string,path:string)=>{
   const item=byName.get(category)!;
   return <View key={item.categoryId??category} style={{flexDirection:'row',alignItems:'center',gap:8}}>
    <CategoryTile dark={dark} category={item} parent={byName.get(item.parent??'')}/>
    <View style={{flex:1}}><Action dark={dark} variant="row" label={path} radio selected={value===category} disabled={locked} onPress={()=>choose(category)}/></View>
   </View>;
 },[dark,locked,value,choose,byName]);
 return <View style={pickerLayout(open,canCreate)}>
  {open?<CategorySearch dark={dark} search={search} setSearch={setSearch} busy={locked} canCreate={canCreate} create={()=>{void create();}} choose={choose} rows={matches} choice={rowChoice} value={value} empty={!categories.length&&!error} noMatch={!!name&&!matches.length} cancel={controlled===undefined?()=>toggle(false):undefined}/>
  :<SelectedCategory icon={<SelectedIcon {...{list,dark,value,merchant,amountLabel}} disabled={locked}/>} {...{dark,value,label,archived,history,merchant,rows}} disabled={disabled} pick={choose} triggerRef={triggerRef??trigger} open={()=>toggle(true)}/>}
  <PickerError {...{dark,error}} retry={()=>{void load();}}/>
 </View>;
}

function SelectedIcon({list,dark,value,merchant,amountLabel,disabled}:Omit<Props,'onChange'>&{list:CategoryList}){
 const category=list.categories.find(item=>item.name===value&&!item.archived);
 if(!category)return null;
 return <CategoryIcon key={category.categoryId} category={category} parent={list.categories.find(c=>c.name===category.parent)}
   dark={dark} merchant={merchant} amountLabel={amountLabel} disabled={disabled}
   save={async body=>{await list.service.categoryAction('icon',JSON.stringify(body));await list.load();}}/>;
}
