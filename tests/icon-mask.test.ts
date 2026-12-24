import {expect,it} from 'vitest';
import {iconMask} from '../worker/icon-mask';

type Paint=(x:number,y:number)=>boolean|number;
function mask(paint:Paint){
  const bytes=new Uint8Array(4097*1024);
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){const alpha=paint(x,y);if(alpha)bytes[y*4097+x*4+4]=alpha===true?255:alpha;}
  const ink=Uint8Array.from(atob(iconMask(bytes)),c=>c.charCodeAt(0));
  const on=[...ink.keys()].filter(i=>ink[i]>=128),xs=on.map(i=>i%48),ys=on.map(i=>Math.floor(i/48));
  return {ink:on.length,left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys),line:ink.slice(24*48,25*48).reduce((sum,n)=>sum+n,0)/255/2};
}
type Box=[left:number,top:number,width:number,height:number];
const within=(n:number,from:number,size:number)=>n>=from&&n<from+size;
const filled=([left,top,width,height]:Box):Paint=>(x,y)=>within(x,left,width)&&within(y,top,height);
const frame=([left,top,width,height]:Box,line:number):Paint=>{
  const outer=filled([left,top,width,height]),inner=filled([left+line,top+line,width-2*line,height-2*line]);
  return (x,y)=>outer(x,y)&&!inner(x,y);
};
const solid=filled([100,100,824,824]);
const checked=(x:number,y:number)=>(x>>5)%2===0&&(y>>5)%2===0;

it.each([
  ['thin',frame([212,212,600,600],26)],
  ['off centre',frame([40,60,600,600],26)],
  ['small',frame([400,400,280,280],14)],
  ['full width',frame([32,32,960,960],26)],
  ['already thick',frame([152,152,720,720],64)],
])('draws a %s outline like a built-in icon',(_,paint)=>{
  const {left,right,top,bottom,line}=mask(paint);
  expect([left,right,top,bottom].map((n,i)=>Math.abs(n-[3,44,3,44][i])<=1)).toEqual([true,true,true,true]);
  // A built-in line is 3.7 pixels wide.
  expect(line).toBeGreaterThan(2.4);
  expect(line).toBeLessThan(4.5);
});

it('keeps a tall narrow drawing in the middle',()=>{
  const {left,right,top,bottom}=mask(frame([300,150,240,720],26));
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(1);
  expect(bottom-top).toBeGreaterThanOrEqual(40);
});

it.each([
  ['nothing',()=>false],
  ['a speck',filled([501,501,39,39])],
  ['a solid block',solid],
  ['ink at the edge',frame([8,100,700,700],40)],
  ['noise',(x:number,y:number)=>solid(x,y)&&checked(x,y)],
])('refuses %s',(_,paint)=>{expect(()=>mask(paint)).toThrow();});

it('accepts a soft halo in the outer band of a normal drawing',()=>{
  // A bulb base or glow can sit close to the frame without being cut off:
  // ink in the outer band is left out of the measurement instead of failing.
  const ring=(x:number,y:number)=>{const d=Math.hypot(x-512,y-512);return d>=250&&d<=400;};
  const glow=(x:number,y:number)=>{const d=Math.min(x,y,1023-x,1023-y);return d>=13&&d<30?200:0;};
  const {left,right,top,bottom}=mask((x,y)=>ring(x,y)||(glow(x,y)>0&&y>512));
  expect([left,right,top,bottom].map((n,i)=>Math.abs(n-[3,44,3,44][i])<=1)).toEqual([true,true,true,true]);
});

it('accepts a faint halo 29 px from the edge of a centred drawing',()=>{
  // A real render put alpha 86 at (508,29); a faint halo is not a cropped icon.
  const ring=(x:number,y:number)=>{const d=Math.hypot(x-512,y-512);return d>=300&&d<=390;};
  const halo=(x:number,y:number)=>{const d=Math.min(x,y,1023-x,1023-y);return d===29&&x>=500&&x<=516&&y<512?86:0;};
  const {left,right,top,bottom}=mask((x,y)=>ring(x,y)||halo(x,y));
  expect([left,right,top,bottom].map((n,i)=>Math.abs(n-[3,44,3,44][i])<=1)).toEqual([true,true,true,true]);
});

it('refuses strong ink 8 px from the edge',()=>{
  // Alpha 200 at distance 8 is a drawing cut off by the frame.
  const ring=(x:number,y:number)=>{const d=Math.hypot(x-512,y-512);return d>=300&&d<=390;};
  const clipped=(x:number,y:number)=>x===8&&y>=300&&y<700?200:0;
  expect(()=>mask((x,y)=>ring(x,y)||clipped(x,y))).toThrow();
});

it('accepts a busy drawing with many separate strokes',()=>{
  // A detailed icon (a bank of keys or buttons) has more edges than a single
  // outline; the cap allows it once the band is left out of the measurement.
  const keys=(x:number,y:number)=>{
    const x0=x-150,y0=y-150;if(x0<0||y0<0)return false;
    const col=Math.floor(x0/62),row=Math.floor(y0/62);if(col>=6||row>=6)return false;
    const px=x0%62,py=y0%62;if(px>=22||py>=22)return false;
    return (col+row)%7!==0&&((col*3+row*5)%11)!==0;
  };
  const {left,right,top,bottom}=mask(keys);
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(1);
  expect(bottom-top).toBeGreaterThanOrEqual(40);
});

it('refuses ink cut off by the frame itself',()=>{
  const clipped=(x:number,y:number)=>x<20&&y>=200&&y<800;
  expect(()=>mask(clipped)).toThrow();
});
