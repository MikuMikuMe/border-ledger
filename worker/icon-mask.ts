import {ToolFailure} from './pulse-tool-error';

const size=48;
function invalid():never{throw new ToolFailure('invalid_result');}

type Neighbors={left:number;up:number;corner:number};
type FilterSample=Neighbors&{filter:number};
type ScanState={y:number;previous:Uint8Array;sums:Uint32Array};
type Bounds={start:number;end:number};
type InkStats={ink:number;edges:number};

function paeth({left,up,corner}:Neighbors){
  const a=Math.abs(up-corner),b=Math.abs(left-corner),c=Math.abs(up+left-2*corner);
  if(a<=b&&a<=c)return left;
  return b<=c?up:corner;
}

function predictor({filter,left,up,corner}:FilterSample){
  switch(filter){
    case 0:return 0;
    case 1:return left;
    case 2:return up;
    case 3:return (left+up)>>>1;
    case 4:return paeth({left,up,corner});
    default:invalid();
  }
}

// RGBA channels are filtered independently. Reconstruct only the alpha plane.
function scanRow(bytes:Uint8Array,{y,previous,sums}:ScanState){
  const offset=y*4097;
  let left=0,corner=0;
  const row=Math.floor(y*size/1024)*size;
  for(let x=0;x<1024;x++){
    const up=previous[x];
    left=(bytes[offset+x*4+4]+predictor({filter:bytes[offset],left,up,corner}))&255;
    if(left>64&&Math.min(x,y,1023-x,1023-y)<32)invalid();
    previous[x]=left;corner=up;
    sums[row+Math.floor(x*size/1024)]+=left;
  }
}

function validateExtent({start,end}:Bounds){
  if(end-start<16||Math.abs(end+start-47)>9)invalid();
}
function validateInk({ink,edges}:InkStats){
  if(ink<160||ink>930)invalid();
  if(edges>220||edges<55)invalid();
}
function checkShape(mask:Uint8Array){
  let ink=0,edges=0,xMin=size,yMin=size,xMax=0,yMax=0;
  for(let i=0;i<mask.length;i++){
    if(mask[i]<128)continue;
    const x=i%size,y=Math.floor(i/size);
    ink++;xMin=Math.min(xMin,x);xMax=Math.max(xMax,x);yMin=Math.min(yMin,y);yMax=Math.max(yMax,y);
    if(mask[i-1]<128)edges++;
    if(mask[i-size]<128)edges++;
  }
  validateInk({ink,edges});
  validateExtent({start:xMin,end:xMax});
  validateExtent({start:yMin,end:yMax});
}

export function iconMask(bytes:Uint8Array){
  const sums=new Uint32Array(size*size),previous=new Uint8Array(1024);
  for(let y=0;y<1024;y++)scanRow(bytes,{y,previous,sums});
  const extent=(n:number)=>Math.ceil((n+1)*1024/size)-Math.ceil(n*1024/size);
  const mask=Uint8Array.from(sums,(sum,i)=>Math.round(sum/extent(i%size)/extent(Math.floor(i/size))));
  checkShape(mask);
  return btoa(String.fromCharCode(...mask));
}
