import {systemMessage} from '../../i18n/system-message';
import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useCallback,useContext,useMemo,useState} from 'react';
import {PulseIcon} from '../../components/ui/PulseIcon';
import {Alert,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {palette} from '../../components/ui/palette';
import {categoryBranchSize,categoryDestination,categoryRows,categorySiblingMove,currentCategoryRow,visibleCategoryRows,type CategoryPlacement,type CategoryRow} from '../../../../src/domain/category-tree';
import {CategoryTile,CategoryIcon} from './CategoryIcon';
import {pulseText} from '../../components/ui/typography';
import {categoryReview,organizerCopy,reviewedChange,type CategoryReview as Preview} from '../../../../shared/category-organizer';
import {focusAccessibility} from './accessibilityFocus';
import {RemovedCategories} from './RemovedCategories';
import {CategoryOrganizer,GripLayoutContext,type DragHighlight,type GripBounds} from './CategoryOrganizer';
import {CategoryServicesContext,type Category,type CategoryServices} from './categoryServices';
import {Action,Copy,DetailModal} from './FinanceViews';

export type CategoryCleanup={from:string;to:string};
type ActionBody={name:string;parent?:string|null;before?:string|null;treeVersion?:string};
type TreeMutation='move'|'remove';
type CategoryTreeAction=TreeMutation|'create'|'restore';
type MutateTree=(action:TreeMutation,body:ActionBody)=>Promise<void>;
type RequestCategoryAction=(action:CategoryTreeAction,body:ActionBody|Record<string,unknown>)=>Promise<Record<string,unknown>>;
type MutationContext={request:RequestCategoryAction;treeVersion?:string;setBusy(value:boolean):void;setMessage(value:string):void;onChanged():void;closeMenus():void;closeNewCategory?():void;reveal?(name?:string|null):void};
type CleanupContext={service:CategoryServices;preview:Preview|null;onCleanup?:((cleanup:CategoryCleanup)=>Promise<boolean>|void);setBusy(value:boolean):void;setMessage(value:string):void;setPreview(value:Preview|null):void;setTarget(value:string):void;setSource(value:string):void;onChanged(from?:string,to?:string):void};
type InspectContext={treeVersion?:string;service:CategoryServices;source:string;target:string;setBusy(value:boolean):void;setMessage(value:string):void;setPreview(value:Preview|null):void};
type DropContext={rows:CategoryRow[];name:string;targetName:string|null;zone:CategoryPlacement;mutateTree:MutateTree;setHighlight(value:DragHighlight):void};

function versionBody(body:Record<string,unknown>,treeVersion?:string){return treeVersion?{...body,treeVersion}:body;}
function categoryError(error:unknown,fallback:string){
 const code=typeof error==='object'&&error!==null&&'code' in error?error.code:null;
 const conflict=code==='revision_conflict'||code==='category_conflict'||(error instanceof Error&&error.message.toLowerCase().includes('conflict'));
 return conflict?'Categories changed elsewhere. Refresh and try again.':fallback;
}
async function cleanupStatusMessage(context:CleanupContext,{from,to,operationId}:Preview){
 if(operationId){context.onChanged();return 'Category updated.';}
 context.onChanged(from,to);
 const failed='Category updated, but the transaction could not be refreshed. Refresh Activity before saving.';
 try{return await context.onCleanup?.({from,to})===false?failed:'Category updated.';}
 catch{return failed;}
}
async function mutateCategory(context:MutationContext,action:TreeMutation,body:ActionBody){context.setBusy(true);context.setMessage('');try{await context.request(action,versionBody(body,context.treeVersion));context.closeMenus();context.reveal?.(body.parent);context.onChanged();context.setMessage(action==='remove'?'Category removed.':'Category moved.');}catch(error){context.setMessage(categoryError(error,'Could not update categories. Refresh and try again.'));context.onChanged();}finally{context.setBusy(false);}}
async function createCategory(context:MutationContext,name:string,parent:string|null){context.setBusy(true);context.setMessage('');try{await context.request('create',versionBody({name,parent},context.treeVersion));context.closeNewCategory?.();context.reveal?.(parent);context.setMessage('Category created.');context.onChanged();}catch(error){context.setMessage(categoryError(error,'Could not create category. Try again.'));context.onChanged();}finally{context.setBusy(false);}}
async function restoreCategory(context:MutationContext,name:string){context.setBusy(true);context.setMessage('');try{await context.request('restore',versionBody({name},context.treeVersion));context.setMessage('Category restored.');context.onChanged();}catch(error){context.setMessage(categoryError(error,'Could not restore this category.'));context.onChanged();}finally{context.setBusy(false);}}
async function moveCategory({rows,moveSource,setMessage,setMoveSource,mutateTree}:{rows:CategoryRow[];moveSource:string|null;setMessage(value:string):void;setMoveSource(value:string|null):void;mutateTree:MutateTree},targetName:string|null,zone:CategoryPlacement='inside'){if(!moveSource)return;const destination=categoryDestination(rows,moveSource,targetName,zone);if(!destination){setMessage('Choose a different category location.');setMoveSource(null);return;}await mutateTree('move',{name:moveSource,parent:destination.parent,before:destination.before});}
async function moveSibling(rows:CategoryRow[],name:string,direction:'up'|'down',mutateTree:MutateTree){const destination=categorySiblingMove(rows,name,direction);if(destination)await mutateTree('move',{name,parent:destination.parent,before:destination.before});}
function removeCategory(t:ReturnType<typeof useMobileLanguage>['t'],rows:CategoryRow[],name:string,mutateTree:MutateTree) {
 const descendants=categoryBranchSize(rows,name);
 const title=descendants?t('Remove {value1} and its subcategories?',{value1:name}):t('Remove {value1}?',{value1:name});
 const impact=descendants===1?'{count} subcategory will also be removed. It can be recovered from Removed categories.':'{count} subcategories will also be removed. They can be recovered from Removed categories.';
 const message=descendants?t(impact,{count:descendants}):t('You can recover it from Removed categories.');
 Alert.alert(title,message,[{text:t('Cancel'),style:'cancel'},{text:t('Remove'),style:'destructive',onPress:()=>{void mutateTree('remove',{name});}}]);
}
async function inspectCategory(context:InspectContext){context.setBusy(true);context.setMessage('');context.setPreview(null);try{context.setPreview(categoryReview(JSON.parse(await context.service.categoryAction('preview',JSON.stringify({from:context.source,to:context.target.trim(),treeVersion:context.treeVersion})))));}catch(error){context.setMessage(categoryError(error,'Could not preview changes. Check the names and try again.'));}finally{context.setBusy(false);}}
async function applyCategoryCleanup(context:CleanupContext){const {preview}=context;if(!preview)return;context.setBusy(true);context.setMessage('');try{const {action,body}=reviewedChange(preview);
  await context.service.categoryAction(action,JSON.stringify(body));
  context.setPreview(null);context.setTarget('');context.setSource('');context.setMessage(await cleanupStatusMessage(context,preview));}catch(error){context.setPreview(null);context.setMessage(categoryError(error,'Categories changed or budgets conflict. Preview again.'));context.onChanged();}finally{context.setBusy(false);}}
async function dropCategory(context:DropContext){const destination=categoryDestination(context.rows,context.name,context.targetName,context.zone);if(destination)await context.mutateTree('move',{name:context.name,parent:destination.parent,before:destination.before});context.setHighlight(null);}
function siblingActions(rows:CategoryRow[]){
 const previous=new Map<string|undefined,string>();
 const up=new Set<string>(),down=new Set<string>();
 for(const row of rows){
  const parent=row.path.at(-2);
  const sibling=previous.get(parent);
  if(sibling){up.add(row.category.name);down.add(sibling);}
  previous.set(parent,row.category.name);
 }
 return {up,down};
}

function NewCategoryForm({dark,parent,busy,onCancel,onCreate}:{dark:boolean;parent:string|null;busy:boolean;onCancel():void;onCreate(name:string,parent:string|null):Promise<void>}){
  const {t:translateUi}=useMobileLanguage();

 const [name,setName]=useState('');
 return <View style={{gap:8}}><Copy dark={dark} heading>{parent?translateUi("Create subcategory under {value1}", {value1: String(parent)}):translateUi("Create new category")}</Copy>{name.trim()&&<CategoryTile dark={dark} category={{name:name.trim()}}/>}<TextInput accessibilityLabel={translateUi("New category name")} value={name} maxLength={80} editable={!busy} onChangeText={setName} placeholder={translateUi("Category name")} placeholderTextColor={palette(dark).muted} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,color:palette(dark).text,borderColor:palette(dark).inputBorder,...pulseText.body}}/><Action dark={dark} label={parent?translateUi("Create subcategory"):translateUi("Create category")} disabled={busy||!name.trim()} onPress={()=>{void onCreate(name.trim(),parent);}}/><Action dark={dark} label={translateUi("Cancel new category")} disabled={busy} onPress={onCancel}/></View>;
}

