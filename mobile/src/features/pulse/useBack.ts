import {useEffect,useRef} from 'react';
import {BackHandler} from 'react-native';

/** Android calls the newest handler first, so Back closes the choice that was opened last. */
export function useBack(open:boolean,close:()=>void){
  const latest=useRef(close);
  latest.current=close;
  useEffect(()=>{
    if(!open)return;
    const subscription=BackHandler.addEventListener('hardwareBackPress',()=>{latest.current();return true;});
    return ()=>subscription.remove();
  },[open]);
}
