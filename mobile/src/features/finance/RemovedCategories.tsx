import React,{useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {purgeBody,purgeCopy,purgeImpact,purgePreview,type PurgePreview} from '../../../../shared/category-purge';
import {focus,shape,space} from '../../../../shared/ui/pulse';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {focusAccessibility,useAccessibilityReturnFocus} from './accessibilityFocus';
import {CategoryTile} from './CategoryIcon';
import {CategoryServicesContext,type Category} from './categoryServices';
import {Action,Copy,DetailModal} from './FinanceViews';

type Props={
 dark:boolean;categories:Category[];treeVersion?:string;busy:boolean;
 onRestore(name:string):void;onChanged():void;setMessage(message:string):void;onEmpty():void;
};
type ChoiceProps={
 dark:boolean;label:string;category?:Category;danger?:boolean;returnFocus?:boolean;onPress():void;
};
function Choice({dark,label,category,danger,returnFocus,onPress}:ChoiceProps){
 const p=palette(dark),[focused,setFocused]=useState(false);
 const ref=useRef<React.ComponentRef<typeof View>>(null);
 useEffect(()=>{if(returnFocus)focusAccessibility(ref);},[returnFocus]);
 const color=danger?p.error:p.accent;
 return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
  onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} android_ripple={{color:p.ripple}}
  style={{flexDirection:'row',alignItems:'center',minHeight:shape.target,gap:space.related,padding:space.related,
   borderRadius:shape.control,borderWidth:focus.width,borderColor:focused?p.comparison:'transparent',
   backgroundColor:danger?p.dangerSurface:undefined}}>
  {category&&<CategoryTile dark={dark} category={category}/>}
  <Text style={{...pulseText.amount,flex:1,color:category?p.text:color}}>{category?.name??label}</Text>
  {category&&<Text accessible={false} style={{...pulseText.section,color}}>›</Text>}
 </Pressable>;
}

function conflict(error:unknown){
 const code=(error as {code?:unknown}|null)?.code;
 return code==='revision_conflict'||code==='category_conflict';
}
function StepHeading({dark,title,autoFocus=true}:{dark:boolean;title:string;autoFocus?:boolean}){
 const ref=useRef<React.ComponentRef<typeof View>>(null);
 useEffect(()=>{if(autoFocus)focusAccessibility(ref);},[title,autoFocus]);
 return <View ref={ref} accessible accessibilityLabel={title} accessibilityRole="header">
  <Copy dark={dark} heading>{title}</Copy>
 </View>;
}
function purgeTarget({name,categoryId}:Category,treeVersion?:string){
 if(categoryId?.trim()&&treeVersion?.trim())return {name,categoryId,treeVersion};
}
type Stage='loading'|'saving'|PurgePreview;
function usePurge({treeVersion,onChanged,setMessage}:Props,close:()=>void){
 const service=useContext(CategoryServicesContext),copy=purgeCopy(useMobileLanguage().language);
 const [stage,setStage]=useState<Stage>(),[error,setError]=useState('');
 // Only the currently displayed review can authorize one write, even for queued presses.
 const active=useRef<symbol|PurgePreview|null>(null);
 useLayoutEffect(()=>()=>{active.current=null;},[service,treeVersion]);
 function reset(){
  active.current=null;
  setStage(undefined);
  setError('');
 }
 function finish(message:string){
  close();
  setMessage(message);
  onChanged();
 }
 async function inspect(target:NonNullable<ReturnType<typeof purgeTarget>>){
  if(active.current)return;
  const id=active.current=Symbol();
  setStage('loading');
  setError('');
  try{
   const result=await service.categoryAction('purge-preview',JSON.stringify(target));
   if(active.current!==id)return;
   active.current=purgePreview(JSON.parse(result),target);
   setStage(active.current);
  }catch(reason){
   if(active.current!==id)return;
   reset();
   if(conflict(reason))finish(copy('stale'));
   else setError(copy('previewFailed'));
  }
 }
 async function submit(preview:PurgePreview){
  if(active.current!==preview)return;
  const id=active.current=Symbol();
  setStage('saving');
  let message:string;
  try{
   const result=await service.categoryAction('purge',JSON.stringify(purgeBody(preview)));
   message=JSON.parse(result)?.ok===true?copy('deleted'):copy('failed');
  }catch(reason){message=conflict(reason)?copy('stale'):copy('failed');}
  if(active.current===id)finish(message);
 }
 return {stage,error,reset,inspect,submit};
}

function RemovedSheet(props:Props&{title:string;close():void}){
 const {dark,title,close,treeVersion,categories,onRestore}=props;
 const {t,language}=useMobileLanguage(),copy=purgeCopy(language);
 const [selected,select]=useState<Category>(),[returnTo,setReturnTo]=useState('');
 const {stage,error,reset,inspect,submit}=usePurge(props,close);
 const back=()=>{
  if(stage==='saving')return;
  if(!selected)return close();
  reset();
  setReturnTo(stage?copy('action'):copy('actions',selected.name));
  if(!stage)select(undefined);
 };
 const choice=(label:string,onPress:()=>void,category?:Category,danger=false)=>
  <Choice key={label} {...{dark,label,onPress,category,danger}} returnFocus={returnTo===label}/>;
 function content(){
  if(!selected)return categories.map(item=>choice(copy('actions',item.name),()=>{select(item);setReturnTo('');},item));
  if(stage==='saving')return <Text accessibilityLiveRegion="polite" style={{...pulseText.body,color:palette(dark).text}}>{copy('deleting')}</Text>;
  if(stage==='loading')return <><Copy dark={dark}>{copy('loading')}</Copy>{choice(t('Cancel'),back)}</>;
  if(stage)return <>
   <StepHeading key="confirmation" dark={dark} title={copy('title',selected.name)}/>
   <Copy dark={dark}>{purgeImpact(language,stage)}</Copy>
   {choice(t('Cancel'),back)}
   {choice(copy('confirm'),()=>submit(stage),undefined,true)}
  </>;
  const target=purgeTarget(selected,treeVersion);
  return <>
   <StepHeading dark={dark} title={selected.name} autoFocus={!returnTo}/>
   {choice(t('Restore ')+selected.name,()=>{close();onRestore(selected.name);})}
   {!!error&&<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy></View>}
   {target&&choice(copy('action'),()=>inspect(target))}
   {choice(t('Back'),back)}
  </>;
 }
 return <DetailModal dark={dark} title={title} compactClose={!selected} sheet onClose={back}>{content()}</DetailModal>;
}

export function RemovedCategories(props:Props){
 const {dark,categories,treeVersion,busy,onEmpty,setMessage}=props;
 const {t}=useMobileLanguage(),[open,setOpen]=useState(false);
 const {remember}=useAccessibilityReturnFocus(open);
 const restorable=categories.filter(category=>category.archived&&category.restorable!==false);
 const previousCount=useRef(restorable.length);
 useEffect(()=>{
  if(previousCount.current&&!restorable.length){setOpen(false);onEmpty();}
  previousCount.current=restorable.length;
 },[restorable.length,onEmpty]);
 if(!restorable.length)return null;
 const title=t('Removed categories')+' ('+restorable.length+')';
 return <>
  <Action dark={dark} label={title} variant="disclosure" expanded={open} disabled={busy}
   onActivate={remember} onPress={()=>{setMessage('');setOpen(true);}}/>
  {open&&<RemovedSheet {...props} key={treeVersion} categories={restorable} title={title} close={()=>setOpen(false)}/>}
 </>;
}
