import {useMobileLanguage} from '../../i18n/mobile-language';
import React,{useContext,useEffect,useRef} from 'react';
import {AccessibilityInfo,findNodeHandle,KeyboardAvoidingView,Modal,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {ReducedMotionContext} from '../../features/auth/presentationPolicy';
import {palette} from './palette';

type Theme={dark:boolean};

export function DetailModal({dark,title,onClose,children,dismissOutside=false,compactClose=false,closeLabel,sheet=false,contentPadding=20}:Theme&{title:string;onClose():void;children:React.ReactNode;dismissOutside?:boolean;compactClose?:boolean;closeLabel?:string;sheet?:boolean;contentPadding?:number}) {
  const {t:translateUi}=useMobileLanguage();

  const heading=useRef<React.ElementRef<typeof Text>>(null);
  const previousTitle=useRef(title);
  const reducedMotion=useContext(ReducedMotionContext),p=palette(dark);
  const focusHeading=()=>{const node=findNodeHandle(heading.current);if(node)AccessibilityInfo.setAccessibilityFocus(node);};
  useEffect(()=>{
    if(previousTitle.current!==title)focusHeading();
    previousTitle.current=title;
  },[title]);
  return <Modal transparent visible animationType={reducedMotion?'none':sheet?'slide':'fade'} onRequestClose={onClose} onShow={focusHeading}>
    <KeyboardAvoidingView behavior="padding" style={[sheet?styles.sheetBackdrop:styles.dialogBackdrop,{backgroundColor:p.scrim}]}>
      {dismissOutside?<Pressable accessibilityRole="button" accessibilityLabel={translateUi("Dismiss {value1}", {value1: String(title)})} onPress={onClose} style={StyleSheet.absoluteFill}/>:null}
      <View accessibilityViewIsModal style={[sheet?styles.sheet:styles.dialog,{backgroundColor:p.surface}]}>
        <View style={styles.sheetHeader}>
          <Text ref={heading} accessible accessibilityRole="header" style={[styles.modalTitle,{color:p.text}]}>{title}</Text>
          {compactClose?<Pressable accessibilityRole="button" accessibilityLabel={closeLabel??translateUi("Close {value1}", {value1: String(title)})} onPress={onClose} android_ripple={{color:p.ripple}} style={styles.sheetClose}><Text style={[styles.closeLabel,{color:p.accent}]}>{translateUi("Close")}</Text></Pressable>:null}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{flexShrink:1}} contentContainerStyle={[styles.sheetContent,{paddingHorizontal:contentPadding}]}>{children}</ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
const styles=StyleSheet.create({
  sheetBackdrop:{flex:1,justifyContent:'flex-end'},
  dialogBackdrop:{flex:1,justifyContent:'center',padding:18},
  sheet:{maxHeight:'85%',borderTopLeftRadius:20,borderTopRightRadius:20},
  dialog:{maxHeight:'90%',borderRadius:16},
  sheetHeader:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8,paddingHorizontal:20,paddingTop:12,paddingBottom:8},
  modalTitle:{flex:1,fontFamily:'Newsreader',fontSize:26,lineHeight:32},
  sheetClose:{minHeight:48,minWidth:48,maxWidth:'100%',justifyContent:'center',alignItems:'center',paddingHorizontal:8},
  sheetContent:{paddingBottom:24,gap:10},
  closeLabel:{fontFamily:'DMSans',fontSize:15,lineHeight:22,fontWeight:'600'},
});
