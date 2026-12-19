import {useAccessibilityReturnFocus} from './accessibilityFocus';
import {iconCopy} from '../../../../shared/icon-copy';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {IconGeneration,assetRequest} from '../../../../shared/icon-generation';
import {maskUri,validAlpha} from '../../../../shared/icon-png';
import {panelLines,panelActions,technicalLines} from '../../../../shared/icon-panel';
import {getSymbol} from '../../../../shared/category-symbols';
import {type PulseRequest} from '../../../../shared/pulse-operations';
import React,{useRef,useState,useLayoutEffect,useReducer} from 'react';
import {pulseText} from '../../components/ui/typography';
import {Image,Keyboard,Modal,Pressable,ScrollView,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {categoryIconAssets} from './categoryIconAssets';
import {resolveIcon,type IconCategory} from '../../../../shared/category-symbols';
import {iconSections,iconSelection,saveChoice,type IconEditorProps} from '../../../../shared/icon-chooser';
import {dark as night,light,icon,shape,space,focus} from '../../../../shared/ui/pulse';

type Theme={dark:boolean};
const heading={...pulseText.section,lineHeight:undefined};

function useStackedPreview(){
  const {width,fontScale}=useWindowDimensions();
  return width-space.gutter*2 < fontScale*shape.target*6;
}
type Tile=Theme&{category:IconCategory;parent?:IconCategory};
export function CategoryTile({dark,category,parent}:Tile){
  const colors=dark?night:light;
  const {symbol,initial}=resolveIcon(category,parent);
  const request=assetRequest(category);
  return <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none"
    style={{width:shape.tileSize,height:shape.tileSize,borderRadius:shape.tile,backgroundColor:colors.selection,alignItems:'center',justifyContent:'center'}}>
    <NativeAsset request={request} color={colors.accent}>{symbol?<Glyph name={symbol.key} color={colors.accent}/>:<Text style={{...pulseText.section,color:colors.accent}}>{initial}</Text>}</NativeAsset>
  </View>;
}
function NativeAsset({request,color,children}:{request:ReturnType<typeof assetRequest>;color:string;children:React.ReactNode}){
  const [uri,setUri]=useState('');
  const body=JSON.stringify(request);
  useLayoutEffect(()=>{
    let live=true;
    setUri('');
    if(body)void import('../../native/specs/NativeLedger').then(async({default:ledger})=>{
      const {draft}=JSON.parse(await ledger.categoryAction('icon',body));
      if(live&&validAlpha(draft))setUri(maskUri(draft));
    }).catch(()=>{});
    return ()=>{live=false;};
  },[body]);
  return uri?<Image accessible={false} source={{uri}} style={{width:icon.size,height:icon.size,tintColor:color}}/>:<>{children}</>;
}

function Glyph({name,color}:{name:string;color:string}){
  return <Image source={categoryIconAssets[name]} accessible={false} resizeMode="contain"
    style={{width:icon.size,height:icon.size,tintColor:color}}/>;
}

function useRing(dark:boolean){
  const [focused,setFocused]=useState(false);
  return {onFocus:()=>setFocused(true),onBlur:()=>setFocused(false),
    style:focused?{outlineColor:(dark?night:light).comparison,outlineWidth:focus.width,outlineOffset:focus.offset}:{}};
}

type Props=Theme&IconEditorProps;
export function CategoryIcon(props:Props){
  const text=iconCopy(useMobileLanguage().language);
  const [open,setOpen]=useState(false);
  const {category,disabled}=props;
  const trigger=useRef<React.ElementRef<typeof Pressable>>(null);
  const ring=useRing(props.dark);
  const {remember}=useAccessibilityReturnFocus(open);
  if(!category.categoryId)return <CategoryTile {...props}/>;
  return <>
    <Pressable ref={trigger} {...ring} accessibilityLabel={text('Change category icon')} accessibilityRole="button" disabled={disabled}
      style={{...ring.style,outlineOffset:-focus.width,width:shape.target,minHeight:shape.target,alignItems:'center',justifyContent:'center'}} accessibilityState={{expanded:open}} onPress={()=>{remember(trigger);setOpen(true);}}>
      <CategoryTile {...props}/>
    </Pressable>
    {open&&<Chooser key={JSON.stringify([category.categoryId,category.icon?.revision,category.name])} {...props} close={()=>setOpen(false)}/>}
  </>;
}

function backFromChooser(busy:boolean,close:()=>void){
  if(Keyboard.isVisible())Keyboard.dismiss();
  else if(!busy)close();
}

function Chooser(props:Props&{close():void}){
  const text=iconCopy(useMobileLanguage().language);
  const {dark,parent,close}=props;
  const category=props.category;
  const colors=dark?night:light;
  const [query,setQuery]=useState(''),[choice,setChoice]=useState<string|null>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(false),pending=useRef(false);
  const [,notify]=useReducer(n=>n+1,0);
  const [editor]=useState(()=>new IconGeneration({...props,notify,setChoice,send:nativeTool}));
  useLayoutEffect(()=>()=>editor.dispose(),[editor]);
  const selection=iconSelection(category,parent,choice);
  const {preview,changed}=selection;
  async function confirm(){
    if(pending.current||choice===undefined)return;
    pending.current=true;setBusy(true);
    try{await saveChoice({...props,category},choice);close();}
    catch{setError(true);}
    finally{pending.current=false;setBusy(false);}
  }
  const action=(label:string,onPress:()=>void,disabled=false)=>
    <IconAction {...{label,onPress,dark}} disabled={disabled||busy}/>;
  const back=()=>editor.active?editor.keep():close();
  return <Modal visible onRequestClose={()=>backFromChooser(busy||editor.saving,back)}>
    <SafeAreaView style={{flex:1,backgroundColor:colors.canvas,paddingHorizontal:space.gutter}}>
      <Header dark={dark} back={action(text('Back'),back,editor.saving)}
        done={!editor.active&&action(text(busy?'Saving…':'Done'),confirm,!changed||error)}/>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:space.inset,paddingVertical:space.inset}}>
        <Preview {...props} category={editor.active?category:preview} current={editor.stage==='result'}/>
        {editor.active?<IconPanel {...{dark,editor,busy}}/>:<Catalog {...{dark,category,editor,busy,error,selection,setChoice,query,setQuery}}/>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

function Catalog({dark,category,editor,busy,error,selection,setChoice,query,setQuery}:Theme&{
  category:IconCategory;editor:IconGeneration;busy:boolean;error:boolean;selection:ReturnType<typeof iconSelection>;
  setChoice(key:string|null):void;query:string;setQuery(value:string):void;
}){
  const text=iconCopy(useMobileLanguage().language);
  const ring=useRing(dark);
  const colors=dark?night:light;
  const action=(label:string,onPress:()=>void)=><IconAction {...{label,onPress,dark}} disabled={busy}/>;
  const {preview,current,canReset}=selection;
  const {groups,suggested}=iconSections(category.name,query);
  const options={dark,busy,setChoice,selected:preview.icon?.choice==='custom'?'custom':current.key};
  return <>
        <Suggested {...options} suggested={suggested} current={current} custom={options.selected==='custom'}/>
        {error&&<Text accessibilityRole="alert" style={{...pulseText.body,color:colors.danger}}>{text('Could not save. Go back and refresh categories.')}</Text>}
        <TextInput {...ring} accessibilityLabel={text('Search icons')} placeholder={text('Search icons')} placeholderTextColor={colors.muted}
          value={query} onChangeText={setQuery} maxLength={80} style={{...pulseText.body,...ring.style,minHeight:shape.target,color:colors.ink,borderColor:colors.boundary,borderWidth:1,borderRadius:shape.control,padding:space.grid*3}}/>
        {canReset&&action(text('Use suggested icon'),()=>setChoice(null))}
        <IconPanel {...{editor,dark,busy}} custom={category.icon?.choice==='custom'}/>
        <Families groups={groups} {...options}/></>;
}

async function nativeTool(body:PulseRequest,signal:AbortSignal){
  const {default:analysis}=await import('../../native/specs/NativeAnalysis');
  if(signal.aborted)throw Error();
  return JSON.parse(await analysis.executePulse(JSON.stringify(body)));
}

function NativeMasks({draft}:{draft:string}){
  const uri=maskUri(draft);
  return <View style={{flexDirection:'row',flexWrap:'wrap',gap:space.related}}>
    {[light,night].map(colors=><View key={colors.canvas} style={{flexDirection:'row',gap:space.inset,padding:space.inset,
      borderRadius:shape.tile,backgroundColor:colors.selection,alignItems:'center'}}>
      {[20,24].map(side=><Image key={side} accessible={false} source={{uri}} style={{width:side,height:side,tintColor:colors.accent}}/>)}
    </View>)}
  </View>;
}

function IconPanel({dark,editor,busy,custom=false}:Theme&{editor:IconGeneration;busy:boolean;custom?:boolean}){
  const text=iconCopy(useMobileLanguage().language);
  const colors=dark?night:light;
  const ring=useRing(dark);
  return <View style={{gap:space.related}}>
    {panelLines(editor,text).map((line,index)=><Text key={index} accessibilityLiveRegion={index?'none':'polite'} selectable
      style={{...pulseText.body,color:editor.error?colors.danger:colors.ink}}>{line}</Text>)}
    {editor.stage==='concept'&&<>
      <Text style={{...pulseText.support,color:colors.muted}}>{text('Icon concept')}</Text>
      <TextInput {...ring} accessibilityLabel={text('Icon concept')} value={editor.concept} maxLength={80} onChangeText={v=>editor.edit(v)}
        style={{...pulseText.body,...ring.style,color:colors.ink,minHeight:shape.target,borderWidth:1,borderColor:colors.boundary,borderRadius:shape.control,padding:12}}/>
    </>}
    {editor.stage==='review'&&<TechnicalDetails {...{dark,editor}}/>}
    {editor.stage==='result'&&<GeneratedResult {...{dark,editor}}/>}
    {panelActions(editor,text,custom).map(item=><IconAction key={item.label} dark={dark} label={item.label} primary={item.primary}
      onPress={item.run} disabled={busy||!!item.disabled}/>)}
  </View>;
}

function TechnicalDetails({dark,editor}:Theme&{editor:IconGeneration}){
  const [expanded,setExpanded]=useState(false);
  const text=iconCopy(useMobileLanguage().language);
  const ring=useRing(dark);
  const colors=dark?night:light;
  return <>
    <Pressable {...ring} accessibilityRole="button" accessibilityState={{expanded}} accessibilityLabel={text('Technical details')}
      onPress={()=>setExpanded(!expanded)} style={{...ring.style,minHeight:shape.target,justifyContent:'center'}}>
      <Text style={{...pulseText.amount,color:colors.accent}}>{text('Technical details')} {expanded?'−':'+'}</Text>
    </Pressable>
    {expanded&&technicalLines(editor,text).map(line=><Text key={line} selectable style={{...pulseText.support,color:colors.muted}}>{line}</Text>)}
  </>;
}

function GeneratedResult({dark,editor}:Theme&{editor:IconGeneration}){
  const text=iconCopy(useMobileLanguage().language);
  const colors=dark?night:light;
  const ring=useRing(dark);
  return <>
    {editor.custom&&<>
      <NativeMasks draft={editor.custom.draft}/>
      <Pressable {...ring} accessibilityRole="checkbox" accessibilityLabel={text('No logos or text')} accessibilityState={{checked:editor.checked}}
        onPress={()=>editor.toggle()} style={{...ring.style,minHeight:shape.target,justifyContent:'center'}}>
        <Text style={{...pulseText.body,color:colors.ink}}>{editor.checked?'☑ ':'☐ '}{text('No logos or text')}</Text>
      </Pressable>
    </>}
    {editor.suggestion&&<Glyph name={getSymbol(editor.suggestion.key)!.key} color={colors.accent}/>}
    <Text style={{...pulseText.support,color:colors.muted}}>{text('New requests may cost extra.')}</Text>
  </>;
}

function Header({dark,back,done}:Theme&{back:React.ReactNode;done:React.ReactNode}){
  const stacked=useStackedPreview();
  const text=iconCopy(useMobileLanguage().language);
  const title=<Text accessibilityRole="header" style={{...heading,color:(dark?night:light).ink}}>{text('Category icon')}</Text>;
  return <>
    {stacked&&title}
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:done?'space-between':'flex-start',alignItems:'center',gap:space.related}}>
      {back}{!stacked&&title}{done}
    </View>
  </>;
}

