import { systemMessage, type MessageKey } from '../../shared/i18n';
import { useWebLanguage } from '../i18n/web-language';
import {useCallback,useId,useMemo,useRef,useState} from 'react';
import type {FormEvent,KeyboardEvent,MouseEvent,PointerEvent as ReactPointerEvent,TouchEvent} from 'react';
import {ArrowDown,ArrowUp,ChevronDown,ChevronRight,MoreHorizontal,Move,RotateCcw,Trash2} from 'lucide-react';
import type {LedgerApi} from '../domain/api';
import {LedgerApiError} from '../domain/api';
import {categoryBranchSize,categoryDestination,categoryRows,categorySiblingMove,visibleCategoryRows} from '../domain/category-tree';
import type {Category,CategoryPlacement,CategoryRow} from '../domain/category-tree';
import {useCategorySnapshot} from './useCategorySnapshot';
import {useCategoryDrag} from './useCategoryDrag';

type Preview={from:string;to:string;transactions:number;budget:Record<string,number>;conflicts:string[];version:string};
type ActionPanel={kind:'add'|'move';name:string|null};
type CategoryAction='add'|'move'|'rename'|'remove'|'up'|'down';
type CategoryManagerProps={api:LedgerApi;categories?:Category[];treeVersion?:string;onChanged?(from?:string,to?:string):void};

const categoryStatus = {
 created:'Category created.', moved:'Category moved.', removed:'Category removed.',
 restored:'Category restored.', updated:'Category updated.',
 top:'Category is already at the top of its level.', bottom:'Category is already at the bottom of its level.',
} as const satisfies Record<string, MessageKey>;

function isConflict(error:unknown) { return error instanceof LedgerApiError&&error.status===409; }
function errorCopy(error:unknown,fallback:string) { return isConflict(error)?'Categories changed while you were editing. The list was refreshed; review the action and try again.':error instanceof Error&&error.message?error.message:fallback; }
function pathLabel(row:CategoryRow) { return row.path.join(' / '); }

function ActionMenu({row,onAction}:{row:CategoryRow;onAction:(kind:CategoryAction)=>void}) {
  const { t } = useWebLanguage();
 return <div className="category-action-menu" role="menu" aria-label={t('Actions for {name}',{name:row.category.name})}>
  <button type="button" role="menuitem" onClick={()=>onAction('add')}>{t("Add subcategory")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('up')}><ArrowUp size={15} aria-hidden="true" />{t("Move up")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('down')}><ArrowDown size={15} aria-hidden="true" />{t("Move down")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('move')}><Move size={15} aria-hidden="true" />{t("Move to…")}</button>
  <button type="button" role="menuitem" onClick={()=>onAction('rename')}>{t("Rename or merge…")}</button>
  <button type="button" role="menuitem" className="category-danger-action" onClick={()=>onAction('remove')}><Trash2 size={15} aria-hidden="true" />{t("Remove category")}</button>
 </div>;
}
function CategoryTreeToggle({row,expanded,onToggle}:{row:CategoryRow;expanded:boolean;onToggle():void}) {
 const { t } = useWebLanguage();
 const hasChildren=row.hasChildren;
 const label=t(hasChildren?(expanded?'Collapse {name}':'Expand {name}'):'{name} has no subcategories',{name:row.category.name});
 return <button type="button" className={`category-tree-toggle ${hasChildren?'':'is-empty'}`} aria-label={label} aria-expanded={hasChildren?expanded:undefined} onClick={hasChildren?onToggle:undefined} tabIndex={hasChildren?0:-1}>{hasChildren?(expanded?<ChevronDown size={16} aria-hidden="true" />:<ChevronRight size={16} aria-hidden="true" />):<span aria-hidden="true" />}</button>;
}

