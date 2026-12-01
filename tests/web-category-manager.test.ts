// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CategoryManager} from '../src/components/CategoryManager';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
describe('category management',()=>{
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
  await act(async()=>[...el.querySelectorAll('button')].find(node=>node.textContent==='Create category')!.click());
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
  act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(el.textContent).toContain('Category move cancelled.');
  expect(api).not.toHaveBeenCalledWith('/api/categories/move',expect.anything());
  act(()=>root.unmount());el.remove();vi.useRealTimers();
 });

 it('previews a rename before enabling confirmation',async()=>{
  const api=vi.fn(async(path:string)=>path.endsWith('/preview')?{from:'Food',to:'Dining',transactions:2,budget:{allocations:1},conflicts:[],version:'a'.repeat(64)}:{ok:true});
  const changed=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,categories:[{name:'Food',archived:false}],onChanged:changed})));
  const source=el.querySelector('select')!;act(()=>{source.value='Food';source.dispatchEvent(new Event('change',{bubbles:true}));});
  const input=el.querySelector('input')!;act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Dining');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Preview changes')!.click();});
  expect(el.textContent).toContain('2 transactions');expect(el.textContent).toContain('1 budget');
  await act(async()=>{[...el.querySelectorAll('button')].find(x=>x.textContent==='Confirm changes')!.click();});
  expect(api).toHaveBeenCalledWith('/api/categories/cleanup',expect.objectContaining({method:'POST'}));expect(changed).toHaveBeenCalledWith('Food','Dining');act(()=>root.unmount());el.remove();
 });
 it('offers restoration of an archived category',async()=>{
  const api=vi.fn(async()=>({ok:true})),changed=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryManager,{api:api as never,categories:[{name:'Old',archived:true}],onChanged:changed})));
  await act(async()=>{[...el.querySelectorAll('button')].find(node=>node.textContent==='Restore Old')!.click();});
  expect(api).toHaveBeenCalledWith('/api/categories/restore',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Old'})}));expect(changed).toHaveBeenCalled();act(()=>root.unmount());el.remove();
 });
});
