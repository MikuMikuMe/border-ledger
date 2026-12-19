// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { CategoryManager } from '../src/components/CategoryManager';
import { ManualTransactions } from '../src/components/ManualTransactions';
import {ledgerSession} from '../src/domain/api';
import type { LedgerApi } from '../src/domain/api';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;

describe('manual transaction form',()=>{
  it('refreshes activity after category cleanup even when the entry is canceled',async()=>{
    let writes=0;
    const api:LedgerApi=async <T>(path:string)=>{
      if(path==='/api/analysis/ocr/configuration')return null as T;
      if(path.includes('/manual-matches'))return {matches:[]} as T;
      if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
      if(path==='/api/categories/preview')return {from:'Food',to:'Dining',transactions:1,budget:{},conflicts:[],version:'v1'} as T;
      if(path==='/api/categories/cleanup')return {ok:true} as T;
      writes++;return {id:'saved'} as T;
    };
    const changed=vi.fn(async()=>{}),container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement('div',null,
        createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:changed}),
        createElement(CategoryManager,{api,onChanged:changed}))));
      await act(async()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!.click());
      const manager=container.querySelector('.category-merge-panel')!;
      expect(manager.closest('form.manual-form')).toBeNull();
      act(()=>manager.querySelector('summary')!.click());
      const select=manager.querySelector('select') as HTMLSelectElement;
      act(()=>{select.value='Food';select.dispatchEvent(new Event('change',{bubbles:true}));});
      const target=manager.querySelector('input') as HTMLInputElement;
      act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(target,'Dining');target.dispatchEvent(new Event('input',{bubbles:true}));});
      await act(async()=>[...manager.querySelectorAll('button')].find(node=>node.textContent==='Preview changes')!.click());
      await act(async()=>[...manager.querySelectorAll('button')].find(node=>node.textContent==='Confirm changes')!.click());
      expect(changed).toHaveBeenCalledOnce();
      await act(async()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Cancel')!.click());
      expect(writes).toBe(0);
    } finally {act(()=>root.unmount());container.remove();}
  });

  it('keeps the same request and fields when a save outcome is uncertain',async()=>{
    const writes:string[]=[];
    const api:LedgerApi=async <T>(path:string,init?:RequestInit)=>{
      if(path==='/api/analysis/ocr/configuration')return null as T;
      if(path.includes('/manual-matches'))return {matches:[]} as T;
      if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
      writes.push(String(init?.body));if(writes.length===1)throw new Error('connection lost');return {id:'saved'} as T;
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container),changed=vi.fn(async()=>{});
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:changed})));
      const button=(label:string)=>[...container.querySelectorAll('button')].find(node=>node.textContent===label)!;
      await act(async()=>button('Add transaction').click());
      const set=(label:string,value:string)=>{const input=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      act(()=>{set('Description','Coffee');set('Amount','12.34');chooseFood(container);});
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(container.textContent).toContain('Save status is unknown');
      expect(container.querySelector('fieldset')?.disabled).toBe(true);
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(writes).toHaveLength(2);expect(writes[0]).toBe(writes[1]);expect(changed).toHaveBeenCalledOnce();
    } finally {act(()=>root.unmount());container.remove();}
  });
  it('reports a successful save when the subsequent refresh fails',async()=>{
    let writes=0;
    const api:LedgerApi=async <T>(path:string)=>{
      if(path==='/api/analysis/ocr/configuration')return null as T;
      if(path.includes('/manual-matches'))return {matches:[]} as T;
      if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
      writes++;return {id:'saved'} as T;
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{throw new Error('refresh failed');}})));
      const button=[...container.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!;
      await act(async()=>button.click());
      const set=(label:string,value:string)=>{const input=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      act(()=>{set('Description','Coffee');set('Amount','12.34');chooseFood(container);});
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(writes).toBe(1);
      expect(container.textContent).toContain('Transaction saved, but refresh failed');
      expect(container.textContent).not.toContain('Save status is unknown');
    } finally {act(()=>root.unmount());container.remove();}
  });

  it('moves focus into the form, associates amount errors, and restores focus on cancel',async()=>{
    const api:LedgerApi=async <T>()=>({matches:[]} as T);
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      act(()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!.click());
      const amount=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith('Amount'))!.querySelector('input')!;
      expect(document.activeElement).toBe(amount);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(amount,'1.001');
      act(()=>amount.dispatchEvent(new Event('input',{bubbles:true})));
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(amount.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(amount.getAttribute('aria-describedby')!)?.textContent).toContain('decimal places');
      act(()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Cancel')!.click());
      expect((document.activeElement as HTMLElement).textContent).toBe('Add transaction');
    } finally {act(()=>root.unmount());container.remove();}
  });

  it('shows the account, amount, and clear status for duplicate candidates',async()=>{
    const api:LedgerApi=async <T>()=>({matches:[{manualId:'manual',bankId:'bank',accountId:'acct',manualDate:'2026-11-07',bankDate:'2026-11-08',manualMerchant:'Coffee',bankMerchant:'Coffee Bank',amountMinor:-1234,currency:'CAD',bankAmountMinor:-1234,bankCurrency:'CAD',category:'Food',note:null,decision:'open',revision:0}]} as T);
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Example Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      expect(container.textContent).toContain('Example Bank · Chequing');
      expect(container.textContent).toContain('Needs review');
      expect(container.textContent?.match(/12\.34/g)).toHaveLength(2);
    } finally {act(()=>root.unmount());container.remove();}
  });

});

