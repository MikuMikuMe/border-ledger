import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useCallback,useContext,useMemo,useState} from 'react';
import {Alert,Modal,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {categoryBranchSize,categoryDestination,categoryRows,categorySiblingMove,visibleCategoryRows,type CategoryPlacement,type CategoryRow} from '../../../../src/domain/category-tree';
import {CategoryOrganizer,type DragHighlight} from './CategoryOrganizer';
import {CategoryServicesContext,type Category,type CategoryServices} from './categoryServices';
import {Action,Copy} from './FinanceViews';

type Preview={from:string;to:string;transactions:number;budget:Record<string,number>;conflicts:string[];version?:string;treeVersion?:string};
export type CategoryCleanup={from:string;to:string};
type ActionBody={name:string;parent?:string|null;before?:string|null;treeVersion?:string};
type TreeMutation='move'|'remove';
type CategoryTreeAction=TreeMutation|'create'|'restore';
type MutateTree=(action:TreeMutation,body:ActionBody)=>Promise<void>;
type RequestCategoryAction=(action:CategoryTreeAction,body:ActionBody|Record<string,unknown>)=>Promise<Record<string,unknown>>;
type MutationContext={request:RequestCategoryAction;treeVersion?:string;setBusy(value:boolean):void;setMessage(value:string):void;onChanged():void;closeMenus():void;closeNewCategory?():void;reveal?(name?:string|null):void};
type CleanupContext={service:CategoryServices;preview:Preview|null;onCleanup?:((cleanup:CategoryCleanup)=>Promise<boolean>|void);setBusy(value:boolean):void;setMessage(value:string):void;setPreview(value:Preview|null):void;setTarget(value:string):void;setSource(value:string):void;onChanged(from?:string,to?:string):void};
type InspectContext={service:CategoryServices;source:string;target:string;setBusy(value:boolean):void;setMessage(value:string):void;setPreview(value:Preview|null):void};
type DropContext={rows:CategoryRow[];name:string;targetName:string|null;zone:CategoryPlacement;mutateTree:MutateTree;setHighlight(value:DragHighlight):void};

function versionBody(body:Record<string,unknown>,treeVersion?:string){return treeVersion?{...body,treeVersion}:body;}
function hasPreviewNames(value:Partial<Preview>){return typeof value.from==='string'&&typeof value.to==='string';}
function hasPreviewTotals(value:Partial<Preview>){return typeof value.transactions==='number'&&Boolean(value.budget)&&!Array.isArray(value.budget);}
function isPreview(value:Partial<Preview>):value is Preview{return hasPreviewNames(value)&&hasPreviewTotals(value)&&Array.isArray(value.conflicts);}
function parsePreview(value:string):Preview{
 const result=JSON.parse(value) as Partial<Preview>;
 if(!isPreview(result))throw new Error('Invalid category preview');
 return {from:result.from,to:result.to,transactions:result.transactions,budget:result.budget,conflicts:result.conflicts,version:result.version,treeVersion:result.treeVersion};
}
function categoryError(error:unknown,fallback:string){const message=error instanceof Error?error.message:'';return message.toLowerCase().includes('conflict')?'Categories changed elsewhere. Refresh and try again.':fallback;}
async function cleanupStatusMessage(onCleanup:((cleanup:CategoryCleanup)=>Promise<boolean>|void)|undefined,cleanup:CategoryCleanup){try{if(await onCleanup?.(cleanup)===false)return 'Category updated, but the transaction could not be refreshed. Refresh Activity before saving.';return 'Category updated.';}catch{return 'Category updated, but the transaction could not be refreshed. Refresh Activity before saving.';}}
async function mutateCategory(context:MutationContext,action:TreeMutation,body:ActionBody){context.setBusy(true);context.setMessage('');try{await context.request(action,versionBody(body,context.treeVersion));context.closeMenus();context.reveal?.(body.parent);context.onChanged();context.setMessage(action==='remove'?'Category removed.':'Category moved.');}catch(error){context.setMessage(categoryError(error,'Could not update categories. Refresh and try again.'));context.onChanged();}finally{context.setBusy(false);}}
async function createCategory(context:MutationContext,name:string,parent:string|null){context.setBusy(true);context.setMessage('');try{await context.request('create',versionBody({name,parent},context.treeVersion));context.closeNewCategory?.();context.reveal?.(parent);context.setMessage('Category created.');context.onChanged();}catch(error){context.setMessage(categoryError(error,'Could not create category. Try again.'));context.onChanged();}finally{context.setBusy(false);}}
async function restoreCategory(context:MutationContext,name:string){context.setBusy(true);context.setMessage('');try{await context.request('restore',versionBody({name},context.treeVersion));context.setMessage('Category restored.');context.onChanged();}catch(error){context.setMessage(categoryError(error,'Could not restore this category.'));context.onChanged();}finally{context.setBusy(false);}}
async function moveCategory({rows,moveSource,setMessage,setMoveSource,mutateTree}:{rows:CategoryRow[];moveSource:string|null;setMessage(value:string):void;setMoveSource(value:string|null):void;mutateTree:MutateTree},targetName:string|null){if(!moveSource)return;const destination=categoryDestination(rows,moveSource,targetName,'inside');if(!destination){setMessage('Choose a different category location.');setMoveSource(null);return;}await mutateTree('move',{name:moveSource,parent:destination.parent,before:destination.before});}
async function moveSibling(rows:CategoryRow[],name:string,direction:'up'|'down',mutateTree:MutateTree){const destination=categorySiblingMove(rows,name,direction);if(destination)await mutateTree('move',{name,parent:destination.parent,before:destination.before});}
function removeCategory(rows:CategoryRow[],name:string,mutateTree:MutateTree){const descendants=categoryBranchSize(rows,name);const title=descendants?`Remove ${name} and its subcategories?`:`Remove ${name}?`;const message=descendants?`${descendants} subcategories will also be removed. They can be recovered from Removed categories.`:'You can recover it from Removed categories.';Alert.alert(title,message,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>{void mutateTree('remove',{name});}}]);}
async function inspectCategory(context:InspectContext){context.setBusy(true);context.setMessage('');context.setPreview(null);try{context.setPreview(parsePreview(await context.service.categoryAction('preview',JSON.stringify({from:context.source,to:context.target.trim()}))));}catch(error){context.setMessage(categoryError(error,'Could not preview changes. Check the names and try again.'));}finally{context.setBusy(false);}}
async function applyCategoryCleanup(context:CleanupContext){const {preview}=context;if(!preview)return;context.setBusy(true);context.setMessage('');try{await context.service.categoryAction('cleanup',JSON.stringify({from:preview.from,to:preview.to,version:preview.version??preview.treeVersion}));context.setPreview(null);context.setTarget('');context.setSource('');context.onChanged(preview.from,preview.to);context.setMessage(await cleanupStatusMessage(context.onCleanup,{from:preview.from,to:preview.to}));}catch(error){context.setPreview(null);context.setMessage(categoryError(error,'Categories changed or budgets conflict. Preview again.'));context.onChanged();}finally{context.setBusy(false);}}
async function dropCategory(context:DropContext){const destination=categoryDestination(context.rows,context.name,context.targetName,context.zone);if(destination)await context.mutateTree('move',{name:context.name,parent:destination.parent,before:destination.before});context.setHighlight(null);}
function canMove(rows:CategoryRow[],name:string|null,direction:'up'|'down'){return Boolean(name&&categorySiblingMove(rows,name,direction));}