function MovePlacement({dark,name,target,busy,onMove}:{dark:boolean;name:string;target:string;busy:boolean;onMove(target:string,zone:CategoryPlacement):void}){
 const {t}=useMobileLanguage();
 return <View style={{gap:8,paddingLeft:12}}><Copy dark={dark} heading>{t('Place {value1} relative to {value2}',{value1:name,value2:target})}</Copy>
  <Action dark={dark} label={t('Move {value1} inside {value2}',{value1:name,value2:target})} text={t('Inside')} disabled={busy} onPress={()=>onMove(target,'inside')}/>
  <Action dark={dark} label={t('Move {value1} before {value2}',{value1:name,value2:target})} text={t('Before')} disabled={busy} onPress={()=>onMove(target,'before')}/>
  <Action dark={dark} label={t('Move {value1} after {value2}',{value1:name,value2:target})} text={t('After')} disabled={busy} onPress={()=>onMove(target,'after')}/>
 </View>;
}
function MoveChoices({dark,name,rows,busy,onMove}:{dark:boolean;name:string;rows:CategoryRow[];busy:boolean;onMove(target:string|null,zone:CategoryPlacement):void}){
 const {t}=useMobileLanguage();
 const [selectedTarget,setSelectedTarget]=useState<string|null>(null);
 const destinations=rows.filter(row=>!row.path.includes(name));
 return <><Action dark={dark} variant="disclosure" label={t('Move {value1} to Top level',{value1:name})} text={t('Top level')} disabled={busy} onPress={()=>onMove(null,'inside')}/>
  {destinations.map(row=>{
   const path=row.path.join(' / ');
   return <React.Fragment key={row.category.name}><Action dark={dark} variant="disclosure" selected={selectedTarget===row.category.name} label={t('Move {value1} to {value2}',{value1:name,value2:path})} text={path} disabled={busy} onPress={()=>setSelectedTarget(row.category.name)}/>{selectedTarget===row.category.name?<MovePlacement dark={dark} name={name} target={path} busy={busy} onMove={(_,zone)=>onMove(row.category.name,zone)}/>:null}</React.Fragment>;
  })}
  </>;
}

