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
it('does not let a typed year, shop number or count license an invented amount',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You paid 2026.00 CAD in rent.',prompt,'How much did I spend in 2026?')).toEqual(['2026']);
  expect(unknownAmounts('Metro was 12.00 CAD.',prompt,'How much at Metro #12?')).toEqual(['12']);
  expect(unknownAmounts('You spent 4.00 CAD on coffee.',prompt,'I buy 4 coffees a week')).toEqual(['4']);
  expect(unknownAmounts('Food was 45.00 CAD.',prompt,'How much did I spend in 2026?')).toEqual([]);
});
it('does not let a typed Chinese or Japanese count license an invented amount',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You spent 4.00 CAD.',prompt,'I buy 4 个面包 a week')).toEqual(['4']);
  expect(unknownAmounts('You spent 4.00 CAD.',prompt,'I buy 4 個麪包 a week')).toEqual(['4']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 天')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 个月')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 個月')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 か月')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 ヵ月')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 ヶ月')).toEqual(['3']);
  expect(unknownAmounts('Food was 45.00 CAD.',prompt,'I buy 4 个面包 a week')).toEqual([]);
});
it('does not treat monthly or yearly as a count of months or years',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You have 300.00 CAD left.',prompt,'Can I save 300 monthly?')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'I pay 45 yearly')).toEqual([]);
  expect(unknownAmounts('You spent 4.00 CAD on coffee.',prompt,'I buy 4 coffees a week')).toEqual(['4']);
  expect(unknownAmounts('You spent 4.00 CAD.',prompt,'I buy 4 个')).toEqual(['4']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 か月')).toEqual(['3']);
});
it('still recognizes a typed amount written without decimals or currency',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You spent $45.00.',prompt,'Is $45 too much?')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'Can I spend 45 CAD?')).toEqual([]);
  expect(unknownAmounts('You have 45.00 CAD left.',prompt,'Can I spend 45 CAD on shoes in 3 days?')).toEqual([]);
  expect(unknownAmounts('You paid 2026.00 CAD.',prompt,'Can I spend 2026 CAD?')).toEqual([]);
  expect(unknownAmounts('Metro was 12.00 CAD.',prompt,'What cost 12 CAD at Metro?')).toEqual([]);
});
