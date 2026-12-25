// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CategoryPicker} from '../src/components/CategoryPicker';
import {DraftCategory} from '../src/components/DraftCategory';
import {useCategoryPicker} from '../src/components/useCategoryPicker';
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
  const input=el.querySelector<HTMLInputElement>('input[aria-label="Search categories"]')!;
  onChange.mockClear();
  setInput(input,'Foo');
  const results=el.querySelectorAll('.category-picker-search button');
  expect(results[0].textContent).toContain('Food');
  expect(results[1].textContent).toContain('Create “Foo”');
  const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
  act(()=>{input.dispatchEvent(enter);});
  expect(enter.defaultPrevented).toBe(true);
  expect(onChange).toHaveBeenCalledWith('Food');
  expect(api).toHaveBeenCalledTimes(1);
  setInput(input,'Coffee');
  await act(async()=>el.querySelector('button')!.click());
  expect(api).toHaveBeenCalledWith('/api/categories',expect.objectContaining({method:'POST',body:JSON.stringify({name:'Coffee'})}));
  expect(onChange).toHaveBeenCalledWith('Coffee');act(()=>root.unmount());el.remove();
 });

 it('bounds the 500-category picker to the first 50 rendered results and shows the total',async()=>{
  const categories=Array.from({length:500},(_,i)=>({name:'Category '+String(i).padStart(3,'0'),archived:false}));
  const api=vi.fn(async()=>({categories,treeVersion:'v1'}));
  const onChange=vi.fn(),el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  try{
   await act(async()=>root.render(createElement(CategoryPicker,{api:api as never,value:'Category 499',onChange,disabled:false})));
   const select=el.querySelector<HTMLSelectElement>('select')!;
   expect(select.value).toBe('Category 499');
   // placeholder + selected + first 50 visible options, not all 500 rows
   expect(select.querySelectorAll('option')).toHaveLength(52);
   expect(el.querySelector('option[value="Category 499"]')).toBeTruthy();
   expect(el.textContent).toContain('Showing 50 of 500');
   const input=el.querySelector<HTMLInputElement>('input[aria-label="Search categories"]')!;
   setInput(input,'Category');
   const buttons=el.querySelectorAll('.category-picker-results-list button');
   expect(buttons).toHaveLength(51);
   expect(buttons[0].textContent).toContain('Category 000');
   expect(el.textContent).toContain('Showing 50 of 500');
   // Search still narrows over all 500 rows; only rendering is bounded.
   setInput(input,'Category 499');
   expect(el.querySelectorAll('.category-picker-results-list button')).toHaveLength(1);
   expect(el.textContent).not.toContain('Showing 50 of 500');
   const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
   act(()=>{input.dispatchEvent(enter);});
   expect(onChange).toHaveBeenCalledWith('Category 499');
   // Quick create still appears when there is no exact match.
   setInput(input,'Category 999');
   expect([...el.querySelectorAll('.category-picker-results-list button')].some(b=>b.textContent?.includes('Create “Category 999”'))).toBe(true);
   expect(api).toHaveBeenCalledTimes(1);
  }finally{act(()=>root.unmount());el.remove();}
 });

 it('bounds the draft category combobox to the first 50 rendered options and shows the total',async()=>{
  // Direct DraftCategory coverage: the manual draft combobox (not the <select> picker).
  const onChange=vi.fn();
  function Harness(){const picker=useCategoryPicker(api as never,'',onChange);return createElement(DraftCategory,{api:api as never,value:'',picker,disabled:false,merchant:'',amountLabel:''});}
  const categories=Array.from({length:500},(_,i)=>({name:'Category '+String(i).padStart(3,'0'),archived:false}));
  const api=vi.fn(async()=>({categories,treeVersion:'v1'}));
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  try{
   await act(async()=>root.render(createElement(Harness)));
   const input=el.querySelector<HTMLInputElement>('.draft-category input')!;
   act(()=>input.focus());
   setInput(input,'Category');
   expect(el.querySelectorAll('.category-matches [role=option]')).toHaveLength(50);
   expect(el.textContent).toContain('Showing 50 of 500');
   expect(el.querySelector('.category-results > .category-create')?.textContent).toContain('Create “Category”');
   setInput(input,'Category 499');
   const opts=[...el.querySelectorAll('.category-matches [role=option]')];
   expect(opts).toHaveLength(1);expect(opts[0].textContent).toContain('Category 499');
   act(()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
   act(()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));});
   act(()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));});
   expect(onChange).toHaveBeenCalledWith('Category 499');
  }finally{act(()=>root.unmount());el.remove();}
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

