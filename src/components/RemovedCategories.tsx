import {useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {ChevronDown,ChevronRight,RotateCcw,Trash2} from 'lucide-react';
import {purgeBody,purgeCopy,purgeImpact,purgePreview,type PurgePreview} from '../../shared/category-purge';
import {LedgerApiError} from '../domain/api';
import type {Category} from '../domain/category-tree';
import {useWebLanguage} from '../i18n/web-language';
import {CategoryTile} from './CategoryIcon';

type Props={
  categories:Category[];treeVersion?:string;busy:boolean;fallback:RefObject<HTMLButtonElement|null>;
  post<T>(path:string,body:unknown):Promise<T>;reload():Promise<void>;
  setBusy(value:boolean):void;setMessage(message:string):void;
};
type Selection={category:Category;treeVersion?:string;review?:'loading'|PurgePreview};

function stale(error:unknown){
  return error instanceof LedgerApiError&&error.status===409;
}

function sameCategory(a:Category,b:Category){
  return a.categoryId?a.categoryId===b.categoryId:a.name===b.name;
}

export function RemovedCategories({categories,treeVersion,busy,fallback,post,reload,setBusy,setMessage}:Props){
  const {t,language}=useWebLanguage();
  const copy=purgeCopy(language);
  const [selection,select]=useState<Selection>();
  const [problem,setProblem]=useState('');
  const list=useRef<HTMLUListElement>(null);
  const focus=useRef<Category>(null);
  const request=useRef(0);
  const saving=useRef(false);

  function close(){
    request.current++;
    focus.current=selection?.category??null;
    select(undefined);
  }

  useLayoutEffect(()=>{
    if(busy)return;
    if(selection){
      const current=categories.find(item=>sameCategory(selection.category,item));
      if(selection.treeVersion!==treeVersion||current?.name!==selection.category.name){
        close();
        setProblem(copy('stale'));
      }
      return;
    }
    if(!focus.current)return;
    const index=categories.findIndex(item=>sameCategory(focus.current!,item));
    focus.current=null;
    const buttons=list.current?.querySelectorAll<HTMLButtonElement>('.removed-category-row');
    (buttons?.[index]??buttons?.[0]??fallback.current)?.focus();
  },[selection,categories,treeVersion,busy,fallback]);

  function toggle(category:Category){
    setMessage('');setProblem('');
    if(selection&&sameCategory(selection.category,category))return close();
    request.current++;
    select({category,treeVersion});
  }

  async function inspect(category:Category){
    const {name,categoryId}=category;
    if(!categoryId||!treeVersion)return;
    const id=++request.current;
    const target={name,categoryId,treeVersion};
    select({category,treeVersion,review:'loading'});
    setProblem('');
    try{
      const review=purgePreview(await post('purge-preview',target),target);
      if(id===request.current)select({category,treeVersion,review});
    }catch(error){
      if(id!==request.current)return;
      close();
      if(!stale(error))return setProblem(copy('previewFailed'));
      setProblem(copy('stale'));
      setBusy(true);
      try{await reload();}finally{setBusy(false);}
    }
  }

  async function save(action:'restore'|'purge',body:unknown){
    if(saving.current)return;
    saving.current=true;
    setBusy(true);setProblem('');setMessage('');
    try{
      const result=await post<{ok:boolean}>(action,body);
      if(result?.ok!==true)throw Error();
      setMessage(action==='purge'?copy('deleted'):t('Category restored.'));
    }catch(error){
      const failure=action==='purge'?copy('failed'):t('Could not restore this category. Merged categories cannot be restored.');
      setProblem(stale(error)?copy('stale'):failure);
    }
    close();
    try{await reload();}finally{
      saving.current=false;
      setBusy(false);
    }
  }

  function actions({category,review}:Selection){
    if(!review)return <div className="category-action-menu">
      <button type="button" disabled={busy} onClick={()=>void save('restore',{name:category.name,treeVersion})}><RotateCcw size={18} aria-hidden="true"/>{t('Restore')}</button>
      {category.categoryId&&treeVersion&&<button type="button" disabled={busy} className="category-danger-action" onClick={()=>void inspect(category)}>
        <Trash2 size={18} aria-hidden="true"/>{copy('action')}
      </button>}
    </div>;
    return <div className="category-preview removed-category-review" role="group" aria-label={copy('title',category.name)}>
      <strong>{copy('title',category.name)}</strong>
      <p role="status">{review==='loading'?copy('loading'):purgeImpact(language,review)}</p>
      <div className="category-form-actions">
        <button type="button" autoFocus disabled={busy} onClick={close}>{t('Cancel')}</button>
        {review!=='loading'&&<button type="button" className="category-danger-action" disabled={busy} onClick={()=>void save('purge',purgeBody(review))}>
          {saving.current?copy('deleting'):copy('confirm')}
        </button>}
      </div>
    </div>;
  }

  return <>
    {categories.length>0&&<section className="category-archived" aria-label={t('Removed categories')} onKeyDown={event=>{
      if(selection&&event.key==='Escape'&&!busy){event.stopPropagation();close();}
    }}>
      <h3>{t('Removed categories')}</h3>
      <ul ref={list}>{categories.map(category=>{
        const open=selection&&sameCategory(selection.category,category);
        const Chevron=open?ChevronDown:ChevronRight;
        return <li key={category.categoryId??category.name}>
          <button type="button" className="removed-category-row" aria-label={copy('actions',category.name)}
            disabled={busy} aria-expanded={!!open} onClick={()=>toggle(category)}>
            <CategoryTile category={category}/><span>{category.name}</span><Chevron size={20} aria-hidden="true"/>
          </button>
          {open&&actions(selection)}
        </li>;
      })}</ul>
    </section>}
    {problem&&<p className="category-status" role="alert">{problem}</p>}
  </>;
}
