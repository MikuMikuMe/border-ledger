import {describe,expect,it} from 'vitest';
import {receipts} from './fixtures/receipts';
import {boughtLines,decimalText,measureSummary,printedMeasure,thousandths} from '../worker/receipt-lines';
import {splitAnswer,azureReading} from '../worker/receipt-items-read';
import {minorAmount} from '../worker/receipt-items-input';

describe('made-up receipts in four languages',()=>{
  it.each(receipts)('keeps only what was bought: $id',({answer,bought})=>{
    const {receipt}=splitAnswer(JSON.stringify(answer));
    expect(receipt.items.map(({printed,amount,quantity,unit})=>[printed,amount,...quantity===null?[]:[quantity,unit]])).toEqual(bought);
    expect(receipt).toMatchObject({shop:answer.merchant,currency:answer.currency,incomplete:false});
  });
});

describe('amounts',()=>{
  it.each([['3.99',3990],['2,39',2390],['1,234.50',1234500],['1.234,50',1234500],['1 234,50',1234500],['¥1,580',1580000],['2.00-',-2000],['(2.00)',-2000],['$ 4.5',4500],[7,7000]])('reads %s',(printed,value)=>{
    expect(thousandths(printed)).toBe(value);
  });
  it('reads a comma decimal in a three-decimal currency as thousandths, not thousands',()=>{
    expect([thousandths('1,234','KWD'),thousandths('0,545','KWD'),thousandths('1,234')]).toEqual([1234,545,1234000]);
    expect([minorAmount('1,234','KWD'),minorAmount('0,545','KWD'),minorAmount('1.234','KWD')]).toEqual([1234,545,1234]);
  });
  it('keeps three decimals in a computed amount and in the total of a three-decimal currency',()=>{
    const raw=JSON.stringify({merchant:'Shop',date:'2026-11-20',amount:'1,234',currency:'KWD',items:[{type:'item',text:'DATES',amount:null,quantity:0.545,unit:'kg',each:'1.234',kind:'food',clear:true},{type:'item',text:'TEA',amount:'1,000',kind:'drink',clear:true}]});
    const {receipt}=splitAnswer(raw);
    expect(receipt.items[0].amount).toBe('0.673');
    expect(minorAmount(receipt.items[0].amount,'KWD')).toBe(673);
    expect(receipt.total).toBe('1.234');
    const whole=splitAnswer(JSON.stringify({merchant:'Shop',date:'2026-11-20',amount:'1.234',currency:'KWD',items:[{type:'item',text:'TEA',amount:'1.000',kind:'drink',clear:true}]}));
    expect(whole.receipt.total).toBe('1.234');
  });
  it.each(['free','','1.2.3','12345678901','NaN',null,{},Infinity])('refuses %s',value=>{expect(thousandths(value)).toBeNull();});
  it('writes back whole and decimal amounts',()=>{
    expect([decimalText(2393,2),decimalText(-50,2),decimalText(398000,0),decimalText(-1,2)]).toEqual(['2.39','-0.05','398','0.00']);
  });
});

describe('weights and quantities',()=>{
  it.each([['BANANAS 0.545 kg @ 4.39/kg',{quantity:0.545,unit:'kg',each:4390}],['2 @ 3.99',{quantity:2,unit:'each',each:3990}],['1,250 kg à 3,96 $/kg',{quantity:1.25,unit:'kg',each:3960}]])('reads %s',(printed,measure)=>{
    expect(measureSummary(printedMeasure(printed))).toEqual(measure);
  });
  it('does not take a pack size for a price',()=>{expect(printedMeasure('SODA 6 x 355 ml')).toBeNull();});
  it('works out a price only when none is printed, and keeps a printed price that disagrees',()=>{
    const priced=(amount:string|null)=>boughtLines([{type:'item',text:'PEARS',quantity:1.5,unit:'lb',each:'2.99',amount}]).items[0].amount;
    // A printed line total is never replaced, even when it equals the unit price: the
    // reader may have copied the unit price, but the printed total wins. Only a missing
    // amount is computed, and a printed amount that disagrees is kept as printed.
    expect([priced(null),priced('2.99'),priced('4.00')]).toEqual(['4.49','2.99','4.00']);
  });
  it('keeps the changing weight out of the words that are remembered',()=>{
    expect(boughtLines([{text:'BANANAS 0.545 kg @ 4.39/kg',amount:2.39}]).items[0]).toMatchObject({printed:'BANANAS',quantity:0.545,amount:'2.39'});
  });
  it('converts grams and ounces to the price unit instead of multiplying grams by a kilogram price',()=>{
    expect(boughtLines([{type:'item',text:'CHEESE 250 g @ 12.99/kg',amount:null}]).items[0].amount).toBe('3.25');
    expect(boughtLines([{type:'item',text:'CHEESE',quantity:250,unit:'g',each:'12.99',eachUnit:'kg',amount:null}]).items[0].amount).toBe('3.25');
    // Fields without a printed price unit keep the printed amount path: with no amount
    // printed the unit price is per the quantity unit, so grams stay grams.
    expect(boughtLines([{type:'item',text:'CHEESE',quantity:250,unit:'g',each:'0.01',amount:null}]).items[0].amount).toBe('2.50');
    expect(boughtLines([{type:'item',text:'CHEESE',quantity:8,unit:'oz',each:'4.40',eachUnit:'lb',amount:null}]).items[0].amount).toBe('2.20');
  });
  it('keeps a pack count in the remembered words and does not turn a pack size into a price',()=>{
    const pack=boughtLines([{type:'item',text:'YOGURT 4 x 110 g @ 2.49',amount:'2.49'}]).items[0];
    expect(pack.printed).toContain('4 x');
    expect(pack.amount).toBe('2.49');
  });
});

