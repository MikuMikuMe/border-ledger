import {useMobileLanguage} from '../i18n/mobile-language';
import React,{useCallback,useEffect,useState} from 'react';
import {View} from 'react-native';
import NativeLedger from '../native/specs/NativeLedger';
import {CategoryManager} from '../features/finance/CategoryManager';
import {CategoryServicesContext,parseCategorySnapshot,type CategoryServices,type CategorySnapshot} from '../features/finance/categoryServices';
import {Action,Copy} from '../features/finance/FinanceViews';

export function CategoriesScreen({dark,service=NativeLedger}:{dark:boolean;service?:CategoryServices}){
  const {t:translateUi}=useMobileLanguage();

 const [snapshot,setSnapshot]=useState<CategorySnapshot|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const load=useCallback(async()=>{setLoading(true);setError('');try{setSnapshot(parseCategorySnapshot(await service.readCategories()));}catch{setError(translateUi("Could not load categories. Check your connection and try again."));}finally{setLoading(false);}},[service]);
 useEffect(()=>{void load();},[load]);
 return <CategoryServicesContext.Provider value={service}><View style={{gap:10}}>{loading?<Copy dark={dark}>{translateUi("Loading categories…")}</Copy>:null}{error?<View accessibilityLiveRegion="polite"><Copy dark={dark} error>{error}</Copy><Action dark={dark} label={translateUi("Refresh categories")} onPress={()=>{void load();}}/></View>:null}{snapshot?<CategoryManager dark={dark} categories={snapshot.categories} treeVersion={snapshot.treeVersion} onChanged={()=>{void load();}}/>:null}</View></CategoryServicesContext.Provider>;
}
