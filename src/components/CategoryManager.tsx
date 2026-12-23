import { isMessageKey, systemMessage, type MessageKey } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import {useCallback,useDeferredValue,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent,KeyboardEvent,MouseEvent,PointerEvent as ReactPointerEvent,TouchEvent} from 'react';
import {ChevronDown,ChevronRight,GripVertical,Move,Trash2} from 'lucide-react';
import type {LedgerApi} from '../domain/api';
import {LedgerApiError} from '../domain/api';
import {categoryBranchSize,categoryDestination,categoryRows,currentCategoryRow,visibleCategoryRows} from '../domain/category-tree';
import type {Category,CategoryPlacement,CategoryRow} from '../domain/category-tree';
import {useCategorySnapshot} from './useCategorySnapshot';
import {focusGrip,useCategoryDrag} from './useCategoryDrag';

import {CategoryIcon,CategoryTile} from './CategoryIcon';
import {RemovedCategories} from './RemovedCategories';
import {categoryReview,organizerCopy,reviewedChange,type CategoryReview as Preview} from '../../shared/category-organizer';
import type {IconEditorProps} from '../../shared/icon-chooser';
import './category-organizer.css';
type ActionPanel={kind:'add'|'move';name:string|null};
type CategoryAction='add'|'move'|'rename'|'remove';
type CategoryManagerProps={api:LedgerApi;categories?:Category[];treeVersion?:string;undoMergeId?:string;onChanged?(from?:string,to?:string):void|Promise<void>};

const categoryStatus = {
 created:'Category created.', moved:'Category moved.', removed:'Category removed.',
 updated:'Category updated.',
 changed:'Categories changed while you were editing. The list was refreshed; review the action and try again.',
} as const satisfies Record<string, MessageKey>;

function isConflict(error:unknown) { return error instanceof LedgerApiError&&error.status===409; }
function errorCopy(error:unknown,fallback:string) { return isConflict(error)?categoryStatus.changed:error instanceof Error&&isMessageKey(error.message)?error.message:fallback; }
function removedCategories(categories:Category[]=[]) { return categories.filter(category=>category.archived&&category.restorable!==false); }
function budgetRecords(preview:Preview|null) { return preview?Object.values(preview.budget).reduce((sum,count)=>sum+count,0):0; }
function pathLabel(row:CategoryRow) { return row.path.join(' / '); }

function ActionMenu({row,onAction}:{row:CategoryRow;onAction:(kind:CategoryAction)=>void}) {
  const { t } = useWebLanguage();
 return <div className="category-action-menu" role="menu" aria-label={t('Actions for {name}',{name:row.category.name})}>
  <button type="button" role="menuitem" onClick={()=>onAction('add')}>{t("Add subcategory")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('move')}><Move size={15} aria-hidden="true" />{t("Move to…")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('rename')}>{t("Rename or merge…")}</button>
  <button type="button" role="menuitem" className="category-danger-action" onClick={()=>onAction('remove')}><Trash2 size={15} aria-hidden="true" />{t("Remove category")}</button>
 </div>;
}
function CategoryTreeToggle({row,expanded,onToggle}:{row:CategoryRow;expanded:boolean;onToggle():void}) {
 const { t } = useWebLanguage();
 if(!row.hasChildren)return null;
 const label=t(expanded?'Collapse {name}':'Expand {name}',{name:row.category.name});
 const Chevron=expanded?ChevronDown:ChevronRight;
 return <button type="button" className="category-tree-toggle" aria-label={label} aria-expanded={expanded} onClick={onToggle}><Chevron size={20} aria-hidden="true"/></button>;
}