function NewCategoryForm({parent,onSubmit,onCancel,busy}:{parent:string|null;onSubmit(name:string,parent:string|null):Promise<void>;onCancel():void;busy:boolean}) {
  const { t } = useWebLanguage();
 const [name,setName]=useState('');
 const id=useId();
 const submit=async(event:FormEvent)=>{event.preventDefault();const value=name.trim();if(value)await onSubmit(value,parent);};
 return <form className="category-inline-form" onSubmit={event=>{void submit(event);}}>
  <label htmlFor={id}>{t("New category name")}<input id={id} aria-label={t("New category name")} maxLength={80} value={name} disabled={busy} onChange={event=>setName(event.target.value)} autoFocus /></label>
  <p className="category-form-hint">{parent?t('Nested under {parent}.',{parent}):t('Added at the top level.')}</p>
  <div className="category-form-actions"><button type="submit" disabled={busy||!name.trim()}>{t("Create category")}</button><button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button></div>
 </form>;
}

function MoveForm({rows,name,onMove,onCancel,busy}:{rows:CategoryRow[];name:string;onMove(destination:{parent:string|null;before:string|null}):Promise<void>;onCancel():void;busy:boolean}) {
  const { t } = useWebLanguage();
 const [target,setTarget]=useState('');
 const [placement,setPlacement]=useState<'inside'|'before'|'after'>('inside');
 const candidates=rows.filter(row=>!row.path.includes(name));
 const destination=categoryDestination(rows,name,target||null,target?placement:'inside');
 const submit=async(event:FormEvent)=>{event.preventDefault();if(destination)await onMove(destination);};
 return <form className="category-inline-form category-move-form" onSubmit={event=>{void submit(event);}}>
  <label>{t("Move to")}<select className="category-destination" value={target} disabled={busy} onChange={event=>setTarget(event.target.value)}><option value="">{t("Top level")}</option>{candidates.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}</select></label>
  {target?<label>{t("Place")}<select value={placement} disabled={busy} onChange={event=>setPlacement(event.target.value as typeof placement)}><option value="inside">{t("Inside this category")}</option><option value="before">{t("Before this category")}</option><option value="after">{t("After this category")}</option></select></label>:null}
  <div className="category-form-actions"><button type="submit" disabled={busy||!destination}>{t("Move category")}</button><button type="button" className="quiet-button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button></div>
 </form>;
}

function CategoryTreeRow({row,expanded,menuOpen,dragging,dropPlacement,dropInvalid,onToggle,onMenu,onAction,onContextMenu,onKeyDown,onPointerDown,onTouchStart}:{row:CategoryRow;expanded:boolean;menuOpen:boolean;dragging:boolean;dropPlacement:CategoryPlacement|null;dropInvalid:boolean;onToggle():void;onMenu():void;onAction:(kind:CategoryAction)=>void;onContextMenu(event:MouseEvent<HTMLDivElement>):void;onKeyDown(event:KeyboardEvent<HTMLDivElement>):void;onPointerDown(event:ReactPointerEvent<HTMLDivElement>):void;onTouchStart(event:TouchEvent<HTMLDivElement>):void}) {
 const { t } = useWebLanguage();
 return <div data-category-name={row.category.name} className={`category-tree-row ${dragging?'is-dragging':''} ${dropPlacement?`is-drop-${dropPlacement}`:''} ${dropInvalid?'is-drop-invalid':''}`} role="treeitem" aria-level={row.depth+1} aria-expanded={row.hasChildren?expanded:undefined} style={{'--category-depth':row.depth} as React.CSSProperties} onContextMenu={onContextMenu} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onTouchStart={onTouchStart} tabIndex={0}>
  <div className="category-tree-row-main">
   <CategoryTreeToggle row={row} expanded={expanded} onToggle={onToggle}/>
   <button type="button" className="category-row-label" onClick={row.hasChildren?onToggle:undefined} aria-label={row.path.join(' / ')}>{row.category.name}</button>
   <button type="button" className="category-row-more" aria-label={t('More actions for {value1}',{value1:row.category.name})} title={t('More actions for {value1}',{value1:row.category.name})} aria-expanded={menuOpen} onClick={onMenu}><MoreHorizontal size={18} aria-hidden="true" /></button>
  </div>
  {menuOpen?<ActionMenu row={row} onAction={onAction}/>:null}
 </div>;
}