function NewCategoryForm({dark,parent,busy,onCancel,onCreate}:{dark:boolean;parent:string|null;busy:boolean;onCancel():void;onCreate(name:string,parent:string|null):Promise<void>}){
  const {t:translateUi}=useMobileLanguage();

 const [name,setName]=useState('');
 return <View style={{gap:8}}><Copy dark={dark} heading>{parent?translateUi("Create subcategory under {value1}", {value1: String(parent)}):translateUi("Create new category")}</Copy><TextInput accessibilityLabel={translateUi("New category name")} value={name} maxLength={80} editable={!busy} onChangeText={setName} placeholder={translateUi("Category name")} placeholderTextColor={palette(dark).muted} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,color:palette(dark).text,borderColor:palette(dark).inputBorder,fontFamily:'DMSans',fontSize:16}}/><Action dark={dark} label={parent?translateUi("Create subcategory"):translateUi("Create category")} disabled={busy||!name.trim()} onPress={()=>{void onCreate(name.trim(),parent);}}/><Action dark={dark} label={translateUi("Cancel new category")} disabled={busy} onPress={onCancel}/></View>;
}

function ActionMenu({dark,name,onClose,onAdd,onMove,onMoveUp,onMoveDown,onRemove,onRename,canMoveUp,canMoveDown}:{dark:boolean;name:string;onClose():void;onAdd():void;onMove():void;onMoveUp():void;onMoveDown():void;onRemove():void;onRename():void;canMoveUp:boolean;canMoveDown:boolean}){
  const {t:translateUi}=useMobileLanguage();

 return <Modal transparent visible animationType="fade" onRequestClose={onClose}><Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss actions for {value1}", {value1: String(name)})} onPress={onClose} style={{flex:1,backgroundColor:palette(dark).scrim,justifyContent:'center',padding:18}}><View accessibilityViewIsModal style={{backgroundColor:palette(dark).surface,borderRadius:14,padding:16,gap:8}}><Copy dark={dark} heading>{translateUi("Actions for")} {name}</Copy><Action dark={dark} label={translateUi("Add subcategory under {value1}", {value1: String(name)})} onPress={onAdd}/><Action dark={dark} label={translateUi("Move {value1}", {value1: String(name)})} onPress={onMove}/><Action dark={dark} label={translateUi("Move {value1} up", {value1: String(name)})} disabled={!canMoveUp} onPress={onMoveUp}/><Action dark={dark} label={translateUi("Move {value1} down", {value1: String(name)})} disabled={!canMoveDown} onPress={onMoveDown}/><Action dark={dark} label={translateUi("Rename or merge {value1}", {value1: String(name)})} onPress={onRename}/><Action dark={dark} label={translateUi("Remove {value1}", {value1: String(name)})} variant="danger" onPress={onRemove}/><Action dark={dark} label={translateUi("Close category actions")} onPress={onClose}/></View></Pressable></Modal>;
}

