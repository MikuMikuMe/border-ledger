import {expect,it} from 'vitest';
import {iconMask} from '../worker/icon-mask';

type Paint=(x:number,y:number)=>boolean|number;
type Box=[left:number,top:number,width:number,height:number];
type Shape={paint:Paint};

function mask(paint:Paint){
  const bytes=new Uint8Array(4097*1024);
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){const alpha=paint(x,y);if(alpha)bytes[y*4097+x*4+4]=alpha===true?255:alpha;}
  const ink=Uint8Array.from(atob(iconMask(bytes)),c=>c.charCodeAt(0));
  const on=[...ink.keys()].filter(i=>ink[i]>=128),xs=on.map(i=>i%48),ys=on.map(i=>Math.floor(i/48));
  return {ink:on.length,left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys),line:ink.slice(24*48,25*48).reduce((sum,n)=>sum+n,0)/255/2};
}
const within=(n:number,from:number,size:number)=>n>=from&&n<from+size;
const filled=([left,top,width,height]:Box):Paint=>(x,y)=>within(x,left,width)&&within(y,top,height);
const frame=([left,top,width,height]:Box,line:number):Paint=>{
  const outer=filled([left,top,width,height]),inner=filled([left+line,top+line,width-2*line,height-2*line]);
  return (x,y)=>outer(x,y)&&!inner(x,y);
};
const solid=filled([100,100,824,824]);
const checked=(x:number,y:number)=>(x>>5)%2===0&&(y>>5)%2===0;
const paintOf=(shape:Shape)=>shape.paint;

const ring:Shape={paint:(x,y)=>{const d=Math.hypot(x-512,y-512);return d>=300&&d<=390?255:0;}};
const box:Shape={paint:frame([200,200,424,524],40)};
const band=(x:number,y:number)=>{const d=Math.min(x,y,1023-x,1023-y);return d>=29&&d<32?200:0;};
const softHalo:Shape={paint:(x,y)=>box.paint(x,y)||(y>512&&band(x,y))};
const faint:Shape={paint:(x,y)=>box.paint(x,y)||(Math.min(x,y,1023-x,1023-y)===29&&within(x,500,17)&&y<512?86:0)};
const edgeInk:Shape={paint:(x,y)=>box.paint(x,y)||(x===8&&y>=300&&y<700?200:0)};
const bar=(from:number):Shape=>({paint:(x,y)=>box.paint(x,y)||(y>=300&&y<700&&x>=from&&x<from+40?255:0)});
const bar13=bar(13),bar20=bar(20);
const keys:Shape={paint:(x,y)=>{
  const x0=x-150,y0=y-150;if(x0<0||y0<0)return false;
  const col=Math.floor(x0/62),row=Math.floor(y0/62);if(col>=6||row>=6)return false;
  const px=x0%62,py=y0%62;if(px>=22||py>=22)return false;
  return (col+row)%7!==0&&((col*3+row*5)%11)!==0;
}};
const clipped:Shape={paint:(x,y)=>x<20&&y>=200&&y<800};

it.each([
  ['thin',{paint:frame([212,212,600,600],26)}],
  ['off centre',{paint:frame([40,60,600,600],26)}],
  ['small',{paint:frame([400,400,280,280],14)}],
  ['full width',{paint:frame([32,32,960,960],26)}],
  ['already thick',{paint:frame([152,152,720,720],64)}],
] as const)('draws a %s outline like a built-in icon',(_,shape)=>{
  const {left,right,top,bottom,line}=mask(paintOf(shape));
  expect([left,right,top,bottom].map((n,i)=>Math.abs(n-[3,44,3,44][i])<=1)).toEqual([true,true,true,true]);
  // A built-in line is 3.7 pixels wide.
  expect(line).toBeGreaterThan(2.4);
  expect(line).toBeLessThan(4.5);
});

it.each([
  ['a soft halo in the outer band',softHalo],
  ['a faint halo 29 px from the edge',faint],
  ['a busy drawing with many separate strokes',keys],
] as const)('accepts %s as a centred icon',(_,shape)=>{
  const {left,right,bottom}=mask(paintOf(shape));
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(16);
  expect(bottom).toBeGreaterThanOrEqual(40);
});

it.each([
  ['nothing',{paint:()=>false}],
  ['a speck',{paint:filled([501,501,39,39])}],
  ['a solid block',{paint:solid}],
  ['ink at the edge',{paint:frame([8,100,700,700],40)}],
  ['noise',{paint:(x:number,y:number)=>solid(x,y)&&checked(x,y)}],
  ['strong ink 8 px from the edge',edgeInk],
  ['ink cut off by the frame itself',clipped],
] as const)('refuses %s',(_,shape)=>{expect(()=>mask(paintOf(shape))).toThrow();});

it.each([
  ['13 px',bar13],
  ['20 px',bar20],
] as const)('mostly keeps a drawing whose ink starts %s from the edge',(_,shape)=>{
  // The band is measured like any other ink, so the outer bar is not cropped
  // away; it may sit a cell or two off centre after fitting.
  const {left,right,bottom}=mask(paintOf(shape));
  expect(bottom).toBeGreaterThanOrEqual(40);
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(16);
});