export function CategoryManager({api,categories,treeVersion:providedTreeVersion,onChanged}:CategoryManagerProps) {
  const { t } = useWebLanguage();
 const {provided,snapshot,loading,error,setError,load}=useCategorySnapshot(api,categories,providedTreeVersion);
 const [message,setMessage]=useState('');
 const [expanded,setExpanded]=useState<Set<string>>(new Set()),[menu,setMenu]=useState<string|null>(null),[panel,setPanel]=useState<ActionPanel|null>(null);
 const [busy,setBusy]=useState(false),[legacySource,setLegacySource]=useState(''),[legacyTarget,setLegacyTarget]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[mergeOpen,setMergeOpen]=useState(false);
 const sourceId=useId(),targetId=useId();
 const mergeTargetRef=useRef<HTMLInputElement>(null);
 const treeVersion=snapshot?.treeVersion;

 const rows=useMemo(()=>categoryRows(snapshot?.categories??[]),[snapshot]);
 const visible=useMemo(()=>visibleCategoryRows(rows,expanded),[expanded,rows]);
 const activeCategories=snapshot?.categories.filter(category=>!category.archived)??[];
 const archivedCategories=snapshot?.categories.filter(category=>category.archived&&category.restorable!==false)??[];
 const reveal=useCallback((name:string|null)=>{if(!name)return;setExpanded(current=>new Set(current).add(name));},[]);

 const post=useCallback(async<T,>(path:string,body:unknown)=>api<T>(`/api/categories/${path}`,{method:'POST',body:JSON.stringify(body)}),[api]);
 const finish=useCallback((from?:string,to?:string)=>{onChanged?.(from,to);},[onChanged]);
 const refreshAfterConflict=useCallback(async()=>{if(!provided)await load();else onChanged?.();},[load,onChanged,provided]);
 const mutationError=useCallback(async(error:unknown,fallback:string)=>{if(isConflict(error))await refreshAfterConflict();setMessage(errorCopy(error,fallback));},[refreshAfterConflict]);

 const create=async(name:string,parent:string|null)=>{
  setBusy(true);setMessage('');setError('');
  try { await post('create',{name,parent,...(treeVersion?{treeVersion}:{})});setPanel(null);setMenu(null);setMessage(categoryStatus.created);if(provided)finish();else await load();reveal(parent); }
  catch(error){await mutationError(error,'Could not create category. Check the name and try again.');}
  finally{setBusy(false);}
 };
 const move=async(name:string,destination:{parent:string|null;before:string|null})=>{
  setBusy(true);setMessage('');
  try { await post('move',{name,...destination,...(treeVersion?{treeVersion}:{})});setPanel(null);setMenu(null);setMessage(categoryStatus.moved);if(provided)finish();else await load();reveal(destination.parent); }
  catch(error){await mutationError(error,'Could not move category. Refresh and try again.');}
  finally{setBusy(false);}
 };
 const remove=async(name:string)=>{
  const descendants=rows.filter(row=>row.category.name!==name&&row.path.includes(name)).map(row=>row.category.name);
  const branchSize=categoryBranchSize(rows,name);
  const details=branchSize?' '+t(branchSize===1?'This also removes the {count} active descendant: {names}.':'This also removes the {count} active descendants: {names}.',{count:branchSize,names:descendants.join(', ')}):'';
  if(!window.confirm(t('Remove {name}?{details} Removed categories can be restored when they are eligible.',{name,details})))return;
  setBusy(true);setMessage('');
  try { await post('remove',{name,...(treeVersion?{treeVersion}:{})});setMenu(null);setPanel(null);setMessage(categoryStatus.removed);if(provided)finish();else await load(); }
  catch(error){await mutationError(error,'Could not remove category. Refresh and try again.');}
  finally{setBusy(false);}
 };
 const restore=async(name:string)=>{
  setBusy(true);setMessage('');
  try { await post('restore',{name,...(treeVersion?{treeVersion}:{})});setMessage(categoryStatus.restored);if(provided)finish();else await load(); }
  catch(error){await mutationError(error,'Could not restore this category. Merged categories cannot be restored.');}
  finally{setBusy(false);}
 };
 const siblingMove=async(name:string,direction:'up'|'down')=>{const destination=categorySiblingMove(rows,name,direction);if(destination)await move(name,destination);else setMessage(direction==='up'?categoryStatus.top:categoryStatus.bottom);};

 const {tree,drag,pointerDown,touchStart,clickCapture,handling}=useCategoryDrag({
  rows,expanded,busy,onStart:()=>{setMenu(null);setPanel(null);},
  onExpand:reveal,onMove:(name,destination)=>{void move(name,destination);},onNotice:setMessage,
 });

 const inspect=async()=>{
  const from=legacySource,to=legacyTarget.trim();
  if(!from||!to)return;
  if(from===to)return;
  setBusy(true);setMessage('');setPreview(null);
  try {setPreview(await post<Preview>('preview',{from,to}));}
  catch(error){await mutationError(error,'Could not preview changes. Check the names and try again.');}
  finally{setBusy(false);}
 };
 const apply=async()=>{
  if(!preview)return;
  setBusy(true);setMessage('');
  try {await post('cleanup',{from:preview.from,to:preview.to,version:preview.version});setPreview(null);setLegacySource('');setLegacyTarget('');setMessage(categoryStatus.updated);if(provided)finish(preview.from,preview.to);else {await load();finish(preview.from,preview.to);}}
  catch(error){await mutationError(error,'Categories changed or budgets conflict. Preview again.');setPreview(null);}
  finally{setBusy(false);}
 };

 const handleAction=(name:string,kind:CategoryAction)=>{
  if(kind==='add'){setPanel({kind:'add',name});setMenu(null);return;}
  if(kind==='move'){setPanel({kind:'move',name});setMenu(null);return;}
  if(kind==='rename'){setLegacySource(name);setPreview(null);setMergeOpen(true);setMenu(null);window.setTimeout(()=>mergeTargetRef.current?.focus(),0);return;}
  if(kind==='remove'){void remove(name);return;}
  setMenu(null);void siblingMove(name,kind);
 };
 const handleContext=(event:MouseEvent<HTMLDivElement>,name:string)=>{event.preventDefault();if(handling())return;setMenu(current=>current===name?null:name);setPanel(null);};
 const handleKey=(event:KeyboardEvent<HTMLDivElement>,name:string)=>{const shiftF10=event.key==='F10'&&event.shiftKey;if(event.key==='ContextMenu'||shiftF10){event.preventDefault();setMenu(name);}};
 const budget=preview?Object.values(preview.budget).reduce((sum,count)=>sum+count,0):0;
 const mergeLabel=legacySource?rows.find(row=>row.category.name===legacySource)?.path.join(' / ')??legacySource:t('Choose a category');

 if(loading)return <section className="category-manager" aria-label={t("Manage categories")}><p role="status">{t("Loading categories…")}</p></section>;
 if(error&&!snapshot)return <section className="category-manager" aria-label={t("Manage categories")}><div role="alert"><p>{systemMessage(t,error)}</p><button type="button" className="outline-button" onClick={()=>{void load();}}>{t("Retry")}</button></div></section>;

 return <section className="category-manager" aria-label={t("Manage categories")}>
  <div className="category-manager-heading"><div><h2>{t("Categories")}</h2><p>{t("Keep related spending together. Hold a row to drag it; the row menu has every action.")}</p></div><button type="button" className="outline-button" disabled={busy} onClick={()=>{setPanel({kind:'add',name:null});setMenu(null);}}>{t("New category")}</button></div>
  {panel?.kind==='add'&&panel.name===null?<NewCategoryForm parent={null} onSubmit={create} onCancel={()=>setPanel(null)} busy={busy}/>:null}
  {activeCategories.length===0?<div className="category-empty-state"><strong>{t("No categories yet.")}</strong><span>{t("Create a top-level category to start organizing your ledger.")}</span></div>:<div ref={tree} className="category-tree" role="tree" onClickCapture={clickCapture} aria-label={t("Active categories")}>
   {visible.map(row=><div key={row.category.name} className="category-tree-item">
    <CategoryTreeRow row={row} expanded={expanded.has(row.category.name)} menuOpen={menu===row.category.name} dragging={drag?.name===row.category.name} dropPlacement={drag?.target===row.category.name?drag.placement:null} dropInvalid={Boolean(drag?.target===row.category.name&&drag.invalid)} onToggle={()=>{setExpanded(current=>{const next=new Set(current);if(next.has(row.category.name))next.delete(row.category.name);else next.add(row.category.name);return next;});}} onMenu={()=>{setMenu(current=>current===row.category.name?null:row.category.name);setPanel(null);}} onAction={kind=>handleAction(row.category.name,kind)} onContextMenu={event=>handleContext(event,row.category.name)} onKeyDown={event=>handleKey(event,row.category.name)} onPointerDown={event=>pointerDown(event,row.category.name)} onTouchStart={event=>touchStart(event,row.category.name)} />
    {panel?.kind==='add'&&panel.name===row.category.name?<NewCategoryForm parent={row.category.name} onSubmit={create} onCancel={()=>setPanel(null)} busy={busy}/>:null}
    {panel?.kind==='move'&&panel.name===row.category.name?<MoveForm rows={rows} name={row.category.name} onMove={destination=>move(row.category.name,destination)} onCancel={()=>setPanel(null)} busy={busy}/>:null}
   </div>)}
   {drag?<div data-category-root-drop="true" className={drag.overRoot?"category-root-drop is-drop-target":"category-root-drop"}>{t("Drop at top level")}</div>:null}
  </div>}

  {drag?<p role="status" className="category-drag-status">{t('Dragging {name}. Drop before, inside, after, or on Top level. Press Escape to cancel.',{name:drag.name})}</p>:null}

  <details className="category-merge-panel" aria-label={t("Rename or merge categories")} open={mergeOpen} onToggle={event=>setMergeOpen(event.currentTarget.open)}>
   <summary>{t("Rename or merge")}</summary><h3>{t("Preview before confirming")}</h3><p>{t("Preview the records and budget changes before confirming.")}</p>
   <label htmlFor={sourceId}>{t("Category to manage")}<select id={sourceId} value={legacySource} disabled={busy||!activeCategories.length} onChange={event=>{setLegacySource(event.target.value);setPreview(null);}}><option value="">{t("Choose a category")}</option>{rows.map(row=><option key={row.category.name} value={row.category.name}>{pathLabel(row)}</option>)}</select></label>
   <label htmlFor={targetId}>{t("Rename or merge into")}<input id={targetId} ref={mergeTargetRef} value={legacyTarget} maxLength={80} disabled={busy} onChange={event=>{setLegacyTarget(event.target.value);setPreview(null);}} /></label>
   <button type="button" className="outline-button" disabled={busy||!legacySource||!legacyTarget.trim()||legacySource===legacyTarget.trim()} onClick={()=>{void inspect();}}>{t("Preview changes")}</button>
   {preview?<div className="category-preview" aria-live="polite"><p>{preview.transactions} {t("transactions ·")} {budget} {t("budget records will move from")} {preview.from} {t("to")} {preview.to}.</p>{preview.conflicts.length?<p role="alert">{t("Budget conflicts:")} {preview.conflicts.join(', ')}{t(". Resolve these before merging.")}</p>:<button type="button" className="outline-button" disabled={busy} onClick={()=>{void apply();}}>{t("Confirm changes")}</button>}</div>:null}
   {legacySource?<p className="category-selection-note">{t('Selected: {name}',{name:mergeLabel})}</p>:null}
  </details>

  {archivedCategories.length?<section className="category-archived" aria-label={t("Removed categories")}><h3>{t("Removed categories")}</h3><ul>{archivedCategories.map(category=><li key={category.name}><span>{category.name}</span><button type="button" className="quiet-button" disabled={busy} onClick={()=>{void restore(category.name);}}><RotateCcw size={15} aria-hidden="true" />{t("Restore")} {category.name}</button></li>)}</ul></section>:null}
  {message?<p role="status" className="category-status">{systemMessage(t,message)}</p>:null}
  {error?<p role="alert" className="category-status">{systemMessage(t,error)}</p>:null}
 </section>;
}
