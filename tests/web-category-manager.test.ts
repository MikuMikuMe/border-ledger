// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {LedgerApiError} from '../src/domain/api';
import {CategoryManager} from '../src/components/CategoryManager';
import {RouteRefresh} from '../src/workspace-refresh';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
describe('category management',()=>{
 it('keeps the menu open when the keyboard also generates a native contextmenu event',async()=>{
  const el=document.createElement('div');
  const root=createRoot(el);
  try{
   await act(async()=>root.render(createElement(CategoryManager,{api:vi.fn() as never,categories:[{name:'Food',archived:false}]})));
   const row=el.querySelector('[role=treeitem]')!;
   for(const type of ['keydown','keyup']){
    act(()=>{row.dispatchEvent(new KeyboardEvent(type,{key:'ContextMenu',bubbles:true}));});
   }
   expect(el.querySelector('[role=menu]')).toBeTruthy();
   act(()=>{row.dispatchEvent(new MouseEvent('contextmenu',{button:-1,bubbles:true}));});
   expect(el.querySelectorAll('[role=menu]')).toHaveLength(1);
  }finally{act(()=>root.unmount());}
 });
 it('commits navigation before building the cached tree and keeps it usable during revalidation',async()=>{
  const snapshot={categories:[{name:'Food',archived:false}]};
  let finish!:(value:typeof snapshot)=>void;
  const api=vi.fn().mockResolvedValueOnce(snapshot).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const el=document.createElement('div');
  const root=createRoot(el);
  const manager=createElement(CategoryManager,{api:api as never});
  try{
   await act(async()=>root.render(manager));
   await act(async()=>root.render(null));
   let firstCommit='';
   await act(async()=>root.render(createElement('section',{ref:(node:HTMLElement|null)=>{
    if(node)firstCommit=node.textContent??'';
   }},manager)));
   expect(firstCommit).toContain('Loading categories');
   expect(el.querySelector('[data-category-name="Food"]')).toBeTruthy();
   await act(async()=>finish({categories:[{name:'Groceries',archived:false}]}));
   expect(el.querySelector('[data-category-name="Groceries"]')).toBeTruthy();
   expect(el.querySelector('[data-category-name="Food"]')).toBeNull();
  }finally{act(()=>root.unmount());}
 });
 it('keeps the tree and focus during a manual refresh until the category request settles',async()=>{
  const snapshot={treeVersion:'v1',categories:[{name:'Food',archived:false}]};
  let finish!:(value:typeof snapshot)=>void;
  const api=vi.fn().mockResolvedValueOnce(snapshot).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const el=document.createElement('div');document.body.append(el);
  const root=createRoot(el),scope={};
  let reading=0;
  const setReading=(next:number|((count:number)=>number))=>{reading=typeof next==='function'?next(reading):next;};
  const render=(revision:number)=>act(async()=>root.render(createElement(RouteRefresh.Provider,{value:{scope,revision,setReading}},
    createElement(CategoryManager,{api:api as never,onChanged:vi.fn()}))));
  try{
   await render(0);
   const search=el.querySelector<HTMLInputElement>('input[type=search]')!;
   search.focus();
   await render(1);
   expect(el.querySelector('[data-category-name="Food"]')).toBeTruthy();
   expect(document.activeElement).toBe(search);
   expect(reading).toBe(1);
   await act(async()=>finish(snapshot));
   expect(reading).toBe(0);
   expect(api).toHaveBeenCalledTimes(2);
  }finally{act(()=>root.unmount());el.remove();}
 });
 it('loads a tree, exposes breadcrumb destinations, and creates a child',async()=>{
  const snapshot={treeVersion:'v1',categories:[
   {name:'Food',archived:false,position:0},
   {name:'Groceries',archived:false,parent:'Food',position:0},
   {name:'Restaurants',archived:false,parent:'Food',position:1},
   {name:'Travel',archived:false,position:1},
  ]};
  const api=vi.fn(async(path:string,init?:RequestInit)=>{
   if(path==='/api/categories')return snapshot;
   if(path==='/api/categories/create')return {ok:true};
   throw new Error(`Unexpected ${path} ${init?.body??''}`);
  });
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,onChanged:vi.fn()})));
  expect(el.textContent).toContain('Food');
  expect(el.querySelector('[data-category-name="Groceries"]')).toBeNull();
  act(()=>el.querySelector<HTMLButtonElement>('button[aria-label="Expand Food"]')!.click());
  expect(el.querySelector('[data-category-name="Groceries"]')).toBeTruthy();
  const more=[...el.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')==='More actions for Food')!;
  await act(async()=>more.click());
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.textContent==='Add subcategory')!.click());
  const nameInput=el.querySelector('input[aria-label="New category name"]')!;
  act(()=>{
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(nameInput,'Coffee');
   nameInput.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const enter=(isComposing:boolean)=>act(async()=>{nameInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing}));});
  await enter(true);
  expect(api).not.toHaveBeenCalledWith('/api/categories/create',expect.anything());
  await enter(false);
  expect(api).toHaveBeenCalledWith('/api/categories/create',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Coffee',parent:'Food',treeVersion:'v1'})}));
  act(()=>root.unmount());el.remove();
 });

 it('lists top-level move destination without the source branch',async()=>{
  const api=vi.fn(async(path:string)=>path==='/api/categories'?{treeVersion:'v2',categories:[
   {name:'Food',archived:false,position:0},{name:'Groceries',archived:false,parent:'Food',position:0},{name:'Travel',archived:false,position:1},
  ]}:{ok:true});
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,onChanged:vi.fn()})));
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')==='More actions for Food')!.click());
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.textContent==='Move to…')!.click());
  const options=[...el.querySelectorAll('select.category-destination option')].map(option=>option.textContent);
  expect(options).toEqual(['Top level','Travel']);
  act(()=>root.unmount());el.remove();
 });

 it('confirms removal with the exact active descendants',async()=>{
  const api=vi.fn(async(path:string)=>path==='/api/categories'?{treeVersion:'v3',categories:[
   {name:'Food',archived:false},{name:'Groceries',archived:false,parent:'Food'},{name:'Produce',archived:false,parent:'Groceries'},
  ]}:{ok:true});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,onChanged:vi.fn()})));
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.getAttribute('aria-label')==='More actions for Food')!.click());
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.textContent==='Remove category')!.click());
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Groceries, Produce'));
  expect(api).toHaveBeenCalledWith('/api/categories/remove',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Food',treeVersion:'v3'})}));
  confirm.mockRestore();act(()=>root.unmount());el.remove();
 });

 it('cancels a press-hold drag with Escape without mutating the tree',async()=>{
  vi.useFakeTimers();
  const api=vi.fn(async(path:string)=>path==='/api/categories'?{treeVersion:'v4',categories:[{name:'Food',archived:false},{name:'Travel',archived:false}]}:{ok:true});
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,onChanged:vi.fn()})));
  const row=el.querySelector('[data-category-name="Food"]')!;
  act(()=>row.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true,button:0,clientX:10,clientY:10})));
  act(()=>{vi.advanceTimersByTime(370);});
  expect(el.textContent).toContain('Dragging Food');
  const tree=el.querySelector<HTMLElement>('.category-tree')!;
  const lift=el.querySelector<HTMLElement>('.category-lift')!;
  const initial=tree.style.cssText;
  act(()=>window.dispatchEvent(new MouseEvent('pointermove',{clientX:150,clientY:200})));
  expect(tree.style.cssText).toBe(initial);
  expect(lift.style.getPropertyValue('--lift-x')).toBe('114px');
  expect(lift.style.getPropertyValue('--lift-y')).toBe('116px');
  const grip=row.querySelector<HTMLButtonElement>('.category-grip')!;
  grip.scrollIntoView=vi.fn();
  act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(document.activeElement).toBe(grip);
  expect(grip.scrollIntoView).toHaveBeenCalledWith({block:'nearest',inline:'nearest',behavior:'instant'});
  expect(el.textContent).toContain('Category move cancelled.');
  expect(api).not.toHaveBeenCalledWith('/api/categories/move',expect.anything());
  act(()=>root.unmount());el.remove();vi.useRealTimers();
 });

 it('previews a rename before enabling confirmation',async()=>{
  const api=vi.fn(async(path:string)=>path.endsWith('/preview')?{from:'Food',to:'Dining',transactions:2,budget:{allocations:1},conflicts:[],version:'a'.repeat(64)}:{ok:true});
  const changed=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,categories:[{name:'Food',archived:false}],onChanged:changed})));
  const source=el.querySelector('select')!;act(()=>{source.value='Food';source.dispatchEvent(new Event('change',{bubbles:true}));});
  const input=el.querySelector('.category-merge-panel input')!;act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Dining');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Preview changes')!.click();});
  expect(el.textContent).toContain('Transactions: 2');expect(el.textContent).toContain('Budget entries: 1');
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Confirm changes')!.click();});
  expect(api).toHaveBeenCalledWith('/api/categories/cleanup',expect.objectContaining({method:'POST'}));expect(changed).toHaveBeenCalledWith('Food','Dining');act(()=>root.unmount());el.remove();
 });
 it('offers restoration of an archived category',async()=>{
  const api=vi.fn(async()=>({ok:true})),changed=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,categories:[{name:'Old',archived:true}],onChanged:changed})));
  act(()=>el.querySelector<HTMLButtonElement>('[aria-label="Actions for Old"]')!.click());
  expect(el.textContent).not.toContain('Delete permanently');
  await act(async()=>{[...el.querySelectorAll('button')].find(node=>node.textContent==='Restore')!.click();});
  expect(api).toHaveBeenCalledWith('/api/categories/restore',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Old'})}));expect(changed).toHaveBeenCalled();act(()=>root.unmount());el.remove();
 });
});

