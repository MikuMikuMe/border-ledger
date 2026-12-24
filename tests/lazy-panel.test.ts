// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {lazyPanel} from '../src/components/lazy-panel';

(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;

type Panel={label:string};
type State={state:'loading'|'failed';retry():void};
const calls:{result:Promise<void>;resolve():void;reject(error:Error):void}[]=[];
function deferred(){
  let resolve!:()=>void,reject!:(error:Error)=>void;
  const result=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail;});
  return {result,resolve,reject};
}
let root:Root|undefined;
let host:HTMLDivElement|undefined;
beforeEach(()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(()=>{act(()=>root?.unmount());host?.remove();root=undefined;calls.length=0;});

function makePanel(){
  return lazyPanel(async()=>{
    const call=deferred();calls.push(call);await call.result;
    return ({label}:Panel)=>createElement('span',null,label);
  },({state,retry}:Panel&State)=>createElement('button',{type:'button',disabled:state==='loading',onClick:retry},state==='loading'||state==='failed'?'Scan receipt image':''));
}
async function render(View:ReturnType<typeof makePanel>){
  await act(async()=>{root!.render(createElement(View,{label:'scan'}));});
  await act(async()=>{await Promise.resolve();});
}
it('shows a disabled placeholder until the chunk arrives, then the real panel',async()=>{
  const View=makePanel();
  await render(View);
  const placeholder=host!.querySelector('button')!;
  expect(placeholder.textContent).toBe('Scan receipt image');
  expect(placeholder.disabled).toBe(true);
  calls[0].resolve();
  await act(async()=>{await calls[0].result;await Promise.resolve();});
  expect(host!.querySelector('span')?.textContent).toBe('scan');
});
it('offers a working retry after a failed fetch and keeps the preload cached once loaded',async()=>{
  const View=makePanel();
  await render(View);
  calls[0].reject(new Error('offline'));
  await act(async()=>{await calls[0].result.catch(()=>{});await Promise.resolve();});
  const retry=host!.querySelector('button')!;
  expect(retry.disabled).toBe(false);
  await act(async()=>{retry.click();});
  expect(calls.length).toBe(2);
  calls[1].resolve();
  await act(async()=>{await calls[1].result;await Promise.resolve();});
  expect(host!.querySelector('span')?.textContent).toBe('scan');
  await act(async()=>{await View.preload();});
  expect(calls.length).toBe(2);
});
it('loads through preload before the sheet opens without waiting for an effect',async()=>{
  const View=makePanel();
  const loading=View.preload();
  expect(calls.length).toBe(1);
  calls[0].resolve();
  await loading;
  await act(async()=>{root!.render(createElement(View,{label:'ready'}));});
  expect(host!.querySelector('span')?.textContent).toBe('ready');
});
