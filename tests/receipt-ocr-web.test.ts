// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {LedgerApi} from '../src/domain/api';
vi.mock('tesseract.js',()=>({createWorker:async()=>({recognize:async()=>({data:{text:'STORE\nTOTAL 12.50'}}),terminate:async()=>{}})}));
import {ReceiptScan} from '../src/components/ReceiptScan';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
type Sharing={provider:string;configurationRevision:string;merchantSummary:boolean;transactionDetails:boolean};
function settingsFor(sharing:Sharing[],revision:number){return {userId:'owner',ledgerId:'personal',revision,forgetGeneration:0,defaultScreen:'chart',learningPaused:false,remindersDisabled:false,sharing,memory:[]};}
function pulseReply(sent:{operation:string;change?:{sharing?:Sharing}},sharing:Sharing[]){
 if(sent.operation==='read')return {version:1,operation:'read',settings:settingsFor(sharing,1)};
 if(sent.operation==='preview')return {version:1,operation:'preview',userId:'owner',ledgerId:'personal',disclosure:sent.change,proof:{previewHash:'a'.repeat(64),expiresAt:Math.floor(Date.now()/1000)+60,nonce:'b'.repeat(36)}};
 const saved=sent.change?.sharing;
 return {version:1,operation:'edit',settings:settingsFor(saved?[saved]:sharing,2)};
}
async function pulse(path:string,init:RequestInit|undefined,sharing:Sharing[]){
 if(!path.endsWith('/pulse'))return null;
 const sent=JSON.parse(String(init?.body));
 const reply=pulseReply(sent,sharing);
 if(sent.operation==='edit'&&sent.change?.sharing)sharing.splice(0,sharing.length,sent.change.sharing);
 return reply;
}
it.each([
 {provider:'azure',name:'Microsoft',endpoint:'https://receipt.cognitiveservices.azure.com'},
 {provider:'openai',name:'OpenAI',endpoint:'https://api.openai.com/v1/chat/completions'},
 {provider:'anthropic',name:'Anthropic',endpoint:'https://api.anthropic.com/v1/messages'},
])('sends the $provider image only after the one-time AI consent',async({provider,name,endpoint})=>{
 const revision=`reviewed-${provider}`;
 const uploads:unknown[]=[];
 const sharing:Sharing[]=[];
 const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
  const shared=await pulse(path,init,sharing);if(shared)return shared as T;
  if(path.endsWith('/ocr/configuration'))return {provider,endpoint,model:provider==='azure'?'':'test-vision',revision} as T;
  if(path.endsWith('/ocr/scan')){
   uploads.push(JSON.parse(String(init?.body)));
   return {suggestion:{merchant:'Store',date:null,amount:'12.50',currency:null},deletionRequested:provider==='azure'?true:null,amountConflict:false} as T;
  }
  return {configurations:[{provider:'openai',model:'test',revision:'r'}]} as T;
 };
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(false),host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>{root.render(createElement(ReceiptScan,{api,disabled:false,onBegin:()=>{},onBusy:()=>{},onResult:()=>{}}));await Promise.resolve();});
  const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[new File([new Uint8Array([255,216,255,217])],'receipt.jpg',{type:'image/jpeg'})],configurable:true});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  const button=[...host.querySelectorAll('button')].find(x=>x.textContent==='Analyze receipt image')!;
  await act(async()=>button.click());
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining(name+' will receive'));
  expect(uploads).toEqual([]);
  confirm.mockReturnValue(true);await act(async()=>{button.click();await vi.waitFor(()=>expect(uploads).toHaveLength(1));});
  expect(uploads).toEqual([{configurationRevision:revision,image:'/9j/2Q==',contentType:'image/jpeg',text:'STORE\nTOTAL 12.50',confirmed:true,items:true}]);
 }finally{act(()=>root.unmount());host.remove();confirm.mockRestore();}
});
it('does not submit the same receipt twice while provider analysis is running',async()=>{
 const requests:string[]=[];const sharing:Sharing[]=[];const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{const shared=await pulse(path,init,sharing);if(shared)return shared as T;requests.push(path);if(path.endsWith('/ocr/configuration'))return {provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'rev'} as T;if(path.endsWith('/ocr/scan'))return await new Promise<T>(()=>{});return {configurations:[]} as T;};
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true),host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>{root.render(createElement(ReceiptScan,{api,disabled:false,onBegin:()=>{},onBusy:()=>{},onResult:()=>{}}));await Promise.resolve();});
  const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[new File([new Uint8Array([255,216,255,217])],'receipt.jpg',{type:'image/jpeg'})],configurable:true});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  const button=[...host.querySelectorAll('button')].find(x=>x.textContent==='Analyze receipt image')!;
  await act(async()=>{button.click();button.click();await vi.waitFor(()=>expect(requests.some(path=>path.endsWith('/ocr/scan'))).toBe(true));});
  expect(requests.filter(path=>path.endsWith('/ocr/scan'))).toHaveLength(1);
 }finally{act(()=>root.unmount());host.remove();confirm.mockRestore();}
});
it('keeps recognized text for the image total check after text improvement',async()=>{
 let imageBody:Record<string,unknown>|undefined;
 const sharing:Sharing[]=[];
 const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
  const shared=await pulse(path,init,sharing);if(shared)return shared as T;
  if(path.endsWith('/ocr/configuration'))return {provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'rev'} as T;
  if(path==='/api/analysis')return {configurations:[{provider:'openai',model:'test',revision:'r'}]} as T;
  if(path.endsWith('/receipt'))return {suggestion:{merchant:'Store',date:null,amount:'12.50',currency:null},amountConflict:false} as T;
  if(path.endsWith('/ocr/scan')){imageBody=JSON.parse(String(init?.body));return {suggestion:{merchant:'Store',date:null,amount:null,currency:null},amountConflict:true,deletionRequested:true} as T;}
  return null as T;
 };
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true),host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>{root.render(createElement(ReceiptScan,{api,disabled:false,onBegin:()=>{},onBusy:()=>{},onResult:()=>{}}));await Promise.resolve();});
  const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[new File([new Uint8Array([255,216,255,217])],'receipt.jpg',{type:'image/jpeg'})],configurable:true});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  await act(async()=>{[...host.querySelectorAll('button')].find(x=>x.textContent==='Improve with AI')!.click();await new Promise(resolve=>setTimeout(resolve,0));});
  await act(async()=>{[...host.querySelectorAll('button')].find(x=>x.textContent==='Analyze receipt image')!.click();await vi.waitFor(()=>expect(imageBody).toBeDefined());});
  expect(imageBody?.text).toBe('STORE\nTOTAL 12.50');
 }finally{act(()=>root.unmount());host.remove();confirm.mockRestore();}
});