function ExpandBranch({dark,name,expanded,onToggle}:{dark:boolean;name:string;expanded:boolean;onToggle():void}){
 const {t}=useMobileLanguage();
 return <Pressable accessibilityRole="button" accessibilityLabel={expanded?t('Collapse {value1}',{value1:name}):t('Expand {value1}',{value1:name})} accessibilityState={{expanded}} onPress={onToggle} style={{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center'}}><Text style={{color:palette(dark).accent,fontSize:24}}>{expanded?'⌄':'›'}</Text></Pressable>;
}
type RowProps={parent?:Category;onMove():void;saveIcon(body:{categoryId:string;revision:number;key:string|null}):Promise<void>;dark:boolean;row:CategoryRow;expanded:boolean;filtering:boolean;highlight:DragHighlight;reorder:boolean;busy:boolean;focus:boolean;
 onFocused():void;onSelect():void;onToggle():void;onReorder(direction:'up'|'down'):void;canUp:boolean;canDown:boolean};
function useRowFocus(focus:boolean,onFocused:()=>void){
 const trigger=React.useRef<React.ComponentRef<typeof View>>(null);
 React.useEffect(()=>{
  if(!focus)return;
  focusAccessibility(trigger);
  onFocused();
 },[focus,onFocused]);
 return trigger;
}
type ReorderActionEvent={nativeEvent:{actionName:string}};
function rowReorderActions(reorder:boolean,canUp:boolean,canDown:boolean,name:string,t:ReturnType<typeof useMobileLanguage>['t']){
 if(!reorder)return undefined;
 return [...(canUp?[{name:'moveUp',label:t('Move {value1} up',{value1:name})}]:[]),...(canDown?[{name:'moveDown',label:t('Move {value1} down',{value1:name})}]:[])];
}
function applyRowReorder(event:ReorderActionEvent,canUp:boolean,canDown:boolean,onReorder:(direction:'up'|'down')=>void){
 if(event.nativeEvent.actionName==='moveUp'&&canUp)onReorder('up');
 if(event.nativeEvent.actionName==='moveDown'&&canDown)onReorder('down');
}
function Grip({dark,name,busy,onMove}:{dark:boolean;name:string;busy:boolean;onMove():void}){
 const {t}=useMobileLanguage(),colors=palette(dark);
 const [focus,setFocus]=useState(false);
 const onGripLayout=useContext(GripLayoutContext);
 // Report this grip's rect (relative to the row wrapper, which registers the
 // row frame in CategoryOrganizer) so drag activation can be gated to the
 // grip only. x/y in the layout event is relative to the row wrapper View.
 const reportLayout=(event:{nativeEvent:{layout:{x:number;y:number;width:number;height:number}}})=>{
  const {x,y,width,height}=event.nativeEvent.layout;
  const bounds:GripBounds={left:x,right:x+width,top:y,bottom:y+height};
  onGripLayout?.(name,bounds);
 };
 return <Pressable accessibilityRole="button" accessibilityLabel={t('Move {value1}',{value1:name})} accessibilityHint={t('Hold and drag to reorder')}
  disabled={busy} onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)} onPress={onMove} onLayout={reportLayout}
  style={{width:48,height:48,alignItems:'center',justifyContent:'center',borderRadius:12,borderWidth:2,borderColor:focus?colors.accent:'transparent'}}>
  <View style={{width:12,flexWrap:'wrap',flexDirection:'row',gap:4}}>{Array.from({length:6},(_,i)=><View key={i} style={{width:4,height:4,borderRadius:2,backgroundColor:colors.boundary}}/>)}</View>
 </Pressable>;
}
function InsertionGap({dark,zone}:{dark:boolean;zone:CategoryPlacement|null}){
 if(!zone||zone==='inside')return null;
 const edge=zone==='before'?{top:0}:{bottom:0};
 return <View pointerEvents="none" style={{position:'absolute',left:4,right:4,height:4,borderRadius:2,backgroundColor:palette(dark).accent,...edge}}/>;
}

