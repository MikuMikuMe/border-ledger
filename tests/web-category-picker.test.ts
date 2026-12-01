// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CategoryPicker} from '../src/components/CategoryPicker';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
describe('category picker',()=>{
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