function MoveMenu({dark,name,rows,onClose,onMove}:{dark:boolean;name:string;rows:CategoryRow[];onClose():void;onMove(target:string|null):void}){
  const {t:translateUi}=useMobileLanguage();

 const destinations=rows.filter(row=>row.category.name!==name&&!row.path.includes(name));
 return <Modal transparent visible animationType="fade" onRequestClose={onClose}><Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss move menu for {value1}", {value1: String(name)})} onPress={onClose} style={{flex:1,backgroundColor:palette(dark).scrim,justifyContent:'center',padding:18}}><View accessibilityViewIsModal style={{backgroundColor:palette(dark).surface,borderRadius:14,padding:16,gap:8,maxHeight:'90%'}}><Copy dark={dark} heading>{translateUi("Move")} {name} {translateUi("to…")}</Copy><ScrollView style={{flexShrink:1}} keyboardShouldPersistTaps="handled"><Action dark={dark} label={translateUi("Move {value1} to Top level", {value1: String(name)})} text={translateUi("Top level")} onPress={()=>onMove(null)}/>{destinations.map(row=><Action key={row.category.name} dark={dark} label={translateUi("Move {value1} to {value2}", {value1: String(name), value2: String(row.path.join(' / '))})} text={row.path.join(' / ')} onPress={()=>onMove(row.category.name)}/>)}</ScrollView><Action dark={dark} label={translateUi("Cancel move")} onPress={onClose}/></View></Pressable></Modal>;
}