type Options=Theme&{busy:boolean;setChoice(key:string):void;selected:string};
type Sections=ReturnType<typeof iconSections>;
function Suggested({suggested,current,custom,...options}:Options&Pick<Sections,'suggested'>&{custom:boolean;current:ReturnType<typeof resolveIcon>}){
  const text=iconCopy(useMobileLanguage().language);
  const colors=options.dark?night:light;
  return <View style={{gap:space.related}}>
          <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:space.related,alignItems:'center'}}>
            {!!suggested.length&&<Text accessibilityRole="header" style={{...heading,color:colors.ink}}>{text('Suggested')}</Text>}
            <Text accessibilityLiveRegion="polite" style={{...pulseText.support,color:colors.accent}}>✓ {text(custom?'Custom icon':current.symbol?.label??current.initial)}</Text>
          </View>
          <IconOptions {...options} items={suggested}/>
        </View>;
}

function Families({groups,...options}:Options&Pick<Sections,'groups'>){
  const text=iconCopy(useMobileLanguage().language);
  const colors=options.dark?night:light;
  if(!groups.length)return <Text style={{...pulseText.body,color:colors.muted}}>{text('No matches. Try another name.')}</Text>;
  return <>{groups.map(([label,items])=><View key={label} style={{gap:space.related}}>
    <Text accessibilityRole="header" style={{...heading,color:colors.ink}}>{text(label)}</Text>
    <IconOptions {...options} items={items}/>
  </View>)}</>;
}

