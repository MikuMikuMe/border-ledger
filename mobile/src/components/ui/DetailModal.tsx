import {useMobileLanguage} from '../../i18n/mobile-language';
import {PulseIcon} from './PulseIcon';
import React,{useContext,useEffect,useRef} from 'react';
import * as Native from 'react-native';
import {AccessibilityInfo,findNodeHandle,KeyboardAvoidingView,Modal,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {ReducedMotionContext} from '../../features/auth/presentationPolicy';
import {SafeAreaView,useSafeAreaInsets} from 'react-native-safe-area-context';
import {focus,shape,space} from '../../../../shared/ui/pulse';
import {pulseText} from './typography';
import {palette} from './palette';

type Theme={dark:boolean};

function modalMotion(reducedMotion:boolean,sheet:boolean){if(reducedMotion)return 'none';return sheet?'slide':'fade';}
function modalLayout(fullScreen:boolean,sheet:boolean,hasFooter=false){
 if(fullScreen){
  const top='StatusBar' in Native?Native.StatusBar.currentHeight:undefined;
  return {Surface:View,backdrop:styles.full,body:[styles.full,{paddingTop:top}],scroll:hasFooter?styles.draftScroll:styles.full};
 }
 return {Surface:SafeAreaView,backdrop:sheet?styles.sheetBackdrop:styles.dialogBackdrop,body:sheet?styles.sheet:styles.dialog,scroll:{flexShrink:1}};
}
function HeaderClose({dark,label,text,onClose}:{dark:boolean;label:string;text:string;onClose():void}){
 const p=palette(dark),[focused,setFocused]=React.useState(false);
 return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onClose} android_ripple={{color:p.ripple}} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
    style={[styles.sheetClose,{borderColor:focused?p.comparison:'transparent'}]}><Text style={[styles.closeLabel,{color:p.accent}]}>{text}</Text></Pressable>;
}
// Android scrolls to a focused field using the size it has at that instant, which can push the top away for good.
// Go back to the top while the field still fits from there, until the person scrolls.
function useKeptTop(keepVisible?:number){
 const ref=useRef<React.ComponentRef<typeof ScrollView>>(null),height=useRef(0),dragged=useRef(false);
 const toTop=()=>{if(!keepVisible||dragged.current)return;if(keepVisible<=height.current)ref.current?.scrollTo({y:0,animated:false});};
 useEffect(toTop,[keepVisible]);
 return {ref,onScrollBeginDrag:()=>{dragged.current=true;},onLayout:(event:Native.LayoutChangeEvent)=>{height.current=event.nativeEvent.layout.height;toTop();}};
}
function ModalContent({children,childStep,padding,layout,keepVisible}:{children:React.ReactNode;childStep?:React.ReactElement;padding:number;layout:ReturnType<typeof modalLayout>;keepVisible?:number}){
 const scroll=useKeptTop(keepVisible);
 const inset={paddingHorizontal:padding};
 return <>
  <ScrollView {...scroll} keyboardShouldPersistTaps="handled" style={[layout.scroll,childStep&&styles.hidden]} importantForAccessibility={childStep?'no-hide-descendants':'auto'} contentContainerStyle={[styles.sheetContent,inset]}>{children}</ScrollView>
  {childStep?<View style={[styles.full,inset]}>{childStep}</View>:null}
 </>;
}
type ModalProps=Theme&{title:string;onClose():void;children:React.ReactNode;dismissOutside?:boolean;compactClose?:boolean;closeLabel?:string;inWindow?:boolean;sheet?:boolean;contentPadding?:number;fullScreen?:boolean;footer?:React.ReactNode;childStep?:React.ReactElement;keepVisible?:number};
type PresentedSheet=ModalProps&{owner:string};
type Host=((sheet:PresentedSheet|null)=>void)|null;
const SheetHost=React.createContext<Host>(null);
const EntryHost=React.createContext<Host>(null);

