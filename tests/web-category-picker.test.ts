// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CategoryPicker} from '../src/components/CategoryPicker';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
describe('category picker',()=>{
 it('keeps authorized rows on a dropped reopen and never shares them with another session',async()=>{
  const api=vi.fn().mockResolvedValueOnce({categories:[{name:'Personal food',archived:false}]}).mockRejectedValue(new TypeError('offline'));
  const other=vi.fn().mockRejectedValue(new TypeError('offline'));
  const el=document.createElement('div'),root=createRoot(el);
  const open=(key:string,read:typeof api)=>act(async()=>root.render(createElement(CategoryPicker,{key,api:read,value:'',onChange:vi.fn(),disabled:false})));
  try{
   await open('first',api);
   await open('reopened',api);
   expect(el.querySelector('option[value="Personal food"]')).toBeTruthy();
   expect(el.querySelector('[role=alert]')?.textContent).toContain('Retry');
   await open('other',other);
   expect(el.textContent).not.toContain('Personal food');
   expect(el.querySelector('select')?.disabled).toBe(true);
  }finally{act(()=>root.unmount());}
 });
 it('shares one simultaneous categories read between mounted consumers',async()=>{
  const api=vi.fn().mockResolvedValue({categories:[{name:'Groceries',archived:false}]});
  const el=document.createElement('div'),root=createRoot(el);
  try{
   await act(async()=>root.render([1,2].map(key=>createElement(CategoryPicker,{key,api,value:'',onChange:vi.fn(),disabled:false}))));
   expect(api).toHaveBeenCalledTimes(1);
   expect(el.querySelectorAll('.category-picker > select option[value="Groceries"]')).toHaveLength(2);
  }finally{act(()=>root.unmount());}
 });
 it('shows breadcrumb paths and preserves an archived selected value',async()=>{
  const api=vi.fn(async()=>({treeVersion:'v1',categories:[
   {name:'Food',archived:false},{name:'Groceries',archived:false,parent:'Food'},{name:'Old',archived:true,restorable:true},
  ]}));
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryPicker,{api:api as never,value:'Old',onChange:vi.fn(),disabled:false})));
  expect(el.querySelector('option[value="Old"]')?.textContent).toContain('Old');
  expect(el.textContent).toContain('Food / Groceries');
  act(()=>root.unmount());el.remove();
 });

 it('selects existing categories and creates new names explicitly',async()=>{
  const api=vi.fn(async(path:string,init?:RequestInit)=>init?.method==='POST'?{ok:true}:{categories:[{name:'Food',archived:false},{name:'Travel',archived:false}]});
  const onChange=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryPicker,{api:api as never,value:'',onChange,disabled:false})));
  const select=el.querySelector('select')!;
  act(()=>{select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
  expect(onChange).toHaveBeenCalledWith('Food');
  const disclosure=[...el.querySelectorAll('summary')].find(node=>node.textContent==='Search or create a category')!;
  expect(disclosure.parentElement?.hasAttribute('open')).toBe(false);
  act(()=>disclosure.click());
  const input=el.querySelector('input')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Coffee');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>el.querySelector('button')!.click());
  expect(api).toHaveBeenCalledWith('/api/categories',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Coffee'})}));
  expect(onChange).toHaveBeenCalledWith('Coffee');act(()=>root.unmount());el.remove();
 });

 it('keeps the current selection visible when filtering unrelated categories',async()=>{
  const api=vi.fn(async()=>({categories:[{name:'Food',archived:false},{name:'Travel',archived:false}]}));
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  await act(async()=>root.render(createElement(CategoryPicker,{api:api as never,value:'Food',onChange:vi.fn(),disabled:false})));
  const input=el.querySelector<HTMLInputElement>('input[aria-label="Search categories"]')!;
  act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Travel');input.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(el.querySelector('select')?.value).toBe('Food');
  act(()=>root.unmount());el.remove();
 });
});

it('keeps an enclosing transaction intact and returns focus after the removed row disappears on refresh',async()=>{
 const rent={name:'Rent',categoryId:'rent-id',archived:true};
 const food={name:'Food',categoryId:'food-id',archived:false};
 const preview={name:'Rent',categoryId:'rent-id',treeVersion:'v1',version:'a'.repeat(64),
  transactions:0,plans:0,aliases:0,children:[],retained:false};
 let release!:()=>void;
 const waiting=new Promise<void>(done=>{release=done;});
 const api=vi.fn().mockResolvedValueOnce({categories:[food,rent],treeVersion:'v1'}).mockResolvedValueOnce(preview)
  .mockResolvedValueOnce({ok:true}).mockReturnValueOnce(waiting.then(()=>({categories:[food],treeVersion:'v2'})));
 const onChange=vi.fn(),onSubmit=vi.fn();
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 const button=(name:string)=>[...el.querySelectorAll('button')].find(node=>node.ariaLabel===name||node.textContent===name)!;
 try{
  await act(async()=>root.render(createElement('form',{onSubmit},createElement(CategoryPicker,{api,value:'Food',onChange,disabled:false}))));
  act(()=>el.querySelector<HTMLElement>('.category-picker-manage summary')!.click());
  act(()=>button('Actions for Rent').click());
  await act(async()=>button('Delete permanently…').click());
  const confirm=button('Delete permanently');
  await act(async()=>{confirm.click();confirm.click();});
  expect(api.mock.calls.map(([path])=>path)).toEqual(['/api/categories','/api/categories/purge-preview','/api/categories/purge','/api/categories']);
  expect(button('Actions for Rent').disabled).toBe(true);
  await act(async()=>release());
  expect(button('Actions for Rent')).toBeUndefined();
  expect(document.activeElement).toBe(button('New category'));
  expect(el.querySelector('select')?.value).toBe('Food');
  expect(onChange).not.toHaveBeenCalled();expect(onSubmit).not.toHaveBeenCalled();
 }finally{act(()=>root.unmount());el.remove();}
});
