import React,{useContext,useRef,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {RouteScroll} from '../../components/ui/RouteRefresh';
import {palette} from '../../components/ui/palette';
import {pulseText} from '../../components/ui/typography';
import {categorySearchKey} from '../finance/useCategoryChoices';

type Row={category:string};
type Props={
  dark:boolean;
  rows:Row[];
  summary:React.ReactNode;
  children:(matches:(row:Row)=>boolean,searching:boolean)=>React.ReactNode;
};

function SearchField({dark,input,change}:{dark:boolean;input:string;change(value:string):void}){
  const {t}=useMobileLanguage(),colors=palette(dark);
  const ref=useRef<React.ComponentRef<typeof TextInput>>(null),route=useContext(RouteScroll);
  const reveal=()=>{
    const scroll=route?.current,content=scroll?.getInnerViewRef();
    if(!scroll||!content)return;
    ref.current?.measureLayout(content,(_x,y)=>{
      if(ref.current?.isFocused())scroll.scrollTo({y:Math.max(0,y-8),animated:false});
    });
  };
  return <View style={{flexDirection:'row',gap:8}}>
    <TextInput ref={ref} onFocus={reveal} accessibilityLabel={t('Search categories')}
      placeholder={t('Search categories')} placeholderTextColor={colors.muted}
      autoCorrect={false} value={input} onChangeText={change} returnKeyType="search"
      style={{...pulseText.body,flex:1,minHeight:48,color:colors.ink,borderBottomWidth:1,borderColor:colors.boundary}}/>
    {input!==''&&<Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')}
      android_ripple={{color:colors.ripple}} onPress={()=>change('')}
      style={{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center'}}>
      <Text style={{...pulseText.section,color:colors.accent}}>×</Text>
    </Pressable>}
  </View>;
}

export function BudgetSearch({dark,rows,summary,children}:Props){
  const {t}=useMobileLanguage();
  const [input,setInput]=useState('');
  const query=categorySearchKey(input);
  const matches=(row:Row)=>!query||categorySearchKey(row.category).includes(query);
  return <>
    {(rows.length>1||input!=='')&&<SearchField dark={dark} input={input} change={setInput}/>}
    <View style={{gap:16,display:query?'none':'flex'}}>{summary}</View>
    {query&&!rows.some(matches)?<Text accessibilityLiveRegion="polite" style={{...pulseText.body,color:palette(dark).muted}}>{t('No matching names found.')}</Text>:null}
    {children(matches,Boolean(query))}
  </>;
}