function rowAppearance({dark,chosen,highlight,row}:{dark:boolean;chosen:boolean;highlight:DragHighlight;row:CategoryRow}){
 const colors=palette(dark);
 const zone=highlight?.name===row.category.name?highlight.zone:null;
 return {
  borderColor:zone?colors.accent:colors.border,
  backgroundColor:chosen?colors.selected:colors.background,
  borderTopWidth:zone==='before'?3:1,
  borderBottomWidth:zone==='after'?3:1,
 };
}
function ExpandControl({dark,name,expanded,onToggle,appearance}:{dark:boolean;name:string;expanded:boolean;onToggle():void;appearance:ReturnType<typeof rowAppearance>}){
  const {t:translateUi}=useMobileLanguage();

 return <Pressable accessibilityRole="button" accessibilityLabel={`${expanded?translateUi("Collapse"):translateUi("Expand")} ${name}`} onPress={onToggle} style={{minWidth:48,minHeight:56,justifyContent:'center',alignItems:'center',borderWidth:1,borderRightWidth:0,borderTopLeftRadius:8,borderBottomLeftRadius:8,...appearance}}><Text style={{color:palette(dark).accent,fontSize:13}}>{expanded?translateUi("Collapse"):translateUi("Expand")}</Text></Pressable>;
}
function DropHint({dark,name,highlight}:{dark:boolean;name:string;highlight:DragHighlight}){
  const {t:translateUi}=useMobileLanguage();

 if(!highlight)return null;
 if(highlight.name!==name)return null;
 if(highlight.zone==='inside')return null;
 return <Text accessibilityLiveRegion="polite" style={{color:palette(dark).accent,fontSize:12}}>{highlight.zone==='before'?translateUi("Drop before"):translateUi("Drop after")}</Text>;
}
function CategoryManageButton({dark,row,name,chosen,highlight,appearance,onSelect}:{dark:boolean;row:CategoryRow;name:string;chosen:boolean;highlight:DragHighlight;appearance:ReturnType<typeof rowAppearance>;onSelect():void}){
  const {t:translateUi}=useMobileLanguage();

 return <Pressable accessibilityRole="button" accessibilityLabel={translateUi("Manage {value1}", {value1: String(name)})} accessibilityState={{selected:chosen}} onPress={onSelect} android_ripple={{color:palette(dark).ripple}} style={{flex:1,minHeight:56,borderWidth:1,borderRadius:row.hasChildren?0:8,borderTopRightRadius:8,borderBottomRightRadius:8,paddingHorizontal:12,paddingLeft:12+Math.min(row.depth,5)*24,paddingVertical:10,justifyContent:'center',...appearance}}><Text style={{color:palette(dark).text,fontFamily:'DMSans',fontSize:16,lineHeight:24,flexShrink:1}}>{name}</Text><DropHint dark={dark} name={name} highlight={highlight}/></Pressable>;
}
function Row({dark,row,chosen,expanded,highlight,onSelect,onToggle,onMenu}:{dark:boolean;row:CategoryRow;chosen:boolean;expanded:boolean;highlight:DragHighlight;onSelect():void;onToggle():void;onMenu():void}){
  const {t:translateUi}=useMobileLanguage();

 const name=row.category.name,appearance=rowAppearance({dark,chosen,highlight,row});
 return <View accessibilityLabel={translateUi("Category row {value1}", {value1: String(name)})} style={{marginBottom:8}}><View style={{flexDirection:'row',alignItems:'stretch',gap:8}}><View style={{flex:1,flexDirection:'row',alignItems:'stretch'}}>{row.hasChildren?<ExpandControl dark={dark} name={name} expanded={expanded} onToggle={onToggle} appearance={appearance}/>:null}<CategoryManageButton dark={dark} row={row} name={name} chosen={chosen} highlight={highlight} appearance={appearance} onSelect={row.hasChildren?onToggle:onSelect}/></View><Action dark={dark} label={translateUi("More actions for {value1}", {value1: String(name)})} text={translateUi("More")} onPress={onMenu}/></View></View>;
}

