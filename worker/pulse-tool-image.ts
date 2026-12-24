import {iconMask} from './icon-mask';
import {ToolFailure,withStage} from './pulse-tool-error';

function fail(stage:string):never{throw withStage(new ToolFailure('invalid_result'),stage);}

type Draft={format:'alpha48'|'png';draft:string};
type Span={start:number;end:number};
type Chunk={type:string;next:number};
type Chunks={blocks:string[];data:Uint8Array<ArrayBuffer>[];offset:number};
type Binary={bytes:Uint8Array<ArrayBuffer>};
type Located={bytes:string;view:DataView;offset:number};

// The requested draft is a non-interlaced, 8-bit RGBA PNG, 1024 pixels square.
const PNG={
  header:'\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x04\0\0\0\x04\0\x08\x06\0\0\0',
  end:'\0\0\0\0IEND\xaeB\x60\x82',
  rowBytes:4097,
  total:4097*1024,
  maxBase64:6*1024*1024,
} as const;
const whitespace=/[ \t\n\r\f\v]+/g;

function binaryOf({text}:{text:string}):Binary{
  const bytes=new Uint8Array(new ArrayBuffer(text.length));
  for(let i=0;i<text.length;i++) bytes[i]=text.charCodeAt(i);
  return {bytes};
}

function checksum({bytes,span}:{bytes:string;span:Span}){
  let crc=-1;
  for(let i=span.start;i<span.end;i++){
    crc^=bytes.charCodeAt(i);
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)*0xedb88320);
  }
  return ~crc>>>0;
}

function chunkAt({bytes,view,offset}:Located):Chunk{
  if(offset+8>bytes.length) fail('png_chunk');
  const limit=offset+8+view.getUint32(offset);
  if(limit+4>bytes.length) fail('png_chunk');
  if(view.getUint32(limit)!==checksum({bytes,span:{start:offset+4,end:limit}})) fail('png_crc');
  return {type:bytes.slice(offset+4,offset+8),next:limit+4};
}

function chunkTypeOk(type:string){
  return type==='IDAT'||/^[a-z][a-zA-Z]{3}$/.test(type);
}

function checkFilters({value,count}:{value:Uint8Array;count:number}){
  const {rowBytes}=PNG;
  const first=(rowBytes-count%rowBytes)%rowBytes;
  for(let i=first;i<value.length;i+=rowBytes) if(value[i]>4) fail('png_pixels');
}

async function nextChunk(reader:ReadableStreamDefaultReader<Uint8Array>){
  try{return await reader.read();}catch{fail('png_pixels');}
}

async function readInflated({reader,targeted}:{reader:ReadableStreamDefaultReader<Uint8Array>;targeted:boolean}){
  const pixels=targeted?new Uint8Array(PNG.total):null;
  let count=0;
  while(true){
    const chunk=await nextChunk(reader);
    if(chunk.done) break;
    const value=chunk.value ?? new Uint8Array();
    if(count+value.length>PNG.total) fail('png_pixels');
    checkFilters({value,count});
    pixels?.set(value,count);
    count+=value.length;
  }
  if(count!==PNG.total) fail('png_pixels');
  return pixels;
}

async function checkPixels({data,targeted}:{data:Uint8Array<ArrayBuffer>[];targeted:boolean}){
  const reader=new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  try{return await readInflated({reader,targeted});}
  finally{await reader.cancel().catch(()=>{});}
}

function masked(pixels:Uint8Array){
  try{return iconMask(pixels);}
  catch(error){
    if(error instanceof ToolFailure && !error.stage) withStage(error,'png_mask');
    throw error;
  }
}

function takeChunk({bytes,binary,view,chunks}:{bytes:string;binary:Uint8Array<ArrayBuffer>;view:DataView;chunks:Chunks}){
  const {type,next}=chunkAt({bytes,view,offset:chunks.offset});
  if(!chunkTypeOk(type)) fail('png_chunk');
  if(type==='IDAT'){
    chunks.data.push(binary.subarray(chunks.offset+8,next-4));
    chunks.blocks.push(bytes.slice(chunks.offset,next));
  }
  chunks.offset=next;
}

function collectChunks({bytes,binary,view}:{bytes:string;binary:Uint8Array<ArrayBuffer>;view:DataView}){
  const chunks:Chunks={blocks:[],data:[],offset:chunkAt({bytes,view,offset:8}).next};
  for(let total=0;chunks.offset<bytes.length-PNG.end.length;total++){
    if(total>=1024) fail('png_chunk');
    takeChunk({bytes,binary,view,chunks});
  }
  if(chunks.offset!==bytes.length-PNG.end.length) fail('png_iend');
  return chunks;
}

async function cleanDraft({text,targeted}:{text:string;targeted:boolean}):Promise<Draft>{
  const {bytes:binary}=binaryOf({text});
  const {blocks,data}=collectChunks({bytes:text,binary,view:new DataView(binary.buffer)});
  const pixels=await checkPixels({data,targeted});
  if(pixels)return {format:'alpha48',draft:masked(pixels)};
  return {format:'png',draft:btoa(text.slice(0,33)+blocks.join('')+PNG.end)};
}

function decodeBase64({value}:{value:unknown}){
  if(typeof value!=='string') fail('png_base64');
  const packed=value.replace(whitespace,'');
  if(!packed.length || packed.length>PNG.maxBase64) fail('png_base64');
  let raw:string;
  try{raw=atob(packed);}catch{return fail('png_base64');}
  if(btoa(raw)!==packed) fail('png_base64');
  return raw;
}

function checkHeader({raw}:{raw:string}){
  if(!raw.startsWith(PNG.header.slice(0,8))) fail('png_header');
  if(!raw.startsWith(PNG.header)) fail('png_size');
  if(!raw.endsWith(PNG.end)) fail('png_iend');
}

export async function imageResult(value:unknown,targeted=false){
  const text=decodeBase64({value});
  checkHeader({raw:text});
  return {tool:'image_generation',...await cleanDraft({text,targeted})} as const;
}
