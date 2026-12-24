import {useEffect,useRef} from 'react';
import {AccessibilityInfo,findNodeHandle,NativeModules,Platform,type View} from 'react-native';
import type React from 'react';

export type FocusTarget=React.RefObject<React.ComponentRef<typeof View>|null>;

export function focusAccessibility(ref:FocusTarget|null) {
  const target=ref?.current;
  if(!target)return;
  const node=findNodeHandle(target);
  if(!node)return;
  // Android: one native call decides by input mode. In touch mode a plain
  // requestFocus() is refused by Android, so no ripple "focused" state sticks;
  // with a hardware keyboard it focuses and is visible. A screen reader still
  // gets its reading place from the accessibility focus call below.
  // (hasTVPreferredFocus must not be used here: ReactViewManager sets
  // isFocusableInTouchMode=true and requestFocus(), which paints the focused
  // ripple rectangle indefinitely after a touch return.)
  if(Platform.OS==='android' && NativeModules.NativeAccessibilityFocus){
    NativeModules.NativeAccessibilityFocus.focus(node);
    return;
  }
  if(Platform.OS!=='android')target.focus?.();
  AccessibilityInfo.setAccessibilityFocus(node);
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