type CleanupEditorProps={
 dark:boolean;source:string;target:string;busy:boolean;preview:Preview|null;
 onTarget(value:string):void;onInspect():void;onApply():void;
};
function CleanupEditor({dark,source,target,busy,preview,onTarget,onInspect,onApply}:CleanupEditorProps){
  const {t:translateUi}=useMobileLanguage();

 const name=target.trim();
 const ready=name&&source!==name;
 return <View style={{gap:8}}>
  <Copy dark={dark}>{translateUi("Rename or merge into")}</Copy>
  <TextInput accessibilityLabel={translateUi("Rename or merge into")} value={target} maxLength={80} editable={!busy} onChangeText={onTarget} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,color:palette(dark).text,borderColor:palette(dark).inputBorder,fontFamily:'DMSans',fontSize:16}}/>
  <Action dark={dark} label={translateUi("Preview changes")} disabled={busy||!ready} onPress={onInspect}/>
  {preview?<CleanupPreview dark={dark} preview={preview} busy={busy} onApply={onApply}/>:null}
 </View>;
}
function CleanupPreview({dark,preview,busy,onApply}:{dark:boolean;preview:Preview;busy:boolean;onApply():void}){
  const {t:translateUi}=useMobileLanguage();

 const count=Object.values(preview.budget).reduce((sum,value)=>sum+value,0);
 return <View accessibilityLiveRegion="polite">
  <Copy dark={dark}>{preview.transactions} {translateUi("transactions ·")} {count} {translateUi("budget records will move from")} {preview.from} {translateUi("to")} {preview.to}.</Copy>
  {preview.conflicts.length?<Copy dark={dark} error>{translateUi("Budget conflicts:")} {preview.conflicts.join(', ')}{translateUi(". Resolve these before merging.")}</Copy>:<Action dark={dark} label={translateUi("Confirm changes")} disabled={busy} onPress={onApply}/>}
 </View>;
}
function RemovedCategories({dark,categories,busy,onRestore}:{dark:boolean;categories:Category[];busy:boolean;onRestore(name:string):void}){
  const {t:translateUi}=useMobileLanguage();

 const restorable=categories.filter(category=>category.archived&&category.restorable!==false);
 if(restorable.length===0)return null;
 return <View style={{gap:8}}>
  <Copy dark={dark} heading>{translateUi("Removed categories")}</Copy>
  {restorable.map(category=><Action key={category.name} dark={dark} label={translateUi("Restore ")+category.name} disabled={busy} onPress={()=>onRestore(category.name)}/>)}
 </View>;
}

