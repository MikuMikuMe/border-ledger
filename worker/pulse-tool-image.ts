import {iconMask} from './icon-mask';
import {ToolFailure,withStage} from './pulse-tool-error';

function fail(stage:string):never{throw withStage(new ToolFailure('invalid_result'),stage);}

// The requested draft is a non-interlaced, 8-bit RGBA PNG, 1024 pixels square.
const header='\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x04\0\0\0\x04\0\x08\x06\0\0\0';
const end='\0\0\0\0IEND\xaeB\x60\x82';
const rowBytes=4097;
const expectedBytes=rowBytes*1024;
// 6 MiB of base64 characters (~4.5 MiB binary) fits the 8 MiB response envelope.
const maxBase64=6*1024*1024;
const whitespace=/[ \t\n\r\f\v]+/g;

function checksum(bytes:string,start:number,end:number) {
  let crc=-1;
  for(let i=start;i<end;i++){
    crc^=bytes.charCodeAt(i);
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)*0xedb88320);
  }
  return ~crc>>>0;
}

function chunkAt(bytes:string,view:DataView,offset:number) {
  if(offset+8>bytes.length) fail('png_chunk');
  const length=view.getUint32(offset);
  const limit=offset+8+length;
  if(limit+4>bytes.length) fail('png_chunk');
  if(view.getUint32(limit)!==checksum(bytes,offset+4,limit)) fail('png_crc');
  return {type:bytes.slice(offset+4,offset+8),next:limit+4};
}

async function checkPixels(data:Uint8Array<ArrayBuffer>[],targeted:boolean) {
  const pixels=targeted?new Uint8Array(expectedBytes):null;
  const reader=new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let count=0;
  try {
    while(true) {
      let chunk:{done:boolean;value?:Uint8Array};
      try {chunk=await reader.read();} catch {fail('png_pixels');}
      if(chunk.done) break;
      const value=chunk.value ?? new Uint8Array();
      if(count+value.length>expectedBytes) fail('png_pixels');
      for(let i=(rowBytes-count%rowBytes)%rowBytes;i<value.length;i+=rowBytes) {
        if(value[i]>4) fail('png_pixels');
      }
      pixels?.set(value,count);
      count+=value.length;
    }
    if(count!==expectedBytes) fail('png_pixels');
    return pixels;
  } finally {await reader.cancel().catch(()=>{});}
}

function masked(pixels:Uint8Array){
  try {return iconMask(pixels);}
  catch(error){
    if(error instanceof ToolFailure && !error.stage) withStage(error,'png_mask');
    throw error;
  }
}

async function cleanDraft(bytes:string,targeted:boolean) {
  const binary=new Uint8Array(bytes.length);
  for(let i=0;i<bytes.length;i++) binary[i]=bytes.charCodeAt(i);
  const view=new DataView(binary.buffer);
  const blocks:string[]=[];
  const data:Uint8Array<ArrayBuffer>[]=[];
  let offset=chunkAt(bytes,view,8).next;
  let chunks=0;
  while(offset<bytes.length-end.length){
    if(++chunks>1024) fail('png_chunk');
    const {type,next}=chunkAt(bytes,view,offset);
    if(type==='IDAT'){
      data.push(binary.subarray(offset+8,next-4));
      blocks.push(bytes.slice(offset,next));
    } else if(!/^[a-z][a-zA-Z]{3}$/.test(type)) fail('png_chunk');
    offset=next;
  }
  if(offset!==bytes.length-end.length) fail('png_iend');
  const pixels=await checkPixels(data,targeted);
  if(pixels)return {format:'alpha48',draft:masked(pixels)} as const;
  return {format:'png',draft:btoa(bytes.slice(0,33)+blocks.join('')+end)} as const;
}

function decodeBase64(value:unknown) {
  if(typeof value!=='string') fail('png_base64');
  const packed=value.replace(whitespace,'');
  if(!packed.length || packed.length>maxBase64) fail('png_base64');
  let raw:string;
  try {raw=atob(packed);} catch {return fail('png_base64');}
  if(btoa(raw)!==packed) fail('png_base64');
  return raw;
}
function checkHeader(raw:string) {
  if(!raw.startsWith(header.slice(0,8))) fail('png_header');
  if(!raw.startsWith(header)) fail('png_size');
  if(!raw.endsWith(end)) fail('png_iend');
}

export async function imageResult(value:unknown,targeted=false) {
  const bytes=decodeBase64(value);
  checkHeader(bytes);
  return {tool:'image_generation',...await cleanDraft(bytes,targeted)} as const;
}
