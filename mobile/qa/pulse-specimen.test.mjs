import test from 'node:test';
import assert from 'node:assert/strict';
import {validateLine,measureDigits,content} from './pulse-specimen.mjs';

const line=(text,width=24)=>({text,width,y:0,height:24,ascender:19,descender:5});
const digitRows=Array.from('0123456789',value=>line(value,10));

test('all measured digit widths must be present, positive, finite and equal',()=>{
  assert.equal(measureDigits(digitRows),10);
  for(const bad of [[],digitRows.slice(1),[line('1',10),...digitRows.slice(1)],...[-1,0,NaN,12].map(width=>[line('0',width),...digitRows.slice(1)])]){
    assert.throws(()=>measureDigits(bad));
  }
});

test('actual native line boxes preserve text and the full sign within the viewport',()=>{
  assert.equal(validateLine(content.refund,[line(content.refund,208)],210),19);
  const lines=[line('+90,071,'),{...line('992,547,409.91 CAD'),y:24}];
  assert.equal(validateLine(content.refund,lines,210),19);
  for(const wrong of [[line(content.refund.slice(1))],[line(content.refund,211)],[],[{...line(content.refund),ascender:25}]]){
    assert.throws(()=>validateLine(content.refund,wrong,210));
  }
});
