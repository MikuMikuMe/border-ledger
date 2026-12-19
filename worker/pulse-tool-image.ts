import {iconMask} from './icon-mask';
import {ToolFailure} from './pulse-tool-error';

function invalid():never {throw new ToolFailure('invalid_result');}

// The requested draft is a non-interlaced, 8-bit RGBA PNG, 1024 pixels square.
const header='\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x04\0\0\0\x04\0\x08\x06\0\0\0';
const end='\0\0\0\0IEND\xaeB\x60\x82';
const rowBytes=4097;
const expectedBytes=rowBytes*1024;

function checksum(bytes:string,start:number,end:number) {
  let crc=-1;
  for(let i=start;i<end;i++){
    crc^=bytes.charCodeAt(i);
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)*0xedb88320);
  }
  return ~crc>>>0;
}

function chunkAt(bytes:string,view:DataView,offset:number) {
  const length=view.getUint32(offset);
  const limit=offset+8+length;
  if(limit+4>bytes.length) invalid();
  if(view.getUint32(limit)!==checksum(bytes,offset+4,limit)) invalid();
  return {type:bytes.slice(offset+4,offset+8),next:limit+4};
}

async function checkPixels(data:Uint8Array<ArrayBuffer>[],targeted:boolean) {
  const pixels=targeted?new Uint8Array(expectedBytes):null;
  const reader=new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let count=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      if(count+value.length>expectedBytes) invalid();
      for(let i=(rowBytes-count%rowBytes)%rowBytes;i<value.length;i+=rowBytes) {
        if(value[i]>4) invalid();
      }
      pixels?.set(value,count);
      count+=value.length;
    }
    if(count!==expectedBytes) invalid();
    return pixels;
  } finally {await reader.cancel().catch(()=>{});}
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
    if(++chunks>1024) invalid();
    const {type,next}=chunkAt(bytes,view,offset);
    if(type==='IDAT'){
      data.push(binary.subarray(offset+8,next-4));
      blocks.push(bytes.slice(offset,next));
    } else if(!/^[a-z][a-zA-Z]{3}$/.test(type)) invalid();
    offset=next;
  }
  if(offset!==bytes.length-end.length) invalid();
  const pixels=await checkPixels(data,targeted);
  if(pixels)return {format:'alpha48',draft:iconMask(pixels)} as const;
  return {format:'png',draft:btoa(bytes.slice(0,33)+blocks.join('')+end)} as const;
}

export async function imageResult(value:unknown,targeted=false) {
  if(typeof value!=='string' || value.length>4*1024*1024) invalid();
  const bytes=atob(value);
  if(btoa(bytes)!==value || !bytes.startsWith(header)) invalid();
  if(!bytes.endsWith(end)) invalid();
  return {tool:'image_generation',...await cleanDraft(bytes,targeted)} as const;
}
