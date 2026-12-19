import assert from 'node:assert/strict';
import test from 'node:test';
import {checkSearch} from './native-wave-39-picker.mjs';

test('picker proof rejects missing keystrokes, stale creation actions and results hidden under the keyboard',()=>{
  const field={text:'rent',focused:'true',bounds:'[45,389][765,519]'};
  const row={bounds:'[162,532][765,662]'};
  const labels=['Search or add a category','Rent'];
  const ui={
    find:pattern=>[field,row][labels.findIndex(label=>pattern.test(label))],
    seen:pattern=>labels.some(label=>pattern.test(label)),
  };
  const verify=()=>checkSearch(ui,true,767,'rent');
  verify();
  assert.throws(()=>checkSearch(ui,false,767,'rent'));
  assert.throws(()=>checkSearch(ui,true,600,'rent'));
  field.text='ren';
  assert.throws(verify);
  field.text='rent';
  field.focused='false';
  assert.throws(verify);
  field.focused='true';
  labels.push('Create “ren”');
  assert.throws(verify);
});