const organizerRows=[
 {name:'Skin Care',archived:false,categoryId:'skin',position:0,icon:{choice:'manual' as const,assetId:null,revision:4,fallbackKey:'pump'}},
 {name:'Travel',archived:false,categoryId:'trip',position:1},
];
async function organizer(api=vi.fn(async()=>({ok:true}))){
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 const render=async(treeVersion:string,undoMergeId?:string)=>act(async()=>root.render(createElement(CategoryManager,{api:api as never,categories:organizerRows,treeVersion,undoMergeId,onChanged:vi.fn()})));
 await render('v1');
 const button=(name:string)=>[...el.querySelectorAll('button')].find(item=>item.ariaLabel===name||item.textContent===name)!;
 const dispose=()=>{act(()=>root.unmount());el.remove();};
 return {el,render,button,dispose,api};
}
it('shows the saved symbol and one keyboard move grip without up or down commands',async()=>{
 const {el,button,dispose}=await organizer();
 try{
  expect(el.querySelector('[data-category-name="Skin Care"] [data-icon=pump]')).toBeTruthy();
  act(()=>button('More actions for Skin Care').click());
  expect(el.textContent).not.toMatch(/Move up|Move down/);
  act(()=>button('Move Skin Care').click());
  expect(document.activeElement).toBe(el.querySelector('select.category-destination'));
  act(()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(document.activeElement).toBe(button('Move Skin Care'));
 }finally{dispose();}
});
it('ignores a delayed release after Escape but accepts a fresh grip press',async()=>{
 vi.useFakeTimers();
 const {el,button,dispose}=await organizer();
 try{
  const grip=button('Move Skin Care');
  const send=(type:string)=>act(()=>{grip.dispatchEvent(new MouseEvent(type,{bubbles:true,button:0,detail:1}));});
  send('pointerdown');
  act(()=>vi.advanceTimersByTime(360));
  act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  act(()=>vi.advanceTimersByTime(550));
  send('pointerup');send('click');
  expect(el.querySelector('.category-destination')).toBeNull();
  send('pointerdown');send('pointerup');send('click');
  expect(el.querySelector('.category-destination')).toBeTruthy();
 }finally{dispose();vi.useRealTimers();}
});
it('cancels a lifted grip and returns focus when its tree version changes',async()=>{
 vi.useFakeTimers();
 const {el,render,button,api,dispose}=await organizer();
 try{
  act(()=>button('Move Skin Care').dispatchEvent(new MouseEvent('pointerdown',{bubbles:true,button:0,clientY:22})));
  act(()=>vi.advanceTimersByTime(360));
  expect(el.querySelector('.is-dragging')).toBeTruthy();
  await render('v2');
  expect(el.querySelector('.is-dragging')).toBeNull();
  expect(document.activeElement).toBe(button('Move Skin Care'));
  expect(api).not.toHaveBeenCalled();
 }finally{dispose();vi.useRealTimers();}
});
it('shows the surviving icon and reviews a fresh reversal before undoing a merge',async()=>{
 const api=vi.fn(async(path:string)=>({
  '/api/categories/preview':{from:'Travel',to:'Skin Care',version:'merge',transactions:1,budget:{},conflicts:[],survivor:organizerRows[0]},
  '/api/categories/cleanup':{operationId:'op'},
  '/api/categories/reversal-preview':{from:'Skin Care',to:'Travel',version:'undo',operationId:'op',transactions:1,budget:{},source:organizerRows[1]},
  '/api/categories/reverse':{ok:true},
 }[path]));
 const {el,render,button,dispose}=await organizer(api as never);
 try{
  act(()=>button('More actions for Travel').click());
  act(()=>button('Rename or merge…').click());
  const input=el.querySelector('.category-merge-panel input')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Skin Care');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>button('Preview changes').click());
  expect(el.querySelector('.category-preview [data-icon=pump]')).toBeTruthy();
  await act(async()=>button('Confirm changes').click());
  await render('v2','op');
  await act(async()=>button('Undo merge').click());
  expect(api).toHaveBeenLastCalledWith('/api/categories/reversal-preview',expect.anything());
  await act(async()=>button('Confirm changes').click());
  expect(api).toHaveBeenLastCalledWith('/api/categories/reverse',expect.objectContaining({body:JSON.stringify({operationId:'op',version:'undo'})}));
 }finally{dispose();}
});

it('offers Undo after the reply to a saved merge is lost and when the screen opens again',async()=>{
 let saved=false;
 const api=vi.fn(async(path:string)=>{
  if(path==='/api/categories')return {categories:organizerRows,treeVersion:saved?'v2':'v1',...(saved&&{undoMergeId:'op'})};
  if(path==='/api/categories/preview')return {from:'Travel',to:'Skin Care',version:'merge',transactions:1,budget:{},conflicts:[],survivor:organizerRows[0]};
  saved=true;throw TypeError('Failed to fetch');
 });
 const open=async()=>{
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:((path:string)=>api(path)) as never})));
  return {el,button:(name:string)=>[...el.querySelectorAll('button')].find(item=>item.ariaLabel===name||item.textContent===name),close:()=>{act(()=>root.unmount());el.remove();}};
 };
 const first=await open();
 try{
  expect(first.button('Undo merge')).toBeUndefined();
  act(()=>first.button('More actions for Travel')!.click());
  act(()=>first.button('Rename or merge…')!.click());
  const input=first.el.querySelector('.category-merge-panel input')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Skin Care');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>first.button('Preview changes')!.click());
  await act(async()=>first.button('Confirm changes')!.click());
  expect(first.button('Undo merge')).toBeTruthy();
 }finally{first.close();}
 const again=await open();
 try{expect(again.button('Undo merge')).toBeTruthy();}finally{again.close();}
});

