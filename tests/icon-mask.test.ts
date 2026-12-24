import {expect,it} from 'vitest';
import {iconMask} from '../worker/icon-mask';

type Paint=(x:number,y:number)=>boolean|number;
type Shape={paint:Paint};

function mask(shape:Shape){
  const {paint}=shape;
  const bytes=new Uint8Array(4097*1024);
  for(let y=0;y<1024;y++)for(let x=0;x<1024;x++){const alpha=paint(x,y);if(alpha)bytes[y*4097+x*4+4]=alpha===true?255:alpha;}
  const ink=Uint8Array.from(atob(iconMask(bytes)),c=>c.charCodeAt(0));
  const on=[...ink.keys()].filter(i=>ink[i]>=128),xs=on.map(i=>i%48),ys=on.map(i=>Math.floor(i/48));
  return {ink:on.length,left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys),line:ink.slice(24*48,25*48).reduce((sum,n)=>sum+n,0)/255/2};
}
const within=(n:number,from:number,size:number)=>n>=from&&n<from+size;
const filled=({x,y,w,h}:{x:number;y:number;w:number;h:number}):Paint=>(px,py)=>within(px,x,w)&&within(py,y,h);
const frame=({x,y,w,h,line}:{x:number;y:number;w:number;h:number;line:number}):Paint=>{
  const outer=filled({x,y,w,h}),inner=filled({x:x+line,y:y+line,w:w-2*line,h:h-2*line});
  return (px,py)=>outer(px,py)&&!inner(px,py);
};
const solid=filled({x:100,y:100,w:824,h:824});
const checked=(x:number,y:number)=>(x>>5)%2===0&&(y>>5)%2===0;

const box:Shape={paint:frame({x:200,y:200,w:424,h:524,line:40})};
const band=(x:number,y:number)=>{const d=Math.min(x,y,1023-x,1023-y);return d>=29&&d<32?120:0;};
const softHalo:Shape={paint:(x,y)=>box.paint(x,y)||(y>512&&band(x,y))};
const faint:Shape={paint:(x,y)=>box.paint(x,y)||(Math.min(x,y,1023-x,1023-y)===29&&within(x,500,17)&&y<512?86:0)};
const stroke:Shape={paint:(x,y)=>box.paint(x,y)||(y>=300&&y<700&&x>=20&&x<30?200:0)};
const edgeInk:Shape={paint:(x,y)=>box.paint(x,y)||(x===8&&y>=300&&y<700?200:0)};
const bar=(from:number):Shape=>({paint:(x,y)=>box.paint(x,y)||(y>=300&&y<700&&x>=from&&x<from+40?255:0)});
const keys:Shape={paint:(x,y)=>{
  const x0=x-150,y0=y-150;if(x0<0||y0<0)return false;
  const col=Math.floor(x0/62),row=Math.floor(y0/62);if(col>=6||row>=6)return false;
  const px=x0%62,py=y0%62;if(px>=22||py>=22)return false;
  return (col+row)%7!==0&&((col*3+row*5)%11)!==0;
}};
const clipped:Shape={paint:(x,y)=>x<20&&y>=200&&y<800};

it.each([
  ['thin',{paint:frame({x:212,y:212,w:600,h:600,line:26})}],
  ['off centre',{paint:frame({x:40,y:60,w:600,h:600,line:26})}],
  ['small',{paint:frame({x:400,y:400,w:280,h:280,line:14})}],
  ['full width',{paint:frame({x:32,y:32,w:960,h:960,line:26})}],
  ['already thick',{paint:frame({x:152,y:152,w:720,h:720,line:64})}],
] as const)('draws a %s outline like a built-in icon',(_,shape)=>{
  const {left,right,top,bottom,line}=mask(shape);
  expect([left,right,top,bottom].map((n,i)=>Math.abs(n-[3,44,3,44][i])<=1)).toEqual([true,true,true,true]);
  // A built-in line is 3.7 pixels wide.
  expect(line).toBeGreaterThan(2.4);
  expect(line).toBeLessThan(4.5);
});

const boxInk=mask(box);

it.each([
  ['a soft halo in the outer band',softHalo],
  ['a faint halo 29 px from the edge',faint],
] as const)('fits %s to the drawing, not the glow',(_,shape)=>{
  // A bulb glow or soft halo is not part of the subject: the fitted icon keeps
  // the box's own height and centring and gains no bars from the band ink.
  const {ink,left,right,top,bottom}=mask(shape);
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(2);
  expect(bottom-top).toBeGreaterThanOrEqual(40);
  expect(Math.abs(ink-boxInk.ink)).toBeLessThanOrEqual(12);
  expect(Math.abs(left-boxInk.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(right-boxInk.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(top-boxInk.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(bottom-boxInk.bottom)).toBeLessThanOrEqual(1);
});

it('accepts a busy drawing with many separate strokes as a centred icon',()=>{
  const {left,right,bottom}=mask(keys);
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(2);
  expect(bottom).toBeGreaterThanOrEqual(40);
});

it('keeps a tall narrow drawing in the middle',()=>{
  const {left,right,top,bottom}=mask({paint:frame({x:300,y:150,w:240,h:720,line:26})});
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(2);
  expect(bottom-top).toBeGreaterThanOrEqual(40);
});

it.each([
  ['nothing',{paint:()=>false}],
  ['a speck',{paint:filled({x:501,y:501,w:39,h:39})}],
  ['a solid block',{paint:solid}],
  ['ink at the edge',{paint:frame({x:8,y:100,w:700,h:700,line:40})}],
  ['noise',{paint:(x:number,y:number)=>solid(x,y)&&checked(x,y)}],
  ['strong ink 8 px from the edge',edgeInk],
  ['ink cut off by the frame itself',clipped],
] as const)('refuses %s',(_,shape)=>{expect(()=>mask(shape)).toThrow();});

it.each([
  ['13 px',bar(13)],
  ['20 px',bar(20)],
] as const)('keeps a drawing whose ink starts %s from the edge whole and centred',(_,shape)=>{
  // The band is measured like any other ink, so the outer bar is not cropped
  // away; the fitted icon stays centred on the full drawing.
  const {left,right,bottom}=mask(shape);
  expect(bottom).toBeGreaterThanOrEqual(40);
  expect(Math.abs(left+right-47)).toBeLessThanOrEqual(2);
});

it('counts a semi-opaque subject stroke in the band (alpha 200 is not glow)',()=>{
  // A light grey or anti-aliased subject stroke at alpha 200 must widen the fit
  // like an opaque bar; only glow below the inked threshold (128) is ignored.
  const {ink,left,right}=mask(stroke);
  expect(ink).toBeGreaterThan(boxInk.ink+50);
  expect(left).toBeLessThan(boxInk.left);
  expect(right).toBeGreaterThan(boxInk.right-2);
});