function NewCategoryForm({parent,onSubmit,onCancel,busy}:{parent:string|null;onSubmit(name:string,parent:string|null):Promise<void>;onCancel():void;busy:boolean}) {
  const { t } = useWebLanguage();
 const [name,setName]=useState('');
 const id=useId();
 const submit=async(event:Pick<FormEvent,'preventDefault'>)=>{event.preventDefault();const value=name.trim();if(!busy&&value)await onSubmit(value,parent);};
 return <div className="category-inline-form" onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter'&&event.target instanceof HTMLInputElement)void submit(event);}}>
  {name.trim()&&<CategoryTile category={{name:name.trim()}}/>}
  <label htmlFor={id}>{t("New category name")}<input id={id} aria-label={t("New category name")} maxLength={80} value={name} disabled={busy} onChange={event=>setName(event.target.value)} autoFocus /></label>
  <p className="category-form-hint">{parent?t('Goes inside {parent}.',{parent}):t('Not inside another category.')}</p>
  <div className="category-form-actions"><button type="button" onClick={event=>{void submit(event);}} disabled={busy||!name.trim()}>{t("Create category")}</button><button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button></div>
 </div>;
}

function MoveForm({rows,name,onMove,onCancel,busy}:{rows:CategoryRow[];name:string;onMove(destination:{parent:string|null;before:string|null}):Promise<void>;onCancel():void;busy:boolean}) {
  const { t } = useWebLanguage();
 const [target,setTarget]=useState('');
 const [placement,setPlacement]=useState<'inside'|'before'|'after'>('inside');
 const candidates=rows.filter(row=>!row.path.includes(name));
 const destination=categoryDestination(rows,name,target||null,target?placement:'inside');
 const submit=async(event:Pick<FormEvent,'preventDefault'>)=>{event.preventDefault();if(destination)await onMove(destination);};
 return <div className="category-inline-form category-move-form">
  <label>{t("Move to")}<select autoFocus className="category-destination" value={target} disabled={busy} onChange={event=>setTarget(event.target.value)}><option value="">{t("Top level")}</option>{candidates.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}</select></label>
  {target?<label>{t("Place")}<select value={placement} disabled={busy} onChange={event=>setPlacement(event.target.value as typeof placement)}><option value="inside">{t("Inside this category")}</option><option value="before">{t("Before this category")}</option><option value="after">{t("After this category")}</option></select></label>:null}
  <div className="category-form-actions"><button type="button" onClick={event=>{void submit(event);}} disabled={busy||!destination}>{t("Move category")}</button><button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button></div>
 </div>;
}

function CategoryTreeRow({row,parent,saveIcon,busy,expanded,menuOpen,dragging,dropPlacement,dropInvalid,onToggle,onMenu,onAction,onContextMenu,onKeyDown,onPointerDown,onTouchStart}:{row:CategoryRow;parent?:Category;saveIcon:IconEditorProps['save'];busy:boolean;expanded:boolean;menuOpen:boolean;dragging:boolean;dropPlacement:CategoryPlacement|null;dropInvalid:boolean;onToggle():void;onMenu():void;onAction:(kind:CategoryAction)=>void;onContextMenu(event:MouseEvent<HTMLDivElement>):void;onKeyDown(event:KeyboardEvent<HTMLDivElement>):void;onPointerDown(event:ReactPointerEvent<HTMLDivElement>):void;onTouchStart(event:TouchEvent<HTMLDivElement>):void}) {
 const { t,language } = useWebLanguage();
 const copy=organizerCopy(language);
 return <div data-category-name={row.category.name} className={`category-tree-row ${dragging?'is-dragging':''} ${dropPlacement?`is-drop-${dropPlacement}`:''} ${dropInvalid?'is-drop-invalid':''}`} role="treeitem" aria-level={row.depth+1} aria-expanded={row.hasChildren?expanded:undefined} style={{'--category-depth':row.depth} as React.CSSProperties} onContextMenu={onContextMenu} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onTouchStart={onTouchStart} tabIndex={0}>
  <div className="category-tree-row-main">
   <CategoryIcon category={row.category} parent={parent} disabled={busy} save={saveIcon}/>
   <button type="button" className="category-row-label" disabled={busy} aria-label={t('More actions for {value1}',{value1:row.category.name})} aria-expanded={menuOpen} onClick={onMenu}>
    <span>{row.category.name}</span>{row.depth>0&&<small>{row.path.slice(0,-1).join(' / ')}</small>}
   </button>
   <CategoryTreeToggle row={row} expanded={expanded} onToggle={onToggle}/>
   <button type="button" className="category-grip" disabled={busy} aria-label={copy('move')+' '+row.category.name} title={t('Move to…')} onClick={()=>onAction('move')}><GripVertical size={22} aria-hidden="true"/></button>
  </div>
  {menuOpen?<ActionMenu row={row} onAction={onAction}/>:null}
 </div>;
}

