import {useContext,useLayoutEffect,useRef,useState} from 'react';
import {Animated} from 'react-native';
import type {HomeData} from '../../../../shared/pulse-home';
import type {HomeNavigation} from '../../../../shared/pulse-navigation';
import {motion} from '../../../../shared/ui/pulse';
import {ReducedMotionContext} from '../auth/presentationPolicy';

export function useChartExchange({state,update,visible}:HomeNavigation,data?:HomeData|null){
  const reduced=useContext(ReducedMotionContext);
  const enabled=visible&&!reduced&&!!data?.current.lanes[0]?.rows.length;
  const [opacity]=useState(()=>new Animated.Value(1));
  // A saved default can arrive after the first chart. Animate only explicit swaps.
  const requested=useRef(false);
  const lastPress=useRef(-Infinity);
  function toggle(_target:unknown,timestamp=Date.now()){
    // Delivery can lag behind the tap. A rapid reversal settles at full opacity.
    requested.current=timestamp-lastPress.current>=motion.exchange;
    lastPress.current=timestamp;
    update({mode:state.mode==='chart'?'quick_look':'chart',defaultApplied:true});
  }
  useLayoutEffect(()=>{
    const animate=requested.current;
    requested.current=false;
    if(!animate||!enabled)return;
    opacity.setValue(.7);
    const swap=Animated.timing(opacity,{toValue:1,duration:motion.exchange,useNativeDriver:true});
    swap.start();
    return ()=>{swap.stop();opacity.setValue(1);};
  },[state.mode,enabled,opacity]);
  return {toggle,opacity};
}
