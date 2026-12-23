import {describe,expect,it} from 'vitest';
import {decodeBudgetView} from '../mobile/src/features/budget/decodeBudget';
const valid={settings:{currency:'CAD'},summary:{month:'2026-10',cashMinor:1000,unassignedMinor:1000,categories:[]},balances:[],activity:[],currentMonth:'2026-10',asOf:'2026-10-31T12:00:00Z',startMonth:'2026-10'};
describe('Android budget response validation',()=>{
 it('accepts a valid view',()=>{expect(decodeBudgetView(JSON.stringify(valid)).settings.currency).toBe('CAD');});
 it('opens with or without shop names and rejects a broken one',()=>{
  const row={id:'a',date:'2026-10-05',category:'Food',sourceCurrency:'CAD',sourceMinor:-100,activityMinor:-100,rateDate:null,rate:null};
  const decode=(activity:unknown)=>decodeBudgetView(JSON.stringify({...valid,activity:[activity]})).activity;
  expect(decode(row)).toEqual([row]);
  expect(decode({...row,merchant:'Corner Market'})).toEqual([{...row,merchant:'Corner Market'}]);
  for(const merchant of [null,7,{}])expect(()=>decode({...row,merchant})).toThrow();
 });
 it('opens with or without the amount kept for future months and rejects a broken one',()=>{
  const decode=(futureReservedMinor?:unknown)=>()=>decodeBudgetView(JSON.stringify({...valid,summary:{...valid.summary,futureReservedMinor}}));
  for(const value of [undefined,null,0,5000])expect(decode(value)).not.toThrow();
  for(const value of ['5000',1.5])expect(decode(value)).toThrow();
 });
 it('rejects invalid money, categories and balances instead of rendering them',()=>{
  expect(()=>decodeBudgetView(JSON.stringify({...valid,summary:{...valid.summary,cashMinor:1.2}}))).toThrow();
  expect(()=>decodeBudgetView(JSON.stringify({...valid,summary:{...valid.summary,categories:[{category:'Food'}]}}))).toThrow();
  expect(()=>decodeBudgetView(JSON.stringify({...valid,balances:[{id:'x',source:'manual'}]}))).toThrow();
 });
});