// Keep Add in the Activity window that received the tap. A new Dialog can still be acquiring IME focus on show.
export function EntryLayer({children}:{children:React.ReactNode}){
  const [entry,setEntry]=React.useState<PresentedSheet|null>(null);
  return <>
    <View style={entry?styles.hidden:styles.full} importantForAccessibility={entry?'no-hide-descendants':'auto'}>
      <EntryHost.Provider value={setEntry}>{children}</EntryHost.Provider>
    </View>
    {entry?<SheetWindow key={entry.owner} {...entry} inline/>:null}
  </>;
}

export function DetailModal(props:ModalProps) {
  const owner=React.useId();
  const entry=useContext(EntryHost);
  const host=useContext(SheetHost)??(props.inWindow?entry:null);
  React.useLayoutEffect(()=>{
    if(!host)return;
    host({...props,owner});
    return ()=>host(null);
  },[host,props,owner]);
  return host?null:<SheetWindow {...props}/>;
}

type Heading=React.RefObject<React.ElementRef<typeof Text>|null>;

function focusHeading(heading:Heading) {
  const node=findNodeHandle(heading.current);
  if(node)AccessibilityInfo.setAccessibilityFocus(node);
}

export function hideKeyboard(){if('Keyboard' in Native)Native.Keyboard.dismiss();}

function backFromSheet(close:()=>void){
  if('Keyboard' in Native&&Native.Keyboard.isVisible?.())Native.Keyboard.dismiss();
  else close();
}

function InlineWindow({onClose,children,dark}:Theme&{onClose():void;children:React.ReactNode}){
  useEffect(()=>{
    const subscription=Native.BackHandler.addEventListener('hardwareBackPress',()=>{
      backFromSheet(onClose);
      return true;
    });
    return ()=>subscription.remove();
  },[onClose]);
  // Measure keyboard overlap inside the navigation inset so the two clearances don't stack.
  return <SafeAreaView style={[styles.full,{backgroundColor:palette(dark).background}]} edges={['left','right','bottom']}>{children}</SafeAreaView>;
}

function SheetWindow(props:ModalProps&{inline?:boolean}) {
  const heading=useRef<React.ElementRef<typeof Text>>(null);
  const [step,setStep]=React.useState<ModalProps|null>(null);
  const {dark,sheet=false,fullScreen=false,onClose}=step??props;
  const currentClose=useRef(onClose);
  React.useLayoutEffect(()=>{currentClose.current=onClose;},[onClose]);
  const layout=modalLayout(fullScreen,sheet),p=palette(dark);
  const reducedMotion=useContext(ReducedMotionContext);
  const content=<KeyboardAvoidingView behavior="padding" style={[layout.backdrop,{backgroundColor:p.scrim}]}>
      <SheetHost.Provider value={setStep}>
        <SheetBody {...props} primaryHeading={props.inline?undefined:heading} hidden={!!step}/>
      </SheetHost.Provider>
      {step?<SheetBody {...step}/>:null}
    </KeyboardAvoidingView>;
  if(props.inline)return <InlineWindow dark={dark} onClose={onClose}>{content}</InlineWindow>;
  return <Modal transparent visible statusBarTranslucent={fullScreen} animationType={modalMotion(reducedMotion,sheet)} onRequestClose={()=>backFromSheet(currentClose.current)} onShow={fullScreen?undefined:()=>focusHeading(heading)}>
    {content}
  </Modal>;
}

function SheetHeading({dark,title,heading,compactClose,closeLabel,fullScreen,onClose}:ModalProps&{
  heading:Heading
}){
  const {t}=useMobileLanguage();
  // A whole screen goes back with an arrow beside its title. A sheet closes at its corner.
  const back=compactClose&&fullScreen;
  return <View style={[styles.sheetHeader,back&&styles.pageHeader]}>
    {back&&<Pressable accessibilityRole="button" accessibilityLabel={closeLabel??t("Close {value1}",{value1:title})} onPress={onClose} android_ripple={{color:palette(dark).ripple}} style={styles.backButton}><PulseIcon name="back" color={palette(dark).text}/></Pressable>}
    <Text ref={heading} importantForAccessibility="yes" accessibilityRole="header" style={[styles.modalTitle,{color:palette(dark).text}]}>{title}</Text>
    {compactClose&&!back?<HeaderClose dark={dark} label={closeLabel??t("Close {value1}",{value1:title})} text={t('Close')} onClose={onClose}/>:null}
  </View>;
}

