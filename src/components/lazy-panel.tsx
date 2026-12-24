import {useEffect,useState,type ComponentType} from 'react';

/** A dialog-only panel: shows its placeholder until its own chunk arrives, then replaces it. */
export function lazyPanel<P extends object>(load:()=>Promise<ComponentType<P>>,Placeholder:ComponentType<P>){
  let Loaded:ComponentType<P>|undefined;
  let pending:Promise<ComponentType<P>>|undefined;
  function preload(){
    // A failed fetch must not stay cached, so the next open can try again.
    return pending??=load().then(view=>{Loaded=view;return view;},error=>{pending=undefined;throw error;});
  }
  function Panel(props:P){
    const [view,setView]=useState<ComponentType<P>|undefined>(()=>Loaded);
    useEffect(()=>{
      if(view)return;
      let active=true;
      void preload().then(loaded=>{if(active)setView(()=>loaded);},()=>{});
      return ()=>{active=false;};
    },[view===undefined]);
    const View=view??Loaded;
    return View?<View {...props}/>:<Placeholder {...props}/>;
  }
  return Object.assign(Panel,{preload});
}
