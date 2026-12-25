// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {DraftCategory} from '../src/components/DraftCategory';
import {useCategoryPicker} from '../src/components/useCategoryPicker';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

 it('keeps the merchant suggestion lookup on the full list when the suggested category is past the rendered prefix',async()=>{
  // A merchant suggestion can point at a category beyond the first 50 rendered
  // rows (e.g. the 75th). The suggestion hint must still be found; looking it
  // up in the capped options list silently dropped the hint.
  const onChange=vi.fn();
  const categories=Array.from({length:100},(_,i)=>({name:'Shop '+String(i).padStart(3,'0'),archived:false}));
  const api=vi.fn(async()=>({categories,treeVersion:'v1'}));
  function Harness(){
   const picker=useCategoryPicker(api as never,'',onChange);
   return createElement(DraftCategory,{api:api as never,value:'',picker,disabled:false,merchant:'',amountLabel:'',suggested:'Shop 075'});
  }
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  try{
   await act(async()=>root.render(createElement(Harness)));
   const hint=[...el.querySelectorAll('button')].find(node=>node.textContent==='Shop 075');
   expect(hint).toBeTruthy();
   act(()=>hint!.click());
   expect(onChange).toHaveBeenCalledWith('Shop 075');
  }finally{act(()=>root.unmount());el.remove();}
 });


