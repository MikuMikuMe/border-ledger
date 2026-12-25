import {useEffect,useId,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {systemMessage} from '../../shared/i18n';
import {draftCopy} from '../../shared/manual-draft';
import {useWebLanguage} from '../i18n/web-language';
import type {IconCategory} from '../../shared/category-symbols';
import type {LedgerApi} from '../domain/api';
import {CategoryIcon,CategoryTile} from './CategoryIcon';
import type {useCategoryPicker} from './useCategoryPicker';
import {boundedRows} from '../domain/category-bounds';

type Props={
  api:LedgerApi;value:string;picker:Picker;disabled:boolean;
  merchant:string;amountLabel:string;suggested?:string|null;
};

type Option={name:string;label:string;category:IconCategory;parent?:IconCategory;create?:boolean};

function localIcon(category:IconCategory){
  // Search stays local. The selected tile loads custom artwork.
  if(!category.icon?.assetId)return category;
  return {...category,icon:{...category.icon,assetId:null}};
}

function createOption(createName:string,exists:boolean,language:ReturnType<typeof useWebLanguage>['language']):Option|null{
  if(!createName||exists)return null;
  const label=draftCopy(language,'create')+' “'+createName+'”';
  return {name:createName,category:{name:createName},label,create:true};
}

function useOptions({snapshot,matches,createName,exists}:Picker){
  const {language}=useWebLanguage();
  const byName=useMemo(()=>new Map(snapshot?.categories.map(c=>[c.name,c])),[snapshot]);
  // Bound rendered options (and the icon work behind each tile); the first
  // match stays first so Enter still picks it, and an exact typed match
  // anywhere in the full list is kept visible.
  const query=createName.trim().toLowerCase();
  const visible=useMemo(()=>boundedRows(matches,row=>query?row.category.name.toLowerCase()===query:false),[matches,query]);
  const options=useMemo<Option[]>(()=>visible.map(({category,path})=>({
    name:category.name,label:path.join(' / '),category:localIcon(category),parent:byName.get(category.parent??''),
  })),[visible,byName]);
  if(!snapshot)return [];
  const extra=createOption(createName,exists,language);
  return extra?[...options,extra]:options;
}
type Picker=ReturnType<typeof useCategoryPicker>;

function navigate(event:KeyboardEvent<HTMLInputElement>,menu:ReturnType<typeof useCategoryInput>){
  if(event.nativeEvent.isComposing)return;
  if(event.key==='Escape'&&!menu.open)return;
  const actions:Record<string,()=>void>={
    ArrowDown:()=>menu.move(1),ArrowUp:()=>menu.move(-1),Escape:menu.close,Enter:menu.commit,
  };
  if(!Object.hasOwn(actions,event.key))return;
  event.preventDefault();
  actions[event.key]();
}

function activeIndex(options:Option[],value:string,highlight?:Option){
  if(highlight)return options.findIndex(option=>option.name===highlight.name&&option.create===highlight.create);
  const query=value.trim().toLowerCase();
  const exact=options.findIndex(option=>!option.create&&option.name.toLowerCase()===query);
  return exact>=0?exact:options.findIndex(option=>!option.create);
}

function scrollNearest(element:Element|null){
  element?.scrollIntoView?.({block:'nearest'});
}

function useActiveOptionScroll(active:string|undefined,name:string|undefined){
  useEffect(()=>{
    if(!active)return;
    const option=document.getElementById(active);
    if(!option)return;
    scrollNearest(option);
    scrollNearest(option.closest('[role="listbox"]'));
  },[active,name]);
}

function useResultList(options:Option[],id:string,value:string){
  const [open,setOpen]=useState(false),[highlight,setHighlight]=useState<Option>();
  const index=activeIndex(options,value,highlight);
  const expanded=open&&options.length>0;
  const active=expanded&&index>=0?id+index:undefined;
  useActiveOptionScroll(active,options[index]?.name);
  function move(step:number){
    const next=open?index+step:index;
    setHighlight(options[Math.max(0,Math.min(next,options.length-1))]);setOpen(true);
  }
  return {open,setOpen,expanded,active,index,move,reset:(show:boolean)=>{setHighlight(undefined);setOpen(show);}};
}

function useCategoryValidity(input:React.RefObject<HTMLInputElement|null>,picker:Picker,editing:boolean,typed:string){
  const {t}=useWebLanguage();
  const name=picker.selectedRow?.category.name;
  const valid=Boolean(name)&&(!editing||sameName(name!,typed));
  useEffect(()=>{
    input.current?.setCustomValidity(valid?'':t('Select a category'));
  },[input,valid,t]);
}

const sameName=(name:string,typed:string)=>name.toLowerCase()===typed.trim().toLowerCase();

// Hiding the list moves the buttons below it. Wait until a press that began on one has landed.
function useAfterPress(){
  const pressed=useRef(false);
  useEffect(()=>{
    const down=()=>{pressed.current=true;},up=()=>{pressed.current=false;};
    const events=[['pointerdown',down],['pointerup',up],['pointercancel',up]] as const;
    for(const [name,handler] of events)window.addEventListener(name,handler,true);
    return ()=>{for(const [name,handler] of events)window.removeEventListener(name,handler,true);};
  },[]);
  return (work:()=>void)=>{
    // The click follows in the same task as the release.
    const soon=()=>{setTimeout(work);};
    if(pressed.current)window.addEventListener('pointerup',soon,{once:true});
    else soon();
  };
}

function useCategoryInput(picker:Picker,value:string){
  const input=useRef<HTMLInputElement>(null),id=useId();
  const [editing,setEditing]=useState(false);
  const options=useOptions(picker);
  const typed=editing?picker.search:value;
  const list=useResultList(options,id,typed);
  useCategoryValidity(input,picker,editing,typed);
  const afterPress=useAfterPress();
  function close(){
    picker.setSearch('');setEditing(false);list.reset(false);input.current?.focus();
  }
  function change(query:string){
    if(picker.busy)return;
    setEditing(true);picker.setSearch(query);list.reset(true);
  }
  async function select(option:Option){
    if(picker.busy)return;
    if(option.create){
      const created=await picker.create();
      if(!created){list.reset(true);input.current?.focus();return;}
    }else picker.choose(option.name);
    close();
  }
  function leave(){
    const full=picker.matches.find(row=>editing&&sameName(row.category.name,typed));
    const exact=full?{name:full.category.name}:editing?options.find(option=>!option.create&&sameName(option.name,typed)):undefined;
    if(exact)picker.accept(exact.name);
    afterPress(()=>{
      if(document.activeElement===input.current)return;
      if(exact){picker.setSearch('');setEditing(false);}
      list.reset(false);
    });
  }
  function commit(){
    if(list.active)void select(options[list.index]);
    else list.setOpen(true);
  }
  return {...list,id,input,typed,editing,options,close,change,select,commit,leave};
}

type Menu=ReturnType<typeof useCategoryInput>;
function SearchField({menu,busy,disabled}:{menu:Menu;busy:boolean;disabled:boolean}){
  const {t}=useWebLanguage();
  const {id,input,expanded,active,typed,setOpen,change}=menu;
  return <>
    <label htmlFor={id}>{t('Category')}<span className="category-hint">{t('Search or create a category')}</span></label>
    <input ref={input} id={id} role="combobox" aria-label={t('Category')} required maxLength={80}
      placeholder={t('Search or create a category')} autoComplete="off" aria-autocomplete="list"
      aria-expanded={expanded} aria-controls={id+'-list'} aria-activedescendant={active}
      value={typed} aria-readonly={busy} disabled={disabled} aria-busy={busy} onKeyDown={event=>navigate(event,menu)}
      onFocus={event=>event.currentTarget.select()} onClick={()=>setOpen(true)} onBlur={menu.leave}
      onChange={event=>change(event.target.value)}/>
  </>;
}

function ResultOption({menu,option,i,busy}:{menu:Menu;option:Option;i:number;busy:boolean}){
  return <button role="option" type="button" tabIndex={-1} id={menu.id+i} aria-selected={menu.index===i}
    className={option.create?'category-create':undefined} disabled={busy} onMouseDown={event=>event.preventDefault()} onClick={()=>void menu.select(option)}>
    <CategoryTile category={option.category} parent={option.parent}/>{option.label}
  </button>;
}

function ResultOptions({menu,busy}:{menu:Menu;busy:boolean}){
  const rows=menu.options.map((option,i)=><ResultOption key={option.name} {...{menu,option,i,busy}}/>);
  const create=menu.options.at(-1)?.create?rows.pop():null;
  return <>
    <div className="category-matches">{rows}</div>
    {create}
  </>;
}

function ResultCountNote({menu,total}:{menu:Menu;total:number}){
  const {t}=useWebLanguage();
  const shown=menu.options.filter(option=>!option.create).length;
  if(total<=shown)return null;
  return <p role="status">{t('Showing {shown} of {total}',{shown,total})}</p>;
}

function suggestionOption(matches:Picker['matches'],suggested:string):Option|undefined{
  // The suggested category may sit past the bounded render prefix, so the
  // hint looks it up in the full match list instead of the rendered options.
  const row=matches.find(candidate=>candidate.category.name===suggested);
  return row?{name:row.category.name,label:row.path.join(' / '),category:localIcon(row.category)}:undefined;
}

function CategoryResults({menu,picker,busy,suggested}:{menu:Menu;picker:Picker;busy:boolean;suggested?:string|null}){
  const {t}=useWebLanguage();
  const {id,expanded,select}=menu;
  const hint=menu.open||menu.typed||!suggested?null:suggestionOption(picker.matches,suggested);
  return <>
    <div id={id+'-list'} role="listbox" aria-label={t('Category')} className="category-results" hidden={!expanded}>
      {expanded&&<ResultOptions menu={menu} busy={busy}/>}
    </div>
    {expanded&&<ResultCountNote menu={menu} total={picker.matches.length}/>}
    {hint&&<button type="button" className="text-button" onClick={()=>void select(hint)}>{hint.label}</button>}
  </>;
}

function CategoryLoadNotice({picker:{snapshot,loading,error},onRetry}:{picker:Picker;onRetry():void}){
  const {t}=useWebLanguage();
  // A list from before stays usable, so only a person who asked for a new one needs to know that it loads.
  const [asked,setAsked]=useState(false);
  const waiting=asked||!snapshot;
  if(loading&&waiting)return <p role="status">{t('Loading categories…')}</p>;
  if(!error)return null;
  return <div role="alert">{systemMessage(t,error)} <button type="button" className="quiet-button" onClick={()=>{setAsked(true);onRetry();}}>{t('Retry')}</button></div>;
}

export function DraftCategory({api,value,picker,disabled,merchant,amountLabel,suggested}:Props){
  const {snapshot,busy,selectedRow,load}=picker;
  const menu=useCategoryInput(picker,value);
  return <div className="category-picker draft-category">
    <SearchField menu={menu} busy={busy} disabled={disabled}/>
    {selectedRow&&!menu.editing&&<CategoryIcon key={selectedRow.category.categoryId} category={selectedRow.category}
      merchant={merchant} amountLabel={amountLabel} disabled={disabled} parent={snapshot?.categories.find(c=>c.name===selectedRow.category.parent)}
      save={async body=>{await api('/api/categories/icon',{method:'POST',body:JSON.stringify(body)});await load(false);}}/>}
    <CategoryResults menu={menu} picker={picker} busy={busy} suggested={suggested}/>
    <CategoryLoadNotice picker={picker} onRetry={()=>{menu.input.current?.focus();void load();}}/>
  </div>;
}
