// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { CategoryManager } from '../src/components/CategoryManager';
import { ManualTransactions } from '../src/components/ManualTransactions';
import {LedgerApiError,ledgerSession} from '../src/domain/api';
import type { LedgerApi } from '../src/domain/api';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;

describe('manual transaction form',()=>{
  it('clears the duplicate-check failure once the connection returns',async()=>{
    let offline=true;
    const api:LedgerApi=async <T>()=>{if(offline)throw new Error('offline');return {matches:[]} as T;};
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[],api,onChanged:async()=>{}})));
      expect(container.textContent).toContain('Could not load possible duplicates. Refresh and try again.');
      offline=false;
      await act(async()=>{window.dispatchEvent(new Event('online'));});
      expect(container.textContent).not.toContain('Could not load possible duplicates. Refresh and try again.');
    } finally {act(()=>root.unmount());container.remove();}
  });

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
      await act(async()=>container.querySelector<HTMLElement>('.draft-heading button')!.click());
      expect(writes).toBe(0);
    } finally {act(()=>root.unmount());container.remove();}
  });

  it('blocks Escape while saving, lets an uncertain entry be closed and reopened, then retries the same request',async()=>{
    const writes:string[]=[];
    let release!:()=>void;
    const pending=new Promise<void>(resolve=>{release=resolve;});
    const api:LedgerApi=async <T>(path:string,init?:RequestInit)=>{
      if(path==='/api/analysis/ocr/configuration')return null as T;
      if(path.includes('/manual-matches'))return {matches:[]} as T;
      if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
      writes.push(String(init?.body));
      if(writes.length===1){await pending;throw new Error('connection lost');}
      return {id:'saved'} as T;
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container),changed=vi.fn(async()=>{});
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:changed})));
      const button=(label:string)=>[...container.querySelectorAll('button')].find(node=>node.textContent===label)!;
      await act(async()=>button('Add transaction').click());
      const set=(label:string,value:string)=>{const input=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;setter.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      act(()=>{set('Merchant','Coffee');set('Amount','12.34');chooseFood(container);});
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      const dialog=container.querySelector('dialog')!;
      const escape=()=>act(()=>{expect(dialog.dispatchEvent(new Event('cancel',{cancelable:true}))).toBe(false);});
      escape();
      expect(container.querySelector('dialog[open]')).toBe(dialog);
      await act(async()=>release());
      expect(dialog.querySelector('form > [role="status"]')!.textContent).toContain('Save status is unknown');
      expect(dialog.querySelector('fieldset:disabled')).not.toBeNull();
      escape();
      expect(container.querySelector('dialog')).toBeNull();
      expect(container.querySelector('.draft-result')!.textContent).toMatch(/Coffee · 12\.34 CAD.*Save status is unknown/);
      act(()=>button('Add transaction').click());
      expect(container.querySelector('form fieldset:disabled')).not.toBeNull();
      expect([...container.querySelectorAll('input')].some(input=>input.value==='Coffee')).toBe(true);
      act(()=>container.querySelector<HTMLElement>('.draft-heading button')!.click());
      await act(async()=>button('Retry same entry').click());
      expect(container.querySelector('.draft-result')!.textContent).toContain('Transaction saved.');
      expect(JSON.parse(writes[0]).requestId).toBeTruthy();
      expect(writes).toHaveLength(2);expect(writes[0]).toBe(writes[1]);expect(changed).toHaveBeenCalledOnce();
    } finally {act(()=>root.unmount());container.remove();}
  });
  it('follows a dialog that the browser closed by force, but keeps it while saving',async()=>{
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;});
    const api:LedgerApi=async <T>(path:string)=>{
      if(path==='/api/transactions'){await held;throw Error('connection lost');}
      return (path==='/api/categories'?{categories:[{name:'Food',archived:false}]}:{matches:[]}) as T;
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    const button=(label:string)=>[...container.querySelectorAll('button')].find(node=>node.textContent===label)!;
    try{
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      await act(async()=>button('Add transaction').click());
      const set=(label:string,value:string)=>{const input=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      act(()=>{set('Merchant','Coffee');set('Amount','12.34');chooseFood(container);});
      act(()=>{container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
      const dialog=container.querySelector('dialog')!,again=vi.fn();
      dialog.showModal=again;
      const force=()=>act(()=>{dialog.dispatchEvent(new Event('close'));});
      force();
      expect(again).toHaveBeenCalledOnce();
      await act(async()=>release());
      force();
      expect(container.querySelector('dialog')).toBeNull();
      act(()=>button('Add transaction').click());
      expect(container.querySelector('dialog')).not.toBeNull();
    }finally{act(()=>root.unmount());container.remove();}
  });
  it('asks before a typed draft is dropped, but not for an untouched one',async()=>{
    const api:LedgerApi=async <T>()=>({matches:[]} as T),ask=vi.spyOn(window,'confirm').mockReturnValue(false);
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    const button=(label:string)=>[...container.querySelectorAll('button')].find(node=>node.textContent===label)!;
    try{
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      act(()=>button('Add transaction').click());act(()=>container.querySelector<HTMLElement>('.draft-heading button')!.click());
      expect(ask).not.toHaveBeenCalled();
      act(()=>button('Add transaction').click());
      const amount=container.querySelector<HTMLInputElement>('.draft-amount input')!;
      act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(amount,'5');amount.dispatchEvent(new Event('input',{bubbles:true}));});
      act(()=>container.querySelector<HTMLElement>('.draft-heading button')!.click());
      expect(ask).toHaveBeenCalledOnce();expect(amount.value).toBe('5');
      ask.mockReturnValue(true);
      act(()=>{container.querySelector('dialog')!.dispatchEvent(new Event('cancel',{cancelable:true}));});
      expect(container.querySelector('dialog')).toBeNull();
    }finally{ask.mockRestore();act(()=>root.unmount());container.remove();}
  });
  it('accepts a fully typed category and keeps the list still until the press lands',async()=>{
    const bodies:string[]=[];
    const api:LedgerApi=async <T>(path:string,init?:RequestInit)=>{
      if(path==='/api/transactions'){bodies.push(String(init?.body));return {id:'saved'} as T;}
      return (path==='/api/categories'?{categories:[{name:'Food',archived:false},{name:'Rent',archived:false}]}:{matches:[]}) as T;
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try{
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],history:[],api,onChanged:async()=>{}})));
      await act(async()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!.click());
      const write=(input:HTMLInputElement,value:string)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      const field=(label:string)=>[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;
      const category=container.querySelector<HTMLInputElement>('[role=combobox]')!,list=container.querySelector<HTMLElement>('.category-results')!;
      act(()=>{write(field('Merchant'),'Coffee');write(field('Amount'),'12.34');category.focus();write(category,'food');});
      expect(list.hidden).toBe(false);
      act(()=>{window.dispatchEvent(new Event('pointerdown'));category.blur();});
      expect(list.hidden).toBe(false);
      expect(list.textContent).not.toContain('Rent');
      expect(category.checkValidity()).toBe(true);
      await act(async()=>{window.dispatchEvent(new Event('pointerup'));await new Promise(resolve=>setTimeout(resolve));});
      expect(list.hidden).toBe(true);
      expect(category.value).toBe('Food');
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(JSON.parse(bodies[0]).category).toBe('Food');
    }finally{act(()=>root.unmount());container.remove();}
  });
  it('shows its own sentence, not unknown server text, when a save is refused',async()=>{
    const api:LedgerApi=async <T>(path:string)=>{
      if(path==='/api/analysis/ocr/configuration')return null as T;
      if(path.includes('/manual-matches'))return {matches:[]} as T;
      if(path==='/api/categories')return {categories:[{name:'Food',archived:false}]} as T;
      throw new LedgerApiError(400,'constraint_violation: merchant_id');
    };
    const container=document.createElement('div');document.body.append(container);const root=createRoot(container);
    try {
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      await act(async()=>[...container.querySelectorAll('button')].find(node=>node.textContent==='Add transaction')!.click());
      const set=(label:string,value:string)=>{const input=[...container.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));};
      act(()=>{set('Merchant','Coffee');set('Amount','12.34');chooseFood(container);});
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(container.textContent).toContain('This entry was not accepted. Check the details and try again.');
      expect(container.textContent).not.toContain('constraint_violation');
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
      act(()=>{set('Merchant','Coffee');set('Amount','12.34');chooseFood(container);});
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
      const picker=container.querySelector<HTMLInputElement>('.receipt-picker input')!;
      picker.focus();
      act(()=>picker.dispatchEvent(new Event('cancel',{bubbles:true})));
      expect(container.querySelector('dialog[open]')).not.toBeNull();
      expect(document.activeElement).toBe(amount);
      expect(amount.value).toBe('1.001');
      await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
      expect(amount.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(amount.getAttribute('aria-describedby')!)?.textContent).toContain('decimal places');
      const ask=vi.spyOn(window,'confirm').mockReturnValue(true);
      act(()=>container.querySelector<HTMLElement>('.draft-heading button')!.click());
      ask.mockRestore();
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
    expect(target.textContent).toContain('Add an account before recording a transaction.');
    await act(async()=>root.render(createElement(ManualTransactions,{header,loaded:false,accounts:[],api,onChanged:async()=>{}})));
    expect(target.textContent).not.toContain('Add an account');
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
  const history=[{id:'prior',editRevision:0,merchant:'Sephora',category:'Food'}];
  async function paymentResponse(path:string,undoError?:Error|Promise<never>){
    if(undoError&&path==='/api/transactions/by-id/delete')throw await undoError;
    return {matches:[],id:'new-payment'};
  }
  function mockLedger(undoError?:Error|Promise<never>){
    const lookup=vi.fn<()=>Promise<{transactions:{id:string;override_revision:number}[]}>>()
      .mockResolvedValue({transactions:[{id:'new-payment',override_revision:0}]});
    const writes:{path:string;body:Record<string,string>}[]=[];
    const categories=[
      {name:'Food',archived:false},
      ...Array.from({length:7},(_,i)=>({name:'Food '+i,archived:false})),
      {name:'Rent',archived:false,categoryId:'housing',icon:{choice:'manual',fallbackKey:'key',revision:3,assetId:null}},
      {name:'April',archived:false,categoryId:'april',parent:'Rent'},
    ];
    const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
      if(init?.body)writes.push({path,body:JSON.parse(String(init.body))});
      if(path==='/api/categories'){
        if(init?.body){categories.push({name:'Skin Care',archived:false});throw Error('competing creation');}
        return {categories:[...categories]} as T;
      }
      if(path==='/api/transactions?id=new-payment')return lookup() as Promise<T>;
      return paymentResponse(path,undoError) as Promise<T>;
    };
    return {writes,api,lookup};
  }
  async function waitForPanel(host:HTMLElement){
    const deadline=Date.now()+2000;
    while(!host.querySelector('.purchase-description input')&&Date.now()<deadline)await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});
    expect(host.querySelector('.purchase-description input'),'describing panel loads').toBeTruthy();
  }
  async function draft(undoError?:Error|Promise<never>){
    const {writes,api,lookup}=mockLedger(undoError);
    const host=document.createElement('div'),root=createRoot(host);
    document.body.append(host);
    const render=(accounts=[bank,card],historyRows=history)=>act(async()=>root.render(createElement(ManualTransactions,{accounts,api,history:historyRows,timeZone:'America/Toronto',onChanged:async()=>{}})));
    const button=(text:string)=>[...host.querySelectorAll('button')].find(node=>node.textContent===text)!;
    const field=(label:string)=>[...host.querySelectorAll('label')].find(node=>node.textContent?.startsWith(label))!.querySelector('input,select') as HTMLInputElement;
    const change=(input:HTMLInputElement|HTMLSelectElement,value:string)=>act(()=>{
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value')!.set!.call(input,value);
      input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
    });
    const submit=()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await render();await act(async()=>button('Add transaction').click());
    return {writes,lookup,host,button,field,change,submit,render,dispose(){act(()=>root.unmount());host.remove();}};
  }
  it('previews a description, cancels intact and requires a separate Save',async()=>{
    const {host,field,button,change,writes,dispose}=await draft();
    try{
      change(field('Amount'),'23,50');
      expect(field('Amount').value).toBe('23.50');
      change(field('Amount'),'1,234');
      expect(field('Amount').value).toBe('1,234');
      change(field('Amount'),'9');
      expect(button('Describe purchase')).toBeTruthy();
      act(()=>button('Describe purchase').click());
      await waitForPanel(host);
      change(field('Purchase description'),'Lunch at Metro yesterday CAD 23.50');
      act(()=>button('Cancel').click());
      expect(field('Amount').value).toBe('9');
      change(field('Amount'),'');
      act(()=>button('Describe purchase').click());
      await waitForPanel(host);
      change(field('Purchase description'),'Lunch at Metro yesterday CAD 23.50');
      act(()=>button('Use details').click());
      expect([field('Amount').value,field('Merchant').value,host.querySelector<HTMLInputElement>('.draft-category input')?.value]).toEqual(['23.50','Metro','Food']);
      expect(writes).toEqual([]);
    }finally{dispose();}
  });
  it('shows local merchant matches, shows every detail as a line and keeps management out of the draft',async()=>{
    const {host,field,button,change,writes,dispose}=await draft();
    try{
      expect(host.querySelector('form .category-picker-manage')).toBeNull();
      expect(host.querySelector('.draft-day')?.textContent).toMatch(/^Today, /);
      expect(field('Type').value).toBe('expense');
      expect(host.querySelector('form details.draft-details')).toBeNull();
      change(field('Merchant'),'Seph');
      act(()=>button('Sephora').click());
      expect(field('Merchant').value).toBe('Sephora');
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
      change(input,'Foo');
      key('Enter');
      expect(writes).toEqual([]);
      expect(input.value).toBe('Food');
      const escape=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
      act(()=>{input.dispatchEvent(escape);});
      expect(escape.defaultPrevented).toBe(false);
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
  it('requires deliberate navigation to Create even when it is the only option',async()=>{
    const {host,change,writes,dispose}=await draft();
    try{
      const input=host.querySelector<HTMLInputElement>('.draft-category input')!;
      const key=async(key:string)=>{
        const event=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true});
        await act(async()=>{input.dispatchEvent(event);});
        expect(event.defaultPrevented).toBe(true);
      };
      act(()=>input.focus());
      change(input,'skin');
      await key('Enter');
      expect(writes).toEqual([]);
      expect(input.hasAttribute('aria-activedescendant')).toBe(false);
      await key('ArrowDown');
      expect(input.getAttribute('aria-activedescendant')).toBe(host.querySelector('.category-create')?.id);
      change(input,'skin care');
      await key('Enter');
      expect(writes).toEqual([]);
      expect(input.value).toBe('skin care');
      expect(document.activeElement).toBe(input);
      await key('ArrowDown');
      await key('Enter');
      expect(writes).toEqual([{path:'/api/categories',body:{name:'skin care'}}]);
    }finally{dispose();}
  });
  it('keeps Create outside the scrolling matches and accepts an explicit keyboard choice',async()=>{
    const {host,change,writes,dispose}=await draft();
    try{
      const input=host.querySelector<HTMLInputElement>('.draft-category input')!;
      act(()=>input.focus());
      change(input,'Foo');
      const matches=host.querySelectorAll('.category-matches [role="option"]');
      const create=host.querySelector('.category-results > .category-create')!;
      expect(matches).toHaveLength(8);
      expect(create.textContent).toContain('Create “Foo”');
      for(const match of matches){
        expect(input.getAttribute('aria-activedescendant')).toBe(match.id);
        act(()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));});
      }
      expect(input.getAttribute('aria-activedescendant')).toBe(create.id);
      expect(document.activeElement).toBe(input);
      expect(writes).toEqual([]);
      await act(async()=>{input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});
      expect(writes).toEqual([{path:'/api/categories',body:{name:'Foo'}}]);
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
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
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
      expect([field('Merchant').value,field('Amount').value]).toEqual(['Sephora','30']);
      expect(writes.map(write=>write.path)).toEqual(['/api/categories']);
    }finally{dispose();}
  });
  it.each([new Error('offline'),new LedgerApiError(409,'changed','revision_conflict')])('keeps Undo only for uncertain removal after %s',async error=>{
    const {field,button,change,submit,writes,host,render,dispose}=await draft(error);
    try{
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
      act(()=>button('Food').click());
      await act(async()=>{submit();});
      await act(async()=>button('Undo').click());
      expect(Boolean(button('Undo'))).toBe(!(error instanceof LedgerApiError));
      expect(host.textContent).toContain('Could not confirm removal');
      await render(undefined,[{...history[0],id:'new-payment',editRevision:3}]);
      expect(host.textContent).not.toContain('Could not confirm removal');
      expect(writes).toHaveLength(2);
    }finally{dispose();}
  });
  it('shows that categories load again after Retry and keeps the cursor in their field',async()=>{
    let answer:(value:unknown)=>void=()=>{},reads=0;
    const api:LedgerApi=async <T>(path:string)=>{
      if(path!=='/api/categories')return (path.includes('/manual-matches')?{matches:[]}:null) as T;
      if(!reads++)throw new Error('offline');
      return await new Promise<unknown>(resolve=>{answer=resolve;}) as T;
    };
    const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
    const button=(name:string)=>[...host.querySelectorAll('button')].find(node=>node.textContent===name);
    try{
      await act(async()=>root.render(createElement(ManualTransactions,{accounts:[{id:'a',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
      await act(async()=>button('Add transaction')!.click());
      await act(async()=>button('Retry')!.click());
      expect(host.querySelector('.draft-category [role=status]')?.textContent).toBe('Loading categories…');
      expect(document.activeElement).toBe(host.querySelector('.draft-category [role=combobox]'));
      await act(async()=>answer({categories:[{name:'Food',archived:false}]}));
      expect(host.querySelector('.draft-category [role=status]')).toBeNull();
    }finally{act(()=>root.unmount());host.remove();}
  });
  it('ignores an Undo failure arriving after a newer edit',async()=>{
    let reject!:(error:Error)=>void;
    const pending=new Promise<never>((_,fail)=>{reject=fail;});
    const {field,button,change,submit,host,render,dispose}=await draft(pending);
    try{
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
      act(()=>button('Food').click());
      await act(async()=>{submit();});
      act(()=>button('Undo').click());
      await render(undefined,[{...history[0],id:'new-payment',editRevision:1}]);
      await act(async()=>reject(new Error('offline')));
      expect(host.textContent).not.toContain('Could not confirm removal');
      expect(button('Undo')).toBeUndefined();
    }finally{dispose();}
  });
  it('lets the removal message go after it could be read',async()=>{
    const {button,change,field,submit,host,dispose}=await draft();
    try{
      change(field('Amount'),'30');
      await act(async()=>submit());
      vi.useFakeTimers();
      await act(async()=>button('Undo').click());
      expect(host.textContent).toContain('Transaction removed.');
      act(()=>{vi.advanceTimersByTime(8000);});
      expect(host.textContent).not.toContain('Transaction removed.');
    }finally{vi.useRealTimers();dispose();}
  });
  it.each(['edited','deleted'])('rechecks a backdated payment never on the first page when %s',async action=>{
    const {field,button,change,submit,render,lookup,host,writes,dispose}=await draft();
    try{
      const page=Array.from({length:500},(_,i)=>({...history[0],id:String(i)}));
      await render(undefined,page);
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
      act(()=>button('Food').click());
      await act(async()=>{submit();});
      expect(lookup).not.toHaveBeenCalled();
      await render(undefined,[...page]);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(button('Undo')).toBeDefined();
      lookup.mockRejectedValueOnce(new Error('offline'));
      await render(undefined,[...page]);
      expect(button('Undo')).toBeDefined();
      lookup.mockResolvedValueOnce({transactions:action==='edited'?[{id:'new-payment',override_revision:1}]:[]});
      await render(undefined,[...page]);
      expect(button('Undo')).toBeUndefined();
      expect(host.textContent).not.toContain('Transaction saved.');
      expect(writes).toHaveLength(1);
    }finally{dispose();}
  });
  it.each(['edited','deleted'])('retires Undo once the saved payment is %s',async action=>{
    const {field,button,change,submit,render,writes,host,lookup,dispose}=await draft();
    try{
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
      act(()=>button('Food').click());
      await act(async()=>{submit();});
      const saved={...history[0],id:'new-payment',editRevision:0};
      await render(undefined,[{...saved,id:'another'}]);
      expect(button('Undo')).toBeDefined();
      await render(undefined,[saved]);
      expect(button('Undo')).toBeDefined();
      await render(undefined,Array.from({length:500},(_,i)=>({...saved,id:String(i)})));
      expect(button('Undo')).toBeDefined();
      lookup.mockResolvedValueOnce({transactions:[]});
      await render(undefined,action==='edited'?[{...saved,editRevision:1}]:[]);
      expect(button('Undo')).toBeUndefined();
      expect(host.textContent).not.toContain('Transaction saved.');
      await render(undefined,[{...saved,editRevision:3}]);
      expect(button('Undo')).toBeUndefined();
      expect(writes).toHaveLength(1);
    }finally{dispose();}
  });
  it('tells two accounts with the same name apart',async()=>{
    const {field,change,submit,render,button,writes,dispose}=await draft();
    try{
      await render([bank,card,{...card,id:'twin'}]);
      const account=field('Account') as unknown as HTMLSelectElement;
      expect([...account.options].map(option=>option.textContent)).toEqual(['Bank · Chequing','1 · Bank · Card','2 · Bank · Card']);
      change(field('Account'),'twin');
      expect(account.closest('label')!.textContent).toContain('2 · Bank · Card');
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');act(()=>button('Food').click());
      await act(async()=>{submit();});
      expect(writes[0].body).toMatchObject({accountId:'twin'});
    }finally{dispose();}
  });
  it('blocks a removed account, coalesces submissions and undoes only the returned payment at revision zero',async()=>{
    const {host,field,button,change,submit,render,writes,dispose}=await draft();
    try{
      change(field('Amount'),'30');change(field('Merchant'),'Sephora');
      act(()=>button('Food').click());
      await render([card]);await act(async()=>{submit();});
      expect(writes).toEqual([]);
      change(field('Account'),'b');change(field('Currency'),'USD');
      await act(async()=>{submit();submit();});
      expect(writes).toHaveLength(1);
      const page=document.body.appendChild(document.createElement('div'));page.id='workspace';page.tabIndex=-1;
      await act(async()=>button('Undo').click());
      expect(document.activeElement).toBe(page);page.remove();
      expect(writes[1]).toMatchObject({path:'/api/transactions/by-id/delete',body:{transactionId:'new-payment',expectedRevision:0}});
      await act(async()=>button('Add transaction').click());
      expect([field('Account').value,field('Currency').value]).toEqual(['b','USD']);
    }finally{dispose();}
  });
});

it('shows an unresolved entry after a reload without covering the page, and retries it with its request ID',async()=>{
  const key='manual-pending:'+JSON.stringify(['current','personal']);
  const saved={requestId:'first-try',accountId:'acct',date:'2026-01-01',merchant:'Coffee',amount:'12.34',currency:'CAD',kind:'expense',direction:'out',category:'Food',note:''};
  const snapshot=vi.spyOn(ledgerSession,'snapshot').mockReturnValue({epoch:1,revision:0,checking:false,error:null,identity:{userId:'current',ledgerId:'personal',session:'local'}});
  const host=document.createElement('div'),header=document.createElement('div'),root=createRoot(host),bodies:string[]=[];
  const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
    if(path==='/api/transactions'){bodies.push(String(init?.body));return {id:'saved'} as T;}
    return {matches:[],categories:[]} as T;
  };
  try{
    sessionStorage.setItem(key,JSON.stringify(saved));
    await act(async()=>root.render(createElement(ManualTransactions,{header,activity:false,accounts:[{id:'acct',name:'Chequing',institution:'Bank',currency:'CAD'}],api,onChanged:async()=>{}})));
    expect(host.querySelector('dialog')).toBeNull();
    expect(host.textContent).toContain('Coffee · 12.34 CAD');
    await act(async()=>header.querySelector('button')!.click());
    expect(host.querySelector('form fieldset:disabled')).not.toBeNull();
    act(()=>host.querySelector<HTMLElement>('.draft-heading button')!.click());
    await act(async()=>[...host.querySelectorAll('button')].find(node=>node.textContent==='Retry same entry')!.click());
    expect(bodies.map(body=>JSON.parse(body).requestId)).toEqual(['first-try']);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(host.textContent).toContain('Transaction saved.');
  }finally{act(()=>root.unmount());snapshot.mockRestore();sessionStorage.removeItem(key);}
});

it('keeps malformed and foreign pending data out of the form and never submits it',async()=>{
  const key='manual-pending:'+JSON.stringify(['current','personal']);
  const foreign='manual-pending:'+JSON.stringify(['other','personal']);
  const snapshot=vi.spyOn(ledgerSession,'snapshot').mockReturnValue({
    epoch:1,revision:0,checking:false,error:null,identity:{userId:'current',ledgerId:'personal',session:'local'},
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
    expect(host.textContent).toContain('Could not restore your unfinished entry. Check Activity to see if it was saved before you add it again.');
    expect(host.querySelector('form')).toBeNull();
    expect(writes).toEqual([]);
  }finally{
    act(()=>root.unmount());snapshot.mockRestore();sessionStorage.removeItem(key);sessionStorage.removeItem(foreign);
  }
});
