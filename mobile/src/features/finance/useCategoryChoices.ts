import {useCallback,useContext,useEffect,useRef,useState} from 'react';
import {useMobileLanguage} from '../../i18n/mobile-language';
import {CategoryServicesContext,parseCategorySnapshot,type Category} from './categoryServices';

type LoadMessage=(fresh:Category[]|null)=>string|undefined;

export function useCategoryList(enabled=true){
 const {t}=useMobileLanguage(),service=useContext(CategoryServicesContext);
 const [categories,setCategories]=useState<Category[]>([]),[error,setError]=useState(''),generation=useRef(0);
 const load=useCallback(async(messageFor?:LoadMessage)=>{
  const request=++generation.current;
  let fresh:Category[]|null=null;
  try {
   fresh=parseCategorySnapshot(await service.readCategories()).categories;
  }catch {}
  if(request!==generation.current)return;
  if(fresh)setCategories(fresh);
  const message=messageFor?messageFor(fresh):fresh?'':t('Could not load categories.');
  if(message!==undefined)setError(message);
 },[service,t]);
 useEffect(()=>{if(enabled)void load();return ()=>{generation.current++;};},[load,enabled]);
 return {service,categories,error,setError,load,generation};
}
export type CategoryList=ReturnType<typeof useCategoryList>;
type CreateProps={list:CategoryList;session:React.RefObject<number>;name:string;key:string;exists:boolean;disabled:boolean;choose(value:string):void};
function categoryCreateError(t:ReturnType<typeof useMobileLanguage>['t'],key:string,fresh:Category[]|null){
 const collision=fresh?.some(item=>categorySearchKey(item.name)===key);
 return collision?t('Category already exists'):t('Could not create category. Refresh and try again.');
}
export function useCreateCategory({list,session,name,key,exists,disabled,choose}:CreateProps){
 const {t}=useMobileLanguage(),{service,setError,load,generation}=list;
 const [busy,setBusy]=useState(false),pending=useRef(false);
 const create=async()=>{
  const canCreate=Boolean(name)&&!exists;
  if(disabled||pending.current)return;
  if(!canCreate)return;
  const started=session.current,startedRead=generation.current;
  pending.current=true;setBusy(true);setError('');
  try {await service.createCategory(name);if(session.current===started)choose(name);await load();}
  catch {
   if(session.current!==started||generation.current!==startedRead)return;
   await load(fresh=>session.current===started?categoryCreateError(t,key,fresh):undefined);
  }
  finally {pending.current=false;setBusy(false);}
 };
 return {busy,create};
}
export function categorySearchKey(value:string){
 return value.trim().normalize('NFKC').toLocaleLowerCase();
}