export function CategoryManager({dark,categories,treeVersion,onChanged,onCleanup}:{dark:boolean;categories:Category[];treeVersion?:string;onChanged(from?:string,to?:string):void;onCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void}){
  const {t:translateUi}=useMobileLanguage();

 const service=useContext(CategoryServicesContext),rows=useMemo(()=>categoryRows(categories),[categories]);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set()),[source,setSource]=useState(''),[target,setTarget]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[menu,setMenu]=useState<string|null>(null),[moveSource,setMoveSource]=useState<string|null>(null),[newParent,setNewParent]=useState<string|null|undefined>(undefined),[highlight,setHighlight]=useState<DragHighlight>(null);
 const visible=useMemo(()=>visibleCategoryRows(rows,expanded),[rows,expanded]),selected=rows.find(row=>row.category.name===source);
 const request=useCallback(async(action:CategoryTreeAction,body:ActionBody|Record<string,unknown>)=>JSON.parse(await service.categoryAction(action,JSON.stringify(body))) as Record<string,unknown>,[service]);
 const closeMenus=useCallback(()=>{setMenu(null);setMoveSource(null);},[]);
 const reveal=useCallback((name?:string|null)=>{if(name)setExpanded(current=>new Set(current).add(name));},[]);
 const closeNewCategory=useCallback(()=>setNewParent(undefined),[]);
 const mutateTree=useCallback((action:TreeMutation,body:ActionBody)=>mutateCategory({request,treeVersion,setBusy,setMessage,onChanged,closeMenus,reveal},action,body),[closeMenus,onChanged,request,reveal,treeVersion]);
 const create=useCallback((name:string,parent:string|null)=>createCategory({request,treeVersion,setBusy,setMessage,onChanged,closeMenus,closeNewCategory,reveal},name,parent),[closeMenus,closeNewCategory,onChanged,request,reveal,treeVersion]);
 const moveTo=useCallback((targetName:string|null)=>moveCategory({rows,moveSource,setMessage,setMoveSource,mutateTree},targetName),[moveSource,mutateTree,rows]);
 const siblingMove=useCallback((name:string,direction:'up'|'down')=>moveSibling(rows,name,direction,mutateTree),[mutateTree,rows]);
 const remove=useCallback((name:string)=>removeCategory(rows,name,mutateTree),[mutateTree,rows]);
 const inspect=useCallback(()=>inspectCategory({service,source,target,setBusy,setMessage,setPreview}),[service,source,target]);
 const apply=useCallback(()=>applyCategoryCleanup({service,preview,onCleanup,setBusy,setMessage,setPreview,setTarget,setSource,onChanged}),[onChanged,onCleanup,preview,service]);
 const restore=useCallback((name:string)=>restoreCategory({request,treeVersion,setBusy,setMessage,onChanged,closeMenus},name),[closeMenus,onChanged,request,treeVersion]);
 const select=(name:string)=>{setSource(name);setPreview(null);setMenu(null);};
 const handleDrop=useCallback((name:string,targetName:string|null,zone:CategoryPlacement)=>dropCategory({rows,name,targetName,zone,mutateTree,setHighlight}),[mutateTree,rows]);
 const toggle=(name:string)=>setExpanded(current=>{const next=new Set(current);if(next.has(name))next.delete(name);else next.add(name);return next;});
 const canMoveUp=canMove(rows,menu,'up');
 const canMoveDown=canMove(rows,menu,'down');
 return <View style={{gap:10}}><Copy dark={dark} heading>{translateUi("Manage categories")}</Copy><Action dark={dark} label={translateUi("New category")} text={translateUi("New category")} disabled={busy} onPress={()=>{setNewParent(null);setMenu(null);}}/>{newParent!==undefined?<NewCategoryForm dark={dark} parent={newParent} busy={busy} onCancel={()=>setNewParent(undefined)} onCreate={create}/>:null}<CategoryOrganizer dark={dark} rows={visible} onDrop={(name,targetName,zone)=>{void handleDrop(name,targetName,zone);}} onHighlight={setHighlight} onHoverExpand={reveal} onCancel={()=>setHighlight(null)}>{visible.map(row=><Row key={row.category.name} dark={dark} row={row} chosen={source===row.category.name} expanded={expanded.has(row.category.name)} highlight={highlight} onSelect={()=>select(row.category.name)} onToggle={()=>toggle(row.category.name)} onMenu={()=>setMenu(row.category.name)}/>)}</CategoryOrganizer>{selected?<CleanupEditor dark={dark} source={source} target={target} busy={busy} preview={preview} onTarget={value=>{setTarget(value);setPreview(null);}} onInspect={()=>{void inspect();}} onApply={()=>{void apply();}}/>:null}
 <RemovedCategories dark={dark} categories={categories} busy={busy} onRestore={name=>{void restore(name);}}/>
{menu?<ActionMenu dark={dark} name={menu} canMoveUp={canMoveUp} canMoveDown={canMoveDown} onClose={()=>setMenu(null)} onAdd={()=>{setNewParent(menu);setMenu(null);}} onMove={()=>{setMoveSource(menu);setMenu(null);}} onMoveUp={()=>{void siblingMove(menu,'up');}} onMoveDown={()=>{void siblingMove(menu,'down');}} onRemove={()=>{setMenu(null);remove(menu);}} onRename={()=>{select(menu);}}/>:null}{moveSource?<MoveMenu dark={dark} name={moveSource} rows={rows} onClose={()=>setMoveSource(null)} onMove={targetName=>{void moveTo(targetName);}}/>:null}{message?<View accessibilityLiveRegion="polite"><Copy dark={dark}>{systemMessage(translateUi,message)}</Copy></View>:null}</View>;
}
