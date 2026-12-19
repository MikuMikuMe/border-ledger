import {resolveIcon,searchIcons,suggestions,type IconCategory} from './category-symbols';

export type IconEditorProps={
  category:IconCategory; parent?:IconCategory; merchant?:string; amountLabel?:string;
  save(body:{categoryId:string;revision:number;key:string|null;custom?:import('./pulse-tools').CustomIcon}):Promise<void>;
  disabled:boolean;
};

export function iconGroups(name:string,search:string){
  const matches=searchIcons(search);
  const groups=new Map<string,typeof matches>();
  const suggested=search?[]:suggestions(name);
  if(suggested.length)groups.set('Suggested',suggested);
  for(const item of matches){
    if(suggested.includes(item))continue;
    const group=groups.get(item.family)??[];
    group.push(item);
    groups.set(item.family,group);
  }
  return [...groups];
}

export function iconSections(name:string,search:string){
  const groups=iconGroups(name,search);
  const suggested=groups[0]?.[0]==='Suggested'?groups.shift()![1]:[];
  return {groups,suggested};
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
  return entry.amount? (outgoing?'−':'+')+entry.amount+' '+entry.currency:'';
}

export function saveChoice({category,parent,save}:IconEditorProps,key:string|null){
  if(!iconSelection(category,parent,key).changed)return;
  return save({categoryId:category.categoryId!,revision:category.icon?.revision??0,key});
}

