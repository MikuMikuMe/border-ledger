import {describe,expect,it} from 'vitest';
import {foodHabits,foodHistory,matchesFood,type FoodItem,type FoodPayment} from '../shared/food-habits';
import {readFoodEvidence} from '../worker/food-evidence';
import {deleteTransaction} from '../worker/transaction-overrides';
import {receiptLedger,request} from './helpers/receipt-items';
import {OWNER_LEDGER,SECOND_LEDGER} from './helpers/tenants';

const pay=(id:string,date:string,shop:string,category:string):FoodPayment=>({id,date,shop,category});
const bought=(paymentId:string,date:string,name:string,more:Partial<FoodItem>={}):FoodItem=>({paymentId,date,name,shop:'Green Corner',kind:'food',foodGroup:'dairy',quantity:null,unit:null,amountMinor:400,currency:'CAD',sure:true,...more});
const dish=(paymentId:string,date:string,name:string)=>bought(paymentId,date,name,{shop:'Lantern House',foodGroup:'prepared',amountMinor:1500});

const payments=[pay('g1','2026-11-01','Green Corner','Groceries'),pay('g2','2026-11-08','green corner','Groceries'),pay('g3','2026-11-15','Green Corner','Groceries'),
  pay('r1','2026-11-03','Lantern House','Restaurants'),pay('r2','2026-11-20','Lantern House','Restaurants'),pay('c1','2026-11-04','Bean Bar','Coffee'),pay('x1','2026-11-05','Hydro','Utilities')];
const items=[bought('g1','2026-11-01','Yogurt'),bought('g1','2026-11-01','YOGURT'),bought('g2','2026-11-08','Yogurt',{amountMinor:450}),bought('g3','2026-11-15','yogurt',{quantity:2,unit:'each',amountMinor:1000}),
  bought('g2','2026-11-08','QZX',{sure:false,foodGroup:'snacks'}),bought('g3','2026-11-15','Soap',{kind:'household',foodGroup:null}),bought('g3','2026-11-15','Milk',{amountMinor:-300}),
  dish('r1','2026-11-03','Beef noodle soup'),dish('r2','2026-11-20','Beef noodle soup'),dish('r2','2026-11-20','Spring rolls')];

describe('what a person buys and likes',()=>{
  it('counts visits, not lines, and says what it rests on',()=>{
    const habits=foodHabits({items,payments});
    expect(habits.restsOn).toEqual({receipts:5,payments:6,from:'2026-11-01',to:'2026-11-20',linesNotSure:1});
    expect(habits.items.map(item=>[item.name,item.times,item.lastDate,item.everyDays,item.receipts,item.payments])).toEqual([
      ['yogurt',3,'2026-11-15',7,3,3],['Beef noodle soup',2,'2026-11-20',null,2,2],['Spring rolls',1,'2026-11-20',null,1,1]]);
    expect(habits.groups.map(({group,times})=>[group,times])).toEqual([['dairy',3],['prepared',2],['snacks',1]]);
  });
  it('lists dishes for each restaurant, and shops without any receipt',()=>{
    const {restaurants,groceryShops}=foodHabits({items,payments});
    expect(restaurants.map(place=>[place.shop,place.times,place.receipts,place.dishes.map(({name,times})=>[name,times])])).toEqual([['Lantern House',2,2,[['Beef noodle soup',2],['Spring rolls',1]]],['Bean Bar',1,0,[]]]);
    expect(groceryShops).toEqual([{shop:'Green Corner',times:3,firstDate:'2026-11-01',lastDate:'2026-11-15',everyDays:7,receipts:3,payments:3}]);
  });
  it('answers from payments alone, from nothing, and tells a restaurant by its receipt',()=>{
    expect(foodHabits({items:[],payments}).restsOn).toMatchObject({receipts:0,payments:6});
    expect(foodHabits({items:[],payments:[]})).toEqual({restsOn:{receipts:0,payments:0,from:null,to:null,linesNotSure:0},items:[],groups:[],groceryShops:[],restaurants:[]});
    const uncategorized=foodHabits({items:[dish('u1','2026-11-03','Ramen')],payments:[pay('u1','2026-11-03','Tsuki','Uncategorized')]});
    expect(uncategorized.restaurants).toMatchObject([{shop:'Tsuki',dishes:[{name:'Ramen'}]}]);
  });
});

describe('one product over time',()=>{
  it('gives the price of one, apart for each currency and unit',()=>{
    const history=foodHistory([...items,bought('g3','2026-11-15','Greek yogurt',{quantity:0.5,unit:'kg',amountMinor:300}),bought('j1','2026-12-01','Yogurt',{currency:'JPY',amountMinor:198})],'yogurts');
    expect(history.habit).toMatchObject({times:4,lastDate:'2026-12-01',receipts:4});
    expect(history.names).toEqual(['Yogurt','YOGURT','yogurt','Greek yogurt']);
    expect(history.prices.map(({currency,unit,receipts,points})=>[currency,unit,receipts,points.map(point=>point.eachMinor)])).toEqual([['CAD','each',3,[400,400,450,500]],['CAD','kg',1,[600]],['JPY','each',1,[198]]]);
  });
  it('says nothing about what was never bought or is not sure',()=>{
    expect(foodHistory(items,'QZX')).toEqual({habit:null,names:[],prices:[]});
    expect(foodHistory(items,' ')).toEqual({habit:null,names:[],prices:[]});
  });
  it.each([['Free range eggs','egg',true],['Eggplant','eggs',false],['Tomatoes','tomato',true],['Strawberries','strawberry',true],['Crème brûlée','creme',true],['有機雞蛋','雞蛋',true],['牛乳','卵',false]])('%s and %s',(name,wanted,match)=>{
    expect(matchesFood(name,wanted)).toBe(match);
  });
});

describe('reading it from the ledger',()=>{
  const period={from:'2026-01-01',to:'2026-12-31'};
  it('keeps ledgers apart, counts a matched payment once and leaves deleted ones out',async()=>{
    const ledger=await receiptLedger();
    try {
      await ledger.post('/receipt-items',{requestId:request('save'),transactionId:'owner-tx-1',shop:'Green Corner',items:[{printed:'Yogurt',amount:'4.00',kind:'food',foodGroup:'dairy',nameSource:'printed',sure:true}]});
      const own=await readFoodEvidence(ledger.db,OWNER_LEDGER,period);
      expect(own.items).toMatchObject([{paymentId:'owner-tx-1',name:'Yogurt',date:'2026-10-24',amountMinor:400,sure:true}]);
      expect(own.payments.map(payment=>payment.id).sort()).toEqual(['owner-tx-1','owner-tx-2']);
      const theirs=await readFoodEvidence(ledger.db,SECOND_LEDGER,period);
      expect([theirs.items,theirs.payments.map(payment=>payment.shop)]).toEqual([[],['second','second']]);
      await ledger.db.prepare("UPDATE transactions SET source='plaid',merchant='Bank row' WHERE id='owner-tx-2'").run();
      await ledger.db.prepare("INSERT INTO manual_transaction_matches VALUES('personal','owner-tx-1','owner-tx-2','confirmed',1)").run();
      expect(foodHabits(await readFoodEvidence(ledger.db,OWNER_LEDGER,period)).restsOn).toMatchObject({receipts:1,payments:1});
      await deleteTransaction(ledger.db,OWNER_LEDGER,{id:'owner-tx-2',revision:0,requestId:request('delete')});
      expect((await readFoodEvidence(ledger.db,OWNER_LEDGER,period)).items).toEqual([]);
    }finally{ledger.close();}
  });
});
