import {useMobileLanguage} from '../i18n/mobile-language';
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {View} from 'react-native';
import {useRouteRefresh} from '../components/ui/RouteRefresh';
import NativeLedger from '../native/specs/NativeLedger';
import {CategoryManager} from '../features/finance/CategoryManager';
import {CategoryServicesContext,parseCategorySnapshot,type CategoryServices,type CategorySnapshot} from '../features/finance/categoryServices';
import {Action,Copy} from '../features/finance/FinanceViews';

export function CategoriesScreen({dark,service=NativeLedger}:{dark:boolean;service?:CategoryServices}){
  const {t:translateUi}=useMobileLanguage();

 const [snapshot,setSnapshot]=useState<CategorySnapshot|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const sequence=useRef(0);
 const load=useCallback(async()=>{
  const request=++sequence.current;
  setLoading(true);setError('');
  try{
   const next=parseCategorySnapshot(await service.readCategories());
   if(request===sequence.current)setSnapshot(next);
  }catch{
   if(request===sequence.current)setError(translateUi("Could not load categories. Check your connection and try again."));
  }finally{if(request===sequence.current)setLoading(false);}
 },[service,translateUi]);
 useRouteRefresh(load);
 useLayoutEffect(()=>{setSnapshot(null);},[service]);
 useEffect(()=>{void load();return ()=>{sequence.current++;};},[load]);
 return <CategoryServicesContext.Provider value={service}><View style={{flex:1,gap:10}}>{loading&&!snapshot?<Copy dark={dark}>{translateUi("Loading categories…")}</Copy>:null}{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy><Action dark={dark} label={translateUi("Refresh categories")} onPress={()=>{void load();}}/></View>:null}{snapshot?<CategoryManager dark={dark} categories={snapshot.categories} treeVersion={snapshot.treeVersion} undoMergeId={snapshot.undoMergeId} onChanged={()=>{void load();}}/>:null}</View></CategoryServicesContext.Provider>;
}
