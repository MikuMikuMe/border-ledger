import {expect,it} from 'vitest';
import {publicSearch} from '../worker/public-search';

const personal=[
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
it('refuses a proposed search with an amount, a postal code or a street address, in every language of the app',()=>{
  expect(personal.filter(words=>publicSearch(words)!==null)).toEqual([]);
});
it('keeps product numbers, years, dates and counts',()=>{
  expect(harmless.filter(words=>publicSearch(words)!==words)).toEqual([]);
});