const setInput=(input:HTMLInputElement,value:string)=>act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
const setSelect=(select:HTMLSelectElement,value:string)=>act(()=>{select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));});

function renameSetup({value,onChange,onCleanup,seeds}:{value:string;onChange:(value:string)=>void;onCleanup:()=>void;seeds:Array<Array<Record<string,unknown>>>}) {
 const queue:unknown[]=seeds.map(categories=>({categories,treeVersion:'v1'}));
 const api=vi.fn(async(path:string,init?:RequestInit)=>{
  if(init?.method==='POST'){
   const body=JSON.parse(init.body as string);
   if(path==='/api/categories/preview')return {from:body.from,to:body.to,treeVersion:'v1',version:'a'.repeat(64),transactions:1,plans:0,budget:{},aliases:[],children:[],conflicts:[],retained:false};
   if(path==='/api/categories/cleanup')return {ok:true};
   return {ok:true};
  }
  const next=queue.shift();
  return next??{categories:seeds.at(-1),treeVersion:'v1'};
 });
 const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
 const button=(name:string)=>[...el.querySelectorAll('button')].find(node=>node.ariaLabel===name||node.textContent===name)!;
 const rename=async(from:string,to:string)=>{
  await act(async()=>root.render(createElement(CategoryPicker,{api:api as never,value,onChange,onCleanup,disabled:false})));
  act(()=>el.querySelector<HTMLElement>('.category-picker-manage summary')!.click());
  act(()=>button(`More actions for ${from}`).click());
  act(()=>button('Rename or merge…').click());
  const source=el.querySelector<HTMLSelectElement>('label[for] select, .category-merge-panel select')??[...el.querySelectorAll('select')].at(-1)!;
  setSelect(source,from);
  const target=[...el.querySelectorAll<HTMLInputElement>('.category-merge-panel input')].at(-1)!;
  setInput(target,to);
  const previewButton=[...el.querySelectorAll('button')].find(node=>node.textContent==='Preview changes')!;
  await act(async()=>previewButton.click());
  const confirm=[...el.querySelectorAll('button')].find(node=>node.textContent==='Confirm changes')!;
  await act(async()=>confirm.click());
 };
 return {api,el,root,rename};
}

it('rewrites the picker value and fires onCleanup when the manager renames the selected category',async()=>{
 const onChange=vi.fn(),onCleanup=vi.fn();
 const {api,el,root,rename}=renameSetup({value:'Food',onChange,onCleanup,seeds:[
  [{name:'Food',archived:false},{name:'Travel',archived:false}],[{name:'Groceries',archived:false},{name:'Travel',archived:false}],
 ]});
 try{
  await rename('Food','Groceries');
  expect(api.mock.calls.map(([path])=>path)).toContain('/api/categories/preview');
  expect(api.mock.calls.map(([path])=>path)).toContain('/api/categories/cleanup');
  expect(onChange).toHaveBeenCalledWith('Groceries');
  expect(onCleanup).toHaveBeenCalledTimes(1);
 }finally{act(()=>root.unmount());el.remove();}
});

it('does not rewrite the picker value when the manager renames an unselected category',async()=>{
 const onChange=vi.fn(),onCleanup=vi.fn();
 const {api,el,root,rename}=renameSetup({value:'Food',onChange,onCleanup,seeds:[
  [{name:'Food',archived:false},{name:'Travel',archived:false}],[{name:'Food',archived:false},{name:'Journeys',archived:false}],
 ]});
 try{
  await rename('Travel','Journeys');
  expect(api.mock.calls.map(([path])=>path)).toContain('/api/categories/preview');
  expect(api.mock.calls.map(([path])=>path)).toContain('/api/categories/cleanup');
  expect(onChange).not.toHaveBeenCalled();
  // HEAD semantics: managerChanged fires onCleanup for any rename (from&&to), selected or not; only the value rewrite is gated on from===value.
  expect(onCleanup).toHaveBeenCalledTimes(1);
  expect(el.querySelector('select')?.value).toBe('Food');
 }finally{act(()=>root.unmount());el.remove();}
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
  const summary=el.querySelector<HTMLElement>('.category-picker-manage summary')!;
  expect(button('Actions for Rent')).toBeUndefined();
  act(()=>summary.click());
  act(()=>button('Actions for Rent').click());
  await act(async()=>button('Delete permanently…').click());
  const confirm=button('Delete permanently');
  act(()=>summary.click());
  act(()=>summary.click());
  expect(button('Delete permanently')).toBe(confirm);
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