describe('lines that are not items',()=>{
  const names=(lines:Parameters<typeof boughtLines>[0])=>boughtLines(lines).items.map(item=>[item.printed,item.amount]);
  it('keeps a brand that starts with such a word',()=>{
    expect(names([{type:'item',text:'TIP TOP BREAD',amount:'3.00'},{type:'item',text:'TOTAL 0% YOGURT',amount:'5.00'},{type:'item',text:'PROMO EGGS',amount:'2.00'}])).toHaveLength(3);
  });
  it('takes an untyped negative line off the item above it, and never below zero',()=>{
    expect(names([{text:'RICE',amount:9},{text:'312345',amount:-3}])).toEqual([['RICE','6']]);
    expect(names([{text:'RICE',amount:9},{text:'312345',amount:-10}])).toEqual([['RICE','9']]);
  });
  it('removes the cancelled one of two lines with the same price',()=>{
    expect(names([{type:'item',text:'SOAP',amount:'2.00'},{type:'item',text:'SALT',amount:'2.00'},{type:'void',text:'VOID SOAP',amount:'2.00'}])).toEqual([['SALT','2.00']]);
  });
  it('removes a cancelled item by its words when the amount is unreadable',()=>{
    expect(names([{type:'item',text:'BAGELS',amount:'3.99'},{type:'void',text:'VOID BAGELS',amount:null}])).toEqual([]);
    expect(names([{type:'item',text:'BAGELS',amount:'3.99'},{type:'void',text:'VOID BAGELS',amount:'-3.99'}])).toEqual([]);
  });
  it('voids the longest whole-word name, never a shorter name inside it',()=>{
    expect(names([{type:'item',text:'PINEAPPLE',amount:'1.00'},{type:'item',text:'APPLE',amount:'1.00'},{type:'void',text:'VOID PINEAPPLE',amount:'-1.00'}])).toEqual([['APPLE','1.00']]);
    expect(names([{type:'item',text:'PINEAPPLE',amount:'1.00'},{type:'item',text:'APPLE',amount:'1.00'},{type:'void',text:'VOID APPLE',amount:'-1.00'}])).toEqual([['PINEAPPLE','1.00']]);
  });
  it('removes nothing when a void names an item that is not present',()=>{
    expect(names([{type:'item',text:'TEA',amount:'2.00'},{type:'void',text:'VOID SOMETHING ELSE',amount:'-2.00'}])).toEqual([['TEA','2.00']]);
  });
  it('never keeps a negative line typed as an item',()=>{
    expect(names([{type:'item',text:'RICE',amount:'9.00'},{type:'item',text:'312345',amount:'-3.00'}])).toEqual([['RICE','6.00']]);
    expect(names([{type:'item',text:'312345',amount:'-3.00'}])).toEqual([]);
  });
  it('stops at 120 items and says that there were more',()=>{
    const long=boughtLines(Array.from({length:130},(_,index)=>({type:'item',text:'ITEM '+index,amount:'1.00'})));
    expect([long.items.length,long.more]).toEqual([120,true]);
  });
  it('maps Microsoft quantity units and leaves unknown units unknown',()=>{
    const doc=(unit:string)=>({analyzeResult:{documents:[{fields:{MerchantName:{valueString:'Shop'},Total:{valueCurrency:{amount:10.37,currencyCode:'CAD'}},Items:{valueArray:[{content:'BANANAS',valueObject:{Description:{valueString:'BANANAS'},Quantity:{valueNumber:0.545},QuantityUnit:{valueString:unit},Price:{valueCurrency:{amount:4.39}},TotalPrice:{valueCurrency:{amount:2.39}}}}]}}}]}});
    expect(azureReading(doc('Kilogram')).items[0]).toMatchObject({quantity:0.545,unit:'kg',amount:'2.39'});
    expect(azureReading(doc('Pound')).items[0].unit).toBe('lb');
    expect(azureReading(doc('Ounce')).items[0].unit).toBe('oz');
    expect(azureReading(doc('Gram')).items[0].unit).toBe('g');
    expect(azureReading(doc('Litre')).items[0].unit).toBe('l');
    expect(azureReading(doc('Millilitre')).items[0].unit).toBe('ml');
    expect(azureReading(doc('Each')).items[0].unit).toBe('each');
    expect(azureReading(doc('Furlong')).items[0].unit).toBeNull();
  });
});
