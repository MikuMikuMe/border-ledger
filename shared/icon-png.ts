// Hermes has no browser canvas. Only fixed-size alpha bytes can reach this local PNG encoder.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function encodeAlpha(bytes:Uint8Array){
  let result='';
  for(let i=0;i<bytes.length;i+=3){
    const n=(bytes[i]<<16)|(bytes[i+1]<<8)|bytes[i+2];
    result+=alphabet[n>>>18]+alphabet[n>>>12&63]+(i+1<bytes.length?alphabet[n>>>6&63]:'=')+(i+2<bytes.length?alphabet[n&63]:'=');
  }
  return result;
}

function decode(value:string){
  const bytes=new Uint8Array(48*48);
  for(let i=0;i<value.length;i+=4){
    const a=alphabet.indexOf(value[i]),b=alphabet.indexOf(value[i+1]);
    const c=alphabet.indexOf(value[i+2]),d=alphabet.indexOf(value[i+3]);
    bytes.set([a<<2|b>>4,b<<4|c>>2,c<<6|d],i/4*3);
  }
  return bytes;
}

function int(n:number){return [n>>>24,n>>>16&255,n>>>8&255,n&255];}
function chunk(type:string,data:number[]){
  const block=[...Array.from(type,c=>c.charCodeAt(0)),...data];
  let crc=-1;
  for(const byte of block){
    crc^=byte;
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)*0xedb88320);
  }
  return [...int(data.length),...block,...int(~crc)];
}

function pixels(alpha:Uint8Array){
  const scan:number[]=[];
  for(let i=0;i<alpha.length;i++){
    if(i%48===0)scan.push(0);
    scan.push(0,alpha[i]);
  }
  let a=1,b=0;
  for(const n of scan){a=(a+n)%65521;b=(b+a)%65521;}
  const len=scan.length;
  return [120,1,1,len&255,len>>8,~len&255,~len>>8&255,...scan,...int(b<<16|a)];
}

export function validAlpha(value:unknown):value is string{
  return typeof value==='string'&&value.length===3072&&/^[a-zA-Z0-9+/]+$/.test(value);
}

export function maskUri(draft:string){
  if(!validAlpha(draft))throw new Error('Invalid mask');
  const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,...chunk('IHDR',[...int(48),...int(48),8,4,0,0,0]),
    ...chunk('IDAT',pixels(decode(draft))),...chunk('IEND',[])]);
  return 'data:image/png;base64,'+encodeAlpha(bytes);
}
