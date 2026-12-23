import {expect,it} from 'vitest';
import {iconMask} from '../worker/icon-mask';

type Paint=(x:number,y:number)=>boolean;
function mask(paint:Paint){
  const bytes=new Uint8Array(4097*1024);
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++)if(paint(x,y))bytes[y*4097+x*4+4]=255;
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