it('keeps Enter in organizer search and rename fields from submitting the enclosing transaction',async()=>{
 const {el,button,dispose,api}=await organizer();
 try{
  act(()=>button('More actions for Travel').click());
  act(()=>button('Rename or merge…').click());
  for(const selector of ['input[type="search"]','.category-merge-panel input']){
   const event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter'});
   act(()=>el.querySelector(selector)!.dispatchEvent(event));
   expect(event.defaultPrevented).toBe(true);
  }
  expect(api).not.toHaveBeenCalled();
 }finally{dispose();}
});

it.each([true,false])('restores focus by identity after a stale move, even if the original still exists = %s',async survives=>{
 const food={name:'Food',archived:false,categoryId:'source'};
 const initial=[...organizerRows,food,{name:'Paris',archived:false,parent:'Travel'}];
 const latest=[...initial.filter(c=>c!==food),{...food,categoryId:'replacement'}];
 if(survives)latest.push({...food,name:'Dining',parent:'Paris'});
 const api=vi.fn().mockResolvedValueOnce({treeVersion:'old',categories:initial})
  .mockRejectedValueOnce(new LedgerApiError(409,'conflict')).mockResolvedValueOnce({treeVersion:'new',categories:latest});
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 try{
  await act(async()=>root.render(createElement(CategoryManager,{api})));
  act(()=>el.querySelector<HTMLButtonElement>('[aria-label="Move Food"]')!.click());
  const destination=el.querySelector<HTMLSelectElement>('select.category-destination')!;
  act(()=>{destination.value='Skin Care';destination.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>[...el.querySelectorAll('button')].find(button=>button.textContent==='Move category')!.click());
  expect(api).toHaveBeenCalledTimes(3);
  expect(document.activeElement).toBe(survives?el.querySelector('[aria-label="Move Dining"]'):el.querySelector('.category-manager-heading button'));
  if(survives)expect(el.querySelector('[data-category-name="Dining"]')?.getAttribute('aria-level')).toBe('3');
 }finally{act(()=>root.unmount());el.remove();}
});

const rent={name:'Rent',categoryId:'rent-id',archived:true};
const removed={treeVersion:'v1',categories:[...organizerRows,rent,{name:'Merged',categoryId:'merged',archived:true,restorable:false}]};
const target={name:'Rent',categoryId:'rent-id',treeVersion:'v1'};
const impact={...target,transactions:2,plans:1,aliases:0,children:['Bills'],retained:true,version:'a'.repeat(64)};

async function removedManager(api=vi.fn()){
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 const render=async(treeVersion='v1')=>act(async()=>root.render(createElement(CategoryManager,{api,categories:removed.categories,treeVersion})));
 await render();
 const button=(name:string)=>[...el.querySelectorAll('button')].find(item=>item.ariaLabel===name||item.textContent===name);
 const press=async(name:string)=>act(async()=>{expect(button(name)).toBeDefined();button(name)!.click();});
 const dispose=()=>{act(()=>root.unmount());el.remove();};
 return {el,render,button,press,dispose,api};
}

it('discloses actions for one removed category and requires a fresh confirmation after cancel',async()=>{
 const {el,button,press,api,dispose}=await removedManager(vi.fn().mockResolvedValueOnce(impact).mockResolvedValueOnce(impact).mockResolvedValueOnce({ok:true}));
 try{
  expect(button('Actions for Merged')).toBeUndefined();
  expect(button('Restore')).toBeUndefined();
  await press('Actions for Rent');
  expect(button('Restore')).toBeDefined();
  await press('Delete permanently…');
  expect(api).toHaveBeenCalledWith('/api/categories/purge-preview',expect.objectContaining({body:JSON.stringify(target)}));
  expect(el.textContent).toContain('Bills');
  expect(el.textContent).toContain('transaction history');
  expect(document.activeElement).toBe(button('Cancel'));
  await press('Cancel');
  expect(api).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(button('Actions for Rent'));
  await press('Actions for Rent');
  await press('Delete permanently…');
  await press('Delete permanently');
  expect(api).toHaveBeenCalledTimes(3);
  expect(api).toHaveBeenLastCalledWith('/api/categories/purge',expect.objectContaining({body:JSON.stringify({...target,version:impact.version,confirm:true})}));
  expect(el.textContent).toContain('Category permanently deleted.');
 }finally{dispose();}
});

it('discards an in-flight preview on Escape or a new tree version',async()=>{
 for(const cancel of ['escape','refresh']){
  let resolve!:(value:typeof impact)=>void;
  const deferred=new Promise<typeof impact>(done=>{resolve=done;});
  const {el,button,press,api,dispose,render}=await removedManager(vi.fn().mockReturnValueOnce(deferred));
  try{
   await press('Actions for Rent');await press('Delete permanently…');
   if(cancel==='escape')act(()=>el.querySelector('.category-archived button')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
   else await render('v2');
   await act(async()=>resolve(impact));
   expect(button('Delete permanently')).toBeUndefined();
   expect(document.activeElement).toBe(button('Actions for Rent'));
   expect(api).toHaveBeenCalledTimes(1);
  }finally{dispose();}
 }
});

it('rejects malformed review and write responses without leaving an actionable confirmation',async()=>{
 const {el,button,press,api,dispose}=await removedManager(vi.fn().mockResolvedValueOnce({...impact,categoryId:'stale'}).mockResolvedValueOnce(impact).mockResolvedValueOnce({ok:false}));
 try{
  await press('Actions for Rent');await press('Delete permanently…');
  expect(button('Delete permanently')).toBeUndefined();
  expect(el.querySelector('[role=alert]')).toBeTruthy();
  expect(api).toHaveBeenCalledTimes(1);
  if(!button('Delete permanently…'))await press('Actions for Rent');
  await press('Delete permanently…');await press('Delete permanently');
  expect(el.textContent).not.toContain('Category permanently deleted.');
  expect(button('Delete permanently')).toBeUndefined();
  expect(el.querySelector('[role=alert]')).toBeTruthy();
 }finally{dispose();}
});
