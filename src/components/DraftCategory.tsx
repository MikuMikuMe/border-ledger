import {useEffect,useId,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import {systemMessage} from '../../shared/i18n';
import {draftCopy} from '../../shared/manual-draft';
import {useWebLanguage} from '../i18n/web-language';
import type {IconCategory} from '../../shared/category-symbols';
import type {LedgerApi} from '../domain/api';
import {CategoryIcon,CategoryTile} from './CategoryIcon';
import type {useCategoryPicker} from './useCategoryPicker';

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
  if(!snapshot)return [];
  const options:Option[]=matches.map(({category,path})=>({
    name:category.name,label:path.join(' / '),category:localIcon(category),parent:byName.get(category.parent??''),
  }));
  const extra=createOption(createName,exists,language);
  return extra?[...options,extra]:options;
}
type Picker=ReturnType<typeof useCategoryPicker>;

function navigate(event:KeyboardEvent<HTMLInputElement>,menu:ReturnType<typeof useCategoryInput>){
  if(event.nativeEvent.isComposing)return;
  const actions:Record<string,()=>void>={
    ArrowDown:()=>menu.move(1),ArrowUp:()=>menu.move(-1),Escape:menu.close,Enter:menu.commit,
  };
  if(!Object.hasOwn(actions,event.key))return;
  event.preventDefault();
  actions[event.key]();
}

function activeIndex(options:Option[],value:string,highlight?:string){
  const name=(highlight??value).trim().toLowerCase();
  return Math.max(0,options.findIndex(option=>(!option.create||highlight!==undefined)&&option.name.toLowerCase()===name));
}

function useResultList(options:Option[],id:string,value:string){
  const [open,setOpen]=useState(false),[highlight,setHighlight]=useState<string>();
  const index=activeIndex(options,value,highlight);
  const expanded=open&&options.length>0;
  const active=expanded?id+index:undefined;
  useEffect(()=>{
    if(active)document.getElementById(active)?.scrollIntoView?.({block:'nearest'});
  },[active,options[index]?.name]);
  function move(step:number){
    const next=open?index+step:index;
    setHighlight(options[Math.max(0,Math.min(next,options.length-1))]?.name);setOpen(true);
  }
  return {open,setOpen,expanded,active,index,move,reset:(show:boolean)=>{setHighlight(undefined);setOpen(show);}};
}

function useCategoryValidity(input:React.RefObject<HTMLInputElement|null>,picker:Picker,editing:boolean){
  const {t}=useWebLanguage();
  useEffect(()=>{
    input.current?.setCustomValidity(picker.selectedRow&&!editing?'':t('Select a category'));
  },[input,editing,picker.selectedRow,t]);
}

function useCategoryInput(picker:Picker,value:string){
  const input=useRef<HTMLInputElement>(null),id=useId();
  const [editing,setEditing]=useState(false);
  const options=useOptions(picker);
  const typed=editing?picker.search:value;
  const list=useResultList(options,id,typed);
  useCategoryValidity(input,picker,editing);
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
  function commit(){
    if(list.expanded)void select(options[list.index]);
    else list.setOpen(true);
  }
  return {...list,id,input,typed,editing,options,close,change,select,commit};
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
      onFocus={event=>event.currentTarget.select()} onClick={()=>setOpen(true)} onBlur={()=>setOpen(false)}
      onChange={event=>change(event.target.value)}/>
  </>;
}

function ResultOption({menu,option,i,busy}:{menu:Menu;option:Option;i:number;busy:boolean}){
  return <button role="option" type="button" tabIndex={-1} id={menu.id+i} aria-selected={menu.index===i}
    disabled={busy} onMouseDown={event=>event.preventDefault()} onClick={()=>void menu.select(option)}>
    <CategoryTile category={option.category} parent={option.parent}/>{option.label}
  </button>;
}

function CategoryResults({menu,busy,suggested}:{menu:Menu;busy:boolean;suggested?:string|null}){
  const {t}=useWebLanguage();
  const {id,expanded,options,select}=menu;
  const hint=menu.open||menu.typed?null:options.find(option=>option.name===suggested);
  return <>
    <div id={id+'-list'} role="listbox" aria-label={t('Category')} className="category-results" hidden={!expanded}>
      {expanded&&options.map((option,i)=><ResultOption key={option.name} {...{menu,option,i,busy}}/>)}
    </div>
    {hint&&<button type="button" className="text-button" onClick={()=>void select(hint)}>{hint.label}</button>}
  </>;
}

function CategoryErrorNotice({error,onRetry}:{error:Picker['error'];onRetry():void}){
  const {t}=useWebLanguage();
  if(!error)return null;
  return <div role="alert">{systemMessage(t,error)} <button type="button" className="quiet-button" onClick={onRetry}>{t('Retry')}</button></div>;
}

export function DraftCategory({api,value,picker,disabled,merchant,amountLabel,suggested}:Props){
  const {snapshot,busy,error,selectedRow,load}=picker;
  const menu=useCategoryInput(picker,value);
  return <div className="category-picker draft-category">
    <SearchField menu={menu} busy={busy} disabled={disabled}/>
    {selectedRow&&!menu.editing&&<CategoryIcon key={selectedRow.category.categoryId} category={selectedRow.category}
      merchant={merchant} amountLabel={amountLabel} disabled={disabled} parent={snapshot?.categories.find(c=>c.name===selectedRow.category.parent)}
      save={async body=>{await api('/api/categories/icon',{method:'POST',body:JSON.stringify(body)});await load(false);}}/>}
    <CategoryResults menu={menu} busy={busy} suggested={suggested}/>
    <CategoryErrorNotice error={error} onRetry={()=>void load()}/>
  </div>;
}