function useManagerSnapshot({api,categories,treeVersion,undoMergeId}:CategoryManagerProps) {
 const source=useCategorySnapshot(api,categories,treeVersion,undoMergeId);
 // Let Accounts paint before mounting cached rows. Picker data is already in view.
 const showTree=useDeferredValue(true,source.provided);
 return showTree||!source.loading?source:{...source,snapshot:null};
}

export function CategoryManager(props:CategoryManagerProps) {
 const {api,onChanged}=props;
 const {t,language}=useWebLanguage();
 const copy=organizerCopy(language);
 const {provided,snapshot,loading,error,setError,load}=useManagerSnapshot(props);
 const [message,setMessage]=useState('');
 const returnFocus=useRef<{source:Category;after?:CategoryRow[]}|null>(null);
 const newCategory=useRef<HTMLButtonElement>(null);
 const [search,setSearch]=useState('');
 const [expanded,setExpanded]=useState<Set<string>>(new Set()),[menu,setMenu]=useState<string|null>(null),[panel,setPanel]=useState<ActionPanel|null>(null);
 const [busy,setBusy]=useState(false),[legacySource,setLegacySource]=useState(''),[legacyTarget,setLegacyTarget]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[mergeOpen,setMergeOpen]=useState(false);
 const sourceId=useId(),targetId=useId();
 const mergeTargetRef=useRef<HTMLInputElement>(null);
 const treeVersion=snapshot?.treeVersion,operation=snapshot?.undoMergeId;

 const rows=useMemo(()=>categoryRows(snapshot?.categories??[]),[snapshot]);
 const byName=useMemo(()=>new Map(rows.map(row=>[row.category.name,row.category])),[rows]);
 const query=search.trim().toLocaleLowerCase();
 const visible=useMemo(()=>query?rows.filter(row=>pathLabel(row).toLocaleLowerCase().includes(query)):visibleCategoryRows(rows,expanded),[expanded,rows,query]);
 const archivedCategories=removedCategories(snapshot?.categories);
 const reveal=useCallback((name:string|null)=>{
  const row=rows.find(item=>item.category.name===name);
  if(row)setExpanded(current=>new Set([...current,...row.path]));
 },[rows]);

 const post=useCallback(async<T,>(path:string,body:unknown)=>api<T>(`/api/categories/${path}`,{method:'POST',body:JSON.stringify(body)}),[api]);
 const finish=useCallback((from?:string,to?:string)=>{onChanged?.(from,to);},[onChanged]);
 const refreshAfterConflict=useCallback(async()=>{if(!provided)await load(false);else onChanged?.();},[load,onChanged,provided]);
 const mutationError=useCallback(async(error:unknown,fallback:string)=>{if(isConflict(error))await refreshAfterConflict();setMessage(errorCopy(error,fallback));},[refreshAfterConflict]);

 const reload=async()=>{if(provided)await onChanged?.();else await load(false);};
 const saveIcon:IconEditorProps['save']=async body=>{await post('icon',body);await reload();};
 const create=async(name:string,parent:string|null)=>{
  setBusy(true);setMessage('');setError('');
  try { await post('create',{name,parent,...(treeVersion?{treeVersion}:{})});setPanel(null);setMenu(null);setMessage(categoryStatus.created);await reload();reveal(parent); }
  catch(error){await mutationError(error,'Could not create category. Check the name and try again.');}
  finally{setBusy(false);}
 };
 const move=async(name:string,destination:{parent:string|null;before:string|null})=>{
  setBusy(true);setMessage('');
  const source=byName.get(name);
  if(source)returnFocus.current={source,after:provided?rows:undefined};
  try { await post('move',{name,...destination,...(treeVersion?{treeVersion}:{})});setPanel(null);setMenu(null);setMessage(categoryStatus.moved);await reload(); }
  catch(error){
   if(isConflict(error))setPanel(null);
   else if(source)returnFocus.current={source};
   await mutationError(error,'Could not move category. Refresh and try again.');
  }
  finally{setBusy(false);}
 };
 const remove=async(name:string)=>{
  const descendants=rows.filter(row=>row.category.name!==name&&row.path.includes(name)).map(row=>row.category.name);
  const branchSize=categoryBranchSize(rows,name);
  const details=branchSize?' '+t(branchSize===1?'This also removes the {count} active descendant: {names}.':'This also removes the {count} active descendants: {names}.',{count:branchSize,names:descendants.join(', ')}):'';
  if(!window.confirm(t('Remove {name}?{details} You can usually restore a removed category, but not a merged one.',{name,details})))return;
  setBusy(true);setMessage('');
  try { await post('remove',{name,...(treeVersion?{treeVersion}:{})});setMenu(null);setPanel(null);setMessage(categoryStatus.removed);await reload(); }
  catch(error){await mutationError(error,'Could not remove category. Refresh and try again.');}
  finally{setBusy(false);}
 };

 const {tree,drag,pointerDown,touchStart,clickCapture,resetRelease,handling}=useCategoryDrag({
  rows,expanded,treeVersion,busy:busy||Boolean(query),onStart:()=>{setMenu(null);setPanel(null);setMessage('');},
  onExpand:reveal,onMove:(name,destination)=>{void move(name,destination);},onNotice:setMessage,
 });

 useLayoutEffect(()=>{
  const pending=returnFocus.current;
  if(!pending||pending.after===rows||busy||loading||panel)return;
  const row=currentCategoryRow(rows,pending.source);
  if(row&&!visible.includes(row)){
   setSearch('');
   setExpanded(current=>new Set([...current,...row.path.slice(0,-1)]));
   return;
  }
  returnFocus.current=null;
  if(row)focusGrip(tree.current,row.category.name);
  else newCategory.current?.focus();
 },[busy,loading,panel,rows,visible,tree]);
 const cancelPanel=()=>{
  const source=byName.get(panel?.name??menu??'');
  returnFocus.current=source?{source}:null;
  setPanel(null);setMenu(null);
 };
 const inspect=async()=>{
  const from=legacySource,to=legacyTarget.trim();
  if(!from||!to)return;
  if(from===to)return;
  setBusy(true);setMessage('');setPreview(null);
  try {setPreview(categoryReview(await post('preview',{from,to,treeVersion})));}
  catch(error){await mutationError(error,'Could not preview changes. Check the names and try again.');}
  finally{setBusy(false);}
 };
 const apply=async()=>{
  if(!preview)return;
  setBusy(true);setMessage('');
  try {
   const {action,body}=reviewedChange(preview);
   await post(action,body);
   setPreview(null);setLegacySource('');setLegacyTarget('');setMergeOpen(false);
   setMessage(categoryStatus.updated);
   if(!provided)await load(false);
   if(preview.operationId)finish();else finish(preview.from,preview.to);
  }
  catch(error){
   // The change may be saved even though its reply was lost.
   if(!isConflict(error))await refreshAfterConflict();
   await mutationError(error,'Categories changed or budgets conflict. Preview again.');setPreview(null);
  }
  finally{setBusy(false);}
 };

 const reviewUndo=async()=>{
  setBusy(true);setMessage('');setPreview(null);
  try{setPreview(categoryReview(await post('reversal-preview',{operationId:operation}),operation));}
  catch(error){await mutationError(error,'Categories changed or budgets conflict. Preview again.');}
  finally{setBusy(false);}
 };
 const handleAction=(name:string,kind:CategoryAction)=>{
  if(busy)return;
  if(kind==='add'){setPanel({kind:'add',name});setMenu(null);return;}
  if(kind==='move'){setPanel({kind:'move',name});setMenu(null);return;}
  if(kind==='rename'){setLegacySource(name);setLegacyTarget('');setPreview(null);setMergeOpen(true);setMenu(null);window.setTimeout(()=>mergeTargetRef.current?.focus(),0);return;}
  if(kind==='remove'){void remove(name);return;}

 };
 const handleContext=(event:MouseEvent<HTMLDivElement>,name:string)=>{event.preventDefault();if(handling())return;setMenu(name);setPanel(null);};
 const handleKey=(event:KeyboardEvent<HTMLDivElement>,name:string)=>{const shiftF10=event.key==='F10'&&event.shiftKey;if(event.key==='ContextMenu'||shiftF10){event.preventDefault();setMenu(name);}};
 const previousVersion=useRef(treeVersion);
 useLayoutEffect(()=>{
  const changed=previousVersion.current!==treeVersion;
  previousVersion.current=treeVersion;
  if(changed&&panel?.kind==='move'&&!busy){
   cancelPanel();setMessage(categoryStatus.changed);
  }
 },[treeVersion]);
 const targetRow=rows.find(row=>row.category.name===drag?.target);
 const budget=budgetRecords(preview);

 if(loading&&!snapshot)return <section className="category-manager" aria-label={t("Manage categories")}><p role="status">{t("Loading categories…")}</p></section>;
 if(error&&!snapshot)return <section className="category-manager" aria-label={t("Manage categories")}><div role="alert"><p>{systemMessage(t,error)}</p><button type="button" className="outline-button" onClick={()=>{void load();}}>{t("Retry")}</button></div></section>;

 return <section className="category-manager" aria-label={t("Manage categories")} onKeyDown={event=>{
  if(event.key==='Enter'&&event.target instanceof HTMLInputElement)event.preventDefault();
  if(event.key==='Escape'&&(panel||menu)&&!busy){event.stopPropagation();cancelPanel();}
 }}>
  <div className="category-manager-heading"><div><h2>{t("Categories")}</h2><p>{copy('grip')}</p></div><button ref={newCategory} type="button" className="outline-button" disabled={busy} onClick={()=>{setPanel({kind:'add',name:null});setMenu(null);}}>{t("New category")}</button></div>
  {rows.length>0&&<label className="organizer-search"><span>{t('Search categories')}</span><input type="search" value={search} disabled={busy} aria-label={t("Search categories")} placeholder={t("Search categories")} onChange={event=>{setSearch(event.target.value);setPanel(null);setMenu(null);}}/></label>}
  {panel?.kind==='add'&&panel.name===null?<NewCategoryForm parent={null} onSubmit={create} onCancel={cancelPanel} busy={busy}/>:null}
  {rows.length===0?<div className="category-empty-state"><strong>{t("No categories yet.")}</strong><span>{t("Create a category to start organizing your ledger.")}</span></div>:<div ref={tree} className="category-tree" role="tree" onPointerDownCapture={resetRelease} onClickCapture={clickCapture} aria-label={t("Active categories")}>
   {visible.map(row=><div key={row.category.name} className="category-tree-item">
    <CategoryTreeRow row={row} busy={busy} parent={byName.get(row.category.parent??'')} saveIcon={saveIcon} expanded={expanded.has(row.category.name)} menuOpen={menu===row.category.name} dragging={drag?.name===row.category.name} dropPlacement={drag?.target===row.category.name?drag.placement:null} dropInvalid={Boolean(drag?.target===row.category.name&&drag.invalid)} onToggle={()=>{setExpanded(current=>{const next=new Set(current);if(next.has(row.category.name))next.delete(row.category.name);else next.add(row.category.name);return next;});}} onMenu={()=>{setMenu(current=>current===row.category.name?null:row.category.name);setPanel(null);}} onAction={kind=>handleAction(row.category.name,kind)} onContextMenu={event=>handleContext(event,row.category.name)} onKeyDown={event=>handleKey(event,row.category.name)} onPointerDown={event=>pointerDown(event,row.category.name)} onTouchStart={event=>touchStart(event,row.category.name)} />
    {panel?.kind==='add'&&panel.name===row.category.name?<NewCategoryForm parent={row.category.name} onSubmit={create} onCancel={cancelPanel} busy={busy}/>:null}
    {panel?.kind==='move'&&panel.name===row.category.name?<MoveForm rows={rows} name={row.category.name} onMove={destination=>move(row.category.name,destination)} onCancel={cancelPanel} busy={busy}/>:null}
   </div>)}
   {drag&&<div className="category-lift" role="status">
    <strong>{drag.name}</strong>
    <span>{drag.invalid?t('Dragging {name}. Drop before, inside, after, or on Top level. Press Escape to cancel.',{name:drag.name}):targetRow?copy(drag.placement)+' · '+pathLabel(targetRow):t('Top level')}</span>
   </div>}
   {drag?<div data-category-root-drop="true" className={drag.overRoot?"category-root-drop is-drop-target":"category-root-drop"}>{t("Drop at top level")}</div>:null}
  </div>}

  {operation&&!preview?.operationId&&<button type="button" className="text-button" disabled={busy} onClick={()=>{void reviewUndo();}}>{copy('undo')}</button>}
  {preview?.operationId&&<div className="category-preview" aria-live="polite">
   <strong>{preview.source&&<CategoryTile category={preview.source}/>} {copy('undo')}</strong>
   <p>{t('Transactions: {transactions} · Budget entries: {budget}. They will move from {from} to {to}.',{transactions:preview.transactions,budget,from:preview.from,to:preview.to})}</p>
   <button type="button" disabled={busy} onClick={()=>{void apply();}}>{t("Confirm changes")}</button>
   <button type="button" disabled={busy} onClick={()=>setPreview(null)}>{t("Cancel")}</button>
  </div>}

  <details className="category-merge-panel" aria-label={t("Rename or merge categories")} open={mergeOpen} onToggle={event=>setMergeOpen(event.currentTarget.open)}>
   <summary>{t("Rename or merge")}</summary><p>{t("Preview the records and budget changes before confirming.")}</p>
   <label htmlFor={sourceId}>{t("Category to manage")}<select id={sourceId} value={legacySource} disabled={busy||!rows.length} onChange={event=>{setLegacySource(event.target.value);setPreview(null);}}><option value="">{t("Choose a category")}</option>{rows.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}</select></label>
   <label htmlFor={targetId}>{t("Rename or merge into")}<input id={targetId} ref={mergeTargetRef} value={legacyTarget} maxLength={80} disabled={busy} onChange={event=>{setLegacyTarget(event.target.value);setPreview(null);}} /></label>
   <button type="button" className="outline-button" disabled={busy||!legacySource||!legacyTarget.trim()||legacySource===legacyTarget.trim()} onClick={()=>{void inspect();}}>{t("Preview changes")}</button>
   {preview&&!preview.operationId?<div className="category-preview" aria-live="polite">
    {preview.survivor&&<strong><CategoryTile category={preview.survivor}/> {preview.to}</strong>}
    {!!preview.aliases?.length&&<p>{copy('aliases')} · {preview.aliases.join(', ')}</p>}
    {!!preview.children?.length&&<p>{copy('children')} · {preview.children.map(child=>child.name).join(', ')}</p>}
    <p>{t('Transactions: {transactions} · Budget entries: {budget}. They will move from {from} to {to}.',{transactions:preview.transactions,budget,from:preview.from,to:preview.to})}</p>{preview.conflicts.length?<p role="alert">{t("Budget conflicts:")} {preview.conflicts.join(', ')}{t(". Resolve these before merging.")}</p>:<button type="button" className="outline-button" disabled={busy} onClick={()=>{void apply();}}>{t("Confirm changes")}</button>}</div>:null}
  </details>

  <RemovedCategories categories={archivedCategories} treeVersion={treeVersion} fallback={newCategory}
    busy={busy} setBusy={setBusy} setMessage={setMessage} post={post} reload={reload}/>
  {message?<p role="status" className="category-status">{systemMessage(t,message)}</p>:null}
  {error?<p role="alert" className="category-status">{systemMessage(t,error)}</p>:null}
 </section>;
}
