import {expect,it} from 'vitest';
import {readableAmounts,unknownAmounts} from '../worker/ai-amounts';

it('writes each amount the way a person would, in the right currency',()=>{
  expect(readableAmounts({reportingCurrency:'CAD',
    groups:[{category:'Food',currency:'CAD',amountMinor:15000,count:3},{category:'Food',currency:'JPY',amountMinor:15000,count:1}],
    fx:[{currency:'CNY',sourceMinor:-705,convertedMinor:-134,convertedCount:1}],
    budget:{currency:'CNY',summary:{unassignedMinor:null,categories:[{category:'Food',plannedMinor:5,missingRateCount:2}]}},
    total:0,delta:-1,
  },'CAD')).toEqual({reportingCurrency:'CAD',
    groups:[{category:'Food',currency:'CAD',amount:'150.00',count:3},{category:'Food',currency:'JPY',amount:'15000',count:1}],
    fx:[{currency:'CNY',source:'-7.05',converted:'-1.34',convertedCount:1}],
    budget:{currency:'CNY',summary:{unassignedMinor:null,categories:[{category:'Food',planned:'0.05',missingRateCount:2}]}},
    total:'0.00',delta:'-0.01',
  });
});
it('leaves text, dates and unpriced values alone',()=>{
  const facts={question:'total 15000',date:'2026-03-01',amountMinor:15000,rows:[1,'a',null]};
  expect(readableAmounts(facts)).toEqual(facts);
});
it('knows three-decimal amounts that were sent, and still notices a wrong one',()=>{
  const sent=JSON.stringify(readableAmounts({currency:'KWD',totalMinor:12345,bigMinor:1234567}));
  expect(sent).toBe('{"currency":"KWD","total":"12.345","big":"1234.567"}');
  expect(unknownAmounts('You spent 12.345 KWD of 1,234.567 KWD.',sent)).toEqual([]);
  expect(unknownAmounts('You spent 99.999 KWD.',sent)).not.toEqual([]);
});
it('reads grouped thousands and three-decimal amounts alike',()=>{
  expect(unknownAmounts('It was 1,234,567.89 CAD.','{"total":"1234567.89"}')).toEqual([]);
  expect(unknownAmounts('It was 1.234.567,89 CAD.','{"total":"1234567.89"}')).toEqual([]);
  expect(unknownAmounts('It was 12.345 KWD.','{"total":"12.345"}')).toEqual([]);
  expect(unknownAmounts('It was 1,234 CAD.','{"total":"1234"}')).toEqual([]);
});