function Row({dark,row,parent,saveIcon,onMove,expanded,filtering,highlight,reorder,busy,focus,onFocused,onSelect,onToggle,onReorder,canUp,canDown}:RowProps){
 const {t}=useMobileLanguage(),colors=palette(dark),name=row.category.name;
 const trigger=useRowFocus(focus,onFocused);
 const zone=highlight?.zone??null;
 const accessibilityActions=rowReorderActions(reorder,canUp,canDown,name,t);
 const inside=zone==='inside';
 return <View style={{borderBottomWidth:1,borderColor:colors.border}}>
  <InsertionGap dark={dark} zone={zone}/>
  <View style={{flexDirection:'row',alignItems:'center',minHeight:68,borderWidth:2,borderRadius:12,borderColor:inside?colors.accent:'transparent',backgroundColor:inside?colors.selection:undefined}}>
   <CategoryIcon dark={dark} category={row.category} parent={parent} disabled={busy} save={saveIcon}/>
   <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t('Manage {value1}',{value1:name})} accessibilityHint={reorder?t('Hold the grip and drag to reorder'):undefined} accessibilityActions={accessibilityActions} onAccessibilityAction={event=>applyRowReorder(event,canUp,canDown,onReorder)} disabled={busy} onPress={onSelect}
    style={{minHeight:56,flex:1,paddingLeft:12+Math.min(row.depth,2)*18,paddingVertical:10,justifyContent:'center'}}>
    <Text style={{...pulseText.amount,color:colors.text}}>{name}</Text>
    {row.depth>0&&<Text style={{...pulseText.support,color:colors.muted}}>{row.path.slice(0,-1).join(' / ')}</Text>}
   </Pressable>
   {row.hasChildren&&!filtering?<ExpandBranch {...{dark,name,expanded,onToggle}}/>:null}
   {reorder&&<Grip {...{dark,name,busy,onMove}}/>}
  </View>
 </View>;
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
  <TextInput accessibilityLabel={translateUi("Rename or merge into")} value={target} maxLength={80} editable={!busy} onChangeText={onTarget} style={{minHeight:48,borderWidth:1,borderRadius:8,paddingHorizontal:12,color:palette(dark).text,borderColor:palette(dark).inputBorder,...pulseText.body}}/>
  <Action dark={dark} label={translateUi("Preview changes")} disabled={busy||!ready} onPress={onInspect}/>
  {preview?<CleanupPreview dark={dark} preview={preview} busy={busy} onApply={onApply}/>:null}
 </View>;
}
function CleanupPreview({dark,preview,busy,onApply}:{dark:boolean;preview:Preview;busy:boolean;onApply():void}){
  const {t:translateUi}=useMobileLanguage();

 const copy=organizerCopy(useMobileLanguage().language);
 const choice=preview.operationId?preview.source:preview.survivor;
 const count=Object.values(preview.budget).reduce((sum,value)=>sum+value,0);
 return <View accessibilityLiveRegion="polite">
  {choice&&<CategoryTile dark={dark} category={choice}/>}
  {!!preview.aliases?.length&&<Copy dark={dark}>{copy('aliases')} · {preview.aliases.join(', ')}</Copy>}
  {!!preview.children?.length&&<Copy dark={dark}>{copy('children')} · {preview.children.map(child=>child.name).join(', ')}</Copy>}
  <Copy dark={dark}>{translateUi('Transactions: {transactions} · Budget entries: {budget}. They will move from {from} to {to}.',{transactions:preview.transactions,budget:count,from:preview.from,to:preview.to})}</Copy>
  {preview.conflicts.length?<Copy dark={dark} error>{translateUi("Budget conflicts:")} {preview.conflicts.join(', ')}{translateUi(". Resolve these before merging.")}</Copy>:<Action dark={dark} label={translateUi("Confirm changes")} disabled={busy} onPress={onApply}/>}
 </View>;
}
function MergeReversal({dark,operation,preview,busy,review,apply,cancel}:{
 dark:boolean;operation?:string;preview:Preview|null;busy:boolean;review():void;apply():void;cancel():void;
}){
 const {t,language}=useMobileLanguage();
 if(!operation)return null;
 if(!preview?.operationId)return <Action dark={dark} label={organizerCopy(language)('undo')} variant="disclosure" disabled={busy} onPress={review}/>;
 return <><CleanupPreview dark={dark} preview={preview} busy={busy} onApply={apply}/>
  <Action dark={dark} label={t('Cancel')} disabled={busy} onPress={cancel}/></>;
}

