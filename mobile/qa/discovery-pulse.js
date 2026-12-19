import {seedLedger} from './seed.mjs';
import {discoverySaved} from './settings-pulse';

export function discoverySeed(today){
  const data=seedLedger(50,today);
  const base=data.transactions[0];
  const start=today.slice(0,7)+'-01';
  const payment=(merchant,amount,category,date=start)=>({...base,id:merchant,merchant,category,currency:'CAD',
    occurredAt:date+'T16:00:00Z',signedMinorUnits:String(amount),sourceAmountMinor:String(-amount),kind:amount<0?'refund':'expense'});
  const transactions=[payment('Rail',7000,'Travel'),payment('Stay',3000,'Travel'),payment('Corner',8000,'Groceries'),
    payment('Refund',-1000,'Groceries'),payment('Market',5000,'Groceries',today)];
  function addDiscoveryPayment(){
    if(!discoverySaved)return;
    if(!transactions.some(item=>item.id==='Train'))transactions.push(payment('Train',4000,'Travel',today));
  }
  return {...data,id:'comparison-discovery',transactions,addDiscoveryPayment};
}