function IconOptions({items,...options}:Options&{items:Sections['suggested']}){
  if(!items.length)return null;
  return <View style={{flexDirection:'row',flexWrap:'wrap',gap:space.related}}>
    {items.map(item=><Option key={item.key} {...options} item={item}/>)}
  </View>;
}

function Option({dark,busy,selected,setChoice,item}:Options&{item:Sections['suggested'][number]}){
  const text=iconCopy(useMobileLanguage().language);
  const colors=dark?night:light;
  const ring=useRing(dark),checked=selected===item.key;
  const side=shape.target+space.grid;
  return <Pressable {...ring} accessibilityLabel={text(item.label)} accessibilityRole="radio"
    accessibilityState={{checked}} disabled={busy} onPress={()=>setChoice(item.key)}
    style={{...ring.style,width:side,height:side,borderRadius:shape.tile,alignItems:'center',justifyContent:'center',
      borderWidth:focus.width,borderColor:checked?colors.accent:'transparent',backgroundColor:checked?colors.selection:'transparent'}}>
    <Glyph name={item.key} color={checked?colors.accent:colors.ink}/>
  </Pressable>;
}

function Preview({dark,category:preview,parent,merchant,amountLabel,current}:Props&{current:boolean}){
  const stacked=useStackedPreview();
  const text=iconCopy(useMobileLanguage().language);
  const colors=dark?night:light;
  return <>
        <Text style={{...pulseText.support,color:colors.muted}}>{text(current?'Current icon':'Preview in Activity')}</Text>
        <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:space.grid*3,padding:space.inset,borderRadius:shape.sheet,backgroundColor:colors.surface}}>
          <CategoryTile dark={dark} category={preview} parent={parent}/>
          <View style={{flexGrow:1,flexShrink:1}}>{merchant&&<Text style={{...pulseText.amount,color:colors.ink}}>{merchant}</Text>}
            <Text style={{...pulseText.support,color:colors.muted}}>{preview.name}</Text></View>
          {amountLabel&&<Text style={{...pulseText.amount,color:colors.ink,width:stacked?'100%':undefined,textAlign:'right'}}>{amountLabel}</Text>}
        </View>
  </>;
}

function IconAction({label,onPress,dark,disabled,primary}:Theme&{label:string;onPress():void;disabled:boolean;primary?:boolean}){
  const colors=dark?night:light;
  const ring=useRing(dark);
  return <Pressable {...ring} accessibilityRole="button" accessibilityLabel={label}
    disabled={disabled} accessibilityState={{disabled}} onPress={onPress} style={{...ring.style,minHeight:shape.target,minWidth:shape.target,justifyContent:'center',
      ...(primary?{backgroundColor:colors.selection,padding:space.inset,borderRadius:shape.tile}:{})}}>
    <Text style={{...pulseText.amount,color:disabled?colors.muted:colors.accent}}>{label}</Text>
  </Pressable>;
}
