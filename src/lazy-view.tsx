import {useEffect,useLayoutEffect,useRef,useState,type ComponentType} from 'react';
import {useWebLanguage} from './i18n/web-language';

/** Loads a screen on demand. Once loaded it renders in the same commit as the tab change. */
export function lazyView<P extends object>(load:()=>Promise<ComponentType<P>>,placeholder?:ComponentType<P>){
  let View:ComponentType<P>|undefined=placeholder;
  let pending:Promise<void>|undefined;
  function preload(){
    // A failed file must not stay cached, or Retry could never succeed.
    return pending??=load().then(view=>{View=view;},error=>{pending=undefined;throw error;});
  }
  function isLoaded(){return Boolean(View)&&View!==placeholder;}
  function LazyView({onLoaded,...props}:P&{onLoaded?():void}){
    const {t}=useWebLanguage();
    const [attempt,retry]=useState(0);
    const [failed,setFailed]=useState(-1);
    const [,loaded]=useState(false);
    const waited=useRef(!View);
    const ready=Boolean(View);
    useEffect(()=>{
      // The render's value: a file that lands before this effect still needs a repaint.
      if(ready)return;
      let active=true;
      void preload().then(()=>{if(active)loaded(true);},()=>{if(active)setFailed(attempt);});
      return ()=>{active=false;};
    },[attempt]);
    useLayoutEffect(()=>{
      if(!ready||!waited.current)return;
      waited.current=false;
      onLoaded?.();
    },[ready]);
    if(View)return <View {...props as unknown as P}/>;
    if(failed!==attempt)return <p role="status">{t('Loading page…')}</p>;
    // After a release the old file is gone, so a second failure offers the new version.
    return <div role="alert"><p>{t('This page could not load.')}</p>
      {attempt===0
        ?<button type="button" className="outline-button" onClick={()=>retry(1)}>{t('Retry')}</button>
        :<button type="button" className="outline-button" onClick={()=>window.location.reload()}>{t('Reload page')}</button>}
    </div>;
  }
  return Object.assign(LazyView,{preload,isLoaded});
}
