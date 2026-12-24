import {useEffect,useState,type ComponentType} from 'react';

type PanelState={state:'loading'|'failed';retry:()=>void};
type Placeholder<P extends object>=ComponentType<P&PanelState>;

/** A dialog-only panel: shows its own placeholder until its chunk arrives, then replaces it. */
export function lazyPanel<P extends object>(load:()=>Promise<ComponentType<P>>,Placeholder:Placeholder<P>){
  let Loaded:ComponentType<P>|undefined;
  let pending:Promise<ComponentType<P>>|undefined;
  function preload(){
    // A failed fetch must not stay cached, so the next open can try again.
    return pending??=load().then(view=>{Loaded=view;return view;},error=>{pending=undefined;throw error;});
  }
  function Panel(props:P){
    const [view,setView]=useState<ComponentType<P>|undefined>(()=>Loaded);
    const [failed,setFailed]=useState(false);
    const [attempt,retry]=useState(0);
    useEffect(()=>{
      if(view)return;
      let active=true;
      setFailed(false);
      void preload().then(loaded=>{if(active)setView(()=>loaded);},()=>{if(active)setFailed(true);});
      return ()=>{active=false;};
    },[view===undefined,attempt]);
    const View=view??Loaded;
    return View?<View {...props}/>:<Placeholder {...props} state={failed?'failed':'loading'} retry={()=>retry(n=>n+1)}/>;
  }
  return Object.assign(Panel,{preload});
}
