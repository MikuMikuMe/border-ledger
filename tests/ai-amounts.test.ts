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
it('does not treat words that merely start with a count word as counts',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You have 45.00 CAD left.',prompt,'Can I spend 45 monthly?')).toEqual([]);
  expect(unknownAmounts('You have 30.00 CAD left.',prompt,'If I save 30 weekly')).toEqual([]);
  expect(unknownAmounts('You have 500.00 CAD left.',prompt,'Is a 500 personal loan okay?')).toEqual([]);
  expect(unknownAmounts('You have 3.00 CAD left.',prompt,'I got 3 answers')).toEqual([]);
  expect(unknownAmounts('You have 45.00 CAD left.',prompt,'Can I spend 45 hourly?')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'I pay 45 yearly')).toEqual([]);
  expect(unknownAmounts('You spent 4.00 CAD on coffee.',prompt,'I buy 4 coffees a week')).toEqual(['4']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 days')).toEqual(['3']);
  expect(unknownAmounts('You spent 2.00 CAD.',prompt,'I pay 2 bills')).toEqual(['2']);
});
it('recognizes clear French and Chinese counts',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('Tu as payé 3,00 CAD.',prompt,'Je suis allé 3 fois')).toEqual(['3']);
  expect(unknownAmounts('Tu as payé 2,00 CAD.',prompt,'Je paie 2 factures')).toEqual(['2']);
  expect(unknownAmounts('你买了 4.00 CAD 的东西。',prompt,'我买了 4 个面包')).toEqual(['4']);
  expect(unknownAmounts('你买了 3.00 CAD 的东西。',prompt,'我买了 3 次')).toEqual(['3']);
  expect(unknownAmounts('你买了 3.00 CAD 的东西。',prompt,'我等了 3 天')).toEqual(['3']);
});
it('does not label a CJK noun that merely starts with a counter character',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'made in 3 日本')).toEqual([]);
  expect(unknownAmounts('You have 500.00 CAD left.',prompt,'My 年収 is 500')).toEqual([]);
  expect(unknownAmounts('You spent 4.00 CAD.',prompt,'I buy 4 个面包 a week')).toEqual(['4']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'I wait 3 天')).toEqual(['3']);
});
it('treats a bare year-like amount as a year even when the person meant money',()=>{
  // A typed 2000 may be rent money, but it may also be a year. A year never licenses an amount.
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You can spend 2,000.00 CAD.',prompt,'Can I spend 2000 on rent?')).toEqual(['2000']);
  expect(unknownAmounts('You paid 2026.00 CAD.',prompt,'Can I spend 2026 CAD?')).toEqual([]);
});
it('labels a Japanese time count even when kanji follows it',()=>{
  const prompt='{"total":"999.00"}';
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 時間前にコーヒーを買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 週間前に買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 ヶ月前に買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 か月前に買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 ヵ月前に買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 カ月前に買った')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 時間')).toEqual(['3']);
});
it('labels a counter attached to its counted noun in Chinese and Japanese',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['我买了 3 张票','我買了 3 張票','我买了 3 台电脑','我買了 3 台電腦','3 天前','3 年前','3 小時前','3 分鐘前','3 个人','3 個人','3 本書','3 個月前']){
    expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual(['3']);
  }
  expect(unknownAmounts('You spent 5.00 CAD.',prompt,'5 枚硬币')).toEqual(['5']);
});
it('labels short Japanese time counters attached to a following kanji and keeps currency and noun exclusions',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['3 分前','3 秒前','3 秒間','3 分間','3 秒钟前','3 秒鐘前'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual(['3']);
  for(const typed of ['45 人民币','45 人民幣','45 人民元','45 日圆','45 日圓'])expect(unknownAmounts('You spent 45.00 CAD.',prompt,typed),typed).toEqual([]);
  for(const typed of ['3 月薪','3 年底','3 月内','3 月底','3 名古屋','3 台北'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual([]);
});
it('does not label a currency name as a count',()=>{
  const prompt='{"total":"999.00"}';
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'45 台币')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'45 台幣')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'45 台元')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'45 日元')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'45 円')).toEqual([]);
});
it('labels further Chinese counters',()=>{
  const prompt='{"total":"999.00"}';
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 瓶')).toEqual(['3']);
  expect(unknownAmounts('You spent 2.00 CAD.',prompt,'2 页')).toEqual(['2']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 歲')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 碗')).toEqual(['3']);
  expect(unknownAmounts('You spent 3.00 CAD.',prompt,'3 冊')).toEqual(['3']);
});
it('still recognizes a typed amount written without decimals or currency',()=>{
  const prompt='{"total":"45.00"}';
  expect(unknownAmounts('You spent $45.00.',prompt,'Is $45 too much?')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'Can I spend 45 CAD?')).toEqual([]);
  expect(unknownAmounts('You have 45.00 CAD left.',prompt,'Can I spend 45 CAD on shoes in 3 days?')).toEqual([]);
  expect(unknownAmounts('You paid 2026.00 CAD.',prompt,'Can I spend 2026 CAD?')).toEqual([]);
  expect(unknownAmounts('Metro was 12.00 CAD.',prompt,'What cost 12 CAD at Metro?')).toEqual([]);
});
it('does not label 分/秒 words as counts',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['3 分析','3 分數','3 分数','3 秒殺','3 秒杀'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual([]);
});
it('labels 星期 with a weekday, including 星期三',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['3 星期','3 週','3 星期三','3 週三'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual(['3']);
});
it('excludes 日币/日幣/人币/人幣 currency names and keeps 人民币 guards',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['45 日币','45 日幣','45 人幣','45 人币','45 人民币','45 人民幣','45 人民元'])expect(unknownAmounts('You spent 45.00 CAD.',prompt,typed),typed).toEqual([]);
});
it('keeps 分/秒/日 duration compounds as counts',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['3 分前','3 秒前','3 秒間','3 分間','3 秒钟前','3 秒鐘前','3 分鐘前','3 秒後','3 日前','3 日間','3 日间','3 日目','3 日ぶり','3 日おき','3 日以内','3 分おき','3 分以内','3 分ぶり'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual(['3']);
});
it('keeps currency and noun exclusions and attached counters',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['45 台币','45 台幣','45 日元','45 日圆','45 円'])expect(unknownAmounts('You spent 45.00 CAD.',prompt,typed),typed).toEqual([]);
  for(const typed of ['3 日本','3 月薪','3 年底','3 台北','3 名古屋'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual([]);
  for(const typed of ['4 个面包','4 個麪包','3 张票','3 台电脑','3 个人','3 天','3 瓶','3 歲'])expect(unknownAmounts(`You spent ${typed.slice(0,1)}.00 CAD.`,prompt,typed),typed).toEqual([typed.slice(0,1)]);
  expect(unknownAmounts('You spent 2.00 CAD.',prompt,'2 页'),'2 页').toEqual(['2']);
});
it('keeps Japanese time counts and PR152 core cases',()=>{
  const prompt='{"total":"999.00"}';
  for(const typed of ['3 時間前にコーヒーを買った','3 週間前に買った','3 ヶ月前に買った','3 か月前に買った'])expect(unknownAmounts('You spent 3.00 CAD.',prompt,typed),typed).toEqual(['3']);
  expect(unknownAmounts('You paid 2026.00 CAD in rent.',prompt,'How much did I spend in 2026?')).toEqual(['2026']);
  expect(unknownAmounts('Metro was 12.00 CAD.',prompt,'How much at Metro #12?')).toEqual(['12']);
  expect(unknownAmounts('You spent 4.00 CAD on coffee.',prompt,'I buy 4 coffees a week')).toEqual(['4']);
  expect(unknownAmounts('You have 300.00 CAD left.',prompt,'Can I save 300 monthly?')).toEqual([]);
  expect(unknownAmounts('You spent 45.00 CAD.',prompt,'Can I spend 45 CAD?')).toEqual([]);
});
