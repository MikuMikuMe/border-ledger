import {expect,it} from 'vitest';
import {matchesPayment} from '../shared/activity-evidence';
import {purchase} from './fixtures/pulse-chart';

it('opens a payment of a shop whose names were grouped, but not one that changed',()=>{
  const item=purchase('Metro',3000,{id:'a',merchant:'Metro'}),rows=new Map([[item.id,item]]);
  const payment={id:'a',accountId:item.accountId,date:item.date,currency:item.currency,category:item.category,kind:item.kind,status:item.status,
    annotationRevision:item.annotationRevision,editRevision:item.revision,amountMinor:item.sourceMinorUnits,merchant:'Metro Inc'};
  expect(matchesPayment(payment,rows)).toBe(true);
  expect(matchesPayment({...payment,amountMinor:-1},rows)).toBe(false);
  expect(matchesPayment({...payment,editRevision:9},rows)).toBe(false);
  expect(matchesPayment({...payment,category:'Other'},rows)).toBe(false);
});