it('keeps header Add unavailable until there is a posting account',async()=>{
  const target=document.createElement('div'),header=document.createElement('div');
  const root=createRoot(target);
  const api:LedgerApi=async<T>()=>({matches:[]} as T);
  try {
    await act(async()=>root.render(createElement(ManualTransactions,{header,accounts:[],api,onChanged:async()=>{}})));
    const add=header.querySelector('button')!;
    expect(add.disabled).toBe(true);
    expect(add.title).toBe('Add an account before recording a transaction.');
    act(()=>add.click());
    expect(target.querySelector('form')).toBeNull();
  } finally {act(()=>root.unmount());}
});

function chooseFood(host:HTMLElement){
  const category=host.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Category"]')!;
  category.focus();
  category.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
  category.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
}

describe('Pulse Add',()=>{
  const bank={id:'a',name:'Chequing',institution:'Bank',currency:'CAD'};
  const card={...bank,id:'b',name:'Card',currencies:['CAD','USD']};
  const history=[{merchant:'Sephora',category:'Food'}];
  function mockLedger(){
    const writes:{path:string;body:Record<string,string>}[]=[];
    const categories=[
      {name:'Food',archived:false},
      {name:'Rent',archived:false,categoryId:'housing',icon:{choice:'manual',fallbackKey:'key',revision:3,assetId:null}},
      {name:'April',archived:false,categoryId:'april',parent:'Rent'},
    ];
    const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
      if(init?.body)writes.push({path,body:JSON.parse(String(init.body))});
      if(path==='/api/categories'){
        if(init?.body){categories.push({name:'Skin Care',archived:false});throw Error('competing creation');}
        return {categories:[...categories]} as T;
      }
      return {matches:[],id:'new-payment'} as T;
    };
    return {writes,api};
  }
  async function draft(){
    const {writes,api}=mockLedger();
    const host=document.createElement('div'),root=createRoot(host);
    document.body.append(host);
    const render=(accounts=[bank,card])=>act(async()=>root.render(createElement(ManualTransactions,{accounts,api,history,timeZone:'America/Toronto',onChanged:async()=>{}})));
    const button=(text:string)=>[...host.querySelectorAll('button')].find(node=>node.textContent===text)!;
    const field=(label:string)=>[...host.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input,select') as HTMLInputElement;
    const change=(input:HTMLInputElement|HTMLSelectElement,value:string)=>act(()=>{
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);
      input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
    });
    const submit=()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await render();await act(async()=>button('Add transaction').click());
    return {writes,host,button,field,change,submit,render,dispose(){act(()=>root.unmount());host.remove();}};
  }
  it('previews a description, cancels intact and requires a separate Save',async()=>{
    const {host,field,button,change,writes,dispose}=await draft();
    try{
      change(field('Amount'),'9');
      expect(button('Describe purchase')).toBeTruthy();
      act(()=>button('Describe purchase').click());
      change(field('Purchase description'),'Lunch at Metro yesterday CAD 23.50');
      act(()=>button('Cancel').click());
      expect(field('Amount').value).toBe('9');
      change(field('Amount'),'');
      act(()=>button('Describe purchase').click());
      change(field('Purchase description'),'Lunch at Metro yesterday CAD 23.50');
      act(()=>button('Use details').click());
      expect([field('Amount').value,field('Description').value,host.querySelector<HTMLInputElement>('.draft-category input')?.value]).toEqual(['23.50','Metro','Food']);
      expect(writes).toEqual([]);
    }finally{dispose();}
  });
  it('shows local merchant matches, collapses details and keeps management out of the draft',async()=>{
    const {host,field,button,change,writes,dispose}=await draft();
    try{
      expect(host.querySelector('form .category-picker-manage')).toBeNull();
      expect(field('Date').closest('details')?.open).toBe(false);
      change(field('Description'),'Seph');
      act(()=>button('Sephora').click());
      expect(field('Description').value).toBe('Sephora');
      expect(button('Food')).toBeTruthy();
      expect(writes).toEqual([]);
    }finally{dispose();}
  });
  it('offers a matching category before creation and keeps both keyboard choices reachable',async()=>{
    const {host,change,writes,dispose}=await draft();
    try{
      const input=host.querySelector<HTMLInputElement>('.draft-category input')!;
      const key=(key:string)=>act(()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));});
      const selected=()=>host.querySelector('.category-results [aria-selected="true"]')?.textContent;
      act(()=>input.focus());
      change(input,'ren');
      expect(host.querySelector('.category-results button')?.textContent).toContain('Rent');
      expect(selected()).toContain('Rent');
      key('ArrowDown');
      key('ArrowDown');
      expect(selected()).toContain('Create “ren”');
      key('ArrowUp');
      key('ArrowUp');
      key('Enter');
      expect(input.value).toBe('Rent');
      expect(document.activeElement).toBe(input);
      expect(writes).toEqual([]);
    }finally{dispose();}
  });
  it('shows the manual and inherited icon in local category results',async()=>{
    const {host,change,writes,dispose}=await draft();
    try{
      const search=host.querySelector<HTMLInputElement>('input[aria-label="Category"]')!;
      change(search,'Rent');
      const icons=host.querySelectorAll('.category-results [data-icon]');
      expect([...icons].map(icon=>icon.getAttribute('data-icon'))).toEqual(['key','key']);
      expect(writes).toEqual([]);
    }finally{dispose();}
  });
  it('rereads competing quick creation and allows selection of only the active canonical name',async()=>{
    const {host,field,change,writes,dispose}=await draft();
    try{
      change(field('Amount'),'30');change(field('Description'),'Sephora');
      const search=host.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Category"]')!;
      change(search,'skin care');
      expect(host.querySelector('.category-results [data-icon="pump"]')).toBeTruthy();
      await act(async()=>host.querySelector<HTMLButtonElement>('.category-results button')!.click());
      const option=host.querySelector<HTMLButtonElement>('.category-results [role="option"]')!;
      expect(option.textContent).toContain('Skin Care');
      act(()=>option.click());
      expect(search.value).toBe('Skin Care');
      for(const key of ['ArrowDown','Enter']){
        act(()=>{search.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));});
      }
      expect(search.value).toBe('Skin Care');
      expect(host.querySelector('.category-picker [role="alert"]')).toBeNull();
      expect(host.querySelector('.category-picker select')).toBeNull();
      expect([field('Description').value,field('Amount').value]).toEqual(['Sephora','30']);
      expect(writes.map(write=>write.path)).toEqual(['/api/categories']);
    }finally{dispose();}
  });
  it('blocks a removed account, coalesces submissions and undoes only the returned payment at revision zero',async()=>{
    const {host,field,button,change,submit,render,writes,dispose}=await draft();
    try{
      change(field('Amount'),'30');change(field('Description'),'Sephora');
      act(()=>button('Food').click());
      await render([card]);await act(async()=>{submit();});
      expect(writes).toEqual([]);
      change(field('Account'),'b');change(field('Currency'),'USD');
      await act(async()=>{submit();submit();});
      expect(writes).toHaveLength(1);
      await act(async()=>button('Undo').click());
      expect(writes[1]).toMatchObject({path:'/api/transactions/by-id/delete',body:{transactionId:'new-payment',expectedRevision:0}});
      await act(async()=>button('Add transaction').click());
      expect([field('Account').value,field('Currency').value]).toEqual(['b','USD']);
    }finally{dispose();}
  });
});

