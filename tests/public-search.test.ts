import {expect,it} from 'vitest';
import {publicSearch} from '../worker/public-search';

const everyday=[
  'rent 900 a month','usual price 450','450 price normal','price of 45','is 45 a fair price','is 900 normal rent','salary around 5000','rent 2000',
  'spent 60 on shoes','85 a month phone plan','30 bucks haircut','900 dollar rent','loyer de 900 par mois','précio 45 euros','prix 450',
  'alquiler de 900 al mes','precio 45','房租900','房租是900','价格 450','每月900','1500块 手机','900元 晚餐','家賃 900','500円 ランチ','M5V 3L9','m5v3l9 coffee',
  'SW1A 1AA','150-2001 restaurant','123 Main Street','55 King St W','350 5th Avenue','2010 Queens Drive','Bloor Street 45','12 rue de Rivoli',
  '12 bis, rue Oberkampf','calle Mayor 12','avenida de América 45','人民路100号','中山路 5號','渋谷2丁目','東京 1-2-3',
];
const harmless=[
  'iPhone 17','iPhone 17 price','iphone 17 price canada','iPhone 17 average price','Peugeot 208 prix','precio iPhone 17','iPhone 17价格',
  'iPhone 17 の価格','iPhone 17 at Queen Street store','PS5 4TB drive','Highway 401 traffic','average rent Toronto 2026','2026 dollar outlook','2026 rent guide',
  '2026 Toronto street festival','2026 best place to visit','2026-12-24 opening hours','2026年 房租 多伦多','6月18号 活动','10号线 首班车',
  'average rent 2 bedroom toronto','rent for 2 bedroom apartment','price of 12 eggs','price 500 g coffee','24 hour street parking',
  'top 10 things to do','best 10 loan apps','Union Station opening hours',
];
const refused=[
  'card 12345678','card 4111 1111 1111 1111','4111-1111-1111-1111 bank','IBAN DE89 3704 0044 0532 0130 00','account 000123456789','https://example.org','www.example.org hours',
  'example.org opening hours','me@example.org','ab','x'.repeat(121),'','a\u202eb hours','<b>hours</b>',
];
it('takes a place, a postal code, a price or an amount, in every language of the app',()=>{
  expect([...everyday,'M5V 3L9 coffee','$40 lunch','normal rent 1,200 a month','cafés near me','St. Lawrence Market 9 a.m.'].filter(words=>publicSearch(words)===null)).toEqual([]);
});
it('refuses only a number of a card or an account, an address on the web, and what is no search',()=>{
  expect(refused.filter(words=>publicSearch(words)!==null)).toEqual([]);
});
it('keeps product numbers, years, dates and counts',()=>{
  expect(harmless.filter(words=>publicSearch(words)!==words)).toEqual([]);
});
