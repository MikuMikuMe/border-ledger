import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyFixture,checkRequest,checkInput} from './native-wave-36.mjs';

test('requires the in-memory public search service except on the pinned prior screen',()=>{
  const synthetic='createPublicProbe pageone.example.org NativeLedger';
  verifyFixture(synthetic,'offers');
  verifyFixture('older','lookup-before');
  assert.throws(()=>verifyFixture(synthetic,'lookup-before'));
  assert.throws(()=>verifyFixture('older','alias'));
  assert.throws(()=>verifyFixture(synthetic+' NativeAnalysisModule','light'));
});

test('rejects a retained private name or missing stated purpose in the displayed request',()=>{
  const request='Search once. {&quot;name&quot;:&quot;Page One&quot;,&quot;region&quot;:&quot;Canada&quot;,&quot;topic&quot;:&quot;history&quot;,&quot;purpose&quot;:&quot;learn&quot;}';
  checkRequest(request);
  assert.throws(()=>checkRequest(request.replace('Page One','Metro Inc')));
  assert.throws(()=>checkRequest(request.replace('purpose','memo')));
});

test('the keyboard cannot cover a focused text input in public lookup',()=>{
  const name={focused:'true',text:'Page One',bounds:'[45,1431][855,1544]'};
  assert.throws(()=>checkInput(name,'Page One',1244));
  assert.throws(()=>checkInput({...name,focused:'false'},'Page One',1800));
  assert.throws(()=>checkInput(name,'Test',1800));
  assert.doesNotThrow(()=>checkInput({...name,bounds:'[45,880][855,993]'},'Page One',1244));
});
