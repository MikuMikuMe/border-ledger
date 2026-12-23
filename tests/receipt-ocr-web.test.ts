// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {LedgerApi} from '../src/domain/api';
vi.mock('tesseract.js',()=>({createWorker:async()=>({recognize:async()=>({data:{text:'STORE\nTOTAL 12.50'}}),terminate:async()=>{}})}));
import {ReceiptScan} from '../src/components/ReceiptScan';
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
const visionDisclosure=['Shares the receipt image and active category names.','The provider may retain the image and categories under its policy.'];
it.each([
 {provider:'azure',name:'Microsoft Document Intelligence',endpoint:'https://receipt.cognitiveservices.azure.com',details:['Shares the receipt image.','Microsoft may store the image and result for up to 24 hours. The app requests earlier deletion when possible.']},
 {provider:'openai',name:'OpenAI',endpoint:'https://api.openai.com/v1/chat/completions',details:visionDisclosure},
 {provider:'anthropic',name:'Anthropic',endpoint:'https://api.anthropic.com/v1/messages',details:visionDisclosure},
])('discloses the $provider upload and requires per-image confirmation',async({provider,name,endpoint,details})=>{
 const revision=`reviewed-${provider}`;
 const uploads:unknown[]=[];
 const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
  if(path.endsWith('/ocr/configuration'))return {provider,endpoint,model:provider==='azure'?'':'test-vision',revision} as T;
  if(path.endsWith('/ocr/scan')){
   uploads.push(JSON.parse(String(init?.body)));
   return {suggestion:{merchant:'Store',date:null,amount:'12.50',currency:null},deletionRequested:provider==='azure'?true:null,amountConflict:false} as T;
  }
  return {configurations:[]} as T;
 };
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(false),host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>{root.render(createElement(ReceiptScan,{api,disabled:false,onBegin:()=>{},onBusy:()=>{},onResult:()=>{}}));await Promise.resolve();});
  const input=host.querySelector('input[type=file]')!;Object.defineProperty(input,'files',{value:[new File([new Uint8Array([255,216,255,217])],'receipt.jpg',{type:'image/jpeg'})],configurable:true});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));});
  const button=[...host.querySelectorAll('button')].find(x=>x.textContent==='Analyze receipt image')!;
  await act(async()=>button.click());
  expect(confirm).toHaveBeenLastCalledWith(['Send receipt image?','',`To ${name} at ${endpoint}`,...details,'Provider charges may apply.'].join('\n'));
  expect(uploads).toEqual([]);
  confirm.mockReturnValue(true);await act(async()=>{button.click();await vi.waitFor(()=>expect(uploads).toHaveLength(1));});
  expect(uploads).toEqual([{configurationRevision:revision,image:'/9j/2Q==',contentType:'image/jpeg',text:'STORE\nTOTAL 12.50',confirmed:true}]);
 }finally{act(()=>root.unmount());host.remove();confirm.mockRestore();}
});
it('does not submit the same receipt twice while provider analysis is running',async()=>{
 const requests:string[]=[];const api:LedgerApi=async<T>(path:string)=>{requests.push(path);if(path.endsWith('/ocr/configuration'))return {provider:'azure',endpoint:'https://receipt.cognitiveservices.azure.com',model:'',revision:'rev'} as T;if(path.endsWith('/ocr/scan'))return await new Promise<T>(()=>{});return {configurations:[]} as T;};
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
 const api:LedgerApi=async<T>(path:string,init?:RequestInit)=>{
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