it('keeps malformed and foreign pending data out of the form and never submits it',async()=>{
  const key='manual-pending:'+JSON.stringify(['current','personal']);
  const foreign='manual-pending:'+JSON.stringify(['other','personal']);
  const snapshot=vi.spyOn(ledgerSession,'snapshot').mockReturnValue({
    epoch:1,checking:false,error:null,identity:{userId:'current',ledgerId:'personal',session:'local'},
  });
  const host=document.createElement('div'),root=createRoot(host);
  const writes:string[]=[];
  const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
    if(init?.body)writes.push(path);
    return {matches:[]} as T;
  };
  try{
    sessionStorage.setItem(foreign,JSON.stringify({merchant:'Other person'}));
    await act(async()=>root.render(createElement(ManualTransactions,{key:'before',accounts:[],api,onChanged:async()=>{}})));
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).not.toContain('Could not restore');
    sessionStorage.setItem(key,JSON.stringify({kind:'expense',date:'2026-01-01',merchant:'Malformed'}));
    await act(async()=>root.render(createElement(ManualTransactions,{accounts:[],api,onChanged:async()=>{}})));
    expect(host.textContent).toContain('Could not restore the previous manual entry.');
    expect(host.querySelector('form')).toBeNull();
    expect(writes).toEqual([]);
  }finally{
    act(()=>root.unmount());snapshot.mockRestore();sessionStorage.removeItem(key);sessionStorage.removeItem(foreign);
  }
});
