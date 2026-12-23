import {getCurrencyMeta} from '../src/domain/currencies';
import {getSymbol,resolveIcon,searchIcons,suggestions,type IconCategory} from './category-symbols';

export type IconEditorProps={
  category:IconCategory; parent?:IconCategory; merchant?:string; amountLabel?:string;
  save(body:{categoryId:string;revision:number;key:string|null;custom?:import('./pulse-tools').CustomIcon}):Promise<void>;
  disabled:boolean;
};

const featured=['basket','cup','bag','house','book','tram','cross','gift','camera','music'].map(key=>getSymbol(key)!);

function featuredGroups(name:string){
  const groups=new Map<string,typeof featured>();
  const suggested=suggestions(name);
  if(suggested.length)groups.set('Suggested',suggested);
  groups.set('Everyday',featured.filter(item=>!suggested.includes(item)));
  return groups;
}

function familyLabel({family}:typeof featured[number],searching:boolean){
  return !searching && family==='Everyday'?'Food and drink':family;
}

export function iconGroups(name:string,search:string){
  const groups=search?new Map<string,typeof featured>():featuredGroups(name);
  const shown=new Set([...groups.values()].flat());
  for(const item of searchIcons(search)){
    if(shown.has(item))continue;
    const label=familyLabel(item,Boolean(search));
    const group=groups.get(label)??[];
    group.push(item);
    groups.set(label,group);
  }
  return [...groups];
}

export function iconSections(name:string,search:string){
  const groups=iconGroups(name,search);
  const suggested=groups[0]?.[0]==='Suggested'?groups.shift()![1]:[];
  const everyday=groups[0]?.[0]==='Everyday'?groups.shift():undefined;
  return {groups,suggested,everyday};
}

function iconPreview(category:IconCategory,key:string|null|undefined){
  if(key===undefined)return category;
  if(key===null)return {...category,icon:undefined};
  return {...category,icon:{choice:'manual' as const,revision:0,assetId:null,fallbackKey:key}};
}

function presetChanged(category:IconCategory,parent:IconCategory|undefined,choice:string|undefined){
  if(choice===undefined)return false;
  return category.icon?.choice==='custom'||choice!==resolveIcon(category,parent).key;
}

export function iconSelection(category:IconCategory,parent:IconCategory|undefined,choice:string|null|undefined){
  const saved=['manual','custom'].includes(category.icon?.choice??'');
  const changed=choice===null?saved:presetChanged(category,parent,choice);
  const preview=iconPreview(category,changed?choice:undefined);
  const current=resolveIcon(preview,parent);
  return {preview,current,changed,canReset:changed?choice!==null:saved};
}

function isOutgoing(kind:string,direction:string){
  return ['expense','fee'].includes(kind) || (kind==='transfer'&&direction==='out');
}

export function amountPreview(entry:{amount:string;kind:string;direction:string;currency:string}){
  const outgoing=isOutgoing(entry.kind,entry.direction);
  if(!entry.amount)return '';
  const digits=getCurrencyMeta(entry.currency)?.minorUnitDigits;
  const fraction=digits&&/^\d+$/.test(entry.amount)?'.'+'0'.repeat(digits):'';
  return (outgoing?'−':'+')+entry.amount+fraction+' '+entry.currency;
}

export function saveChoice({category,parent,save}:IconEditorProps,key:string|null){
  if(!iconSelection(category,parent,key).changed)return;
  return save({categoryId:category.categoryId!,revision:category.icon?.revision??0,key});
}

