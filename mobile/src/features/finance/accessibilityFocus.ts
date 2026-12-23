import {useEffect,useRef} from 'react';
import {AccessibilityInfo,findNodeHandle,NativeModules,Platform,type View} from 'react-native';
import type React from 'react';

export type FocusTarget=React.RefObject<React.ComponentRef<typeof View>|null>;
function focusKeyboard(target:React.ComponentRef<typeof View>){
  // Android's preferred focus setter also enables focus in touch mode on a Pressable.
  if(Platform.OS==='android'){
    target.setNativeProps?.({hasTVPreferredFocus:true});
    target.setNativeProps?.({hasTVPreferredFocus:false});
  }else target.focus?.();
}

export function focusAccessibility(ref:FocusTarget|null) {
  const target=ref?.current;
  if(!target)return;
  focusKeyboard(target);
  const node=findNodeHandle(target);
  if(!node)return;
  if(Platform.OS==='android' && NativeModules.NativeAccessibilityFocus) NativeModules.NativeAccessibilityFocus.focus(node);
  else AccessibilityInfo.setAccessibilityFocus(node);
}
export function useAccessibilityReturnFocus(open:boolean){
  const trigger=useRef<React.ComponentRef<typeof View>>(null);
  const target=useRef<FocusTarget>(trigger),wasOpen=useRef(false),suppressed=useRef(false);
  useEffect(()=>{
    if(open){wasOpen.current=true;return;}
    if(!wasOpen.current)return;
    wasOpen.current=false;
    if(suppressed.current){suppressed.current=false;return;}
    // Android Modal has no onDismiss callback; allow its fade to finish first.
    const timer=setTimeout(()=>focusAccessibility(target.current),350);
    return()=>clearTimeout(timer);
  },[open]);
  return {trigger,remember:(ref:FocusTarget)=>{target.current=ref;},suppress:()=>{suppressed.current=true;}};
}