function canDrag(search:string,rows:CategoryRow[]){
 return !search.trim()&&rows.length>1;
}

function filteredRows(rows:CategoryRow[],expanded:Set<string>,search:string) {
 const query=search.trim().toLocaleLowerCase();
 if(!query)return visibleCategoryRows(rows,expanded);
 const names=new Set(rows.filter(row=>row.path.join(' / ').toLocaleLowerCase().includes(query)).flatMap(row=>row.path));
 return rows.filter(row=>names.has(row.category.name));
}
type TreeStep={moveSource:string|null;newParent:string|null|undefined;menu:string|null};
function leaveStep(step:TreeStep&{busy:boolean},{fromParent,fromNew,fromMenu,fromDetail}:{fromParent():void;fromNew():void;fromMenu():void;fromDetail():void}){
 if(step.busy)return;
 if(step.moveSource)fromParent();
 else if(step.newParent!==undefined)fromNew();
 else if(step.menu)fromMenu();
 else fromDetail();
}
type SearchRef=React.RefObject<React.ComponentRef<typeof TextInput>|null>;
function DirectorySearch({dark,search,setSearch,searchRef}:{dark:boolean;search:string;setSearch(value:string):void;searchRef:SearchRef}){
 const {t}=useMobileLanguage(),p=palette(dark);
 return <TextInput ref={searchRef} accessibilityLabel={t('Search categories')} placeholder={t('Search categories')} placeholderTextColor={p.muted} value={search} onChangeText={setSearch} style={{minHeight:48,borderBottomWidth:1,borderColor:p.inputBorder,color:p.text,...pulseText.body}}/>;
}
type DirectoryProps={dark:boolean;busy:boolean;newRoot():void;dragEnabled:boolean};
function DirectoryTools({dark,busy,newRoot,dragEnabled}:DirectoryProps){
 const {t,language}=useMobileLanguage(),p=palette(dark);
 return <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:12,paddingBottom:12}}>
   <Text style={{...pulseText.support,color:p.muted,flexGrow:1,flexShrink:1,flexBasis:176}}>{dragEnabled?organizerCopy(language)('grip'):''}</Text>
   <Pressable accessibilityRole="button" accessibilityLabel={t('New category')} accessibilityState={{disabled:busy}} disabled={busy} onPress={newRoot} android_ripple={{color:p.ripple}}
    style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:18,borderRadius:24,overflow:'hidden',backgroundColor:p.selection,opacity:busy?.6:1}}>
    <PulseIcon name="add" size={20} color={p.accent}/><Text style={{...pulseText.amount,color:p.accent}}>{organizerCopy(language)('add').replace(/^\+ /,'')}</Text>
   </Pressable>
  </View>;
}
function nextSurvivingCategory(visible:CategoryRow[],name?:string){
 if(!name)return visible[0]?.category.name??null;
 const remaining=visible.filter(row=>!row.path.includes(name));
 const index=visible.findIndex(row=>row.category.name===name);
 return remaining[Math.min(index,remaining.length-1)]?.category.name??'';
}
function toggleExpanded(current:Set<string>,name:string){
 const next=new Set(current);
 if(next.has(name))next.delete(name);else next.add(name);
 return next;
}
function TreeStatus({dark,message}:{dark:boolean;message:string}){
 const {t}=useMobileLanguage();
 if(!message)return null;
 return <View accessibilityLiveRegion="polite"><Copy dark={dark}>{systemMessage(t,message)}</Copy></View>;
}
type CategoryListProps={header:React.ReactNode;onMove(name:string):void;saveIcon:RowProps['saveIcon'];treeVersion?:string;dark:boolean;rows:CategoryRow[];visible:CategoryRow[];dragEnabled:boolean;expanded:Set<string>;highlight:DragHighlight;busy:boolean;focus:string;onFocused():void;onSelect(name:string):void;onToggle(name:string):void;onReorder(name:string,direction:'up'|'down'):void;onDrop(name:string,target:string|null,zone:CategoryPlacement):void;onHighlight(value:DragHighlight):void;onHoverExpand(name:string):void;onCancel():void};
function CategoryList({header,dark,onMove,treeVersion,saveIcon,rows,visible,dragEnabled,expanded,highlight,busy,focus,onFocused,onSelect,onToggle,onReorder,onDrop,onHighlight,onHoverExpand,onCancel}:CategoryListProps){
 const byName=useMemo(()=>new Map(rows.map(row=>[row.category.name,row.category])),[rows]);
 const actions=useMemo(()=>siblingActions(rows),[rows]);
 const items=visible.map(row=>{
  const name=row.category.name;
  return <Row key={name} onMove={()=>onMove(name)} saveIcon={saveIcon} parent={byName.get(row.category.parent??'')} dark={dark} row={row} reorder={dragEnabled} expanded={expanded.has(name)} filtering={!dragEnabled} highlight={highlight?.name===name?highlight:null} busy={busy} focus={focus===name} onFocused={onFocused}
   onSelect={()=>onSelect(name)} onToggle={()=>onToggle(name)} canUp={actions.up.has(name)} canDown={actions.down.has(name)}
   onReorder={direction=>onReorder(name,direction)}/>;
 });
 if(!dragEnabled)return <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled">{header}{items}</ScrollView>;
 return <CategoryOrganizer header={header} dark={dark} allRows={rows} treeVersion={treeVersion} busy={busy} rows={visible} onDrop={onDrop} onHighlight={onHighlight} onHoverExpand={onHoverExpand} onCancel={onCancel}>{items}</CategoryOrganizer>;
}
function moveOverlay(name:string|null,focus:string,render:(name:string)=>React.ReactNode){
 if(!name)return {sheet:null,focus,accessibility:'auto' as const};
 return {sheet:render(name),focus:'',accessibility:'no-hide-descendants' as const};
}
type MoveFocus={
 rows:CategoryRow[];visible:CategoryRow[];closeMenus():void;
 setSearch(text:string):void;setExpanded:React.Dispatch<React.SetStateAction<Set<string>>>;
};
function useMoveFocus({rows,visible,closeMenus,setSearch,setExpanded}:MoveFocus){
 const [focus,setFocus]=useState<string|null>('');
 const pendingMove=React.useRef<CategoryRow|undefined>(undefined);
 const searchRef=React.useRef<React.ComponentRef<typeof TextInput>>(null);
 React.useLayoutEffect(()=>{
  const previous=pendingMove.current;
  if(!previous)return;
  pendingMove.current=undefined;
  const current=currentCategoryRow(rows,previous.category);
  if(!current){
   closeMenus();setFocus(null);setSearch('');
   return;
  }
  if(current.path.length!==previous.path.length||current.path.some((part,i)=>part!==previous.path[i]))closeMenus();
  setExpanded(branches=>new Set([...branches,...current.path.slice(0,-1)]));
  if(!visible.includes(current))setSearch('');
  setFocus(current.category.name);
 },[rows]);
 React.useEffect(()=>{
  if(focus===null){searchRef.current?.focus();setFocus('');}
 },[focus]);
 const rememberMove=useCallback((action:TreeMutation,name:string)=>{
  if(action==='move')pendingMove.current=rows.find(row=>row.category.name===name);
 },[rows]);
 return {searchRef,focus:focus??'',setFocus,rememberMove};
}

