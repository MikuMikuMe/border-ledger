import {expect,it} from 'vitest';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createFixture} from '../scripts/qa/pulse/fixture.mjs';

const {projection, statistics}=await import(pathToFileURL(resolve('scripts/qa/pulse/web-baseline-data.mjs')).href);

it.each([50,500,3001])('keeps scope and deterministic identity for %i rows',rows=>{
  const make=()=>createFixture({rows,seed:'baseline'});
  const fixture=make();
  const data=projection(fixture);
  expect(data.fixtureSha256).toEqual(projection(make()).fixtureSha256);
  expect(data.transactions.map((row:{id:string})=>row.id)).toEqual(fixture.transactions.filter(row=>row.ledgerId==='ledger-0' && row.status==='confirmed').map(row=>row.id));
  fixture.transactions[0].merchant='external';
  expect(()=>projection(fixture)).toThrow();
});

it('keeps failed trials and excludes their timings from usable distributions',()=>{
  expect(statistics([{usableMs:3},{usableMs:10},{usableMs:null,error:'offline'}])).toEqual({total:3,failed:1,median:6.5,p95:10});
  expect(statistics([{usableMs:null,error:'offline'}])).toEqual({total:1,failed:1,median:null,p95:null});
});
