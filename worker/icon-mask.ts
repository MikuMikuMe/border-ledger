import {ToolFailure} from './pulse-tool-error';

const size=48;
// Work on 4-pixel cells. The preset icons use a 1.85 line on a 24 grid, which is 3.7 of these 48.
const cells=256,live=42,line=3.7,margin=32,clip=12,subjectAlpha=128;
function invalid():never{throw new ToolFailure('invalid_result');}

type Neighbors={left:number;up:number;corner:number};
type FilterSample=Neighbors&{filter:number};
type ScanState={y:number;previous:Uint8Array;sums:Uint32Array};
type Box={left:number;top:number;right:number;bottom:number};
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
  const row=(y>>>2)*cells;
  for(let x=0;x<1024;x++){
    const up=previous[x];
    left=(bytes[offset+x*4+4]+predictor({filter:bytes[offset],left,up,corner}))&255;
    // The model draws close to the canvas edge sometimes (a bulb's glow, a long
    // receipt). Subject ink near the frame (alpha at least the `inked` threshold
    // of 128) is part of the measured drawing, so a stroke sitting 13-31 px in
    // keeps its shape and centre; a soft glow below that stays out of the fit so
    // it cannot pull or shrink the subject. Only ink actually cut off by the
    // frame (within `clip` px) rejects the result; a full-bleed drawing is
    // refused by design.
    const edge=Math.min(x,y,1023-x,1023-y);
    if(left>64&&edge<clip)invalid();
    previous[x]=left;corner=up;
    if(edge>=margin||left>=subjectAlpha)sums[row+(x>>>2)]+=left;
  }
}

// Wide enough for real renders (busy icons reach ~240 edges) while a solid
// block still fills ~1760 cells and is refused.
const inkRange=[100,1700] as const,edgeRange=[30,420] as const;
function inRange(value:number,[min,max]:readonly [number,number]){return value>=min&&value<=max;}
function validateInk(stats:InkStats){
  if(!inRange(stats.ink,inkRange))invalid();
  if(!inRange(stats.edges,edgeRange))invalid();
}
function inked(mask:Uint8Array,i:number){return mask[i]>=128;}
function longerSide({left,top,right,bottom}:Box){return Math.max(right-left,bottom-top)+1;}
function shape(mask:Uint8Array,side:number){
  const box={left:side,top:side,right:-1,bottom:-1};
  let ink=0,edges=0;
  for(let i=0;i<mask.length;i++){
    if(!inked(mask,i))continue;
    const x=i%side,y=Math.floor(i/side);
    ink++;
    box.left=Math.min(box.left,x);box.right=Math.max(box.right,x);box.top=Math.min(box.top,y);box.bottom=Math.max(box.bottom,y);
    if(x===0||!inked(mask,i-1))edges++;
    if(!inked(mask,i-side))edges++;
  }
  return {ink,edges,box};
}

function disc(radius:number){
  const reach=Math.ceil(radius),near:number[]=[];
  for(let y=-reach;y<=reach;y++)for(let x=-reach;x<=reach;x++)if(x*x+y*y<=radius*radius)near.push(y*cells+x);
  return near;
}

// A provider often draws thinner lines than the presets. Widen them by the same amount on every side.
function widen(mask:Uint8Array,radius:number){
  if(radius<=0)return mask;
  const out=new Uint8Array(mask.length),near=disc(radius);
  for(let i=0;i<mask.length;i++){
    if(!inked(mask,i))continue;
    for(const step of near)if(i+step>=0&&i+step<out.length)out[i+step]=255;
  }
  return out;
}

// Centre the drawing and let its longer side fill the same space as a preset.
function fit(mask:Uint8Array,box:Box){
  const {left,top,right,bottom}=box,step=longerSide(box)/live;
  const x0=(left+right+1-step*size)/2,y0=(top+bottom+1-step*size)/2,parts=4;
  const at=(x:number,y:number)=>x<0||y<0||x>=cells||y>=cells?0:mask[Math.floor(y)*cells+Math.floor(x)];
  return Uint8Array.from({length:size*size},(_,i)=>{
    let sum=0;
    for(let n=0;n<parts*parts;n++)sum+=at(x0+(i%size+(n%parts+.5)/parts)*step,y0+(Math.floor(i/size)+(Math.floor(n/parts)+.5)/parts)*step);
    return Math.round(sum/parts/parts);
  });
}

// Upright and level lines have one edge per cell of length, slanted ones up to 1.4.
function thickness({ink,edges}:InkStats){return 1.1*ink/edges;}

export function iconMask(bytes:Uint8Array){
  const sums=new Uint32Array(cells*cells),previous=new Uint8Array(1024);
  for(let y=0;y<1024;y++)scanRow(bytes,{y,previous,sums});
  const drawn=Uint8Array.from(sums,sum=>Math.round(sum/16)),found=shape(drawn,cells),{box}=found;
  const span=longerSide(box);
  if(span<cells/4)invalid();
  const wanted=line*span/live,missing=(wanted-thickness(found))/2;
  const wide=widen(drawn,Math.min(missing*live/(live-line),margin/4));
  const mask=fit(wide,shape(wide,cells).box);
  validateInk(shape(mask,size));
  return btoa(String.fromCharCode(...mask));
}