// A whole screen sits on the page colour. A sheet or dialog sits above it.
function sheetColor(dark:boolean,fullScreen:boolean){
  const p=palette(dark);
  return fullScreen?p.background:p.surface;
}

function SheetBody({hidden,primaryHeading,...props}:ModalProps&{hidden?:boolean;primaryHeading?:Heading}){
  const {dark,title,onClose,children,dismissOutside=false,sheet=false,contentPadding=20,fullScreen=false,footer,childStep,keepVisible}=props;

  const layout=modalLayout(fullScreen,sheet,!!footer);
  const {t}=useMobileLanguage();
  const childHeading=useRef<React.ElementRef<typeof Text>>(null);
  const heading=primaryHeading??childHeading;
  const previousTitle=useRef(primaryHeading?title:undefined);
  const p=palette(dark);
  const bottomInset=useSafeAreaInsets().bottom;
  useEffect(()=>{
    if(!fullScreen&&previousTitle.current!==title)focusHeading(heading);
    previousTitle.current=title;
  },[title,fullScreen,heading]);
  return <>
      {!hidden&&dismissOutside?<Pressable accessibilityLabel={t('Dismiss {value1}',{value1:title})} accessible={false} focusable={false} importantForAccessibility="no" onPress={onClose} style={StyleSheet.absoluteFill}/>:null}
      <layout.Surface edges={['left','right','bottom']} accessibilityViewIsModal={!hidden} importantForAccessibility={hidden?'no-hide-descendants':'auto'} style={[layout.body,{backgroundColor:sheetColor(dark,fullScreen)},hidden&&styles.hidden]}>
        <SheetHeading {...props} heading={heading}/>
        <ModalContent layout={layout} padding={contentPadding} childStep={childStep} keepVisible={keepVisible}>{children}</ModalContent>
        {footer?<View style={[styles.footer,{borderColor:p.border,paddingBottom:Math.max(8,bottomInset)}]}>{footer}</View>:null}
      </layout.Surface>
  </>;
}
const styles=StyleSheet.create({
  full:{flex:1},hidden:{display:'none'},
  // Keep the focused editor mounted while Android updates the IME inset during rotation.
  draftScroll:{flex:1,minHeight:shape.target},
  footer:{paddingHorizontal:20,paddingVertical:8,borderTopWidth:StyleSheet.hairlineWidth},
  sheetBackdrop:{flex:1,justifyContent:'flex-end'},
  dialogBackdrop:{flex:1,justifyContent:'center',padding:18},
  sheet:{maxHeight:'85%',borderTopLeftRadius:shape.sheet,borderTopRightRadius:shape.sheet},
  dialog:{maxHeight:'90%',borderRadius:16},
  sheetHeader:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8,paddingHorizontal:20,paddingTop:12,paddingBottom:8},
  pageHeader:{flexWrap:'nowrap',paddingHorizontal:8},
  backButton:{width:shape.target,height:shape.target,alignItems:'center',justifyContent:'center'},
  // Android's nonlinear font scaling needs the font's own descender metrics.
  modalTitle:{flex:1,...pulseText.section,lineHeight:undefined},
  sheetClose:{borderWidth:focus.width,borderRadius:shape.control,minHeight:shape.target,minWidth:shape.target,maxWidth:'100%',justifyContent:'center',alignItems:'center',paddingHorizontal:8},
  sheetContent:{paddingBottom:space.section,gap:space.related},
  closeLabel:{...pulseText.amount},
});
