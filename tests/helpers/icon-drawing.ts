import {crc32,deflateSync} from 'node:zlib';
function chunk(type:string,data:Buffer){
  const bytes=Buffer.alloc(data.length+12);
  bytes.writeUInt32BE(data.length);bytes.write(type,4);data.copy(bytes,8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
}
function isDrawnPixel(style:string,x:number,y:number){
  if(style==='opaque')return true;
  if(style==='dense'&&x%6<2)return true;
  const r=(x-512)**2+(y-512)**2;
  return r>300**2&&r<390**2;
}
export function drawing(style='ring'){
  const pixels=Buffer.alloc(4097*1024);
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){
    if(isDrawnPixel(style,x,y))pixels[y*4097+4*x+4]=255;
  }
  if(style==='clipped')pixels[512*4097+4]=255;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000400000004000806000000','hex')),
    chunk('tEXt',Buffer.from('private metadata')),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