export function CategoryManager({dark,categories,treeVersion,undoMergeId:operation,onChanged,onCleanup}:{dark:boolean;categories:Category[];treeVersion?:string;undoMergeId?:string;onChanged(from?:string,to?:string):void;onCleanup?(cleanup:CategoryCleanup):Promise<boolean>|void}){
  const {t:translateUi}=useMobileLanguage();

 const service=useContext(CategoryServicesContext),rows=useMemo(()=>categoryRows(categories),[categories]);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set()),[source,setSource]=useState(''),[target,setTarget]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[menu,setMenu]=useState<string|null>(null),[moveSource,setMoveSource]=useState<string|null>(null),[newParent,setNewParent]=useState<string|null|undefined>(undefined),[highlight,setHighlight]=useState<DragHighlight>(null);
 const [search,setSearch]=useState('');
 const saveIcon:RowProps['saveIcon']=async body=>{await service.categoryAction('icon',JSON.stringify(body));onChanged();};
 const reviewUndo=async()=>{
  setBusy(true);setMessage('');
  try{setPreview(categoryReview(JSON.parse(await service.categoryAction('reversal-preview',JSON.stringify({operationId:operation}))),operation));}
  catch(error){setMessage(categoryError(error,'Categories changed or budgets conflict. Preview again.'));onChanged();}
  finally{setBusy(false);}
 };
 const dragEnabled=canDrag(search,rows);
 const visible=useMemo(()=>filteredRows(rows,expanded,search),[rows,expanded,search]),selected=rows.find(row=>row.category.name===source);
 const request=useCallback(async(action:CategoryTreeAction,body:ActionBody|Record<string,unknown>)=>JSON.parse(await service.categoryAction(action,JSON.stringify(body))) as Record<string,unknown>,[service]);
 const closeMenus=useCallback(()=>{setMenu(null);setMoveSource(null);setSource('');},[]);
 const reveal=useCallback((name?:string|null)=>{
  const destination=rows.find(row=>row.category.name===name);
  if(destination)setExpanded(current=>new Set([...current,...destination.path]));
 },[rows]);
 const closeNewCategory=useCallback(()=>setNewParent(undefined),[]);
 const {searchRef,focus,setFocus,rememberMove}=useMoveFocus({rows,visible,closeMenus,setSearch,setExpanded});
 const mutateTree=useCallback((action:TreeMutation,body:ActionBody)=>{
  const refresh=()=>{
   rememberMove(action,body.name);
   onChanged();
  };
  return mutateCategory({request,treeVersion,setBusy,setMessage,onChanged:refresh,closeMenus,reveal},action,body);
 },[closeMenus,onChanged,request,reveal,treeVersion,rememberMove]);
 const create=useCallback((name:string,parent:string|null)=>createCategory({request,treeVersion,setBusy,setMessage,onChanged,closeMenus,closeNewCategory,reveal},name,parent),[closeMenus,closeNewCategory,onChanged,request,reveal,treeVersion]);
 const moveTo=useCallback((targetName:string|null,zone:CategoryPlacement)=>moveCategory({rows,moveSource,setMessage,setMoveSource,mutateTree},targetName,zone),[moveSource,mutateTree,rows]);
 const siblingMove=useCallback((name:string,direction:'up'|'down')=>moveSibling(rows,name,direction,mutateTree),[mutateTree,rows]);
 const remove=(name:string)=>removeCategory(translateUi,rows,name,(action,body)=>{
  setFocus(nextSurvivingCategory(visible,name));
  return mutateTree(action,body);
 });
 const inspect=useCallback(()=>inspectCategory({service,source,target,treeVersion,setBusy,setMessage,setPreview}),[service,source,target,treeVersion]);
 const apply=useCallback(()=>applyCategoryCleanup({service,preview,onCleanup,setBusy,setMessage,setPreview,setTarget,setSource,onChanged}),[onChanged,onCleanup,preview,service]);
 const restore=useCallback((name:string)=>restoreCategory({request,treeVersion,setBusy,setMessage,onChanged,closeMenus},name),[closeMenus,onChanged,request,treeVersion]);
 const select=(name:string)=>{setSource(name);setTarget(name);setPreview(null);setMenu(null);setMessage('');};
 const handleDrop=useCallback((name:string,targetName:string|null,zone:CategoryPlacement)=>dropCategory({rows,name,targetName,zone,mutateTree,setHighlight}),[mutateTree,rows]);
 const toggle=(name:string)=>setExpanded(current=>toggleExpanded(current,name));
 const status=<TreeStatus {...{dark,message}}/>;
 const back=()=>{
  leaveStep({moveSource,newParent,menu,busy},{fromParent:()=>{setFocus(moveSource??'');setMoveSource(null);},fromNew:()=>setNewParent(undefined),fromMenu:()=>setMenu(null),fromDetail:()=>{
   setFocus(source);setSource('');setPreview(null);
  }});
 };
 const openEditor=(title:string,children:React.ReactNode)=><DetailModal dark={dark} title={title} compactClose fullScreen closeLabel={translateUi('Back')} onClose={back}>{children}{status}</DetailModal>;
 if(newParent!==undefined)return openEditor(translateUi('New category'),<NewCategoryForm dark={dark} parent={newParent} busy={busy} onCancel={back} onCreate={create}/>);
 const move=moveOverlay(moveSource,focus,origin=>openEditor(translateUi('Parent category'),<MoveChoices dark={dark} name={origin} rows={rows} busy={busy} onMove={(name,zone)=>{void moveTo(name,zone);}}/>));
 if(selected){
  if(move.sheet)return move.sheet;
  const name=selected.category.name;
  if(menu)return openEditor(name,<><Action dark={dark} label={translateUi('Add subcategory under {value1}',{value1:name})} onPress={()=>{setNewParent(name);setMenu(null);}}/>
   <Action dark={dark} label={translateUi('Rename or merge {value1}',{value1:name})} onPress={()=>select(name)}/>
   <Action dark={dark} variant="danger" label={translateUi('Remove {value1}',{value1:name})} onPress={()=>{setMenu(null);remove(name);}}/></>);
  return openEditor(name,<><Copy dark={dark}>{translateUi('Parent category')}</Copy>
   <Action dark={dark} variant="selector" label={translateUi('Move {value1}',{value1:name})} text={selected.path.slice(0,-1).join(' / ')||translateUi('Top level')} disabled={busy} onPress={()=>setMoveSource(name)}/>
   <CleanupEditor dark={dark} source={source} target={target} busy={busy} preview={preview} onTarget={value=>{setTarget(value);setPreview(null);}} onInspect={()=>{void inspect();}} onApply={()=>{void apply();}}/>
   <Action dark={dark} label={translateUi('More actions for {value1}',{value1:name})} disabled={busy} onPress={()=>setMenu(name)}/></>);
 }
 const header=<>
  <DirectoryTools {...{dark,busy,dragEnabled}} newRoot={()=>setNewParent(null)}/>
  <MergeReversal {...{dark,operation,preview,busy,apply}} review={reviewUndo} cancel={()=>setPreview(null)}/>
  {status}
 </>;
 return <>
 <View style={{flex:1,gap:12}} importantForAccessibility={move.accessibility}>
  <DirectorySearch {...{dark,search,setSearch,searchRef}}/>
  <CategoryList header={header} dark={dark} onMove={setMoveSource} saveIcon={saveIcon} treeVersion={treeVersion} rows={rows} visible={visible} dragEnabled={dragEnabled} expanded={expanded} highlight={highlight} busy={busy} focus={move.focus} onFocused={()=>setFocus('')} onSelect={select} onToggle={toggle} onReorder={(name,direction)=>{void siblingMove(name,direction);}} onDrop={(name,targetName,zone)=>{void handleDrop(name,targetName,zone);}} onHighlight={setHighlight} onHoverExpand={reveal} onCancel={()=>setHighlight(null)}/>
  <RemovedCategories {...{dark,categories,treeVersion,busy,setMessage,onChanged}} onRestore={restore}
   onEmpty={()=>setFocus(nextSurvivingCategory(visible))}/>
 </View>
 {move.sheet}
 </>;
}
